/* global require, Plugins, PluginHost, xhr, App, Notify, Headlines, __ */

require(['dojo/_base/kernel', 'dojo/ready'], function (dojo, ready) {
	ready(function () {

		const PLUGIN = 'title_autoread';
		const DEBOUNCE_MS = 500;
		const POS_KEY = 'title_autoread.panel_pos';

		// <repo> becomes the escaped owner/repo of the current title,
		// <component> the escaped "name" of a "released name@version" title
		const TEMPLATES = [
			{name: 'nightly of this repo', regex: '^.* released v\\S+-nightly\\.\\S+ at <repo>$'},
			{name: 'preview of this repo', regex: '^.* released v\\S+-preview\\.\\S+ at <repo>$'},
			{name: 'dev build of this repo', regex: '^.* released v\\S+\\.dev\\d+ at <repo>$'},
			{name: 'each release of this repo', regex: '^.* released .* at <repo>$'},
			{name: 'this component of this repo', regex: '^.* released <component>@.* at <repo>$'},
			{name: 'each component except this one', regex: '^.* released (?!<component>@)\\S+@.* at <repo>$'},
			{name: 'pre-release word, any repo', regex: '-(nightly|preview|alpha|beta|rc|dev)\\b'},
			{name: 'date stamp (8 digits)', regex: '\\d{8}'},
			{name: 'digits', regex: '\\d+'},
			{name: 'any text', regex: '.*'},
		];

		const PLACEHOLDER_HINTS = {
			'<repo>': 'The title has no "at owner/repo" part',
			'<component>': 'The title has no "released name@version" part',
		};

		function escapeRegex(text) {
			// "/" stays as is: tt-rss escapes it itself (RSSUtils::eval_article_filters)
			return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		}

		function repoOfTitle(title) {
			const m = title.match(/ at (\S+\/\S+)\s*$/);
			return m ? m[1] : null;
		}

		// "fluxerapp released fluxer-admin@2026.1219.32200 at ..." gives "fluxer-admin"
		function componentOfTitle(title) {
			const m = title.match(/^\S+ released ([^\s@]+)@\S+ at /);
			return m ? m[1] : null;
		}

		// digit runs become \d+, but the " at owner/repo" tail stays literal (t3code is a name, not a version)
		function regexFromTitle(title) {
			const repo = repoOfTitle(title);
			const tail = repo ? title.substring(title.lastIndexOf(' at ' + repo)) : '';
			const head = title.substring(0, title.length - tail.length);

			return '^' + escapeRegex(head).replace(/\d+/g, '\\d+') + escapeRegex(tail) + '$';
		}

		// fills <repo> and <component>; gives {missing} when the title lacks a value that the template needs
		function fillTemplate(template, title) {
			const values = {'<repo>': repoOfTitle(title), '<component>': componentOfTitle(title)};
			let regex = template;

			for (const [placeholder, value] of Object.entries(values)) {
				if (!regex.includes(placeholder))
					continue;

				if (!value)
					return {regex: template, missing: placeholder};

				regex = regex.split(placeholder).join(escapeRegex(value));
			}

			return {regex: regex, missing: null};
		}

		function el(tag, attrs = {}, children = []) {
			const node = document.createElement(tag);

			for (const [k, v] of Object.entries(attrs)) {
				if (k === 'text') node.textContent = v;
				else if (k === 'class') node.className = v;
				else if (k.startsWith('on')) node.addEventListener(k.substring(2), v);
				else node.setAttribute(k, v);
			}

			children.forEach((c) => node.appendChild(c));
			return node;
		}

		Plugins.Title_Autoread = {
			panel: null,
			ui: {},
			state: {
				article_id: 0,
				title: '',
				feed_id: 0,
				feed_title: '',
				filter: null,
				matches: new Set(),
			},
			_timer: null,
			_seq: 0,
			_undo: null,
			// the shapes of the match groups that the user opened; they stay open after the next check
			_open_groups: new Set(),

			open: function (article_id) {
				if (!this.panel)
					this._build();

				this.panel.style.display = '';
				this._status(__('Loading...'));
				this._clearUndo();

				xhr.json('backend.php', App.getPhArgs(PLUGIN, 'info', {id: article_id}), (reply) => {
					if (reply.failure) {
						this._status(reply.failure, true);
						return;
					}

					const feed_changed = this.state.feed_id && this.state.feed_id !== reply.feed_id;

					Object.assign(this.state, {
						article_id: reply.article_id,
						title: reply.title,
						feed_id: reply.feed_id,
						feed_title: reply.feed_title,
						filter: reply.filter,
					});

					this.ui.feed.textContent = reply.feed_title + (feed_changed ? ' ' + __('(feed changed)') : '');
					this.ui.title.textContent = reply.title;
					this.ui.regex.value = regexFromTitle(reply.title);
					this._renderTemplates();
					this._renderFilter();
					this._check();
					this.ui.regex.focus();
				});
			},

			close: function () {
				if (this.panel)
					this.panel.style.display = 'none';

				window.clearTimeout(this._timer);
				this._seq++;
				this.state.matches = new Set();
				this._clearUndo();
				this._renderMatches(null);
				this.highlight();
			},

			isOpen: function () {
				return this.panel && this.panel.style.display !== 'none';
			},

			// the panel hangs on document.body: tt-rss replaces the article pane
			// and the headline list on each change, so it must live outside them
			_build: function () {
				this.ui.feed = el('span', {class: 'tar-feed'});
				this.ui.title = el('div', {class: 'tar-title'});
				this.ui.regex = el('input', {
					type: 'text', class: 'tar-regex', spellcheck: 'false', autocomplete: 'off',
					oninput: () => this._schedule(),
				});
				this.ui.status = el('div', {class: 'tar-status'});
				this.ui.matches = el('ul', {class: 'tar-matches'});
				this.ui.matches_box = el('div', {class: 'tar-matches-box', style: 'display: none'}, [
					el('label', {text: __('Matches, grouped by title shape (digits become #). A click opens a group, "Use" puts its regex into the field.')}),
					this.ui.matches,
				]);
				this.ui.templates = el('ul', {class: 'tar-templates'});
				this.ui.filter = el('div', {class: 'tar-filter'});
				this.ui.undo_text = el('span');
				this.ui.undo = el('div', {class: 'tar-undo', style: 'display: none'}, [
					this.ui.undo_text,
					el('button', {
						type: 'button', class: 'tar-small', text: __('Undo'),
						onclick: () => this._runUndo(),
					}),
				]);
				this.ui.mark_existing = el('input', {type: 'checkbox', id: 'tar-mark-existing'});
				this.ui.mark_existing.checked = true;
				this.ui.btn_read = el('button', {
					type: 'button', text: __('Mark as read'),
					title: __('Mark the unread matches of the feed as read. The filter does not change.'),
					onclick: () => this.markRead(),
				});
				this.ui.btn_add = el('button', {
					type: 'button', class: 'tar-primary', text: __('Add to filter'),
					onclick: () => this.addRule(),
				});

				const header = el('div', {class: 'tar-header'}, [
					el('i', {class: 'material-icons', text: 'filter_alt'}),
					this.ui.feed,
					el('i', {
						class: 'material-icons tar-close', text: 'close', title: __('Close'),
						onclick: () => this.close(),
					}),
				]);

				this.panel = el('div', {id: 'title-autoread-panel'}, [
					header,
					el('div', {class: 'tar-body'}, [
						el('div', {class: 'tar-row'}, [
							el('label', {text: __('Article title')}),
							el('button', {
								type: 'button', class: 'tar-small', text: __('Use as regex'),
								title: __('Build the regex from the title again'),
								onclick: () => {
									this.ui.regex.value = regexFromTitle(this.state.title);
									this._schedule(0);
								},
							}),
						]),
						this.ui.title,
						el('label', {text: __('Title regex (PCRE, case-insensitive, as tt-rss filters use it)')}),
						this.ui.regex,
						this.ui.status,
						this.ui.matches_box,
						el('label', {text: __('Templates: a click inserts at the cursor')}),
						this.ui.templates,
						this.ui.filter,
						el('div', {class: 'tar-actions'}, [
							el('label', {class: 'tar-check', for: 'tar-mark-existing'}, [
								this.ui.mark_existing,
								el('span', {text: ' ' + __('Also mark the current matches as read')}),
							]),
							el('div', {class: 'tar-buttons'}, [this.ui.btn_read, this.ui.btn_add]),
						]),
						this.ui.undo,
					]),
				]);

				document.body.appendChild(this.panel);
				this._applyThemeColors();
				this._restorePosition();
				this._makeDraggable(header);
			},

			// tt-rss themes have no CSS variables, so the panel copies the colors of the page
			_applyThemeColors: function () {
				const sources = ['#headlines-frame', '#content-insert', 'body'];
				let bg = null;

				for (const sel of sources) {
					const node = document.querySelector(sel);

					if (node) {
						const color = getComputedStyle(node).backgroundColor;

						if (color && color !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(color)) {
							bg = color;
							break;
						}
					}
				}

				this.panel.style.background = bg || '#fff';
				this.panel.style.color = getComputedStyle(document.body).color;
			},

			_restorePosition: function () {
				try {
					const pos = JSON.parse(localStorage.getItem(POS_KEY) || 'null');

					if (pos) {
						this.panel.style.left = Math.max(0, Math.min(pos.left, window.innerWidth - 100)) + 'px';
						this.panel.style.top = Math.max(0, Math.min(pos.top, window.innerHeight - 50)) + 'px';
						this.panel.style.right = 'auto';
					}
				} catch {
					// a broken value only loses the position
				}
			},

			_makeDraggable: function (handle) {
				handle.addEventListener('mousedown', (e) => {
					if (e.button !== 0 || e.target.classList.contains('tar-close'))
						return;

					const rect = this.panel.getBoundingClientRect();
					const dx = e.clientX - rect.left;
					const dy = e.clientY - rect.top;

					const move = (ev) => {
						const left = Math.max(0, Math.min(ev.clientX - dx, window.innerWidth - 100));
						const top = Math.max(0, Math.min(ev.clientY - dy, window.innerHeight - 40));

						this.panel.style.left = left + 'px';
						this.panel.style.top = top + 'px';
						this.panel.style.right = 'auto';
					};

					const up = () => {
						document.removeEventListener('mousemove', move);
						document.removeEventListener('mouseup', up);

						const r = this.panel.getBoundingClientRect();
						localStorage.setItem(POS_KEY, JSON.stringify({left: r.left, top: r.top}));
					};

					document.addEventListener('mousemove', move);
					document.addEventListener('mouseup', up);
					e.preventDefault();
				});
			},

			_renderTemplates: function () {
				this.ui.templates.innerHTML = '';

				TEMPLATES.forEach((t) => {
					const {regex, missing} = fillTemplate(t.regex, this.state.title);

					const item = el('li', {
						class: missing ? 'disabled' : '',
						title: missing ? __(PLACEHOLDER_HINTS[missing]) : __('Insert at the cursor'),
						// mousedown keeps the cursor and the selection of the regex field
						onmousedown: (e) => e.preventDefault(),
						onclick: () => {
							if (!missing)
								this._insert(regex);
						},
					}, [
						el('code', {text: regex}),
						el('span', {text: t.name}),
					]);

					this.ui.templates.appendChild(item);
				});
			},

			_insert: function (text) {
				const input = this.ui.regex;
				const start = input.selectionStart ?? input.value.length;
				const end = input.selectionEnd ?? input.value.length;

				input.setRangeText(text, start, end, 'end');
				input.focus();
				this._schedule();
			},

			_renderFilter: function () {
				const f = this.state.filter;

				this.ui.filter.innerHTML = '';

				if (!f) {
					this.ui.filter.appendChild(el('div', {
						text: __('Filter: none yet. "Add to filter" creates "[auto-read] %s".')
							.replace('%s', this.state.feed_title),
					}));
					return;
				}

				this.ui.filter.appendChild(el('div', {
					text: __('Filter: "%s", %d rules').replace('%s', f.title).replace('%d', f.rules.length)
						+ (f.enabled ? '' : ' ' + __('(disabled)')),
				}));

				this.ui.filter.appendChild(el('div', {
					class: 'tar-hint',
					text: __('Matches in the feed and the last match. A click on a rule loads it into the regex field.'),
				}));

				this.ui.filter.appendChild(el('ul', {class: 'tar-rules'}, f.rules.map((r) => el('li', {}, [
					el('code', {
						text: r.reg_exp, title: __('Load into the regex field'),
						onclick: () => {
							this.ui.regex.value = r.reg_exp;
							this._schedule(0);
						},
					}),
					el('span', {
						class: 'tar-count' + (r.matches === 0 ? ' tar-dead' : ''),
						text: r.matches + (r.last_match ? ' · ' + r.last_match : ''),
					}),
					el('i', {
						class: 'material-icons tar-delete', text: 'delete', title: __('Delete this rule'),
						onclick: () => this.removeRule(r),
					}),
				]))));
			},

			_schedule: function (delay = DEBOUNCE_MS) {
				window.clearTimeout(this._timer);
				this._timer = window.setTimeout(() => this._check(), delay);
			},

			_status: function (text, is_error = false) {
				this.ui.status.textContent = text;
				this.ui.status.classList.toggle('error', is_error);
			},

			_setBusy: function (busy) {
				this.ui.btn_read.disabled = busy;
				this.ui.btn_add.disabled = busy;
			},

			_params: function (extra = {}) {
				return {feed_id: this.state.feed_id, regex: this.ui.regex.value, ...extra};
			},

			_check: function () {
				const seq = ++this._seq;

				if (!this.ui.regex.value.trim()) {
					this.state.matches = new Set();
					this.highlight();
					this._renderMatches(null);
					this._status(__('The regex is empty.'), true);
					return;
				}

				xhr.json('backend.php', App.getPhArgs(PLUGIN, 'preview', this._params()), (reply) => {
					// a newer check started while this one ran
					if (seq !== this._seq)
						return;

					if (reply.failure) {
						this.state.matches = new Set();
						this.highlight();
						this._renderMatches(null);
						this._status(reply.failure, true);
						return;
					}

					this.state.matches = new Set(reply.ids);
					this.highlight();
					this._renderMatches(reply);
					this._status(__('%d matches of %c articles in the feed, %u unread')
						.replace('%d', reply.total).replace('%c', reply.checked).replace('%u', reply.unread));
				});
			},

			// the groups come from the server, newest group first; each group has its newest titles
			_renderMatches: function (reply) {
				this.ui.matches.innerHTML = '';

				if (!reply || !reply.groups || (!reply.groups.length && !reply.single_groups)) {
					this.ui.matches_box.style.display = 'none';
					return;
				}

				this.ui.matches_box.style.display = '';

				// one group needs no click to open
				const single = reply.groups.length === 1;

				reply.groups.forEach((g) => {
					const open = single || this._open_groups.has(g.shape);

					const head = el('li', {
						class: 'tar-group' + (open ? ' open' : ''),
						onclick: () => {
							if (this._open_groups.has(g.shape))
								this._open_groups.delete(g.shape);
							else
								this._open_groups.add(g.shape);

							this._renderMatches(reply);
						},
					}, [
						el('span', {class: 'tar-group-count', text: String(g.count)}),
						el('code', {text: (open ? '▾ ' : '▸ ') + g.shape}),
						el('span', {
							class: 'tar-date',
							text: (g.unread ? __('%u unread, ').replace('%u', g.unread) : '') + __('last %s').replace('%s', g.last),
						}),
						// the regex of a title of the group matches exactly the titles of that shape
						el('button', {
							type: 'button', class: 'tar-small', text: __('Use'),
							title: __('Put the regex of this group into the regex field'),
							onclick: (e) => {
								e.stopPropagation();
								this.ui.regex.value = regexFromTitle(g.items[0].title);
								this._schedule(0);
							},
						}),
					]);

					this.ui.matches.appendChild(head);

					if (!open)
						return;

					g.items.forEach((item) => {
						this.ui.matches.appendChild(el('li', {class: 'tar-item' + (item.unread ? ' unread' : '')}, [
							el('span', {class: 'tar-item-title', text: item.title}),
							el('span', {class: 'tar-date', text: item.date}),
						]));
					});

					if (g.count > g.items.length) {
						this.ui.matches.appendChild(el('li', {
							class: 'tar-more',
							text: __('... %d more').replace('%d', g.count - g.items.length),
						}));
					}
				});

				if (reply.groups_total > reply.groups.length) {
					this.ui.matches.appendChild(el('li', {
						class: 'tar-more',
						text: __('... %d more groups').replace('%d', reply.groups_total - reply.groups.length),
					}));
				}

				if (reply.single_groups) {
					this.ui.matches.appendChild(el('li', {
						class: 'tar-more',
						text: __('%d titles that match alone are not shown').replace('%d', reply.single_groups),
					}));
				}
			},

			// a data attribute, not a class: the row observer of tt-rss syncs class changes to the server
			highlight: function () {
				document.querySelectorAll('#headlines-frame [id^="RROW-"][data-article-id]').forEach((row) => {
					const id = parseInt(row.getAttribute('data-article-id'));

					if (this.isOpen() && this.state.matches.has(id))
						row.setAttribute('data-title-autoread', 'match');
					else if (row.hasAttribute('data-title-autoread'))
						row.removeAttribute('data-title-autoread');
				});
			},

			// changes the loaded rows without a second request from the row observer
			_setRowsUnread: function (ids, unread) {
				ids.forEach((id) => {
					const hl = Headlines.headlines[id];

					if (hl)
						hl.unread = unread;

					const row = document.getElementById(`RROW-${id}`);

					if (row)
						row.classList.toggle('Unread', unread);
				});
			},

			// the same request that tt-rss sends when the user marks a row as unread
			_markUnread: function (ids) {
				if (!ids.length)
					return Promise.resolve();

				return xhr.json('backend.php', {op: 'RPC', method: 'catchupSelected', 'ids[]': ids, cmode: 1})
					.then(() => this._setRowsUnread(ids, true));
			},

			// one step of undo: the last "Mark as read" or "Add to filter" of this panel
			_offerUndo: function (text, action) {
				this._undo = action;
				this.ui.undo_text.textContent = text;
				this.ui.undo.style.display = '';
			},

			_clearUndo: function () {
				this._undo = null;

				if (this.ui.undo)
					this.ui.undo.style.display = 'none';
			},

			_runUndo: function () {
				const action = this._undo;

				this._clearUndo();

				if (action)
					action().then(() => this._check());
			},

			markRead: function () {
				this._setBusy(true);
				this._clearUndo();

				xhr.json('backend.php', App.getPhArgs(PLUGIN, 'markRead', this._params()), (reply) => {
					this._setBusy(false);

					if (reply.failure) {
						this._status(reply.failure, true);
						return;
					}

					const ids = reply.marked_ids;

					this._setRowsUnread(ids, false);
					this._check();

					if (ids.length)
						this._offerUndo(__('Marked as read: %d').replace('%d', ids.length), () => this._markUnread(ids));
					else
						Notify.info(__('No unread matches.'));
				}, () => this._setBusy(false));
			},

			addRule: function () {
				this._setBusy(true);
				this._clearUndo();

				const params = this._params({mark_existing: this.ui.mark_existing.checked ? '1' : '0'});

				xhr.json('backend.php', App.getPhArgs(PLUGIN, 'addRule', params), (reply) => {
					this._setBusy(false);

					if (reply.failure) {
						this._status(reply.failure, true);
						return;
					}

					const ids = reply.marked_ids;

					this.state.filter = reply.filter;
					this._renderFilter();
					this._setRowsUnread(ids, false);
					this._check();

					let msg = reply.duplicate ? __('The filter already has this rule.') : __('Rule added.');

					if (reply.created)
						msg += ' ' + __('New filter: "%s".').replace('%s', reply.filter.title);

					if (ids.length)
						msg += ' ' + __('Marked as read: %d').replace('%d', ids.length);

					// a duplicate rule was there before: the undo only marks the articles unread again
					this._offerUndo(msg, () => {
						const steps = [this._markUnread(ids)];

						if (!reply.duplicate)
							steps.push(this._removeRuleRequest(reply.rule_id, reply.created));

						return Promise.all(steps);
					});
				}, () => this._setBusy(false));
			},

			_removeRuleRequest: function (rule_id, drop_empty_filter) {
				const params = {feed_id: this.state.feed_id, rule_id: rule_id, drop_empty_filter: drop_empty_filter ? '1' : '0'};

				return xhr.json('backend.php', App.getPhArgs(PLUGIN, 'removeRule', params)).then((reply) => {
					if (reply.failure) {
						this._status(reply.failure, true);
						return;
					}

					this.state.filter = reply.filter;
					this._renderFilter();
				});
			},

			removeRule: function (rule) {
				if (!confirm(__('Delete this rule of the filter?') + '\n\n' + rule.reg_exp))
					return;

				this._clearUndo();
				this._removeRuleRequest(rule.id, false);
			},
		};

		// after a new list, a feed change and each infinite-scroll load
		PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, () => {
			Plugins.Title_Autoread.highlight();
		});

		// tt-rss can render one row again, for example after a score change
		PluginHost.register(PluginHost.HOOK_HEADLINE_RENDERED, (row) => {
			const self = Plugins.Title_Autoread;

			if (row && self.isOpen() && self.state.matches.has(parseInt(row.getAttribute('data-article-id'))))
				row.setAttribute('data-title-autoread', 'match');
		});
	});
});

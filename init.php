<?php
/**
 * Title_Autoread: build a title regex from an article, preview its matches
 * in the feed, mark them as read, and add the regex to a "Mark as read"
 * filter of that feed.
 *
 * The plugin adds rules only to filters that it created itself. It keeps
 * the map "feed id => filter id" in its plugin storage.
 */
class Title_Autoread extends Plugin {

	private const STORAGE_KEY = 'filters';
	private const FILTER_TITLE_TAG = '[auto-read]';
	private const FILTER_TYPE_TITLE = 1;
	private const ACTION_CATCHUP = 2;
	// the preview sends at most this many groups of matches, and this many titles in each group
	private const PREVIEW_GROUPS = 30;
	private const PREVIEW_GROUP_ITEMS = 5;

	/** @var PluginHost $host */
	private $host;

	function about() {
		// tt-rss takes a float: 0.1 is the release tag v0.1.0
		return [0.1,
			"Mute a release line of a feed from the article: title regex, live preview, mark as read, auto-read filter",
			"ALERTua"];
	}

	function init($host) {
		$this->host = $host;
		$host->add_hook($host::HOOK_ARTICLE_BUTTON, $this);
	}

	function api_version() {
		return 2;
	}

	function get_js() {
		return file_get_contents(__DIR__ . "/title_autoread.js");
	}

	function get_css() {
		return file_get_contents(__DIR__ . "/title_autoread.css");
	}

	function hook_article_button($line) {
		$id = (int) $line["id"];
		$title = htmlspecialchars(__("Auto-read articles like this one"), ENT_QUOTES | ENT_XML1);

		return "<i class='material-icons title-autoread-button' style='cursor : pointer'"
			. " onclick=\"Plugins.Title_Autoread.open($id)\" title=\"$title\">filter_alt</i>";
	}

	/** Gives the article title, its feed and the plugin filter of that feed. */
	function info(): void {
		$article_id = (int) ($_REQUEST['id'] ?? 0);

		$sth = $this->pdo->prepare("SELECT e.title, ue.feed_id, f.title AS feed_title
			FROM ttrss_entries e
				JOIN ttrss_user_entries ue ON ue.ref_id = e.id
				JOIN ttrss_feeds f ON f.id = ue.feed_id
			WHERE ue.ref_id = ? AND ue.owner_uid = ?");
		$sth->execute([$article_id, $_SESSION['uid']]);
		$row = $sth->fetch();

		if (!$row) {
			$this->_reply(['failure' => __('This article has no feed, or it does not belong to you.')]);
			return;
		}

		$feed_id = (int) $row['feed_id'];

		$this->_reply([
			'article_id' => $article_id,
			'title' => $row['title'],
			'feed_id' => $feed_id,
			'feed_title' => $row['feed_title'],
			'filter' => $this->_filter_summary($feed_id),
		]);
	}

	/** Gives the articles of the feed that the regex matches. */
	function preview(): void {
		[$feed_id, $regex] = $this->_feed_and_regex();
		if ($feed_id === null) return;

		$m = $this->_matches($feed_id, $regex);
		$repeated = array_values(array_filter($m['groups'], fn(array $g) => $g['count'] > 1));

		$this->_reply([
			'feed_id' => $feed_id,
			'regex' => $regex,
			'ids' => $m['ids'],
			'unread_ids' => $m['unread_ids'],
			'total' => count($m['ids']),
			'unread' => count($m['unread_ids']),
			'checked' => $m['checked'],
			// a group of one title is no pattern, so the preview leaves it out and only counts it
			'groups' => array_slice($repeated, 0, self::PREVIEW_GROUPS),
			'groups_total' => count($repeated),
			'single_groups' => count($m['groups']) - count($repeated),
		]);
	}

	/**
	 * The shape of a title: each run of digits becomes "#", but the " at owner/repo"
	 * tail stays as it is, the same split as the regex builder of the front end.
	 */
	private static function _title_shape(string $title): string {
		$tail = '';

		if (preg_match('/ at (\S+\/\S+)\s*$/', $title, $m)) {
			$pos = strrpos($title, ' at ' . $m[1]);

			if ($pos !== false) {
				$tail = substr($title, $pos);
				$title = substr($title, 0, $pos);
			}
		}

		return preg_replace('/\d+/', '#', $title) . $tail;
	}

	/** Marks the unread matches of the feed as read. Does not change a filter. */
	function markRead(): void {
		[$feed_id, $regex] = $this->_feed_and_regex();
		if ($feed_id === null) return;

		$ids = $this->_mark_read($feed_id, $regex);

		$this->_reply([
			'message' => 'UPDATE_COUNTERS',
			'feeds' => [$feed_id],
			'labels' => count($ids) ? Article::_labels_of($ids) : [],
			'marked_ids' => $ids,
		]);
	}

	/** Adds the regex as a title rule to the plugin filter of the feed. */
	function addRule(): void {
		[$feed_id, $regex] = $this->_feed_and_regex();
		if ($feed_id === null) return;

		$mark_existing = ($_REQUEST['mark_existing'] ?? '') === '1';

		$this->pdo->beginTransaction();

		$filter_id = $this->_own_filter_id($feed_id);
		$created = false;

		if (!$filter_id) {
			$filter_id = $this->_create_filter($feed_id);
			$created = true;
		}

		$match_on = json_encode([(string) $feed_id]);

		$sth = $this->pdo->prepare("SELECT id FROM ttrss_filters2_rules
			WHERE filter_id = ? AND reg_exp = ? AND filter_type = ? AND match_on = ? AND inverse = false");
		$sth->execute([$filter_id, $regex, self::FILTER_TYPE_TITLE, $match_on]);
		$existing = $sth->fetch();
		$duplicate = (bool) $existing;
		$rule_id = $duplicate ? (int) $existing['id'] : 0;

		if (!$duplicate) {
			$sth = $this->pdo->prepare("INSERT INTO ttrss_filters2_rules
				(filter_id, reg_exp, filter_type, feed_id, cat_id, match_on, inverse)
				VALUES (?, ?, ?, NULL, NULL, ?, false) RETURNING id");
			$sth->execute([$filter_id, $regex, self::FILTER_TYPE_TITLE, $match_on]);
			$rule_id = (int) $sth->fetch()['id'];
		}

		$this->pdo->commit();

		if ($created) {
			$map = $this->host->get_array($this, self::STORAGE_KEY);
			$map[(string) $feed_id] = $filter_id;
			$this->host->set($this, self::STORAGE_KEY, $map);
		}

		$ids = $mark_existing ? $this->_mark_read($feed_id, $regex) : [];

		$this->_reply([
			'message' => 'UPDATE_COUNTERS',
			'feeds' => [$feed_id],
			'labels' => count($ids) ? Article::_labels_of($ids) : [],
			'marked_ids' => $ids,
			'created' => $created,
			'duplicate' => $duplicate,
			'rule_id' => $rule_id,
			'filter' => $this->_filter_summary($feed_id),
		]);
	}

	/**
	 * Deletes one rule of the plugin filter of the feed. With drop_empty_filter=1,
	 * it also deletes that filter when no rule stays: the undo of an "Add to filter"
	 * that created the filter.
	 */
	function removeRule(): void {
		$feed_id = (int) ($_REQUEST['feed_id'] ?? 0);
		$rule_id = (int) ($_REQUEST['rule_id'] ?? 0);
		$drop_empty_filter = ($_REQUEST['drop_empty_filter'] ?? '') === '1';

		$filter_id = $this->_own_filter_id($feed_id);

		if (!$filter_id) {
			$this->_reply(['failure' => __('This feed has no filter of this plugin.')]);
			return;
		}

		// only a rule of the plugin filter: never a rule of a filter that the user made
		$sth = $this->pdo->prepare("DELETE FROM ttrss_filters2_rules WHERE id = ? AND filter_id = ?");
		$sth->execute([$rule_id, $filter_id]);

		if ($sth->rowCount() === 0) {
			$this->_reply(['failure' => __('The filter has no such rule.')]);
			return;
		}

		$filter_dropped = false;

		if ($drop_empty_filter) {
			$sth = $this->pdo->prepare("SELECT count(*) FROM ttrss_filters2_rules WHERE filter_id = ?");
			$sth->execute([$filter_id]);

			if ((int) $sth->fetchColumn() === 0) {
				$sth = $this->pdo->prepare("DELETE FROM ttrss_filters2 WHERE id = ? AND owner_uid = ?");
				$sth->execute([$filter_id, $_SESSION['uid']]);

				$map = $this->host->get_array($this, self::STORAGE_KEY);
				unset($map[(string) $feed_id]);
				$this->host->set($this, self::STORAGE_KEY, $map);

				$filter_dropped = true;
			}
		}

		$this->_reply([
			'filter_dropped' => $filter_dropped,
			'filter' => $this->_filter_summary($feed_id),
		]);
	}

	/**
	 * Reads feed_id and regex from the request, checks the owner of the feed
	 * and compiles the regex as tt-rss does. Sends an error reply on failure.
	 *
	 * @return array{0: int|null, 1: string}
	 */
	private function _feed_and_regex(): array {
		$feed_id = (int) ($_REQUEST['feed_id'] ?? 0);
		// not clean(): clean() strips tags and would change a regex with "<" or ">"
		$regex = trim(str_replace(["\r", "\n"], "", (string) ($_REQUEST['regex'] ?? '')));

		$sth = $this->pdo->prepare("SELECT id FROM ttrss_feeds WHERE id = ? AND owner_uid = ?");
		$sth->execute([$feed_id, $_SESSION['uid']]);

		if (!$sth->fetch()) {
			$this->_reply(['failure' => __('Unknown feed.')]);
			return [null, ''];
		}

		if ($regex === '') {
			$this->_reply(['failure' => __('The regex is empty.')]);
			return [null, ''];
		}

		$error = $this->_regex_error($regex);

		if ($error !== null) {
			$this->_reply(['failure' => $error]);
			return [null, ''];
		}

		return [$feed_id, $regex];
	}

	/** Compiles the regex the same way as RSSUtils::eval_article_filters(). */
	private function _regex_error(string $regex): ?string {
		$pattern = '/' . str_replace('/', '\/', $regex) . '/iu';

		error_clear_last();

		if (@preg_match($pattern, '') === false) {
			$last = error_get_last();
			$message = $last['message'] ?? preg_last_error_msg();

			return preg_replace('/^preg_match\(\): /', '', $message);
		}

		return null;
	}

	/**
	 * Tests each title of the feed with the filter code of tt-rss, newest first.
	 * Groups the matches by the shape of the title, newest group first.
	 *
	 * @return array{ids: array<int>, unread_ids: array<int>, checked: int,
	 *   groups: array<array{shape: string, count: int, unread: int, last: string,
	 *     items: array<array{id: int, title: string, date: string, unread: bool}>}>}
	 */
	private function _matches(int $feed_id, string $regex): array {
		$filter = [
			'id' => 0,
			'match_any_rule' => true,
			'inverse' => false,
			'rules' => [['reg_exp' => $regex, 'type' => 'title', 'inverse' => false]],
			'actions' => [['type' => 'catchup', 'param' => '']],
		];

		$sth = $this->pdo->prepare("SELECT ue.ref_id, e.title, ue.unread, e.date_entered
			FROM ttrss_user_entries ue JOIN ttrss_entries e ON e.id = ue.ref_id
			WHERE ue.feed_id = ? AND ue.owner_uid = ? ORDER BY e.date_entered DESC");
		$sth->execute([$feed_id, $_SESSION['uid']]);

		$ids = [];
		$unread_ids = [];
		$checked = 0;
		$groups = [];

		while ($row = $sth->fetch()) {
			$checked++;
			$title = (string) $row['title'];

			if (!RSSUtils::eval_article_filters([$filter], $title, '', '', '', []))
				continue;

			$id = (int) $row['ref_id'];
			$unread = sql_bool_to_bool($row['unread']);
			$date = mb_substr((string) $row['date_entered'], 0, 10);

			$ids[] = $id;

			if ($unread)
				$unread_ids[] = $id;

			// the rows come newest first, so the first row of a group gives its last date
			$shape = self::_title_shape($title);
			$groups[$shape] ??= ['shape' => $shape, 'count' => 0, 'unread' => 0, 'last' => $date, 'items' => []];
			$groups[$shape]['count']++;

			if ($unread)
				$groups[$shape]['unread']++;

			if (count($groups[$shape]['items']) < self::PREVIEW_GROUP_ITEMS)
				$groups[$shape]['items'][] = ['id' => $id, 'title' => $title, 'date' => $date, 'unread' => $unread];
		}

		return ['ids' => $ids, 'unread_ids' => $unread_ids, 'checked' => $checked, 'groups' => array_values($groups)];
	}

	/** @return array<int> the ids that the call marked as read */
	private function _mark_read(int $feed_id, string $regex): array {
		$ids = $this->_matches($feed_id, $regex)['unread_ids'];

		if (count($ids) > 0)
			Article::_catchup_by_id($ids, Article::CATCHUP_MODE_MARK_AS_READ);

		return $ids;
	}

	/** Gives the id of the filter that this plugin made for the feed, if it still exists. */
	private function _own_filter_id(int $feed_id): ?int {
		$map = $this->host->get_array($this, self::STORAGE_KEY);
		$filter_id = (int) ($map[(string) $feed_id] ?? 0);

		if (!$filter_id)
			return null;

		$sth = $this->pdo->prepare("SELECT id FROM ttrss_filters2 WHERE id = ? AND owner_uid = ?");
		$sth->execute([$filter_id, $_SESSION['uid']]);

		if ($sth->fetch())
			return $filter_id;

		unset($map[(string) $feed_id]);
		$this->host->set($this, self::STORAGE_KEY, $map);

		return null;
	}

	private function _create_filter(int $feed_id): int {
		$feed_title = Feeds::_get_title($feed_id, $_SESSION['uid']);
		$title = mb_substr(self::FILTER_TITLE_TAG . " " . $feed_title, 0, 250);

		$sth = $this->pdo->prepare("INSERT INTO ttrss_filters2
			(owner_uid, match_any_rule, enabled, title, inverse)
			VALUES (?, true, true, ?, false) RETURNING id");
		$sth->execute([$_SESSION['uid'], $title]);
		$filter_id = (int) $sth->fetch()['id'];

		$sth = $this->pdo->prepare("INSERT INTO ttrss_filters2_actions
			(filter_id, action_id, action_param) VALUES (?, ?, '')");
		$sth->execute([$filter_id, self::ACTION_CATCHUP]);

		return $filter_id;
	}

	/**
	 * @return array{id: int, title: string, enabled: bool,
	 *   rules: array<array{id: int, reg_exp: string, matches: int, last_match: string|null}>}|null
	 */
	private function _filter_summary(int $feed_id): ?array {
		$filter_id = $this->_own_filter_id($feed_id);

		if (!$filter_id)
			return null;

		$sth = $this->pdo->prepare("SELECT title, enabled FROM ttrss_filters2 WHERE id = ?");
		$sth->execute([$filter_id]);
		$filter = $sth->fetch();

		$sth = $this->pdo->prepare("SELECT id, reg_exp FROM ttrss_filters2_rules WHERE filter_id = ? ORDER BY id");
		$sth->execute([$filter_id]);
		$rules = $sth->fetchAll();

		return [
			'id' => $filter_id,
			'title' => $filter['title'],
			'enabled' => sql_bool_to_bool($filter['enabled']),
			'rules' => $this->_rule_stats($feed_id, $rules),
		];
	}

	/**
	 * Counts the titles of the feed that each rule matches, and finds the date of the newest match.
	 * Each rule is tested alone, with the filter code of tt-rss.
	 *
	 * @param array<array{id: int|string, reg_exp: string}> $rules
	 * @return array<array{id: int, reg_exp: string, matches: int, last_match: string|null}>
	 */
	private function _rule_stats(int $feed_id, array $rules): array {
		$stats = [];
		$filters = [];

		foreach ($rules as $i => $rule) {
			$stats[$i] = ['id' => (int) $rule['id'], 'reg_exp' => $rule['reg_exp'], 'matches' => 0, 'last_match' => null];
			$filters[$i] = [
				'id' => 0,
				'match_any_rule' => true,
				'inverse' => false,
				'rules' => [['reg_exp' => $rule['reg_exp'], 'type' => 'title', 'inverse' => false]],
				'actions' => [['type' => 'catchup', 'param' => '']],
			];
		}

		if (!$filters)
			return [];

		// newest first, so the first match of a rule gives its last match date
		$sth = $this->pdo->prepare("SELECT e.title, e.date_entered
			FROM ttrss_user_entries ue JOIN ttrss_entries e ON e.id = ue.ref_id
			WHERE ue.feed_id = ? AND ue.owner_uid = ? ORDER BY e.date_entered DESC");
		$sth->execute([$feed_id, $_SESSION['uid']]);

		while ($row = $sth->fetch()) {
			foreach ($filters as $i => $filter) {
				if (RSSUtils::eval_article_filters([$filter], (string) $row['title'], '', '', '', [])) {
					$stats[$i]['matches']++;
					$stats[$i]['last_match'] ??= mb_substr((string) $row['date_entered'], 0, 10);
				}
			}
		}

		return array_values($stats);
	}

	/** @param array<string, mixed> $data */
	private function _reply(array $data): void {
		print json_encode($data);
	}
}

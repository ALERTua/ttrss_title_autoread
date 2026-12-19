---
name: design
description: "Read this file before you change how the plugin finds or writes a filter, checks a regex, builds a regex from a title, or shows the panel."
metadata:
  type: project
---

## The filter that the plugin owns

- The plugin adds rules only to a filter that it created itself. It never adds a rule to a filter that the user made by hand, also when that filter has the same feed and the same action. The user decided this scope.
- The plugin storage keeps the map "feed id to filter id" under the key `filters`. `Title_Autoread::_own_filter_id` reads the map and makes sure that the filter still exists for the current user. If the filter is gone, it removes the entry, and the next "Add to filter" creates a new filter.
- A new filter gets the title `[auto-read] <feed title>`, `match_any_rule = true`, `enabled = true` and one action `catchup` (action id 2). Each rule has the type title (filter type 1) and `match_on = ["<feed id>"]`, with the feed id as a string. The filter editor of tt-rss writes `match_on` in the same form.
- The plugin does not add a rule that the filter already has with the same regex, type and feed.
- `removeRule` deletes a rule only when the rule belongs to the plugin filter of the feed. Its `DELETE` has `filter_id` in the `WHERE` part, so a rule id of another filter deletes nothing.
- `_rule_stats` tests each rule alone on each title of the feed, newest first, so the first match of a rule gives its last match date. Four rules on about 6000 titles take about 75 ms in `info`.

## The undo

- The undo keeps one step: the last "Mark as read" or "Add to filter" of the panel. A new action, a new article in the panel and the close of the panel clear it.
- The undo of a mark sends the tt-rss RPC `catchupSelected` with `cmode: 1` for the same ids, the request that tt-rss sends when the user marks a row as unread.
- The undo of "Add to filter" marks the same ids as unread and calls `removeRule` for the added rule. When the same action created the filter, it sends `drop_empty_filter=1`, and the server deletes the filter and its storage entry if no rule stays. When the rule was a duplicate, the undo leaves the rule.

## The check of a regex

- The server checks the regex, not the browser. `Title_Autoread::_matches` calls `RSSUtils::eval_article_filters` with a filter of one rule, as the "Test" button of the filter editor does. Thus the preview gives the same matches as the filter. A JavaScript `RegExp` and PCRE accept different syntax, so a browser check can differ from the filter.
- The check reads each title of the feed, not only the rows that the headline list shows. A feed of about 6000 titles takes about 50 ms.
- `preview` also groups the matches by `_title_shape`, which splits a title as the regex builder does: digit runs become `#`, and the ` at owner/repo` tail stays. The rows come newest first, so the groups come in the order of their newest match. The reply holds at most `PREVIEW_GROUPS` groups and `PREVIEW_GROUP_ITEMS` titles in each group. The regex ` released ` on about 6000 titles gives 380 groups and a reply of about 50 KB with these limits.
- `preview` leaves out each group of one title and sends only their number in `single_groups`. The user decided that a group of one title is no pattern.
- "Use" on a group puts `regexFromTitle` of the newest title of the group into the regex field. The regex builder and `_title_shape` split a title the same way, so that regex matches exactly the titles of the group. Keep the two splits equal.
- The panel keeps the shapes of the groups that the user opened, so a new check does not close them.
- The front end sends the check 500 ms after the last change of the regex field. Each check has a sequence number, and the panel drops a reply that is older than the last check.

## The panel

- The panel is a child of `document.body`. tt-rss replaces the content of the article pane `content-insert` at each change of the article, and the `innerHTML` of `headlines-frame` at each change of the feed. A panel inside them disappears.
- The panel is not modal. `fox.SingleUseDialog` extends `dijit.Dialog`, which is modal, so the plugin draws its own box. The user can select and copy titles while the panel is open.
- The panel keeps the feed that it was opened for. "Mark as read" and "Add to filter" act on that feed, also when the headline list shows another feed or a category. Only a click on the plugin button of another article changes the feed of the panel.
- The panel takes its colors from the computed background of the page, because tt-rss themes have no CSS variables.

## The regex from a title

- The builder escapes each special character of a regex, except `/`. tt-rss escapes `/` itself, and a second escape breaks the pattern (see `tt-rss-traps.md`).
- Each run of digits becomes `\d+`. The tail ` at owner/repo` of a GitHub release title stays literal, because digits in a repository name are part of the name, for example `t3code`.
- The result has the anchors `^` and `$`.
- `tests/regex_test.mjs` loads the builder functions from `title_autoread.js` by their position between `function escapeRegex` and `function el(`. Keep the helper functions in that block.
- `fillTemplate` fills `<repo>` and `<component>`. `<component>` is the name before `@` in a title of the form `owner released name@version at owner/repo`. The template "each component except this one" uses a PCRE negative lookahead `(?!name@)`.

## Rejected alternatives

- A check of the regex in the browser: rejected, because JavaScript and PCRE differ, and the browser has only the loaded rows.
- One rule with all regexes joined by `|`: rejected. One rule for each regex keeps each rule readable and removable in the filter editor.
- A filter title prefix as the only mark of the plugin filter: rejected, because the user can rename a filter. The storage map is the mark, and the prefix only helps a person.

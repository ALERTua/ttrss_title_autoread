# title_autoread

A plugin for [Tiny Tiny RSS](https://github.com/tt-rss/tt-rss) that silences a line of articles from the article itself.

A feed of GitHub releases can bring many nightly or preview builds with no text. The filter editor of tt-rss can mark them as read. But you must open the preferences and write a regular expression (regex) for each line of builds. This plugin moves that work into the article view. You open a nightly build, click one button, check the matches, and add the rule.

![The panel next to the headline list. The list highlights the nightly builds that the regex matches.](docs/overview.png)

## How it works

1. Open an article that you do not want to see again, for example `lklynet released v3.4.2-nightly.20261219.1574 at lklynet/aurral`.
2. Click the filter icon in the article header, next to the tags:

   ![The filter icon at the right end of the article header.](docs/button.png)

3. A panel opens with a regex that the plugin built from the title: `^lklynet released v\d+\.\d+\.\d+-nightly\.\d+\.\d+ at lklynet/aurral$`.
4. If necessary, change the regex. Half a second after your last key press, the headline list highlights the matching articles. The panel shows how many articles of the feed match, and how many of them are unread.
5. Click "Mark as read" to mark the unread matches as read and keep the filters as they are. Or click "Add to filter" to add the regex to the auto-read filter of the feed.

## The panel

![The panel: the article title, the regex, the groups of matches, the templates and the rules of the filter.](docs/panel.png)

- The title of the article is selectable text. "Use as regex" builds the regex from it again.
- The regex builder escapes the title and changes each run of digits into `\d+`. The " at owner/repo" part of a GitHub release title stays literal, so `t3code` does not become `t\d+code`.
- The server checks the regex with the same code that the tt-rss filters use. Thus the preview shows exactly the articles that the filter will catch. An invalid regex shows the error of PCRE (the regex engine of PHP).
- During a scroll, the list loads more rows, and the highlight stays on them.
- Under the regex, the panel lists the matches of the whole feed, grouped by the shape of the title. The shape changes each run of digits into `#`, for example `lklynet released v#.#.#-nightly.#.# at lklynet/aurral`. Each group shows its number of matches, its unread matches and the date of its newest match. A click opens a group and shows its five newest titles. Thus you see a match that the headline list does not show, for example a release of another repository. The panel shows the 30 newest groups. A title that matches alone forms no group: the panel only counts such titles.
- "Use" on a group puts the regex of that group into the regex field. That regex matches exactly the titles of the group. Then "Add to filter" adds it as a rule.
- The templates column gives common patterns. A click inserts a template at the cursor or replaces the selected text. `<repo>` in a template becomes the repository of the current title. `<component>` becomes the name before `@` in a title such as `fluxerapp released fluxer-admin@2026.1219.32200 at fluxerapp/fluxer`. If the title has no such part, the template is grey:

  | Template | Regex |
  |---|---|
  | nightly of this repo | `^.* released v\S+-nightly\.\S+ at <repo>$` |
  | preview of this repo | `^.* released v\S+-preview\.\S+ at <repo>$` |
  | dev build of this repo | `^.* released v\S+\.dev\d+ at <repo>$` |
  | each release of this repo | `^.* released .* at <repo>$` |
  | this component of this repo | `^.* released <component>@.* at <repo>$` |
  | each component except this one | `^.* released (?!<component>@)\S+@.* at <repo>$` |
  | pre-release word, any repo | `-(nightly\|preview\|alpha\|beta\|rc\|dev)\b` |
  | date stamp (8 digits) | `\d{8}` |
  | digits | `\d+` |
  | any text | `.*` |

- The panel is not modal. You can select and copy titles in the headline list and in the article while it is open.
- A change of the article or of the feed does not close the panel. The panel keeps its feed, and its buttons always act on that feed. Only a click on the filter icon of another article loads a new title.
- Drag the panel by its title bar. It keeps its position.

## The filter

- "Add to filter" adds the regex as a title rule to the filter that the plugin created for the feed. If no such filter exists, the plugin creates `[auto-read] <feed title>`, with "match any rule" and the action "Mark as read".
- The plugin never changes a filter that you made by hand.
- A tt-rss filter acts only on new articles. The checkbox "Also mark the current matches as read" also marks the articles that are already in the feed. It is on by default.
- The plugin does not add the same rule two times.
- The panel lists the rules of the filter. Each rule shows how many articles of the feed it matches and the date of its newest match. A rule with no match shows in orange. A click on a rule loads it into the regex field, and the bin icon deletes it.
- After "Mark as read" or "Add to filter", the panel shows an "Undo" button. It marks the same articles as unread again, and it removes the rule that the action added. If the action created the filter, the undo deletes the filter too. Only the last action can be undone.
- You can edit, disable or delete the filter in Preferences, Filters. If you delete it, the next "Add to filter" creates a new one.

## Requirements

- Tiny Tiny RSS from the [tt-rss/tt-rss](https://github.com/tt-rss/tt-rss) repository. The plugin uses plugin API version 2. It was tested on commit `22b127e` (2026-12-17).
- PostgreSQL. The plugin creates a filter with `INSERT ... RETURNING`, as tt-rss itself does.

## Install

1. Clone this repository into `plugins.local/title_autoread` of your tt-rss installation. The folder name must be `title_autoread`:

   ```bash
   git clone https://github.com/ALERTua/ttrss_title_autoread.git plugins.local/title_autoread
   ```

2. In tt-rss, open Preferences, then Plugins. Select `title_autoread` in the list of user plugins, and save.
3. Reload the page.

To update the plugin, run `git pull` in that folder. A script that runs `git pull` in each plugin folder updates it too. You can also copy only `init.php`, `title_autoread.js` and `title_autoread.css` into the folder. tt-rss needs no other file.

## Tests

The regex builder, the templates and the title shape of the match groups have tests on real titles:

```bash
node tests/regex_test.mjs
php tests/shape_test.php
```

GitHub Actions runs these tests, `node --check` and `php -l` on each push and pull request.

## License

GPL-3.0, the same license as Tiny Tiny RSS. See `LICENSE`.

## Files

- `init.php`: the plugin class `Title_Autoread`. It adds the article button and serves the handler methods `info`, `preview`, `markRead`, `addRule` and `removeRule`.
- `title_autoread.js`: the panel, the regex builder, the templates, the highlight and the undo.
- `title_autoread.css`: the look of the panel and of the highlighted rows.

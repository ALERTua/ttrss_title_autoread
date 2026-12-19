---
name: checks
description: "Read this file before you check a change of the plugin on a live tt-rss, take screenshots for the README, or make a release."
metadata:
  type: project
---

## A check of the handler methods without a browser

- Pipe a PHP script into `php` inside the tt-rss container, from the folder `/var/www`. The script loads `include/autoload.php`, sets `$_SESSION = ['uid' => <uid>]`, and loads the plugin with `PluginHost::getInstance()->load('title_autoread', PluginHost::KIND_USER, <uid>)`. Then it sets `$_REQUEST`, calls a method in `ob_start()` and `ob_get_clean()`, and decodes the JSON.
- To check a change before the push, copy the new `init.php` into the container, for example to `/tmp`, `require` that file, and call `$plugin->init($host)` on a new `Title_Autoread`. Delete the copy after the check. The plugin folder of a live instance can be a git clone that a script resets, so do not edit it.
- A check of `addRule` and `removeRule` on live data uses a regex that matches nothing, for example `^title_autoread_probe_\d+$`, and `mark_existing=0`. Remove the rule at the end, and make sure that no rule with that regex stays. For the undo of a new filter, use a feed without a plugin filter and `drop_empty_filter=1`.
- The preview of a regex must give the same count as `RSSUtils::eval_article_filters` and as the PostgreSQL operator `~*` on the titles of the feed. A difference shows a fault of the plugin.
- "Use" on a group must give a regex whose match count equals the size of the group. To check it, take the groups of a broad regex such as ` released `, build `regexFromTitle` of the first title of each group with the code of `title_autoread.js` in node, and run `preview` with each regex.

## A check in a browser

- Opening an article marks it as read. Open only an article that is already read, or ask the user first.
- The view mode of the headline toolbar is a saved setting: tt-rss writes `_DEFAULT_VIEW_MODE` at each feed load. If a check changes the mode, set the old mode again at the end.
- Do not click "Mark as read" or "Add to filter" in a check of the look. These buttons change the data of the user.
- `Plugins.Title_Autoread.close()` closes the panel from a script.

## Screenshots for the README

- The screenshots are `docs/overview.png`, `docs/button.png` and `docs/panel.png`. Take them at a viewport of 1600 x 1000 in the GitHub release feed, with the panel open on a nightly build.
- Crop each screenshot so that it has no sidebar and no address bar. The sidebar shows the feed list of the user. Each title in the shot must be a public GitHub release.
- `overview.png` is the clip from the left edge of `#headlines-frame` to the right edge of the page. `button.png` is the box of `.post .header`. `panel.png` is the element `#title-autoread-panel`, with the regex `^.* released v\S+-nightly\.\S+ at .*$` and one group open.
- A CSS change that the live instance does not have yet can go into the page with `page.addStyleTag` for the screenshot. Commit the same CSS.

## A release

1. The first value of `about()` is the version as a float, for example `0.1` for the tag `v0.1.0`. tt-rss shows it on the Plugins page. Change it in the commit before the tag.
2. Push, and wait until the `checks` workflow of that commit is green.
3. Run `gh release create v<x.y.z> --target <sha> --title v<x.y.z> --notes-file <file>`. The notes list the features for a user and the tt-rss commit of the test.

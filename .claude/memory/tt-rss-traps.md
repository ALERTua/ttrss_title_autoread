---
name: tt-rss-traps
description: "Read this file before you change the highlight of headline rows, the handler methods of the plugin, the JSON replies, the article button, or the mark-as-read code."
metadata:
  type: project
---

- The headline list has a `MutationObserver` (`Headlines.row_observer`) on the attribute `class` of each row. A change of the class can send the unread, starred or published state of the row to the server. Mark a row with a data attribute, for example `data-title-autoread`, and not with a class.
- To mark loaded rows as read without a second request, set `Headlines.headlines[id].unread = false` first, then remove the class `Unread`. The observer then sees no change.
- `RSSUtils::eval_article_filters` wraps a rule as `/<regex>/iu` and changes each `/` into `\/` first. A regex that already has `\/` becomes `\\/`, and the `/` then ends the pattern. Do not escape `/` in a regex that the plugin builds or stores.
- `clean()` strips HTML tags, so it changes a regex that has `<` or `>`. Read a regex from `$_REQUEST` without `clean()`. Remove CR and LF as the filter code does.
- `xhr.json` passes each reply to `App.handleRpcJson`, which reads the key `error` as a tt-rss error object. Give a plugin error in another key. The plugin uses `failure`.
- A reply with `message: "UPDATE_COUNTERS"` and `feeds: [<feed id>]` makes `App.handleRpcJson` ask for new counters. The handler methods that mark articles as read return this pair.
- A filter acts only on a new or a changed article at a feed update. tt-rss skips an article whose content hash did not change. To mark the existing matches, the plugin marks them itself.
- `PluginHandler` checks the CSRF token of each call. `xhr.post` and `xhr.json` add the token, so call the handler methods only through them.
- The HTML of `HOOK_ARTICLE_BUTTON` must be valid XML. tt-rss loads it with `DOMDocument::loadXML` and drops it with a warning if it fails. Escape attribute text with `ENT_QUOTES | ENT_XML1`.
- The page Preferences, Plugins loads every plugin folder (`PluginHost::load_all`). Two folders that declare the same class give a PHP fatal error. tt-rss then puts the session into safe mode until the user logs out. Before you report a safe mode as a fault of this plugin, read `ttrss_error_log` and look for `Cannot redeclare class`.
- A plugin folder name is the lowercase class name: class `Title_Autoread`, folder `title_autoread`. `App.getPhArgs` takes the same lowercase name.

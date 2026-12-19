# Project memory index

The index that follows comes from `.claude/memory/MEMORY.md` of this repository, and each link is relative to that folder.

- This repository is public. Keep private values out of it, also out of this memory. Examples are host names, URLs of a tt-rss instance, feed URLs (a GitHub private feed URL holds a token), feed ids, user ids and machine paths.
- The plugin targets the code of `tt-rss/tt-rss` on GitHub. Before you depend on a hook, a JS object or an RPC method, read it in that code, and name the file and the line.
- [Design](design.md) — the filter that the plugin owns, the plugin storage, the server check of the regex, the match groups and "Use", the undo, the rule statistics, the panel outside the article pane, the regex builder, the templates, the rejected alternatives
- [tt-rss traps](tt-rss-traps.md) — the row observer of the headline list, the regex delimiter, `clean()` on a regex, the `error` key of a JSON reply, filters on old articles, the Plugins page and a duplicate class, the XML of an article button
- [Checks and releases](checks.md) — a check of the handler methods in the tt-rss container, a check on live data with no trace, a check in a browser, the README screenshots, a release and its version

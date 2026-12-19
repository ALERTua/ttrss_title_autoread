# AGENTS.md

Guidance for AI coding agents that work in this repository.

## Project overview

`title_autoread` is a plugin for [Tiny Tiny RSS](https://github.com/tt-rss/tt-rss). It adds a button to the header of each article. The button opens a floating panel. In the panel, the user writes a title regex and sees the matching rows of the headline list. The user can mark the matches as read and add the regex to a "Mark as read" filter of the feed. `README.md` describes the behavior for a user.

Read `.claude/memory/MEMORY.md` before you start. It links the design decisions and the traps of tt-rss that the code depends on. When your work touches a topic of a line, read the file of that line.

## Repository layout

- `init.php`: the plugin class `Title_Autoread`. It adds the article button and serves the handler methods `info`, `preview`, `markRead`, `addRule` and `removeRule`.
- `title_autoread.js`: the panel, the regex builder, the templates, the highlight and the undo.
- `title_autoread.css`: the look of the panel and of the highlighted rows.
- `tests/regex_test.mjs`: the test of the regex builder and of the templates. It loads the helper functions from `title_autoread.js`.
- `tests/shape_test.php`: the test of `Title_Autoread::_title_shape`, the key of the match groups. It defines a stub `Plugin` class, so it runs without tt-rss.
- `.github/workflows/checks.yml`: the checks of each push and pull request, and the weekly check of the lockfile of the actions. `.github/workflows/actions.lock` keeps the commit of each action.
- `.claude/memory/`: the project memory. Git tracks it, and `CLAUDE.md` imports its index.
- `plans/`: the plans. Git ignores this folder.

## Commands

- Run `node tests/regex_test.mjs` after each change of the regex builder or of the templates.
- Run `php tests/shape_test.php` after each change of `_title_shape`.
- Run `node --check title_autoread.js` after each change of the JavaScript file.
- Run `php -l init.php` after each change of the PHP file. If no local PHP exists, run it in a tt-rss container.
- After each change of a `uses:` line of a workflow, run `gh actions-lock`, then `gh actions-lock --verify`. Never edit `actions.lock` by hand.
- Run `zizmor` and `actionlint` on each changed workflow.

## Code style

- Follow the code of tt-rss and of its bundled plugins, for example `plugins/note`. Use their helpers: `xhr.json`, `App.getPhArgs`, `PluginHost.register`, `$this->pdo`, `$host->get()` and `$host->set()`.
- PHP 8.2 or newer, as tt-rss requires. JavaScript: ES2020 in the browser, no build step and no dependency.
- Build the DOM of the panel with `textContent` and attributes, not with HTML strings. Titles and regexes come from feeds and from the user.
- A comment states the rule or the constraint itself. It never cites a plan item or a path of `plans/`.

## Agent workflow and boundaries

- Raise open questions before you change the design that `.claude/memory/` describes.
- Do not run `git add`, `git commit` or another command that stages or commits, unless the user asks for it.
- This repository is public. Keep private values out of the code, the tests and the memory. Examples are host names, URLs of a tt-rss instance, feed URLs, feed ids and user ids.

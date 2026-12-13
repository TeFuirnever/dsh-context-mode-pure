# Listing in awesome-dsh-plugin

[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
is the curated list of DeepSeek Harness plugins. A plugin is listed when it
installs with `dsh plugin add`, does what its one-line description says, sits in
the right category, and is maintained. A maintainer checks every submission
against the plugin's source, so the description below claims only what the code
does.

The list's own requirements for the repository, which the GitHub repository has
to meet before a submission:

- declare a `dsh.bundle` manifest in `package.json` — already present;
- be at least one day old;
- carry the `dsh-plugin` GitHub topic.

## The entry to submit

The list's README is generated, so the submission is one new file in that
repository's `data/plugins/` directory, named `TeFuirnever__dsh-context-mode-pure.yml`,
holding this entry:

```yaml
url: https://github.com/TeFuirnever/dsh-context-mode-pure
name: TeFuirnever/dsh-context-mode-pure
category: session
description:
  en: 'Runs context-mode for DeepSeek Harness from its published npm package: stores large tool results and leaves a one-line pointer the model reads back with ctx_search, refuses reads above the one-read limit, and keeps its own index apart from a context-mode installed for other tools.'
  zh: '在 DeepSeek Harness 中运行发布版 context-mode：过大的工具结果会被保存并换成一行指引，模型用 ctx_search 取回；超过单次读取上限的读取会被拒绝；索引独立保存，不影响为其他工具安装的 context-mode。'
```

## Why each line says what it says

| Line | Basis |
|---|---|
| "from its published npm package" | `context-mode` is a dependency in `package.json`; the plugin runs its `hook.mjs` and `cli.mjs` unmodified |
| "stores large tool results and leaves a one-line pointer" | `replaceResult` in `index.js`, covered by the integration tests |
| "reads back with ctx_search" | the bundle starts the context-mode MCP server, which provides that tool |
| "refuses reads above the one-read limit" | `gate` in `index.js`, covered by the integration tests; the limit itself is context-mode's |
| "keeps its own index apart from a context-mode installed for other tools" | the store is `dshHomePath('context-mode')`, not `~/.context-mode` |
| `category: session` | the plugin works on the session's own content; `dsh-auto-compaction`, which does related work, uses the same category |

The description leaves out two things on purpose, because they are limits rather
than features and the list asks for what a plugin does:

- two-character Chinese words do not match in `ctx_search`;
- only results above context-mode's threshold are stored.

Both are stated in this repository's README and on its plugin page.

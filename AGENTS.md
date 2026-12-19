# AGENTS.md

A DeepSeek Harness plugin that runs the published `context-mode` npm package
unmodified and maps DSH events onto its Claude Code hook. The rules an agent
needs before changing anything are short; the reasons behind them are in
`CONTRIBUTING.md` and `docs/DESIGN.md`.

## Read before changing code

- `CONTRIBUTING.md` — tests, code conventions, the release steps.
- `docs/DESIGN.md` — why the plugin is shaped this way, with the upstream
  identifiers each decision rests on.

## Rules that are easy to break

- **Every event listener is registered `{ global: true }`.** DSH 0.3.0 dispatches
  `tools/*`, `agent/*` and `session/*` through an agent-scoped carrier and filters
  out non-global listeners; dropping the option silently disables the plugin.
  `npm run test:mutation` proves the tests notice.
- **No OS branches, no hardcoded separators or drive letters.** Paths go through
  `node:path`. The plugin runs on Windows, Linux and macOS.
- **Never vendor or patch `context-mode`.** It is a dependency and runs as
  published; behaviour changes belong upstream or in the adapter layer here.
- **The store is this plugin's own** (`storageDir`, under the DSH home). The hook
  and the MCP server row must agree on `projectRoot` and `storageDir`, or a stored
  pointer names an entry `ctx_search` never sees.
- **The result listener is registered without `prepend`.** DSH's retention policy
  prepends `tools/post-execute` and rewrites a large result; a prepended listener
  here would settle after that and pass the window through instead of a pointer.
- **The hook's environment is this process's minus Claude Code's variables.**
  `CLAUDE_PROJECT_DIR`, `CLAUDE_PID` and `CLAUDE_CODE_SESSION_ID` are dropped, or
  upstream resolves a project the MCP server never reads.
- **A hook failure passes through; a user's refusal stands.** A refusal whose reason
  says `the hook failed (` is logged and the call runs.
- **The plugin sends the user's text and judges the user's calls.** The prompt hook
  sends user-sourced messages without whole `<system-reminder>` blocks; a call with
  a `parent` (a PTC program's) is left alone.

## Verify

```sh
npm test              # unit + integration; the integration tests run the real hook
npm run test:mutation # each guarded behaviour, removed in turn, must turn the suite red
npm run test:e2e      # needs an installed DSH; packs and installs into a throwaway profile
```

`npm pack` runs the tests first, so a version whose tests fail cannot be packed.
A DSH upgrade needs a live check afterwards (large output becomes a pointer;
oversized unranged read is denied) — CI cannot cover activation.

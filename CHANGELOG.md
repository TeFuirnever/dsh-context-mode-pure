# Changelog

All notable changes to this plugin are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[SemVer](https://semver.org/).

## [0.3.6] - 2027-01-02

### Changed
- `context-mode` dependency 2.2.22 → 2.2.26. `src/adapters/claude-code.ts` has no
  commits between the two tags, so the payload fields, replies and tool names the
  plugin maps are unchanged; the hook's failure line (`the hook failed (...)`) is
  the same.
- Upstream fixes in this range: indexing a path or URL again replaces its old
  text instead of keeping both; a search token that crosses the 4096-byte cut is
  indexed whole; a fetched page is decoded by its charset; a relative or `~`
  `CONTEXT_MODE_DATA_DIR` is read under the home directory; Bash rules reach more
  shell forms, and `ctx_search` leaves out files a Read deny rule covers; a store
  written by a newer release names its own update.
- **The store moves from schema 11 to 12, one-way.** `sources` gains `chunk_lo`
  and `chunk_hi`, filled from the chunks already stored; no chunk is dropped. A
  hook or an active call stops before the step, and the plain open or the
  after-reply build runs it. Going back to 2.2.22 on a migrated store reports a
  stale schema. The test that opens a real older store still passes.

## [0.3.5] - 2026-12-19

### Fixed
- A hook failure upstream reports as a refusal no longer blocks the call. When a
  stage of the hook fails, upstream answers with a valid deny for every call that
  could flood the context (`the hook failed (stage)`); the gate now passes that
  through with a warning, as it does for a hook that exits non-zero or times out.
  A refusal that comes from a deny rule you wrote still stands.
- The hook no longer inherits `CLAUDE_PROJECT_DIR`, `CLAUDE_PID` or
  `CLAUDE_CODE_SESSION_ID`. Upstream's claude-code row reads its project from
  `CLAUDE_PROJECT_DIR` before the payload's `cwd`, so an inherited value pointed the
  hook at a store the MCP server never reads.
- The prompt hook sends only the text the user sent. A step's batch also holds
  injected context (host reminders, tool contexts, this plugin's own notes), which
  upstream journaled as the prompt and ranked recall on.
- A call a PTC program made is left alone: its result goes to the program, and only
  the dispatch log is shaped for a reader.

### Changed
- `engines.node` names the Node context-mode requires (`>=24.15.0`).
- A unit test checks the published file list and the engine ranges, and CI runs the
  mutation check and static checks.

## [0.3.4] - 2026-12-19

### Fixed
- A result large enough for DeepSeek Harness's own retention policy is replaced
  again. `spill-policy` prepends `tools/post-execute` and rewrites a result over its
  inline budget (12500 tokens, about 50,000 characters) into a window and an
  omission notice; the plugin's listener was prepended too, settled after that
  rewrite and no longer found the tool's own text, so the window reached the model
  instead of a pointer. The listener is now registered without `prepend` and sees
  the tool's own result first. A listener a user adds on the same event now sees
  the pointer rather than the original text.

## [0.3.3] - 2026-12-19

### Changed
- `context-mode` dependency 2.2.21 → 2.2.22. The hook contract is unchanged
  (`src/adapters/claude-code.ts` and `src/core/project/resolve.ts` have no commits
  between the two tags), and the store schema stays 11: a store written by 2.2.21
  opens as-is, with no migration. A pointer for a command over 256 B no longer echoes
  the command; it names the ordered read instead.

## [0.3.2] - 2026-12-18

### Changed
- `context-mode` dependency 2.2.20 → 2.2.21. The hook contract is unchanged
  (`src/adapters/claude-code.ts` and `src/core/project/resolve.ts` have no commits
  between the two tags), and the store schema stays 11: a store written by 2.2.20
  opens as-is, with no migration this time.
- The MCP round-trip test now holds the server's stdin open until every reply
  lands, which is the shape the bundle's MCP client runs. context-mode 2.2.21
  exits on stdin EOF without draining a pending call, so the old write-then-close
  batch shape lost the `tools/call` reply; the live plugin was never affected.
  The mutation guard follows the new call text.

## [0.3.1] - 2026-12-16

### Fixed
- A compaction that failed no longer produces a resume note: DSH appends
  `compaction/end` on failure too, and upstream has no state to offer then.
- Two agents sharing one session each receive the compaction note. Disposing one
  of them no longer evicts the other.

### Changed
- Each tool call now carries its DSH call id to context-mode, which uses it to
  label a subagent call and to record a lost bet against the right call. Without
  it both fell back to a hash of the command.

### Added
- Tests for the compaction fixes, for a whole read that is refused while the
  ranged read it points to still goes through, and for the server finding what
  the hook stored across a real MCP session. The mutation check covers each.

## [0.3.0] - 2026-12-16

### Changed
- `context-mode` dependency 2.2.17 → 2.2.20. The hook contract is unchanged
  (`src/adapters/claude-code.ts` has no commits between the two), and a store
  written by 2.2.17 still opens — a test now proves it against a real older
  store instead of only against fresh ones.

  **Upgrading is one-way for your index.** context-mode 2.2.19+ moves the store
  to schema 11; going back to 2.2.17 would report a stale schema and the index
  would have to be rebuilt.

### Added
- A test that a stored result lands in this plugin's own store and is indexed,
  and one that an agent-scoped dispatch still reaches the gate. Both were gaps
  that would have let a silent regression through.

## [0.2.0] - 2026-12-14

### Fixed
- The session start note could arrive after the first turn had already claimed
  its batch: `agent/created` is serial and DSH holds the agent's input until the
  listener settles, but the listener returned before the hook finished. It is
  awaited now, and a failing `inject` no longer becomes an unhandled rejection.
- A failure upstream reports as exit 0 with an empty reply and the reason on
  stderr was indistinguishable from "no decision"; that line is logged now.
- A tool result shape the replacement does not know took the tool call down
  with it; it passes through with a warning instead.
- A failed tool call was recorded upstream as a successful one. `is_error` now
  travels on the response, which upstream reads to mark the journal row, while
  the replacement still runs.
- A throw inside the prompt listener rejected the whole waterfall and ended the
  turn; it is contained the same way the tool waterfalls are.
- An upstream `ask` decision on a tool call was dropped; it now reaches DSH,
  which asks the user.

### Added
- The prompt hook (`agent/pre-step` → `UserPromptSubmit`), so context-mode
  records the turn's prompt in its journal. New `userPromptSubmit` setting
  (default `true`).
- The compaction hook. DSH announces a compaction as a session event and never
  as a session start, so the plugin turns `compaction/end` into the SessionStart
  with source `compact` that upstream expects; without it the state block, the
  recall boundary and the lost bets stay unreachable. New `compaction` setting
  (default `true`).
- Injected context is framed in `<system-reminder>` the way every other DSH
  injector frames its own, so the model reads it as host context rather than as
  something the user asked for.

## [0.1.1] - 2026-12-13

### Fixed
- Tool interception on DeepSeek Harness 0.3.0. DSH 0.3.0 dispatches
  `tools/pre-execute`, `tools/post-execute` and `agent/created` through an
  agent-scoped carrier; a non-global listener on the plugin row's own context was
  filtered out, so the read gate and the result replacement silently never ran.
  All three listeners are now registered with `global: true` (harmless on 0.2.2,
  which carries no scope filter). Verified live on 0.3.0: an oversized unranged
  read is denied and a large command result becomes a `ctx_search` pointer.

### Added
- A unit test asserting every event listener is registered global, so a future
  edit cannot quietly drop it.

## [0.1.0] - 2026-12-13

### Added
- Initial release. Runs the published `context-mode` npm package **unmodified**
  inside DeepSeek Harness: starts its MCP server for the `ctx_*` tools and maps
  DSH `pwsh` / `bash` / `read` / `grep` / `web_fetch` calls onto context-mode's own
  Claude Code hook, so large tool results are stored and replaced by a one-line
  pointer, and reads above the one-read limit are refused.
- Keeps its own index under `~/.dsh/context-mode`, separate from other
  context-mode installs.
- `projectRoot` / `storageDir` configuration; the bundle refuses to activate
  without an absolute `projectRoot`.
- Unit + integration tests (integration runs the real context-mode hook) and a
  16-check end-to-end test that installs the packed plugin with the real `dsh`
  CLI; CI on Linux and Windows.
- Declared support for DeepSeek Harness 0.2.2 and 0.3.0.

[0.3.5]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.5
[0.3.4]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.4
[0.3.3]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.3
[0.3.2]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.2
[0.3.1]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.1
[0.3.0]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.0
[0.2.0]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.2.0
[0.1.1]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.1.1
[0.1.0]: https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.1.0

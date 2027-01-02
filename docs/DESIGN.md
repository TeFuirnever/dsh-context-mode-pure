# Design notes

Why this plugin is built the way it is. Each point below was settled by running an
experiment against context-mode and DeepSeek Harness, not by assumption.

## It ships its own context-mode

The plugin lists `context-mode` as a dependency and runs it on the Node that
DeepSeek Harness embeds (`process.execPath`, Node 24.21 in DSH 0.2.2). A user
therefore needs neither a global install of context-mode nor a `node` on PATH.

Upstream exports only its OpenCode plugin, so `hook.mjs` and `cli.mjs` cannot be
reached with `require.resolve`. They do ship in the package, so the plugin finds
the nearest `node_modules/context-mode` above its own file. This covers a flat
install, where the dependency lands beside the plugin, as well as a nested one.

## It keeps its own index

A user may already have context-mode installed for other tools. Both copies would
otherwise share `~/.context-mode`.

Context-mode's index format changes between releases: 2.2.11 uses schema 9 and
2.2.14 uses schema 10. Run against one shared directory, the newer release writes
an index the older one cannot open at all:

```
store failed: context.db schema is version 10, expected 9. Fix: run ctx_doctor.
```

In the other order both releases write, but neither finds what the other stored.

The plugin therefore points both the hook and the MCP server at its own directory
under DSH's home (`dshHomePath('context-mode')`), which `CONTEXT_MODE_DATA_DIR`
selects for each of them. The two copies then never read each other's index.

## The working folder is a required setting

Context-mode keeps one index per project, and `ctx_search` reads only the index
for the project the MCP server was started in. An entry stored from one project
is not found by a server started in another.

What counts as one project is fixed by a rule in the upstream source
(`src/core/project/resolve.ts`, lines 171–178, at commit `32e8e36b`): starting
from the directory it was given, context-mode walks up looking for a `.git`
folder. If it finds one, the whole repository is the project. If it finds none,
the directory itself is the project.

| The given folder is | The project is | So `projectRoot` |
|---|---|---|
| inside a git repository | the whole repository | can be the repository root or any folder in it |
| not in a git repository | that folder alone | has to be that exact folder |

The first row was checked against a real repository: an entry stored from the
repository root was found by a server started in a subfolder of the same
repository.

The hook and the MCP server must resolve to the same project, and that project
has to be the user's. DeepSeek Harness learns a session's directory only when
that session starts, which is after plugins load, so no default can be right for
everyone. Guessing is worse than asking: a guess based on the process's own
working directory puts every project into one index.

`projectRoot` is therefore required and must be absolute. Without it the bundle
does not activate, and DSH reports which setting is missing.

## What the upstream source confirms

The plugin was built by running the published context-mode and watching what it
does. Reading the source confirmed the assumptions that behaviour rested on. The
dependency is 2.2.26 (the audit was written against 2.2.17); the adapter below has
no commits from 2.2.17 through 2.2.26, so the statements held throughout. Its
store schema is 12 (11 in 2.2.22); the move adds span columns to `sources` and is
one-way.

`src/adapters/claude-code.ts` is the adapter the plugin's payloads imitate.

| Assumption the plugin relies on | Where the source states it |
|---|---|
| The result shape of each tool: Read `{type:"text", file:{content, numLines, startLine}}`, Grep `{mode:"content", content}`, WebFetch `{result}`, Bash `{stdout, stderr}` | `textSlot` |
| `is_error` on the response marks a failed call, and the replacement still runs | `readResult` reads it; `postReplace` is not gated on it |
| A ranged read must report its real `startLine`, which numbers the kept lines | `readFile` |
| An "allow" reply is empty output with exit code 0, which is not a failure | the encode path's empty-output case |
| A denial is `permissionDecision: "deny"` with a string reason | `encode` |
| A replacement is `updatedToolOutput`; a hint is `additionalContext` | `encode` |
| `tool_name` and `tool_response` are the fields a `PostToolUse` payload cannot run without | `requireFields` |

The identifiers are the way to find these again: the published package ships only
the bundled `hook.mjs`, so line numbers from the source tree do not carry over
between releases.

Two things the source showed were checked rather than assumed:

- **A repeated command keeps both runs.** Without a call id, context-mode labels
  an entry by a hash of the tool name and the command (`claude-code.ts`,
  lines 281–285). One command run twice still produced two entries, each holding
  only its own output, so the plugin needs no change here.
- **`persistedOutputPath` does not apply.** The adapter reads it
  (`claude-code.ts`, lines 164–170) for a host that hands the hook only the head
  of an oversized output. DeepSeek Harness does not pass one, so the plugin
  neither sends nor follows such a path.

The store's location is set in `src/core/contracts/constants.ts`:
`~/.context-mode` by default (line 240), replaced in full by
`CONTEXT_MODE_DATA_DIR` when it is set (line 241). Each project then gets its own
folder under `projects/` (`src/core/project/resolve.ts`, lines 193–196).

Line numbers refer to commit `32e8e36b` and move as upstream changes. To find
the same places in another revision, search the repository for the quoted
identifiers: `textSlot`, `readFile`, `encodeClaudeShape`, `REQUIRED_FIELDS`,
`DATA_DIR_ENV`, `projectKey`.

## A row's settings are replaced, not merged

A profile's `cordis.patch.yml` overrides a bundle row's `config` as a whole. An
entry that sets only `projectRoot` removes `storageDir` with it, and the plugin
then refuses to start. The documentation shows both lines together for that
reason.

## How the plugin talks to the MCP server row

One bundle starts two rows: the plugin itself, and DSH's MCP client, which runs
the context-mode server. The MCP client needs the path to that server, which only
the plugin's code can resolve.

A `!!js` expression in a bundle's patch can read `process`, `ctx` and
`dshHomePath`, but not `require`. The plugin therefore publishes what it resolved
with `ctx.provide`, and the MCP client row declares that name in `inject` and
reads it through its config expressions. The loader orders the rows from `inject`,
so the plugin always runs first.

## What is tested where

| Layer | Question it answers | Command | Needs |
|---|---|---|---|
| Unit | Is each piece of the plugin's own logic right? | `npm run test:unit` | Node |
| Integration | Does the plugin work with the real context-mode? | `npm run test:integration` | Node, the `context-mode` dependency |
| End to end | Does DeepSeek Harness accept the packed plugin? | `npm run test:e2e` | An installed DeepSeek Harness |

`npm test` runs the first two, and so does `npm pack` before it packs, through
`prepack`. A version whose tests fail therefore cannot be packed.

The integration tests run the real `hook.mjs` the package depends on, against a
private directory, so they never touch an index in use.

The end-to-end check packs the plugin and installs it with the real `dsh` command
line into a throwaway profile under a temporary `DSH_HOME`. It leaves the profile
in use alone. It finds DeepSeek Harness through `DSH_NODE_EXECUTABLE`, which a
DeepSeek Harness session sets; run from elsewhere, the variable has to point at
the DeepSeek Harness executable.

It stops short of activating the plugin, because activation needs a running app
and every DeepSeek Harness app needs a model. Activation is checked by hand after
a release:

1. Install the packed plugin into the profile in use.
2. Set `projectRoot` in the profile's `cordis.patch.yml`.
3. Run a command that prints more than a few kilobytes. The result should become a
   `Cut, N B` pointer.
4. Call `ctx_search` with the query from that pointer. The full output should come
   back.

The CI workflow (`.github/workflows/ci.yml`) is set up to run the unit and
integration tests on Linux and on Windows. It does not include the end-to-end
check, because the hosted runners have no DeepSeek Harness.

## Known limits

These come from context-mode itself. The plugin runs context-mode unmodified, so
it inherits them.

**Two-character Chinese words do not match in `ctx_search`.** The index matches
runs of at least three characters, so a query has to be a phrase that appears in
the stored text word for word. Measured on one stored Chinese document:

| Query | `ctx_search` |
|---|---|
| 数据库迁移， 管理员权限， 回滚方案， 部署手册 (four characters) | found |
| 端口被占用 (five characters) | found |
| 迁移， 端口 (two characters) | not found |
| 迁移数据库 (the words in an order the text does not use) | not found |

The pointer offers a second route that does not have this limit. It names the
stored entry by its source id and a search command:

```
node …/search.mjs <source-id> <terms> <project-dir>
```

That command looks through the one entry's text instead of the index, and found
迁移 and 端口 in the same document. A search for a short Chinese word is
therefore better made through it.

**Only large results are stored.** Results under context-mode's threshold are not
indexed, so there is nothing to search for them. A search that finds nothing
because nothing was stored says nothing about search.

**The store is upstream's, retention included.** Upstream ages out sessions nobody
has touched for 30 days and caps a project at 500 MB, deleting the coldest sessions
first even while a server is running. This plugin's index is an ordinary
context-mode store, so the same rules apply to it.

## Relation to `dsh-context-mode` on npm

A package of that name already exists on npm (`0.5.3`, September 2026, by another
author). It reaches a similar goal by a different route, and the two are not
drop-in replacements for each other.

| | That package | This plugin |
|---|---|---|
| Where context-mode comes from | Its source is copied in and built; no npm dependency | The published npm package, as a dependency |
| Result handling | Written for it | context-mode's own hook, called as it is |
| Chinese search | Re-segmented, so short words match | Unchanged: two-character words miss in `ctx_search` |
| Following upstream | Source has to be merged by hand | Bump the dependency version |
| Working folder | Defaults to the process's working directory | Set by the user; required |

The last row is a real difference on the desktop app. DeepSeek Harness's desktop
process starts from its own install folder, so a default taken from the process's
working directory is not the folder the user is working in, and work from every
project would land in one index.

## DSH 0.3.0 dispatches tool events through an agent scope

On DeepSeek Harness 0.2.2 the plugin's `tools/pre-execute`, `tools/post-execute`
and `agent/created` listeners received every call. On 0.3.0 they silently received
nothing: the bundle activated, the MCP server answered, but the read gate never
denied and large results were never replaced.

The cause is in DSH, not context-mode. 0.3.0 emits these events through a carrier
scoped to the calling agent:

- `packages/core/tools/src/pipeline.ts` line 313–315 (`tools/pre-execute`) and
  623–624 (`tools/post-execute`): `ctx.waterfall(scopeTarget(this.tools, exec.agent), …)`.
- `agent/created` is dispatched the same way (`serial(entry.carrier, 'agent/created', …)`).

cordis keeps a listener for such a dispatch only if it is global or its own ctx
passes the carrier's filter (`vendor/cordis/src/events.ts` line 192:
`hook.global || !filter || filter.call(thisArg, hook.ctx)`). A listener registered
on this row's own ctx is neither, so it is filtered out.

The fix is to register every listener with `{ global: true }`. That reaches
every agent's calls on 0.3.0 and is harmless on 0.2.2, where the dispatch carries
no filter. A unit test asserts each listener is global, so a future edit cannot
quietly drop it. The integration tests call the gate and replacement directly and
so did not catch this; only running the plugin inside DSH 0.3.0 reveals it, which
is why the release check after a DSH upgrade must include a live large-output run.

## The result listener is not prepended

`tools/post-execute` is registered with `{ global: true }` and without `prepend`.
DSH's `spill-policy` prepends the same event and rewrites a result over its inline
budget (`maxInlineTokens`, 12500 in the shipped base, about 50,000 characters at
four characters a token) into a head window, a tail window and an omission notice.
A prepended listener in the plugin settled after that rewrite, and its rule for
finding the tool's own text — an exact match against the settled content — then
matched nothing, so the window reached the model instead of a pointer. Measured on
DSH 0.3.0-rc.4: 49,893 bytes were still replaced, 59,893 bytes were not.

Registered without `prepend`, the plugin sees the tool's own result before the
retention policy does and replaces it there. A listener a user adds on the same
event now sees the pointer rather than the original text. The ones DSH ships do not
depend on the original text of a shell result: the retention policy only bounds it,
the repeat-tool reminder counts calls, and the grep and glob formatting reads the
structured value. A unit test asserts the option, and the mutation check removes it
in turn.

The position depends on load order, which the profile fixes: base rows apply before
profile bundles, so the retention policy's prepended listener is outside this one. A
listener added later without `prepend` would sit inside it; if such a listener
rewrote the text, the plugin would find none of its own and pass the result through.

## What the plugin refuses to carry

Four things a hook run could pick up are kept out of it, each because carrying them
would break an invariant the plugin states elsewhere.

**The hook's own failure is not a denial.** When a stage of upstream's hook fails,
upstream answers with a valid deny for every call that could flood the context
(`the hook failed (stage). Fix: run ctx_doctor.`). The gate passes such a denial
through with a warning, as it does for a hook that exits non-zero or times out: a
store this plugin cannot write must not lock the user's shell and file reads. A
denial that is not a hook failure — a user's deny rule, an unreadable policy — still
stands.

**Claude Code's variables are not the hook's.** The hook is started with this
process's environment minus `CLAUDE_PROJECT_DIR`, `CLAUDE_PID` and
`CLAUDE_CODE_SESSION_ID`. Upstream's claude-code row reads its project from
`CLAUDE_PROJECT_DIR` before the payload's `cwd`, so an inherited value would point
the hook at a store the MCP server, started in `projectRoot`, never reads.

**Only the user's own text is the prompt.** A step's batch also holds what was
injected into it: host reminders, tool contexts, this plugin's own notes. The prompt
hook sends the text of messages whose source is the user, without whole
`<system-reminder>` blocks; upstream journals what it receives as the prompt and
ranks recall on it.

**A call a PTC program made is the program's.** Such a call carries a `parent` and
runs through the same events; the gate and the replacement leave it alone, because
its result goes to the program and only the dispatch log is shaped for a reader.

## Cross-platform coverage

The plugin runtime is platform-neutral by construction: plain ESM JavaScript,
`node:path` for every path, no OS branch, no hardcoded separator or drive letter;
it spawns DeepSeek Harness's embedded Node (`process.execPath`) and maps both
`pwsh` (Windows) and `bash` (Linux/macOS) tool names. The `context-mode` dependency
has zero dependencies, no install scripts and no `os`/`cpu` restriction (pure JS
plus Node's built-in sqlite), so it does not pin a platform either.

Verified coverage:

| Platform | Unit + integration | End-to-end / live |
|---|---|---|
| Windows | CI | CI + a live session |
| Linux | CI | not run (hosted CI has no DSH) |
| macOS | CI | not run (hosted CI has no DSH) |

The CI matrix runs ubuntu, windows and macos. The end-to-end harness is not in CI
because it needs an installed DeepSeek Harness; it is mac-aware (below) but has
only been executed on Windows. Linux/macOS end-to-end and live checks still need
DSH installed on those machines.

Two packaging subtleties the harness handles:

- **asar is opaque to plain Node.** `existsSync` on a path *inside* `app.asar` is
  false under plain Node; only the Electron executable can read inside it. The
  harness therefore stats the `app.asar` archive file itself and hands the inner
  `bin.js` path to the Electron executable, which resolves it.
- **macOS bundle layout.** Windows/Linux keep `resources/app.asar` beside the
  executable; macOS keeps `Resources/app.asar` under `Contents/`, several levels
  up when `DSH_NODE_EXECUTABLE` points at a helper binary. The harness walks up
  until it finds either shape, and falls back to a PATH `npm` when no bundled
  `npm-cli.js` sits beside the running Node.

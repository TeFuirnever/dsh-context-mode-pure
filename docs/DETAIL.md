# context-mode

Keeps large tool output out of the conversation and makes it searchable. This is
context-mode for DeepSeek Harness: it starts the upstream context-mode MCP server,
so the model gets the `ctx_*` tools, and it connects that server to context-mode's
own result handling.

## What it does

- **Stores large results and leaves a pointer.** When a tool result is larger than
  context-mode's threshold, the full text is stored and the model sees a one-line
  pointer such as `Cut, 8292 B. Call mcp__context-mode__ctx_search(...)`. The model
  reads the rest only when it needs it, with that same call.
- **Stops oversized reads before they reach the conversation.** Reading a file
  above context-mode's one-read limit is refused with a reason that says how to
  read it in parts. A read that asks for a range is not refused.
- **Recalls earlier work.** At the start of a session the model is told it can call
  `ctx_resume` for a summary of what happened before.

What counts as large, the wording of the pointer and the refusal, and where
content is stored are all decided by context-mode itself. This plugin only
connects context-mode to DeepSeek Harness.

`pwsh`, `bash`, `read`, `grep` and `web_fetch` results are handled. Every other
tool, including other MCP servers, is left as it is.

## Requirements

The plugin is tested on DeepSeek Harness 0.2.2, 0.3.0, 0.3.0-rc.2 and 0.3.0-rc.4. Its manifest accepts
0.2.2 up to 0.2.3, and 0.3.0 up to 0.4.0. Node 24.15 or newer is required by
context-mode.
Neither a global install of context-mode nor a `node` on your PATH is needed: the
package is installed together with this plugin and runs on the Node that DeepSeek
Harness itself embeds.

## Install

In DeepSeek Harness, open **Plugins**, choose **Add plugin** and enter
`dsh-context-mode-pure`. Then set the folder you work in, as described next.

## Set the working folder

The plugin does not activate until you tell it which folder to index.

Open your profile's `cordis.patch.yml` and add this entry. It must contain both
lines under `config`, exactly as shown, with your folder in place of the example:

```yaml
- id: context-mode
  name: dsh-context-mode-pure
  config:
    projectRoot: 'D:\Projects\my-app'
    storageDir: !!js "dshHomePath('context-mode')"
```

DeepSeek Harness replaces a row's settings as a whole rather than merging them, so
an entry with only `projectRoot` removes the store's location and the plugin
refuses to start.

The `projectRoot` path must be absolute. Use one folder per project: context-mode
keeps a separate index for each folder, and `ctx_search` finds only what was
stored under the folder it was started in. Content stored under another folder is
not lost, but it is not visible until you switch `projectRoot` to that folder.

## If you already have context-mode

Nothing changes for it. The plugin brings its own copy of context-mode and keeps
its index under DeepSeek Harness's home directory, apart from the index a
context-mode installed for other tools uses. The two do not read each other's
index. This is deliberate: context-mode's index format changes between releases,
and an older release cannot open what a newer one wrote. Keeping them apart means
neither one can break the other.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `projectRoot` | required | The folder context-mode indexes this workspace under. |
| `storageDir` | `dshHomePath('context-mode')` | Where the index is kept. Leave it as shipped. |
| `sessionStart` | `true` | Tell the model about `ctx_resume` when a session starts. |
| `preToolUse` | `true` | Refuse reads above context-mode's one-read limit. |
| `userPromptSubmit` | `true` | Send the text the user sent this turn to context-mode, which records the prompt in its journal for `ctx_resume`. |
| `compaction` | `true` | Tell context-mode when DSH finishes compacting, so it can offer the state it kept. Needs `sessionStart`. |

To change a setting, edit the same entry in `cordis.patch.yml`. Settings placed
there are kept when the plugin is updated. Because the entry replaces the row's
settings as a whole, keep every setting you still want, including `storageDir`.

## If something goes wrong

The plugin never blocks your work because context-mode failed. If its hook cannot
run, times out or returns something unreadable, the tool result is passed through
unchanged and a warning that starts with `context-mode:` names the cause.

The same holds when the hook reports its own failure as a refusal (`the hook failed
(…)`): the call passes through and the warning names the cause. A refusal that comes
from a deny rule you wrote still stands.

`ctx_resume` may come back empty even after a long session. The hook writes its
journal rows under your DSH session id, while `ctx_resume` reads the MCP server's
own session, and DeepSeek Harness does not yet pass its session id to MCP servers.
The prompts and tool calls are recorded — `ctx_stats` counts them — but a resume
cannot see them. `ctx_search` is unaffected: it searches the index, not the journal.

## License

MIT. This plugin depends on [context-mode](https://github.com/mksglu/context-mode),
which is licensed under the Elastic License 2.0.

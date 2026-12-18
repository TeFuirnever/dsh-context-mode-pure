# context-mode for DeepSeek Harness

**English** | [简体中文](README.zh-CN.md)

<p align="center"><img src="docs/assets/whale-girl-maid-portrait.png" alt="dsh-context-mode-pure whale-girl maid mascot" width="420"></p>

Keeps large tool output out of your agent's conversation and makes it searchable.

When a tool prints more than a few kilobytes, a coding agent normally keeps all
of it in its context, and pays for it again on every later turn. This plugin
brings [context-mode](https://github.com/mksglu/context-mode) to
[DeepSeek Harness](https://www.deepseek.com/harness/): the output is stored on
your machine and the model sees a one-line pointer instead. When it needs a
detail, it searches for that one detail and gets only that back.

```
$ some-command
…
Cut, 8292 B. Call mcp__context-mode__ctx_search({queries:["some-command"], source:"s1"}) ([""] in order)
```

## What it does

- **Stores large results and leaves a pointer.** The model reads the rest only
  when a later step needs it.
- **Stops oversized reads before they reach the conversation.** Reading a file
  above context-mode's one-read limit is refused with a reason that says how to
  read it in parts. A read that asks for a range is not refused.
- **Records the session's prompts and tool calls** in context-mode's journal,
  and tells the model about `ctx_resume` at the start of a session. See the
  limit on resuming below.

`pwsh`, `bash`, `read`, `grep` and `web_fetch` results are handled. Every other
tool is left as it is.

What counts as large, the wording of the pointer, and where content is stored are
all decided by context-mode. This plugin runs the published context-mode package
unmodified and only connects it to DeepSeek Harness, so it follows upstream
releases rather than keeping a copy of their code.

## Quick start

Install the plugin in DeepSeek Harness, then tell it which folder you work in.

1. In DeepSeek Harness, open **Plugins**, choose **Add plugin** and enter
   `dsh-context-mode-pure`. From a terminal, the same install is
   `dsh plugin --profile web add dsh-context-mode-pure`.
2. Open your profile's `cordis.patch.yml` and add this entry, with your folder in
   place of the example. Both lines under `config` are needed:

   ```yaml
   - id: context-mode
     name: dsh-context-mode-pure
     config:
       projectRoot: 'D:\Projects\my-app'
       storageDir: !!js "dshHomePath('context-mode')"
   ```

3. Run a command that prints more than a few kilobytes. Its result should become
   a `Cut, N B` pointer.

The plugin is tested on DeepSeek Harness 0.2.2, 0.3.0, 0.3.0-rc.2 and 0.3.0-rc.4. You do not need to
install context-mode first, and you do not need `node` on your PATH: the package
is installed with the plugin and runs on the Node that DeepSeek Harness already
includes.

The [plugin page](docs/DETAIL.md) has the full setup, the settings and what to do
if something goes wrong.

## How it works

The plugin adds two rows to a DeepSeek Harness profile. One starts context-mode's
MCP server, which gives the model the `ctx_*` tools. The other maps each tool call
onto context-mode's own hook, the same one context-mode uses on Claude Code, and
writes its answer back. Neither row contains a path: both take theirs from the
plugin's code.

Two decisions are worth knowing about, because both differ from what you might
expect.

**The plugin keeps its own index.** If you already have context-mode installed for
other tools, that copy is not touched. The two keep separate indexes, because
context-mode's index format changes between releases and an older release cannot
open what a newer one wrote.

**You set the working folder yourself.** Context-mode keeps one index per project
and searches only the one it was started in, so the hook and the server must agree
on which project that is. Inside a git repository, any folder of the repository
works. DeepSeek Harness only learns a session's folder once that session starts,
which is too late for the plugin to pick it for you.

[Design notes](docs/DESIGN.md) explain each decision and the experiment behind it.

## Limits

- **Two-character Chinese words do not match in `ctx_search`.** It matches runs of
  at least three characters, so search for a phrase as it appears in the text,
  such as `数据库迁移` rather than `迁移`. The pointer also names a search command
  that does not have this limit.
- **Only large results are stored.** Shorter output is not indexed, so there is
  nothing to search for it.
- **Results are replaced after they exist.** Unlike on Claude Code, a call is not
  redirected before it runs. The command still runs and its full output is still
  produced; the plugin replaces what reaches the conversation afterwards.
- **`ctx_resume` can come back empty.** The plugin's hook records prompts and
  tool calls under your DSH session id, while `ctx_resume` reads the MCP
  server's own session, and DeepSeek Harness does not yet pass its session id to
  MCP servers. The rows are recorded — `ctx_stats` counts them — but a resume
  cannot see them. `ctx_search` is unaffected: it searches the index, not the
  journal.

## Development

```sh
npm install
npm test            # unit and integration tests
npm run test:mutation  # each guarded behaviour, removed in turn, must turn the suite red
npm run test:e2e    # pack the plugin and install it with the real dsh command line
```

The integration tests run the real context-mode the package depends on. The
end-to-end check needs an installed DeepSeek Harness and leaves your own profile
alone. [Design notes](docs/DESIGN.md#what-is-tested-where) describe what each
layer covers.

## A note on the name

The name ends in `pure` because this plugin runs context-mode exactly as its
authors published it. It adds nothing to context-mode and changes nothing in it:
what the plugin does is start context-mode inside DeepSeek Harness and connect it
to the conversation.

A plugin called `dsh-context-mode` is already on npm, by another author. It
reaches a similar goal by a different route: it copies context-mode's source in
and adapts it, and re-segments Chinese text so that short words match. This
plugin instead runs the published context-mode package unmodified, as a
dependency, so it follows upstream releases instead of keeping a copy of their
code. [Design notes](docs/DESIGN.md#relation-to-dsh-context-mode-on-npm) compare
the two.

## License

MIT. This plugin depends on [context-mode](https://github.com/mksglu/context-mode),
which is licensed under the Elastic License 2.0.

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.

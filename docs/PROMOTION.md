> **Unofficial community plugin.** Independently maintained, not reviewed or endorsed by DeepSeek. Verify the source and assess risks before installing.

# dsh-context-mode-pure

Keeps large tool output out of your agent's conversation and makes it searchable. It runs the published [`context-mode`](https://github.com/mksglu/context-mode) package **unmodified** and connects it to DeepSeek Harness — so it follows upstream releases instead of keeping a fork of their code.

When a tool prints more than ~16 KB, the full output is stored on your machine and the model sees a one-line pointer instead of the whole dump. When it needs a detail later, it searches for just that detail.

```
$ some-command
…
Cut, 43092 B. Call mcp__context-mode__ctx_search({queries:["some-command"], source:"s1"}) …
```

## What it does

- **Stores large results, leaves a pointer.** `pwsh`, `bash`, `read`, `grep` and `web_fetch` results are handled; every other tool is left as it is.
- **Refuses oversized reads before they reach the conversation.** Reading a file above context-mode's one-read limit is denied with a reason telling the model to read it in parts. A ranged read is not refused.
- **Recalls earlier work.** At session start the model is told it can call `ctx_resume` for a summary of what happened before.

The thresholds, the pointer wording and the store are all context-mode's own. The plugin only starts context-mode inside DSH and maps DSH tool calls onto context-mode's own Claude Code hook.

## Install

```sh
dsh plugin add dsh-context-mode-pure
```

Then set the folder you work in, in your profile's `cordis.patch.yml` (both lines are needed):

```yaml
- id: context-mode
  name: dsh-context-mode-pure
  config:
    projectRoot: 'D:\Projects\my-app'   # your folder; inside a git repo any folder of it works
    storageDir: !!js "dshHomePath('context-mode')"
```

No global context-mode install and no `node` on PATH needed — the package ships with the plugin and runs on the Node DSH already embeds. The plugin keeps its **own** index under `~/.dsh/context-mode`, separate from any context-mode you installed for other tools.

## Compatibility & tests

- Tested on **DSH 0.2.2, 0.3.0, 0.3.0-rc.2 and 0.3.0-rc.4**. On 0.3.0 the tool events are dispatched through an agent scope; the plugin registers global listeners so the gate and replacement still fire. Verified live: a 232 KB unranged read is denied, and a 43 KB command result becomes a pointer that `ctx_search` reads back.
- Depends on **context-mode 2.2.26**; Dependabot follows upstream releases, and a daily CI job tests the suite against whatever upstream published since.
- **58 unit + integration tests** (integration runs the real context-mode hook, including a hook-to-server round trip) and a **16-check end-to-end** test that packs the plugin and installs it with the real `dsh` CLI. CI runs on Linux, Windows and macOS.

## Honest limits

- Two-character Chinese words (e.g. `迁移`, `端口`) do not match in `ctx_search`; search a phrase as it appears in the text (`数据库迁移`), or use the search command the pointer names, which has no such limit.
- Only results above context-mode's threshold are stored.
- Replacement happens after a result exists — the command still runs; the plugin replaces what reaches the conversation, so it does not speed up the command itself.
- `ctx_resume` can come back empty on DSH: the hook journals under your DSH session id while the server reads its own, because DSH does not yet pass its session id to MCP servers. The rows are recorded (`ctx_stats` counts them); `ctx_search` is unaffected.

## Links

- GitHub: https://github.com/TeFuirnever/dsh-context-mode-pure
- npm: https://www.npmjs.com/package/dsh-context-mode-pure
- Design notes (every decision + the experiment behind it): https://github.com/TeFuirnever/dsh-context-mode-pure/blob/main/docs/DESIGN.md

License: MIT (plugin). context-mode itself is Elastic License 2.0.

---

## 中文简介

**非官方社区插件**，独立维护，未经 DeepSeek 审核或推荐，安装前请自行确认来源并评估风险。

`dsh-context-mode-pure` 把过长的工具输出移出对话、并可随时搜回。它**不做修改地运行发布版 context-mode**，只负责把它接入 DeepSeek Harness，因此跟随上游版本，而不是维护一份代码副本。

- 工具输出超过约 16 KB 时，完整内容存到本机，模型只看到一行指引；需要细节时用 `ctx_search` 只取回那一部分。处理 `pwsh`/`bash`/`read`/`grep`/`web_fetch`，其余工具不动。
- 超过单次读取上限的读取会在进入对话前被拒绝，并提示分段读取。
- 把会话中的提示与工具调用记进 context-mode 的会话日志，并在会话开始时告知模型 `ctx_resume` 的存在（恢复方面的限制见下）。

安装：`dsh plugin add dsh-context-mode-pure`，然后在 profile 的 `cordis.patch.yml` 里设置 `projectRoot`（你的工作目录）和 `storageDir`（见上方示例）。无需全局安装 context-mode，也无需 PATH 上有 node；索引独立保存在 `~/.dsh/context-mode`，不影响你为其他工具装的 context-mode。

已在 **DSH 0.2.2、0.3.0、0.3.0-rc.2 与 0.3.0-rc.4** 上测试，依赖 **context-mode 2.2.26**；58 个单元+集成测试（含 hook 到 server 的往返）、16 项端到端检查，CI 覆盖 Linux、Windows 与 macOS。已知限制：`ctx_search` 匹配不到两字中文词（按原文词组搜，或用指引给出的搜索命令）；`ctx_resume` 在 DSH 下可能返回空——记录确实存在（`ctx_stats` 能数到），只是 DSH 尚未把 session id 传给 MCP server，恢复时读不到。

仓库与文档见上方链接。许可证：插件 MIT，context-mode 为 Elastic License 2.0。

---

## Promotion channels (record)

- **DeepSeek Harness official** — Show Your Plugins discussion:
  https://github.com/deepseek-ai/deepseek-harness/discussions/15459 (this post, with the
  mascot + the two explainer diagrams).
- **DeepSeek Harness official** — Ideas discussion
  [#15619](https://github.com/deepseek-ai/deepseek-harness/discussions/15619): the
  mcp-client sends no `_meta.sessionId`, so a session-scoped MCP server falls back to a
  process-level session and `ctx_resume` cannot read the rows a plugin hook recorded.
  The repository has **issues disabled** (HTTP 410), so this went to Discussions.
  Measured on 0.3.0-rc.2: 4 prompt rows and ~1,500 tool rows under DSH session ids,
  `ctx_resume` empty.
  **Follow-up comment 2026-12-18**: still reproduces on 0.3.0-rc.4 (plugin 0.3.2,
  context-mode 2.2.21) — see the 2026-12-19 audit.
- **context-mode official** — feature request issue (the repo does **not** accept pull
  requests; its feature template says "File the idea; the owner implements it"):
  https://github.com/mksglu/context-mode/issues/1498 (with images). Asks to document /
  support the DSH integration. **Body updated 2026-12-18** to context-mode 2.2.21 and
  49 tests; still no maintainer reply.
- **awesome-dsh-plugin** — curated list. Entry + icon prepared on the fork branch
  `add-dsh-context-mode-pure`, synced with upstream main on 2026-12-14 (the only diff is
  our entry file). The age bar is a **strict 24h** from repo creation, enforced by CI
  (`scripts/check-submission.mjs`, `MIN_AGE_DAYS = 1`, measured at gate run time — not
  calendar days): repo created 2026-12-13T02:12:09Z, eligible 2026-12-14 10:12:09 +08:00.
  PR title `Add TeFuirnever/dsh-context-mode-pure`; body per the upstream template drafted
  locally at `.promotion/awesome-pr-body.md` (untracked). **PR opened 2026-12-14 10:51
  +08:00, after the bar: [#22885](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22885)**
  — one file, cross-repository from the fork branch; CI gate passed 2026-12-14 11:38
  +08:00 (merge state CLEAN). **Merged 2026-12-14T16:26:33Z (2026-12-15 00:26 +08:00); the
  listing is live.** Pre-checks passed: `session` category valid, entry shape matches current
  entries, icon + `screenshots.json` present. The PR body was last refreshed for 0.2.0 on
  2026-12-14 20:57 (40 tests, verified on 0.3.0-rc.2); the entry file carries no version or
  test count, so the listing stays current through 0.3.2 (49 tests, context-mode 2.2.21,
  verified on 0.3.0-rc.4) with no file change.
- Visuals: `docs/assets/whale-girl-maid-portrait.png` (canonical mascot, Krea2 IP-reference
  render from `deepseek.png`), `how-it-works.png`, `context-saved.png`, `icon-512.png`.
  context-mode's own official figures are Elastic License 2.0; we link to upstream rather
  than rehosting them.
- **Context-pain replies (traffic):** targeted, helpful replies on DSH discussions where
  large tool output / frequent compaction is the reported pain, offering the plugin as a
  community mitigation (labelled unofficial):
  - [#13506 Context size issue](https://github.com/deepseek-ai/deepseek-harness/discussions/13506#discussioncomment-20363038)
  - [#12798 压缩过于频繁](https://github.com/deepseek-ai/deepseek-harness/discussions/12798#discussioncomment-20363040)
  - [#15973 1217 后 token 消耗翻倍](https://github.com/deepseek-ai/deepseek-harness/discussions/15973#discussioncomment-20547391) (2026-12-19)
  - [#15651 side requests exceed the context window](https://github.com/deepseek-ai/deepseek-harness/discussions/15651#discussioncomment-20547393) (2026-12-19)
  - [#14987 本地协同引擎附件，省输入侧 token](https://github.com/deepseek-ai/deepseek-harness/discussions/14987#discussioncomment-20547394) (2026-12-19)
  - [#16123 1214 之后用不起了](https://github.com/deepseek-ai/deepseek-harness/discussions/16123#discussioncomment-20559647) (2026-12-20)
  Core-bug / compaction-feature threads (#13902, #14894) were deliberately left alone —
  the plugin is not a fix for those, and pitching there would be off-topic.
- **Official-repo coverage:**
  - *DeepSeek* (`deepseek-ai/deepseek-harness`): no open issues/PRs; pain lives in
    Discussions → the two replies above. Threads whose root cause is tool-*schema*
    overhead or a core compaction bug (#12071, #12760, #13902, #14894) are not mitigated
    by this plugin and were left alone.
  - *context-mode* (`mksglu/context-mode`): [#1490 DSH host support](https://github.com/mksglu/context-mode/issues/1490#issuecomment-7671720902)
    — an update comment with the published npm/release links and the DSH-0.3.0
    agent-scoped-dispatch / global-listener finding (a concrete "what a dsh adapter
    needs" data point); plus our feature issue #1498. The repo accepts ideas, not PRs.
  - *awesome-dsh-plugin*: the appropriate channel is **our own entry PR** —
    [#22885](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22885), opened
    once the repo passed the strict-24h age bar. Commenting on other people's
    submission PRs/issues to promote ours would be spam, so none were touched.
- **Directory / market submissions:**
  - *DSH Hub Workshop* (`omdsh-dev/dsh-hub-workshop`): submission issue
    [#192](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192) with an
    `omdsh-workshop-submission/v2` manifest pinned to commit `21612a7c`; added the required
    `package.json#dshWorkshop` (`omdsh-workshop-package/v1`, profile-bundle / harness-profile,
    transactional, hot-reload) in that commit. Automation opens a pending-review PR.
    **0.2.0 noted on the issue 2026-12-14 20:57** (it supersedes the 0.1.1 the manifest was
    filed against; row shape, `dshWorkshop` facts and install path unchanged).
  - *dsh-plugin.org* (`dshplugin/dsh-plugin-hub`): submission issue
    [#1115](https://github.com/dshplugin/dsh-plugin-hub/issues/1115); added the required
    listing-authorization statement to both READMEs first. **Accepted and closed by
    maintainer yacuo on 2026-12-14**: listing requirements met, npm 0.1.1 noted; the
    site listing is pending their daily sync. Their suggestion (an explicit CLI install
    command in the README) was implemented in commit `65aed7c`. **0.2.0 noted on the issue
    2026-12-14 20:57**; nothing about the listing itself changes.
  - *Auto-discovery directories*: dshmarketplace.dev crawls the `dsh-plugin` topic (its
    last sync 2026-12-10 predates this repo, so the next sync should pick it up);
    dshplugin.market re-checks topic repos in batches (not indexed yet);
    **deepseekplugin.org: submitted 2026-12-14 through its public instant-listing
    endpoint (`POST /api/submissions`) and published immediately** —
    [detail page](https://deepseekplugin.org/plugins/submitted?slug=tefuirnever-2f-dsh-2d-context-2d-mode-2d-pure).

## Channel audit (2026-12-14)

Live status of every placed channel:

| Channel | State | Engagement |
| --- | --- | --- |
| DSH showcase [#15459](https://github.com/deepseek-ai/deepseek-harness/discussions/15459) | live | 0 comments, 0 reactions |
| DSH pain reply [#13506](https://github.com/deepseek-ai/deepseek-harness/discussions/13506#discussioncomment-20363038) | live | 0 replies |
| DSH pain reply [#12798](https://github.com/deepseek-ai/deepseek-harness/discussions/12798#discussioncomment-20363040) | live | 0 replies |
| context-mode [#1498](https://github.com/mksglu/context-mode/issues/1498) | open | bot intake only; clarification posted; awaiting maintainer |
| context-mode [#1490](https://github.com/mksglu/context-mode/issues/1490) | open | bot intake only; two follow-ups posted; awaiting maintainer |
| awesome-list [PR #22885](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22885) | OPEN, CI green, merge state CLEAN | awaiting maintainer review |
| DSH Hub Workshop [#192](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192) | open | no automation PR yet |
| dsh-plugin.org [#1115](https://github.com/dshplugin/dsh-plugin-hub/issues/1115) | closed, accepted | site listing pending daily sync |
| deepseekplugin.org | **published** (instant submit) | detail page live |
| dshmarketplace.dev | not listed yet | auto-crawl pending (last sync 12-10) |
| dshplugin.market | not indexed yet | batch crawl pending |

Traffic signals: npm download stats not available yet (package too new, downloads API
404); GitHub 1 star, 0 forks, 0 views/clones in the traffic window — no measurable
organic traffic yet, which is expected one day after the first posts.

Competitor note: `Domush/dsh-plugin-context-mode` (created 2026-11-09, last push
2026-11-12, 5 stars, no npm package) does the same job with a native reimplementation
and writes the shared `~/.context-mode` index. It is listed on dshmarketplace.dev but
**not** in the awesome-list, so PR #22885 does not collide with an existing entry. Our
differentiators stand: the published package runs unmodified, separate index, npm
prebuilt install, 30 tests + 16 e2e checks, three-platform CI.

New channel discovered: dshmarketplace.dev's "Community-verified" section lists plugins
whose authors posted them on LINUX DO (the thread is linked from the listing). Needs a
LINUX DO account — candidate for the next promotion pass, together with the other
account-gated channels (dshfind / dshx.dev forums, context-mode Discord,
WeChat/XHS/B站/掘金/V2EX).

## Channel audit (2026-12-16)

Changes since the 12-14 audit:

| Channel | State | Change |
| --- | --- | --- |
| awesome-list [PR #22885](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22885) | **merged** 2026-12-14 16:26 UTC | no comments, no review — merged as-is; entry file confirmed on `main` |
| DSH Ideas [#15619](https://github.com/deepseek-ai/deepseek-harness/discussions/15619) | open | 0 comments — the `_meta.sessionId` suggestion has no reply yet |
| DSH Hub Workshop [#192](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192) | open | still no automation PR; only our 0.2.0 note |
| dsh-plugin.org [#1115](https://github.com/dshplugin/dsh-plugin-hub/issues/1115) | closed, accepted | our 0.2.0 note added |
| context-mode [#1498](https://github.com/mksglu/context-mode/issues/1498) / [#1490](https://github.com/mksglu/context-mode/issues/1490) | open | bot intake + our comments only; no maintainer reply |
| dshmarketplace.dev | **still not listed** | searching `context-mode` returns three other plugins, none of them ours; its last sync still predates this repo |
| dshplugin.market | **still not indexed** | searching `TeFuirnever` returns nothing |
| deepseekplugin.org | published | detail page live |

Traffic (first real numbers): npm **731 downloads** for 12-08..12-14 and **218** on
12-14 alone; GitHub 4 stars, 18 views / 11 uniques, all referred from github.com.
The 12-14 audit had no download figure at all (the API 404'd while the package was
new), so this is the first measurable signal.

Competitors on dshmarketplace.dev: `icanfinish11/dsh-context-mode` (7 stars),
`pharaohnie/dsh-context-mode` (3 stars), `Domush/dsh-plugin-context-mode` (0 stars).
Ours has 4 stars and is the only one in the awesome-list.

## Channel audit (2026-12-19)

Every thread was re-read live. Two things changed since the 12-16 audit; nothing else
moved, and no third party has replied on any of our posts.

| Channel | State | Change |
| --- | --- | --- |
| DSH Ideas [#15619](https://github.com/deepseek-ai/deepseek-harness/discussions/15619) | open | **1 comment, ours, 2026-12-18** ([the comment](https://github.com/deepseek-ai/deepseek-harness/discussions/15619#discussioncomment-20527934)): still reproduces on DSH 0.3.0-rc.4 with plugin 0.3.2 and context-mode 2.2.21. `ctx_resume` still reports an MCP-generated session id, and `ctx_stats` shows 0 prompts for the session against 19 for the project; indexed content still comes back, the per-session prompt and task history does not. Asks the DSH MCP client to pass `_meta.sessionId`. No maintainer reply yet. |
| context-mode [#1498](https://github.com/mksglu/context-mode/issues/1498) | open | **Issue body edited 2026-12-18** to the current facts (context-mode 2.2.21, 49 unit + integration tests, tested on 0.3.0-rc.4). Comments unchanged: bot intake plus our clarification; no maintainer reply. |
| DSH showcase [#15459](https://github.com/deepseek-ai/deepseek-harness/discussions/15459) | live | 0 comments, unchanged |
| DSH pain replies [#13506](https://github.com/deepseek-ai/deepseek-harness/discussions/13506) / [#12798](https://github.com/deepseek-ai/deepseek-harness/discussions/12798) | live | unchanged; no reply to either of our comments |
| context-mode [#1490](https://github.com/mksglu/context-mode/issues/1490) | open | unchanged (bot intake plus our two follow-ups) |
| DSH Hub Workshop [#192](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192) | open | unchanged (only our 0.2.0 note) |
| dsh-plugin.org [#1115](https://github.com/dshplugin/dsh-plugin-hub/issues/1115) | closed, accepted | unchanged |
| awesome-list [PR #22885](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22885) | merged | unchanged |

The 12-16 note below, "Why there is no follow-up post on #15619", no longer describes
that thread: the follow-up was posted on 12-18.

## Context-pain pass (2026-12-19, late)

A second pass over DSH Discussions for the same pain, after the plugin shipped
0.3.3 to 0.3.5. Every discussion created 2026-11-20 to 2026-12-19 was searched on
上下文 / 压缩 / context / token / 输出 / 日志 / compaction (249 threads, 70 with a
matching title); the nine that looked closest were read in full and three got a
reply.

| Thread | Pain | What the reply says |
| --- | --- | --- |
| [#15973](https://github.com/deepseek-ai/deepseek-harness/discussions/15973#discussioncomment-20547391) | 1217 后 token 消耗翻倍；七个周期共用一个会话，每一步都带上前面所有内容 | 工具输出是历史里的大头，插件让这部分变小；它不解决步数变多 |
| [#15651](https://github.com/deepseek-ai/deepseek-harness/discussions/15651#discussioncomment-20547393) | timeline 的 side request 超出窗口（会话长到约 3.3M token，含工具输出） | 会话小一点，每个 side request 也小一点；它不是截断缺失的修复 |
| [#14987](https://github.com/deepseek-ai/deepseek-harness/discussions/14987#discussioncomment-20547394) | 提议本地协同引擎，省输入侧的 token | 已有社区插件在做工具输出这一块，可作参考 |

Left alone, for the same reasons as the first pass: compaction bugs and compaction
feature requests (#16105, #16069, #16006, #15962, #15991, #15986, #15511 and the
older ones), token meter and context indicator bugs, tool-schema and system-prompt
overhead (#15785, #15678, #15216, #15262), pain the plugin does not touch (images
and transport size: #16008, #16041, #15302, #14462), and other people's showcase
threads (#15867, #16059, #15893, #15748).

Follow-up on 2026-12-20: one more reply on
[#16123](https://github.com/deepseek-ai/deepseek-harness/discussions/16123#discussioncomment-20559647)
(cost explosion after 1214; the same tool-output angle, written for cost). None of
the three threads answered our comments; #15973 got two more comments about DSH
being slow, which this plugin does not address, so nothing was added there. The
showcase thread still has no comments and context-mode's two issues are still
unanswered. Traffic at that point: npm 1,561 downloads for 12-12 to 12-18, GitHub
5 stars, upstream still at 2.2.22, the daily upstream CI run green.

To repeat the search: `node scripts/promo-scan.mjs --since <date>`. It lists the
discussions created since that date, tags each title with the pain it looks like
(tool-output, compaction, schema, cost, bug), marks the threads this file already
links an answer to, and posts nothing.

Evening of 2026-12-20: 25 more discussions, none on topic (compaction and
tool-schema threads, a read-tool encoding bug, lag, a runaway background command).
#15973 and #16123 each got two more comments about the shape of the cost and about
tool injection; none was addressed to the plugin, so nothing was added.

## Why there is no follow-up post on #15619 (2026-12-16)

> **Superseded on 2026-12-18.** The follow-up was posted on 12-18; see the 2026-12-19
> audit above for what it says.

The `_meta.sessionId` discussion has had no reply for four days. Checked before
deciding whether to follow up: of the 12 most recent Ideas discussions, 10 have
zero comments; the showcase post #15459 and both pain replies also have none.
That is the norm for the category, not a signal about this one post. Another
comment there would be noise to the maintainers and would not reach users.

What was done instead: the limit is now stated where users actually read it —
both READMEs describe `ctx_resume` honestly instead of promising a summary the
plugin cannot deliver on DSH, and DETAIL.md explains the cause. When DSH passes
`_meta.sessionId` the notes can simply be removed; the plugin needs no change.

## Release 0.3.6 notifications (2027-01-02)

Checked upstream `context-mode` at **v2.2.26** that day: **no official DSH support**.
`src/adapters/` contains claude-code, codex, copilot-cli, gemini, kiro, opencode,
pi, qwen, table, vscode and zcode — no `dsh`; the README has no DeepSeek Harness
mention; the 2.2.23–2.2.26 release notes have none either (the tree hits for
"harness" are its own e2e test harness). #1490 and #1498 are open with only the
bot intake and our comments; no maintainer reply. The repo says it implements
ideas itself instead of accepting PRs, so there is no upstream merge: the DSH
adapter lives in the separate community repo `TeFuirnever/dsh-context-mode-pure`,
all on `main` at `2523777`.

Notifications sent after the release:

| Channel | Update |
| --- | --- |
| [GitHub Release v0.3.6](https://github.com/TeFuirnever/dsh-context-mode-pure/releases/tag/v0.3.6) / npm | Latest; notes cover dependency 2.2.22 → 2.2.26 and schema 11 → 12 |
| DSH showcase [#15459](https://github.com/deepseek-ai/deepseek-harness/discussions/15459) | body updated to context-mode 2.2.26 and 58 tests; release comment [discussioncomment-21018317](https://github.com/deepseek-ai/deepseek-harness/discussions/15459#discussioncomment-21018317) |
| context-mode [#1498](https://github.com/mksglu/context-mode/issues/1498) | body updated to plugin 0.3.6 / context-mode 2.2.26 / 58 tests; update comment [issuecomment-8308120275](https://github.com/mksglu/context-mode/issues/1498#issuecomment-8308120275) |
| context-mode [#1490](https://github.com/mksglu/context-mode/issues/1490) | update comment [issuecomment-8308120747](https://github.com/mksglu/context-mode/issues/1490#issuecomment-8308120747), notes native dsh support is still absent |
| DSH Hub Workshop [#192](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192) | update comment [issuecomment-8308121274](https://github.com/omdsh-dev/dsh-hub-workshop/issues/192#issuecomment-8308121274); 0.3.6 supersedes the 0.2.0 note |
| dsh-plugin.org [#1115](https://github.com/dshplugin/dsh-plugin-hub/issues/1115) | update comment [issuecomment-8308137604](https://github.com/dshplugin/dsh-plugin-hub/issues/1115#issuecomment-8308137604) on the closed accepted submission; listing facts unchanged |

Not bumped, deliberately: the version-agnostic pain replies (#13506, #12798,
#15973, #15651, #14987, #16123); the merged awesome-dsh-plugin entry (no version
field); the bug-status comment on DSH #15619 (latest reported state is still
plugin 0.3.2 / 2.2.21); context-mode #1561 (closed bug report, fixed upstream in
2.2.23).

Forums: **not posted**. LINUX DO, the context-mode Discord, WeChat, B站, V2EX
and 掘金 need accounts and there is no logged-in session here. A web search on
2027-01-02 found no forum thread for the plugin — only the GitHub repo, npm, the
DSH showcase and third-party listings; dshbazaar.io still showed 0.3.5 on its
page (a third-party cache, not a channel we control).

## Third context-pain pass and new showcase (2027-01-02, late)

Scope of this pass: all **1,067** DeepSeek Harness discussions created 2026-12-21
through 2027-01-02 were fetched day by day (titles), then searched in their bodies
for output / big-file / context-bloat / token / spill / context-mode terms; **174**
older body matches from 2026-11-20 to 2026-12-20 were re-checked; old threads'
new comments and global GitHub Discussions/Issues were checked too.

Replied:

- [#16573 改进建议：减少文件与数据分析任务的步骤数和上下文 token 增长](https://github.com/deepseek-ai/deepseek-harness/discussions/16573#discussioncomment-21018827)
  — the author measured 44 steps / 3.22M tokens and named "tool calls and results
  re-carried every later step" as an amplifier. The reply covers only the
  tool-output part (store + pointer + `ctx_search`; live check 37,692 B → pointer
  → line 300 returned; current 0.3.6 / context-mode 2.2.26) and says explicitly
  that it does not reduce steps or change prompts, presets, PTC or compaction.

Left alone, and why (representative):

- #16576 / #16651 — same author, scope control and Standard/PTC orchestration;
  the plugin does not reduce steps or round trips, and #16573 is the one thread
  where tool-result retention is the stated mechanism.
- #17199 — provider 503 `large decoded request budget is busy` and retry path;
  the plugin cannot fix it (and the thread asks maintainers about provider vs
  retry). It only notes 79.6 MB of mostly historical tool output, which is
  prevention, not a fix.
- #17264 — timeline side requests under proxy-layer compression; unbounded
  `snapshot.messages` is a DSH bug, not the plugin's store.
- #14276 — DSH's bash tool already tail-truncates before `tools/post-execute`;
  the plugin cannot recover the clipped head or the nested spill.
- Core compaction / overflow / memory bugs (#16189, #16850, #16388, #16469,
  #16533, #17031, ...), tool-schema / system-prompt overhead (#16344, #16652,
  #17014, #17074), images / CUA / offload (#16041, #16180, #16924), and other
  people's showcases or tools (#17148, #16988, #17184).

New standalone post:

- [awesome-dsh-plugin Discussions #29137 — Show and tell](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/discussions/29137)
  `[Unofficial] dsh-context-mode-pure 0.3.6 — 大工具输出换成可搜索的指针（原样运行 context-mode 2.2.26）`.
  The awesome-list repo had no thread for this plugin; the post is bilingual with
  two diagrams, install/config, honest limits and links to the release and the
  DSH showcase. Listed 2027-01-02; 0 comments at posting time.

Channels checked this pass:

- awesome-dsh-plugin Discussions: searched for context / token / compaction /
  plugin recommendation terms; no other relevant thread (the recent Q&A #29125
  asks for study/review plugins). `dsh-context-mode-pure` had no existing thread.
- omdsh-dev/dsh-hub-workshop Discussions: only the welcome thread — not used;
  the submission issue #192 was already updated with 0.3.6.
- dshplugin/dsh-plugin-hub: Discussions disabled; listing issue #1115 was already
  updated with 0.3.6.
- External forums (LINUX DO, context-mode Discord, 微信, B站, V2EX, 掘金): still
  account-gated and not posted to; no logged-in session. Web search on
  2027-01-02 found no existing forum thread for the plugin.
- awesome-dsh-plugin list entry: no version field, nothing to change.

The `promo-scan.mjs` title scan is a useful first pass but missed body-only
matches; this pass fetched every thread by day (`1,067`) and searched bodies with
the discussion search. A future pass can reuse that split: day-by-day fetch for
completeness, body search for relevance.

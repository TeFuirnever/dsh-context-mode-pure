# context-mode

让过长的工具输出不进入对话，并且随时可以搜回来。这是 DeepSeek Harness 上的
context-mode：它会启动 context-mode 的 MCP 服务，让模型获得 `ctx_*` 工具，并把这个
服务与 context-mode 自身的结果处理连接起来。

## 它做什么

- **存下过长的结果，只留一行指引。** 工具结果超过 context-mode 的阈值时，完整内容
  会被保存起来，模型看到的是一行指引，例如
  `Cut, 8292 B. Call mcp__context-mode__ctx_search(...)`。需要时，模型用同一个调用
  取回其余内容。
- **在过大的读取进入对话之前拦下它。** 读取超过 context-mode 单次读取上限的文件
  会被拒绝，并说明如何分段读取。指定了范围的读取不受影响。
- **回想之前的工作。** 会话开始时，模型会得知可以调用 `ctx_resume` 获取之前发生
  过的事情的摘要。

多大算过长、指引和拒绝的措辞、内容存在哪里，都由 context-mode 自己决定。本插件
只负责把 context-mode 接入 DeepSeek Harness。

支持 `pwsh`、`bash`、`read`、`grep` 和 `web_fetch` 的结果。其他工具，包括其他 MCP
服务，保持原样。

## 环境要求

本插件在 DeepSeek Harness 0.2.2、0.3.0、0.3.0-rc.2 与 0.3.0-rc.4 上测试过。它的清单接受 0.2.2 到 0.2.3 之前的版本，以及 0.3.0 到 0.4.0 之前的版本。Node 24.15 或更高版本是 context-mode 所要求的。
你不需要预先安装 context-mode，也不需要在 PATH 上有 `node`：这个包会随插件一起
安装，并运行在 DeepSeek Harness 自带的 Node 上。

## 安装

在 DeepSeek Harness 中打开**插件**，选择**添加插件**，输入 `dsh-context-mode-pure`。
然后按下一节的说明设置工作目录。

## 设置工作目录

在告诉插件要索引哪个文件夹之前，它不会启用。

打开你的 profile 的 `cordis.patch.yml`，添加下面这一条。`config` 下必须同时包含
这两行，与你看到的一致，只需把示例路径换成你的文件夹：

```yaml
- id: context-mode
  name: dsh-context-mode-pure
  config:
    projectRoot: 'D:\Projects\my-app'
    storageDir: !!js "dshHomePath('context-mode')"
```

DeepSeek Harness 对一行的设置是整体替换，而不是合并。如果只写 `projectRoot`，
存储位置就会被去掉，插件将拒绝启动。

`projectRoot` 必须是绝对路径。每个项目使用各自的文件夹：context-mode 为每个文件
夹单独保存索引，`ctx_search` 只能找到与它启动时所在文件夹对应的索引。存到其他
文件夹下的内容不会丢失，但要把 `projectRoot` 切换到那个文件夹才能看到。

## 如果你已经安装了 context-mode

它不受任何影响。本插件自带一份 context-mode，并把索引保存在 DeepSeek Harness 的
主目录下，与你为其他工具安装的 context-mode 所用的索引分开。两者不会读取对方的
索引。这是有意为之：context-mode 的索引格式会随版本变化，旧版本无法打开新版本写入
的内容。让它们分开，任何一方都不会影响另一方。

## 设置项

| 设置项 | 默认值 | 含义 |
|---|---|---|
| `projectRoot` | 必填 | context-mode 用来索引当前工作区的文件夹。 |
| `storageDir` | `dshHomePath('context-mode')` | 索引的保存位置。保持默认即可。 |
| `sessionStart` | `true` | 会话开始时提示模型可以使用 `ctx_resume`。 |
| `preToolUse` | `true` | 拒绝超过 context-mode 单次读取上限的读取。 |
| `userPromptSubmit` | `true` | 把这一轮用户发送的文本发给 context-mode，由它把提示记进会话日志，供 `ctx_resume` 取回。 |
| `compaction` | `true` | DSH 完成压缩时通知 context-mode，让它交出保留下来的状态。依赖 `sessionStart`。 |

要修改设置，请在 `cordis.patch.yml` 中编辑同一条目。放在这里的设置在插件更新后
仍然保留。由于这条目会整体替换该行的设置，请保留你仍然需要的每一项，包括
`storageDir`。

## 出现问题时

context-mode 出错不会妨碍你的工作。如果它的 hook 无法运行、超时或返回无法解析的
内容，工具结果会原样通过，并出现一条以 `context-mode:` 开头的警告，说明原因。

hook 把自己的失败报告为拒绝（`the hook failed (…)`）时也是如此：调用原样通过，
警告里写明原因。你自己写的拒绝规则产生的拒绝仍然有效。

即使会话很长，`ctx_resume` 也可能返回空。hook 把会话日志写在你的 DSH session id 下，
而 `ctx_resume` 读的是 MCP server 自己的 session，DeepSeek Harness 目前还没有把 session id
传给 MCP server。提示和工具调用确实被记录了（`ctx_stats` 能数到），只是恢复时看不到。
`ctx_search` 不受影响：它查的是索引，不是会话日志。

## 许可证

MIT。本插件依赖 [context-mode](https://github.com/mksglu/context-mode)，后者采用
Elastic License 2.0 许可证。

<div align="center">
  <img src="docs/assets/whale-girl-maid-portrait.png" alt="dsh-context-mode-pure 鲸鱼娘女仆吉祥物" width="320">
  <h1>DeepSeek Harness 上的 context-mode</h1>
  <p><em>让过长的工具输出不进入对话，并且随时可以搜回来。</em></p>
</div>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-context-mode-pure"><img src="https://img.shields.io/npm/v/dsh-context-mode-pure" alt="npm 版本"></a>
  <a href="https://github.com/TeFuirnever/dsh-context-mode-pure/actions/workflows/ci.yml"><img src="https://github.com/TeFuirnever/dsh-context-mode-pure/actions/workflows/ci.yml/badge.svg" alt="CI 状态"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/TeFuirnever/dsh-context-mode-pure" alt="许可证：MIT"></a>
  <a href="https://github.com/TeFuirnever/dsh-context-mode-pure/stargazers"><img src="https://img.shields.io/github/stars/TeFuirnever/dsh-context-mode-pure?style=social" alt="GitHub stars"></a>
  <img src="https://img.shields.io/badge/DSH-0.2.2%20%7C%200.3.0-blue" alt="已在 DeepSeek Harness 0.2.2 与 0.3.0 上测试">
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin"><img src="https://awesome.re/badge.svg" alt="已收录于 awesome-dsh-plugin"></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

> [!NOTE]
> **非官方社区插件。** 它由社区独立维护，未经 DeepSeek 审核或推荐。安装插件会在你的机器上以你自己的权限运行第三方代码，安装前请先阅读源码。

工具输出超过几千字节时，编码代理通常会把全部内容留在上下文里，之后每一轮都要为它重复付出代价。本插件把 [context-mode](https://github.com/mksglu/context-mode) 接入 [DeepSeek Harness](https://www.deepseek.com/harness/)：输出保存在你的机器上，模型看到的只是一行指引。需要某个细节时，它只搜索那个细节，也只取回那个细节。

```
$ 某个命令
…
Cut, 8292 B. Call mcp__context-mode__ctx_search({queries:["某个命令"], source:"s1"}) ([""] in order)
```

![留在模型上下文里的内容：不装插件时，一个 43,092 字节的命令结果会完整留在对话里；装上插件后，模型只看到约 200 个字符的指引](docs/assets/context-saved.zh.png)

**目录：** [快速开始](#快速开始) · [它做什么](#它做什么) · [工作原理](#工作原理) · [为什么叫 `pure`](#为什么叫-pure) · [限制](#限制) · [文档](#文档) · [贡献](#贡献) · [许可证](#许可证)

## 快速开始

在 DeepSeek Harness 中安装插件，然后告诉它你在哪个文件夹里工作。

1. 在 DeepSeek Harness 中打开**插件**，选择**添加插件**，输入 `dsh-context-mode-pure`。也可以在终端里运行 `dsh plugin --profile web add dsh-context-mode-pure`。
2. 打开你的 profile 的 `cordis.patch.yml`，添加下面这一条，并把示例路径换成你的文件夹。`config` 下的两行都是必需的：

   ```yaml
   - id: context-mode
     name: dsh-context-mode-pure
     config:
       projectRoot: 'D:\Projects\my-app'
       storageDir: !!js "dshHomePath('context-mode')"
   ```

3. 运行一个输出超过几千字节的命令。它的结果应当变成一行 `Cut, N B` 指引。

本插件在 DeepSeek Harness 0.2.2、0.3.0、0.3.0-rc.2 与 0.3.0-rc.4 上测试过。你不需要预先安装 context-mode，也不需要在 PATH 上有 `node`：这个包会随插件一起安装，并运行在 DeepSeek Harness 自带的 Node 上。

完整的安装步骤、设置项，以及出现问题时的处理方法，见[插件详情页](docs/DETAIL.zh.md)。

## 它做什么

- **存下过长的结果，只留一行指引。** 只有后面的步骤需要时，模型才会读取其余内容。
- **在过大的读取进入对话之前拦下它。** 读取超过 context-mode 单次读取上限的文件会被拒绝，并说明如何分段读取。指定了范围的读取不受影响。
- **记录会话中的提示与工具调用**到 context-mode 的会话日志，并在会话开始时告知模型可以使用 `ctx_resume`。恢复方面的限制见下文。

支持 `pwsh`、`bash`、`read`、`grep` 和 `web_fetch` 的结果。其他工具保持原样。

多大算过长、指引的措辞、内容存在哪里，都由 context-mode 决定。本插件不做修改地运行发布版 context-mode，只负责把它接入 DeepSeek Harness，因此它跟随上游的发布版本，而不是保留一份上游代码的副本。

## 工作原理

![dsh-context-mode-pure 工作原理：工具运行，完整结果存到磁盘，对话里只看到一行，之后模型只取回需要的那部分](docs/assets/how-it-works.zh.png)

插件向 DeepSeek Harness 的 profile 添加两行配置。一行启动 context-mode 的 MCP 服务，让模型获得 `ctx_*` 工具。另一行把每次工具调用映射到 context-mode 自己的 hook 上，也就是 context-mode 在 Claude Code 上使用的那个，并把它的答复写回来。这两行里都不写路径：两者的路径都来自插件的代码。

有两个决定值得了解，因为它们都与直觉有所不同。

**插件使用自己的索引。** 如果你已经为其他工具安装了 context-mode，那份安装不受影响。两者各自维护索引，因为 context-mode 的索引格式会随版本变化，旧版本无法打开新版本写入的内容。

**工作文件夹由你自己设置。** context-mode 为每个项目单独保存索引，并且只搜索它启动时所在的那个项目，所以 hook 和服务必须对“当前是哪个项目”达成一致。在 git 仓库里，仓库中的任意一个文件夹都可以。DeepSeek Harness 要到会话启动时才知道会话所在的文件夹，这对插件来说太晚了，无法替你选出。

[设计说明](docs/DESIGN.md)解释了每个决定以及背后的实验。

## 为什么叫 `pure`

名称以 `pure` 结尾，是因为本插件完全按照作者的发布版本来运行 context-mode。它没有给 context-mode 增加任何功能，也没有修改其中的任何内容：它所做的，是在 DeepSeek Harness 中启动 context-mode，并把它接入对话。

npm 上已经有一个名为 `dsh-context-mode` 的插件，出自另一位作者。它通过另一条路径实现类似的目标，两者不能互相直接替代。

| | npm 上的 `dsh-context-mode` | `dsh-context-mode-pure`（本插件） |
|---|---|---|
| context-mode 从哪里来 | 复制源码并自行构建，不依赖 npm 包 | 发布版 npm 包，作为依赖 |
| 结果处理 | 为它自己编写 | context-mode 自己的 hook，原样调用 |
| 中文搜索 | 重新分词，短词也能匹配 | 未改动：两个字的中文词在 `ctx_search` 中匹配不到 |
| 跟随上游 | 需要手工合并源码 | 升级依赖版本 |
| 工作文件夹 | 默认取进程的工作目录 | 由用户设置，必填 |

[设计说明](docs/DESIGN.md#relation-to-dsh-context-mode-on-npm)对两者做了更详细的比较。

## 限制

- **`ctx_search` 匹配不到两个字的中文词。** 它匹配至少三个字的片段，所以请按原文中出现的词组来搜索，例如用 `数据库迁移`，而不是 `迁移`。指引里还给出了一个没有这一限制的搜索命令。
- **只有过大的结果会被保存。** 较短的输出不会进入索引，因此也就无从搜索。
- **替换发生在结果产生之后。** 与 Claude Code 上的做法不同，调用不会在运行之前被转向别处。命令仍然会执行，仍然会产生完整的输出；插件是在结果进入对话之前把它替换掉。
- **`ctx_resume` 可能返回空。** 插件的 hook 把提示和工具调用记在你的 DSH session id 下，而 `ctx_resume` 读的是 MCP server 自己的 session，DeepSeek Harness 目前还没有把 session id 传给 MCP server。这些记录确实存在（`ctx_stats` 能数到），只是恢复时看不到。`ctx_search` 不受影响：它查的是索引，不是会话日志。

## 文档

| 文档 | 内容 |
|---|---|
| [插件详情页](docs/DETAIL.zh.md) | 完整的安装步骤、全部设置项，以及出现问题时的处理方法 |
| [设计说明](docs/DESIGN.md) | 插件为什么是这个形状，以及每个决定背后的实验 |
| [变更日志](CHANGELOG.md) | 每个版本改了什么 |
| [贡献指南](CONTRIBUTING.md) | 环境准备、测试、代码约定与发布步骤 |
| [安全说明](SECURITY.md) | 如何报告漏洞，以及插件的安全姿态 |

## 贡献

欢迎提 issue 和 pull request。[贡献指南](CONTRIBUTING.md)介绍了环境准备、测试与发布步骤。

```sh
npm install
npm test            # 单元测试和集成测试
npm run test:mutation  # 逐个去掉受保护的行为，确认测试都会变红
npm run test:e2e    # 打包插件，并用真实的 dsh 命令行安装它
```

集成测试运行的是本插件依赖的真实 context-mode。端到端检查需要已安装的 DeepSeek Harness，并且不会影响你正在使用的 profile。[设计说明](docs/DESIGN.md#what-is-tested-where)介绍了每一层的覆盖范围。

## 许可证

MIT。本插件依赖 [context-mode](https://github.com/mksglu/context-mode)，后者采用 Elastic License 2.0 许可证。

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.

## Star 历史

[![Star History Chart](https://api.star-history.com/svg?repos=TeFuirnever/dsh-context-mode-pure&type=Date)](https://www.star-history.com/#TeFuirnever/dsh-context-mode-pure&Date)

如果这个插件帮你省下了上下文，点一个 star 能让更多人找到它。

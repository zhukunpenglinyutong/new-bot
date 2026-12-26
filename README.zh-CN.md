<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/illustrations/01-hero-zh-dark.webp" />
  <img alt="NewBot 截图：左边侧边栏按分组列出一群 Bot，右边主 Bot 小满把三件事派给不同的 Bot，顶部的灵动岛显示后台任务" src="./assets/illustrations/01-hero-zh-light.webp" />
</picture>

---

<div align="center"><a name="readme-top"></a>

<img width="120" alt="NewBot 图标" src="./build/icon-1024.png" />

# NewBot

**一群在你电脑上干活的 AI 助手：主 Bot 接活分派，其他 Bot 各管一摊**

[![Release][release-shield]][release-link] [![License][license-shield]][license-link] ![Platform][platform-shield]

![][stars-shield] ![][issues-shield]

[English](./README.md) · 简体中文

[赞助商](#赞助商) · [快速开始](#快速开始) · [功能](#功能) · [安全与隐私](#安全与隐私) · [已知限制](#已知限制) · [开发](#开发) · [反馈](#反馈) · [许可证](#许可证)

</div>

NewBot 是一个在本机运行的桌面应用。你在侧边栏里养一群 Bot，每个管一件事：要动手的活交给后台任务，到点的事按例行任务自动跑，做成过的做法存成流程，结果可以做成能点的小程序，结论都回到聊天里。

---

## 赞助商

<table>
<tr>
<td width="210" align="center"><a href="https://hunyuan.tencent.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="./docs/images/sponsors/hunyuan-dark.svg" /><img src="./docs/images/sponsors/hunyuan-light.svg" alt="腾讯混元" width="184" /></picture></a></td>
<td><a href="https://hunyuan.tencent.com/"><b>腾讯混元（Tencent Hunyuan）</b></a>是腾讯自研的大模型，具备强大的中文创作、复杂语境下的逻辑推理和可靠的任务执行能力，覆盖生文、生图、生视频和生 3D 等多模态能力。</td>
</tr>
<tr>
<td width="210" align="center"><a href="https://klingai.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="./docs/images/sponsors/kling-dark.svg" /><img src="./docs/images/sponsors/kling-light.svg" alt="可灵 AI" width="184" /></picture></a></td>
<td><a href="https://klingai.com/"><b>可灵 AI</b></a> 是快手推出的 AI 创意生产力平台，提供原生 4K 视频生成、动作控制、首尾帧、图片生成等 AI 创作能力，助力灵感成真。</td>
</tr>
</table>

> 想出现在这里？赞助合作请联系 [kz298@nau.edu](mailto:kz298@nau.edu?subject=NewBot%20Sponsorship)

---

## 快速开始

### 下载安装

从 [Releases][release-link] 下载：macOS 用 `.dmg`（Apple 芯片选 `arm64`，Intel 选 `x64`），Windows（x64）用 `Setup.exe`，Linux（x64）用 `.AppImage`（下载后先 `chmod +x` 再运行）。装好以后，每次启动都会检查有没有新版本，有就弹窗问你，点「立即更新」才下载，下完自动重启；设置里的「更新记录」页也能随时检查。

首次安装后，跟着引导给主 Bot 起名、告诉它怎么称呼你、接一个模型服务（比如 DeepSeek，填 API Key 即可），再按你的身份招几个 Bot。

### 从旧版升级

如果已安装的应用名称中间有空格，照常更新即可。NewBot 沿用原来的应用目录、聊天记录、账号和备份。已有数据文件夹的名字即使带空格，也请保留原样。在 Mac 上手动安装时，先按 ⌘Q 退出旧版，再从「应用程序」打开 `NewBot.app`。如果提示将旧版移到废纸篓，请先核对路径。

#### 从 Nengyong Bot 升级

已安装的测试版可以直接更新到 `1.0.0`。在设置的「更新记录」里点「检查更新」，找到新版本后点「立即更新」。升到正式版后，只会收到后续正式版的更新提示。

如果数据放在移动硬盘上，请在升级前接好。手动安装时请先彻底退出旧版。第一次打开 NewBot 时，应用会自动把默认目录 `~/.nengyongbot` 里的数据迁到 `~/.new-bot`。校验通过后，原目录会保留在 `~/.new-bot.before-upgrade`，供需要时恢复。如果新旧目录里都有数据，应用会请你选择这次打开哪一份，另一份保持原样。

如果你把数据目录移到了应用目录之外，升级后仍使用原位置。NewBot 会在这里生成 `app.db`，同时保留旧数据库。

在 Mac 上用 DMG 手动升级时，先按 ⌘Q 退出 Nengyong Bot，再从「应用程序」打开 NewBot。迁移完成后，如果检测到同一目录下的旧应用并通过校验，可以选择将它移到废纸篓。如果之前固定了旧图标，请从 Dock 移除它，再右键点 NewBot，选择「选项」里的「在 Dock 中保留」。

迁移后，原来的 `~/.nengyongbot` 会变成一个小文件，防止误开旧版时创建空数据库。请保留它。误开早期版本时，可能看到目录已存在的报错，退出并打开 NewBot 即可。通过环境变量指定应用目录的用户请只运行新版，以免继续向旧数据库写入。

### 从源码运行

需要 Node.js 24 或更高版本。

```sh
git clone https://github.com/zhukunpenglinyutong/new-bot.git
cd new-bot
npm install
npm run app     # 启动桌面应用
npm run dev     # 只在浏览器里看界面，用演示数据，不用接模型
```

> [!TIP]
> 开发时可用 `NEW_BOT_HOME=/tmp/new-bot-dev npm run app` 把开发数据和日常数据分开。指定的应用目录会在原位升级。旧变量 `NENGYONGBOT_HOME` 仍可用，两者都设置时优先用 `NEW_BOT_HOME`。

<div align="right"><a href="#readme-top">返回顶部 ↑</a></div>

## 功能

### 一群 Bot，各管一摊

主 Bot 是总管：你把事情交给它，它拆开派给合适的 Bot，也能按你的要求新建一个。每个 Bot 有自己的名字、外形、聊天记录和流程，侧边栏里可以分组、置顶、拖动排序。

<details>
<summary>细节</summary>

- 输入框里打 `@` 从菜单选一个 Bot，发出去是 `@名字`，Bot 按名字认出是谁；回复里提到的 Bot 显示成头像加名字，点一下打开它。
- 输入框为空时按 `↑` 回溯当前 Bot 的历史用户消息，按 `↓` 往后看，翻过最新一条回到空输入框。连着发的相同消息只回溯一次，多行历史文本只在开头或末尾切换历史。回溯只填入文字，可修改后发送，不恢复旧附件或引用。
- Bot 正在回复时你接着发的消息会排队，这一轮结束后一起读、只回一次。
- 想在聊天里看本地图片，可以把路径发给 Bot，请它展示。回复中的资料库图片直接显示，点一下看大图。资料库外的图片需在电脑上点「选择本地图片」，在系统窗口选中后临时预览。预览不会把图片发给模型，也不会存入资料库。支持 PNG、JPEG、GIF 和 WebP。
- 悬停消息点「回复」可以引用那一条；按住消息进入多选，可以一起删除、复制，或做成一张分享图片。
- 聊天顶部的黑色胶囊是灵动岛：平时显示 Bot 和它的等级，有后台任务时显示任务；任务结束、别的 Bot 回复、升级、学会新流程时，它会变形提示一下。

</details>

### 后台任务与例行任务

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/illustrations/02-tasks-zh-dark.webp" />
  <img alt="截图：灵动岛显示发版助理正在跑的后台任务；侧边栏上 Bug 反馈整理的悬停卡片写着任务没跑成、连不上 GitHub；面板「近况」列出进行中的任务和接下来的例行任务" src="./assets/illustrations/02-tasks-zh-light.webp" />
</picture>

要动手的事（查资料、写文件、跑命令）交给后台任务：一个任务一次运行、独立的上下文，做完把结论投回发起它的聊天。到点的事设成例行任务，按 cron 和时区自动跑。面板「近况」列出正在跑的任务和接下来的例行任务。

<details>
<summary>细节</summary>

- 侧边栏头像右下角的小圆点是 Bot 状态：绿色转圈在干活，灰色三点在排队，红色感叹号是任务没跑成。鼠标停在 Bot 上会浮出卡片，写着失败原因、手上的活和例行任务。
- 搜索框里显示有几个 Bot 在干活、几个没跑成，点一下只看这些。
- 任务和例行任务可以指定按某个流程做，也可以单独指定模型。
- 任务的步数、超时等上限在「设置 · 精细化配置」里改（调试模式下才有这一页）。

</details>

### 流程

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/illustrations/03-flows-zh-dark.webp" />
  <img alt="截图：用户说「以后都这么弄」，发版助理回复已存好「发版说明整理」流程；面板「流程」列出它学会的两个流程" src="./assets/illustrations/03-flows-zh-light.webp" />
</picture>

一件事做成了，跟 Bot 说「以后都这么做」，它征得你同意后把做法存成流程：名字、什么时候用、步骤、注意事项。学会的流程都写进它的系统提示词，后台任务和例行任务也能指定按某个流程做。面板「流程」列出它学会的流程，回复里提到的流程可以点开看。

### 交给另一位 Bot

说「以后每次发版由发版助理关单，更新双方流程」。请写出接收方的名字。如果 Bot 需要补充信息，直接回复它的提问。起草时，接收方的聊天模型会读到原请求、相关补充回答、接收方的职责和相关流程。你在电脑上核对改动，确认后一起保存。如果已有流程无法确定或版本已变，双方都会保留原来的流程。

只做一次的事可以单独安排，例如「等 example/project 正式发布 v1.0.3 后，让发版助理核对 #47」。确认后，电脑应用运行期间会按标签检查公开 GitHub 仓库，通常每 15 分钟一次，重启后补查到期的项目。也可以指定时间，或等某个任务正常交回结论。两边的「近况」都能查看记录。在发起方可以取消等待、查看执行结果并确认是否完成。

从备份恢复或导入数据后，仍在等待条件的跟进会回到「待确认」。请先核对这些事是否已经做过或取消，再决定要不要继续。正常重启或移动数据目录会保留原来的确认。

### 小程序

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/illustrations/04-mini-apps-zh-dark.webp" />
  <img alt="截图：聊天里的「收入汇总」小程序卡片，旁边是打开的小程序窗口，显示本月收入、按周柱状图和收入来源" src="./assets/illustrations/04-mini-apps-zh-light.webp" />
</picture>

Bot 的后台任务能写一个手机竖屏大小的页面，再把数据放进去，就是一个小程序。它在聊天里显示成卡片，点开浮在应用上，右上角能收起成浮窗。页面能读数据、存回数据，还能替你给 Bot 发消息：在页面上点一个按钮，Bot 就收到你的决定，接着去做。

<details>
<summary>细节</summary>

- 页面跑在沙箱 iframe 里，不能联网。
- 每改一次页面是一个新版本；任务只换数据时不升版本。
- 收起的小程序 5 分钟内还收任务放进来的新数据，之后挂起；关掉的保留 30 分钟，之后再打开会重新启动。
- 新页面通过 `window.newbot` 读写数据、给 Bot 发消息，旧小程序仍可使用原来的接口名。
- 页面和数据存在资料库的 `apps/<id>/` 下。删除小程序会一并删除所有版本和数据。如果确认期间页面或数据有更新，需要重新确认。

</details>

### 工牌与工位

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/illustrations/05-badge-zh-dark.webp" />
  <img alt="截图：小满的工牌，写着入职天数、对话次数、能力数和工号。旁边斜放着发版助理的工位，它戴着耳机坐在电脑前跑任务" src="./assets/illustrations/05-badge-zh-light.webp" />
</picture>

面板顶上挂着 Bot 的工牌：入职第几天、对话次数、能力数和工号。和它对话、教它新流程、按流程把任务做成都会涨经验，等级从 Lv.1 到 Lv.99，卡头颜色跟着段位变。点条形码刷卡，翻到背面是工位：Bot 忙的时候在干活，没活时摸鱼（刷短剧、打游戏、望窗外、打盹）。书架上的文件夹是流程，便利贴是例行任务，绿植随入职天数长大。

### 还有这些

- **自定义 Bot**。在电脑上右键点侧边栏里的 Bot，选「自定义」。你可以补充聊天提示词，或分别选择聊天和后台任务的模型。提示词只能由你手动编辑，从下一轮起追加到这个 Bot 的聊天中，保留内置提示词。
- **模型服务**：DeepSeek、OpenAI、Anthropic、Gemini、通义千问、Kimi、智谱、豆包、Grok、MiniMax、硅基流动、OpenRouter，本机的 Ollama、LM Studio、Bionic、oMLX，以及自定义接口。也可以直接跟 Bot 说「以后后台任务用 Kimi」。连不上时这次运行改用主模型。
- 在「设置 → 模型服务 → 添加账号 → **自定义接口**」里，按服务商文档选择 Chat Completions、Responses 或 Messages。粘贴完整的请求地址会自动选中对应协议。服务没有提供模型列表时，可以手填模型 ID。「测试连接」会在你确认后发送一条可能计费的消息。
- 在「设置 → 模型服务 → **网络搜索**」选择 DeepSeek 内置搜索或 Tavily，主模型保持不变。选择 Tavily 后，填入 [Tavily API Key](https://app.tavily.com/) 即可连接。使用兼容服务时，展开「自定义接口地址」，填写完整的搜索接口网址。检测时会向该地址发送 Key 并搜索一次「Tavily」，可能计费。
- **用量**：每次调用模型都记下 token，按天、Bot、来源和模型汇总最近 30 天，按单价估算花费（人民币或美元）。
- **MCP**：在「设置 · 工具」接本机（stdio）和远程（HTTP）的 MCP 服务，配置格式和 Claude Desktop 的 `mcpServers` 相同；MCP 工具只给后台任务用。
- **资料库**：Bot 写的文件和你发的附件都在数据目录的 `library/` 里，面板「资料库」列出每个 Bot 写过的文件。
- **手机和平板**：在「设置 · 设备」打开局域网访问，同一 Wi-Fi 下的手机扫码配对后，就能用电脑上的 Bot 聊天、看面板、开关例行任务、打开小程序。
- **数据搬家**：数据目录可以移到别处，「设置 · 数据」能导出完整备份，也能导回来。

<div align="right"><a href="#readme-top">返回顶部 ↑</a></div>

## 安全与隐私

- 本机数据目录默认为 `~/.new-bot/data`。聊天记录、Bot 和流程保存在 SQLite 数据库 `app.db` 里，资料库文件在 `library/` 下，安装的技能在 `skills/` 下。
- API Key 只存进系统钥匙串，界面上只显示末 4 位。
- 应用没有自己的服务器，也不收集使用数据。对外的网络请求只有：你接的模型服务、你选的网络搜索服务、Bot 打开的网页、你接的 MCP 服务，以及内置的模型目录查不到某个模型时，从 LiteLLM 的 GitHub 仓库下载一次最新目录。

> [!WARNING]
> **后台任务能在你的电脑上执行命令。** 任务里的 `run_command` 用 shell 执行命令（工作目录是资料库），文件工具和 MCP 服务也能读写资料库之外的文件，权限和你本人一样。请只接你信任的模型服务，也留意 Bot 读进来的网页内容：网页里可能藏着让模型照做的指令。

局域网访问默认关闭。打开后走不加密的 HTTP，同一网络里的人能看到传输的内容，请只在信任的网络里打开。新设备要在电脑上输入它屏幕上的 4 位配对码才能连上，在「设置 · 设备」随时能移除。

## 已知限制

- 时区固定为北京时间（`Asia/Shanghai`），不看本机时区。Bot 眼里的现在、例行任务的默认时区和界面上的时间都按它算。
- 手机主屏幕上的网页和 Safari 的 Cookie 是分开的，要各配对一次；手机上的未读只记本次打开，不和电脑同步。

<div align="right"><a href="#readme-top">返回顶部 ↑</a></div>

## 开发

```sh
npm run check     # 格式、lint、类型检查和全部测试，交付前必须通过
npm run format    # 按 Biome 的规则格式化，修掉能自动修的 lint
npm run dist:mac  # 打 macOS 安装包，输出到 release/
npm run dist:win  # 打 Windows 安装包
npm run dist:linux  # 打 Linux 安装包（AppImage）
```

发版：改好 `package.json` 的 `version` 并推送，到 GitHub 的 Actions 页选 Release，点 Run workflow 填同一个版本号，它会打出三个平台的安装包，打上 `v版本号` 标签发布到 Releases。

| 目录 | 内容 |
| --- | --- |
| `shared/` | 两个运行时共用的类型、常量和 zod schema |
| `harness/` | Agent 运行时（Node）：对话循环、任务、工具、提示词、存储 |
| `electron/` | 主进程和 preload |
| `src/` | 界面（React），`src/demo/` 是浏览器演示用的假数据 |

依赖只朝一个方向：`shared/` 不依赖任何目录，`harness/` 和 `src/` 只依赖 `shared/`，`electron/` 依赖 `harness/` 和 `shared/`。代码规范、术语表和交付要求见 [AGENTS.md](AGENTS.md)。

独立手机 App 仍在规划中。接手开发请看[手机端实施与交接](docs/mobile.md)，其中说明了现有浏览器设备页、多台电脑之间的数据隔离和各端独立更新的方式。

## 反馈

- 遇到问题或有建议，请提 [Issue](https://github.com/zhukunpenglinyutong/new-bot/issues)。报 bug 时写上版本号（设置左下角）、系统和复现步骤；附截图前先遮掉 Key 和隐私信息。
- 仅仓库协作者可以新建 Pull Request。欢迎在 Issue 里讨论改进方案。

<details>
<summary><kbd>Star History</kbd></summary>

[![Star History Chart](https://api.star-history.com/svg?repos=zhukunpenglinyutong/new-bot&type=Date)](https://www.star-history.com/#zhukunpenglinyutong/new-bot&Date)

</details>

---

## 许可证

NewBot 采用 [NewBot Community License 1.0](LICENSE)。[查看中文许可证说明与商业授权指引](docs/licenseGuide.zh-CN.md)。

个人使用、企业内部部署和定制均免费，不限规模。你也可以按协议出于非商业目的分享原版或修改版。

将 NewBot、修改版或其功能作为产品或服务对外提供以获取直接或间接的商业收益，须事先取得[书面商业授权](COMMERCIAL.md)（中文申请说明见[许可证说明](docs/licenseGuide.zh-CN.md#如何申请商业授权)）。原样分发、公开源码或使用 AI 辅助开发均不免除这项要求。

[品牌规则](TRADEMARKS.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 声明

文中提到的商标归各自的权利人所有。

<!-- LINK GROUP -->

[release-shield]: https://img.shields.io/github/v/release/zhukunpenglinyutong/new-bot?include_prereleases&label=version&color=white&labelColor=black&style=flat-square
[release-link]: https://github.com/zhukunpenglinyutong/new-bot/releases
[license-shield]: https://img.shields.io/badge/license-NewBot%20Community%201.0-white?labelColor=black&style=flat-square
[license-link]: ./docs/licenseGuide.zh-CN.md
[platform-shield]: https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-white?labelColor=black&style=flat-square
[stars-shield]: https://img.shields.io/github/stars/zhukunpenglinyutong/new-bot?color=ffcb47&labelColor=black&style=flat-square
[issues-shield]: https://img.shields.io/github/issues/zhukunpenglinyutong/new-bot?color=ff80eb&labelColor=black&style=flat-square

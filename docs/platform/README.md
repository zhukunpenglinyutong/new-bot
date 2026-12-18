# 平台协作

New Bot 默认是个人桌面助手：Bot 在本机运行，聊天记录存在本机，模型用用户自己的账号。「平台协作」是它第一个可安装的模块，装上之后多出三件事：

| 能力 | 内容 |
| --- | --- |
| 名录 | 全组织的人和他们暴露出来的 Bot：谁在线、每个 Bot 的一句话简介和能力标注 |
| 跨人委派 | 把任务交给同事的 Bot 去做，跟踪进度，验收结果；结论回到你的聊天 |
| 共享流程库 | 把一个 Bot 沉淀的流程发布出去，全组织的 Bot 都能安装、跟着更新 |

支撑它的是一个私有化部署的**平台服务端**，和一个**管理控制台**。平台只做四件事：名录、信箱（委派的送达与回传）、资产库（共享流程）、台账（审计、用量汇总、组织周报）。它不运行 Bot、不调用模型、不保存任何模型密钥——模型调用、文件工具、MCP 全部发生在成员自己的电脑上。

## 可插拔

装没装平台只由一个文件决定：应用目录下的 `platform.bin`（系统钥匙串加密）。文件不存在就是没装。

| 状态 | 判定 | 桌面端的样子 |
| --- | --- | --- |
| 未安装 | `platform.bin` 不存在 | 图标栏「设置」上方多一个「添加平台协作…」入口，其余与原版相同 |
| 已安装、未接入 | `platform.bin` 存在，里面还没有许可 | 入口变成「平台」；侧边栏多一个预置 Bot「平台管家」；点开入口是接入向导 |
| 已连接 | 有许可，事件流在线 | 平台面板的五个页签可用，平台管家开始接待委派 |

未安装时「与原版相同」指：不向任何平台地址发起连接；主 Bot 和其他 Bot 的聊天拿到的工具、系统提示词与原版一致；后台任务的工具和运行方式不变；手机端与浏览器演示里没有平台入口。平台能触达桌面端的动作只有 `shared/platform/events.ts` 白名单里的那些，新事件默认不给。

### 卸载

在平台面板点「卸载」并确认，桌面端依次做五件事：

1. 把正在执行的委派任务停下，向平台回传「接收方卸载了平台协作」；
2. 尽力调用 `DELETE /v1/me`：平台下架此人的全部名片、撤销其全部许可（平台连不上也照常卸载）；
3. 移除平台管家和它的聊天记录；
4. 删除 `platform.bin`（许可、清单、偏好、事件位置、未送到的结论）；
5. 清空内存里的名录、任务板、流程库缓存，图标栏入口回到「添加平台协作…」。

不受影响的东西：你自己的 Bot 和聊天记录；从流程库装进 Bot 的流程（留作普通的本地流程，照常可用）；已经下载到资料库的附件；你发出去、别人正在做的委派。

## 架构

```
 成员桌面（每人一台）                               组织自己的服务器
 ┌──────────────────────────┐   HTTPS：REST 上行   ┌──────────────────────────────────┐
 │ New Bot             │ ───────────────────▶ │ caddy（TLS 终结、反向代理）         │
 │  渲染进程   src/platform  │                      │   └ platform 服务端                │
 │    平台面板、路由卡       │ ◀─────────────────── │       ├ /v1          桌面端 API    │
 │  主进程     electron/     │   SSE：事件下行      │       ├ /console     管理控制台    │
 │    platformLink 连接      │                      │       └ /console/api 控制台 API    │
 │  Agent 运行时 harness/    │                      │          │             │          │
 │    委派落地 → 本地 Task    │                      │     PostgreSQL        文件卷       │
 │  本地 SQLite + 资料库      │                      └──────────────────────────────────┘
 └──────────────────────────┘                                  ▲
 浏览器（管理员，凭许可登录）────────────────────────────────────┘
```

桌面端只有出站连接，内网与家庭网络都不需要开入站端口。

## 代码地图

| 位置 | 内容 |
| --- | --- |
| `shared/platform/` | 协议契约（zod，桌面端与平台共用）：委派 `delegation.ts`、名片 `botCard.ts`、清单 `exposure.ts`、共享流程 `sharedFlow.ts`、组织设置 `org.ts`、平台事件 `events.ts`、请求体 `requests.ts`、桌面端视图 `view.ts`、名录 `directory.ts`、周报 `report.ts`、控制台事件 `consoleEvents.ts` |
| `platform/server/` | 平台服务端（Hono + Drizzle + PostgreSQL）：`http.ts` 装配、`admission.ts` 准入、`auth.ts` 认证与限速、`sse.ts` 事件流、`delegations.ts` / `deliver.ts` / `delegationVerdict.ts` / `delegationConfirmations.ts` 委派、`directory.ts` 名录与清单、`flows.ts` 流程库、`files.ts` 附件、`usage.ts` 用量、`console.ts` 控制台 API、`jobs.ts` 定时任务、`reports.ts` 周报、`bus.ts` 进程内事件扇出、`db/schema.ts` 表结构、`store/` 数据访问 |
| `platform/console/` | 管理控制台（React + Vite + Tailwind），构建进 `platform/server/console/dist`，由服务端托管在 `/console` |
| `platform/deploy/` | `Dockerfile`、`compose.yaml`、`Caddyfile` |
| `platform/desktop/` | 管理端桌面壳（Tauri 2）的工程骨架，见[其说明](../../platform/desktop/README.md) |
| `electron/platformStore.ts` | `platform.bin` 的读写：文件存在即插件已安装 |
| `electron/platformLink.ts` | 连接生命周期：准入轮询、事件流、重连退避、事件位置续传、对账、清单同步、偏好 |
| `electron/platformClient.ts`、`platformAdmission.ts`、`platformEvents.ts`、`platformSync.ts`、`platformFiles.ts`、`platformUsage.ts` | HTTP 客户端、准入申请与轮询、事件白名单分发、名片对账、附件上传下载、用量汇总上报 |
| `electron/platformFacade.ts`、`platformHandlers.ts`、`butlerDefaults.ts` | 给 Agent 运行时用的连接面、桥方法（名片组装、结论投递）、平台管家的默认角色 |
| `harness/delegations.ts`、`delegationRouting.ts`、`delegationTools.ts` | 委派落地（下载附件、路由、起本地任务、回传、对账）、路由箱与路由工具、平台任务专属工具 |
| `harness/platformTools.ts` | 平台管家与管理 Bot 的聊天工具 |
| `src/platform/` | 平台面板：对话框与五个页签、发起委派、委派详情、状态 reducer |
| `src/chat/DelegationRequestLine.tsx` | 平台管家聊天里的路由卡 |
| `shared/strings/{zh,en}/platform.ts`、`console.ts` | 平台域与控制台的中英文文案 |

## 对既有代码的改动

### 给平台开的接缝

每一处都有「未安装即原样」的默认值。

| 文件 | 改动 |
| --- | --- |
| `harness/agent.ts` | `HarnessOptions.platformLink`（可选）：插件没装时它返回 `null`。新增一种只有路由工具的聊天轮次，用来接待刚到的委派 |
| `harness/butler.ts` | 平台管家的创建与移除；harness 对外的 `createButler` / `removeButler` 在这里 |
| `harness/tasks.ts` | `TaskRunnerOptions.platform`：`source` 为 `platform` 的任务把状态与结论交给平台，其余任务走原路径；任务超时计时可以暂停与恢复 |
| `harness/types.ts` | `Task.source` 多一种 `platform`（带委派 id 与发起人） |
| `harness/prompt.ts` | 任务提示词末尾可加一段「这条任务来自平台」；聊天每轮末尾的系统记录可多一节「待路由的平台委派」 |
| `shared/bridge.ts` | Entry 多两种（`delegation-request` 路由卡、`delegation-run` 开工留痕）；事件多 7 个（6 个平台事件与 `bot-deleted`）；桥方法多 25 个 |
| `electron/handlers.ts`、`preload.ts`、`main.ts`、`notifications.ts` | 装配平台各部件；每个桥方法一条 IPC；窗口加载完后重发平台快照；平台通知在窗口失焦时弹系统通知 |
| `src/App.tsx`、`useHarness.ts`、`harnessState.ts`、`sidebar/SidebarRail.tsx` | 平台域的状态与对话框；图标栏的平台入口（带未读角标） |
| `src/chat/`、`src/island/`、`src/ui/` | 聊天里的路由卡与开工留痕；平台通知进岛；新增几个图标与零件 |
| `src/demo/demoBridge.ts`、`src/remote/remoteBridge.ts` | 平台方法在浏览器演示与手机端不可调用 |
| `shared/flow.ts`、`shared/attachment.ts` | 流程可记「来自流程库的哪个版本」；`safeName` 上提到 `shared` 供两端使用 |

### 随本次提交的修正

这几处与平台没有直接关系，一并提交：

| 文件 | 改动 |
| --- | --- |
| `harness/command.ts` | Windows 上装有 Git for Windows 时，`run_command` 用它的 bash 执行——Bot 写的命令是 POSIX 语法，`cmd.exe` 会吞掉或改坏 |
| `harness/mcp.ts` | Windows 上 MCP 服务的命令不存在时，也能报成「命令未安装」而不是一句看不懂的连接错误 |
| `harness/workspace.ts` | 资料库路径里的分隔符一律是 `/`（这些路径会进模型输入、面板和链接） |
| `shared/newId.ts` | id 的随机段改用加密随机数；id 会出现在 URL 和审计记录里，不该能被猜到 |
| `harness/command.test.ts`、`mcp.test.ts`、`skillSource.test.ts`、`tarball.test.ts`、`workspace.test.ts` | 在 Windows 上也能通过 |

### 工程配置

- `package.json`：三个脚本（`platform:console`、`platform:build`、`platform`）；运行时依赖多 `hono`、`@hono/node-server`、`drizzle-orm`、`postgres`，开发依赖多 `drizzle-kit`。这些依赖只有平台服务端用到，桌面端的应用包里不包含它们。
- `tsconfig.node.json`：类型检查覆盖 `platform/`（控制台有自己的 `tsconfig`）。
- `biome.json`、`.gitignore`：排除构建产物与本地数据目录。
- `conventions.test.ts`：`platform` 只能依赖 `shared`；`Schema.parseAsync` 之前必须先 `await` 请求（zod 4 不会等 Promise）。
- `AGENTS.md`：术语表登记平台域的词。

## 构建、运行、测试

```sh
npm run platform:console   # 只构建控制台
npm run platform:build     # 构建服务端与控制台，产出 dist-platform/
npm run platform           # 构建后启动服务端（默认 8787 端口，数据在 platform-data/）
```

部署步骤见[部署](./部署.md)。

测试全部在 `npm run check` 里，不需要数据库就能跑完。与平台相关的测试文件：

| 文件 | 覆盖 |
| --- | --- |
| `shared/platform/platform.test.ts` | 契约样例、委派状态机的合法与非法迁移 |
| `harness/delegations.test.ts`、`harness/platformTools.test.ts` | 委派落地、路由箱、开工、回传、对账、执行中确认的等待与超时、管家的工具 |
| `harness/agent.test.ts`、`prompt.test.ts` | 平台任务在 Agent 里的接线：谁拿到哪些工具、提示词的顺序、未安装时不发平台工具 |
| `electron/platformStore.test.ts`、`butlerDefaults.test.ts`、`platformFacade.test.ts` | `platform.bin` 的读写、管家的默认角色、连接面 |
| `src/platform/*.test.tsx` | 接入向导、发起委派、平台对话框 |

两份测试连真实环境，环境不在时自动跳过：

- `platform/server/delegations.live.test.ts` 连 PostgreSQL，库名由 `PLATFORM_TEST_DATABASE_URL` 指定；全量并发跑时它可能因为连接超时被跳过，要确认它真的跑了，单独执行一遍。
- `electron/platformLink.live.test.ts` 连一个正在运行的服务端（`PLATFORM_TEST_URL`）；带许可的那一半还要 `PLATFORM_TEST_LICENSE`。

## 已知限制

- 一个人卸载之后，或者被管理员停用再启用之后，不能用原来的名字重新接入：平台保留了他的用户，而用户名不允许重复。他只能换一个名字接入，得到一个新的身份，旧身份一直留在名录里显示离线。控制台没有删除用户或改名的入口。
- 停用一个成员会撤销他的全部许可；启用只恢复状态，不发还许可，他同样要重新接入。
- 离线时发起委派不会在本机排队，请求直接失败并显示原因。
- 共享库只有流程。技能仍然是在本机装给某个 Bot。
- 备份与恢复只覆盖数据目录，平台凭据不在其中。换一台电脑恢复备份后要重新接入，得到的是一个新的平台身份。
- 平台不发版、不自动更新：升级就是重新构建服务端镜像。
- `platform/desktop/`（管理端桌面壳）只是工程骨架，尚未接通控制台，也没有构建验证过。

## 文档

- [技术架构](./技术架构.md)：组件、协议、状态机、数据模型、安全与可靠性
- [部署](./部署.md)：配置项、本地开发、Docker Compose、升级与备份
- [功能说明](./功能说明.md)：现有功能按模块逐项列出，含组织设置一览
- [使用手册](./使用手册.md)：管理员与成员各怎么用
- [项目管理设计](./项目管理设计.md)：项目管理模块的方案（未实施）：概念、流程、数据模型与分期

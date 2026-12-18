# 管理端桌面壳（Tauri 2）

把管理控制台装成一个桌面应用的工程骨架，位于 `platform/desktop/`。控制台本身在浏览器里已经完整可用，这个壳是可选的。

## 现状

这是一个**未完成的骨架**：

- 只有一个窗口和一个托盘图标（点托盘显示并聚焦窗口）。Rust 部分没有任何业务逻辑。
- 窗口打开的是空白页。还没有接入「填写平台地址、加载服务端托管的 `/console`」这一步。
- 目录里没有 `package.json` 与 `Cargo.lock`，没有构建过。

设计意图是：壳里零业务逻辑，窗口直接加载平台服务端托管的 `/console`（与 API 同源，控制台随服务端更新即时生效）；远程页面能触达壳的动作只有三个——发系统通知、设托盘角标、打开外链，由 `capabilities/console-shell.json` 白名单限制，新能力默认不给。

## 构建（补齐后）

需要 Rust 工具链（rustup，MSVC target）与 Node。

```sh
cd platform/desktop
npm install            # @tauri-apps/cli
npx tauri build        # 产出安装包；开发用 npx tauri dev
```

## 结构

- `tauri.conf.json`：窗口与打包配置（Windows、macOS、Linux 三个目标）。
- `capabilities/console-shell.json`：壳能力白名单。
- `src-tauri/`：Rust 部分，只有托盘。

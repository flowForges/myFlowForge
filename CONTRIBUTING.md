# 参与开发

欢迎提交 issue 与 PR。项目采用测试驱动开发，提交改动时请同时添加或更新相应测试，并确保 `npm test` 与 `npm run typecheck` 通过。

## 从源码运行

**环境要求：** macOS 11+ / Windows 10+ / 主流 Linux 发行版，Node.js ≥ 20，git，以及至少一个已安装并登录的编码 CLI。

```bash
git clone https://github.com/flowForges/myFlowForge.git
cd myFlowForge
npm install
npm run dev          # 开发模式，渲染层热更新
```

| 命令 | 说明 |
|------|------|
| `npm run dev` | 以开发模式启动（热更新） |
| `npm test` | 运行完整测试套件（Vitest） |
| `npm run typecheck` | 检查主进程与渲染层两套 tsconfig |
| `npm run build` | 生产构建 |
| `npm run dist:mac-all` | 同时打包 Intel 与 Apple 芯片 `.dmg` |
| `npm run dist:win` | 打包 Windows x64 安装程序 |
| `npm run check:daemon` | 端到端验证无头 daemon |

移动端位于 `mobile/`（Expo / React Native），中转服务位于 `relay/`，各自有独立的 `package.json`。

构建产物输出到 `release/`。修改 `src/main/**` 后需要完全重启 Electron，热更新只作用于渲染层。

## 技术栈

| 类别 | 技术 |
|------|------|
| 桌面外壳 | [Electron](https://www.electronjs.org/) 42 · [electron-vite](https://electron-vite.org/) |
| 界面 | [React](https://react.dev/) 19 · TypeScript 6 |
| 移动端 | [Expo](https://expo.dev/) · [React Native](https://reactnative.dev/) |
| 终端 | [xterm.js](https://xtermjs.org/) · [node-pty](https://github.com/microsoft/node-pty) |
| Agent 桥接 | [Model Context Protocol SDK](https://modelcontextprotocol.io/) |
| 进程控制 | [execa](https://github.com/sindresorhus/execa) |
| 数据校验 | [zod](https://zod.dev/) |
| 文件监听 | [chokidar](https://github.com/paulmillr/chokidar) |
| 测试 | [Vitest](https://vitest.dev/) · Testing Library |
| 打包 | [electron-builder](https://www.electron.build/) |

## 项目结构

```
src/
├── main/              # Electron 主进程
│   ├── agents/        # CLI 适配器、provider 注册表、探测与权限
│   ├── run/           # 工作流引擎：阶段、审批、扇出、hook、交接
│   ├── chat/          # 工作区对话、队列与记忆
│   ├── mcp/           # Forge MCP 服务器（agent → 应用的桥接）
│   ├── remote/        # 远程主机：直连 / SSH / 中转、路由、端到端加密信道
│   ├── daemon/        # 无头 daemon 与终端二维码配对
│   ├── bot/           # 机器人桥（钉钉 / Telegram / 飞书）
│   ├── plugins/       # 插件宿主、目录、调度与扩展点
│   ├── sessionImport/ # 原生会话扫描与导入
│   ├── usage/         # 各家额度适配
│   ├── pet/           # 桌面宠物窗口
│   └── ...            # git、文件系统、终端、更新、监听、窗口、外观
├── renderer/          # React 界面（视图、组件、设置、主题、宠物）
├── preload/           # 上下文隔离的 IPC 桥
└── shared/            # 跨进程共享的类型与纯逻辑
mobile/                # iOS 与安卓客户端（Expo / React Native）
relay/                 # 端到端加密中转（Node 或 Cloudflare Worker）
```

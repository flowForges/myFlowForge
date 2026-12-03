<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**多 Agent 管理 App，支持多端互相连接**

支持 Claude Code、Codex、Cursor、Gemini 等 14 个编码 agent，直接调用原生 CLI。<br/>
桌面端 macOS / Windows，服务端 Linux，手机端 iOS / Android。

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=下载&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**下载**](#下载) · [**核心亮点**](#核心亮点) · [**功能详解**](#功能详解) · [**支持的 agent**](#支持的-agent) · [**参与开发**](CONTRIBUTING.md)

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge 工作区" width="92%" />

</div>

## 核心亮点

<table>
<tr>
<td width="50%" valign="top">

### 原生 agent，不修改

调用本机安装的官方 CLI，使用自己的账号和订阅，不代理请求。CLI 升级后直接可用。

</td>
<td width="50%" valign="top">

### 多端互相连接

支持 Windows、macOS、Linux，iOS 和安卓可以连接。各端共用同一套工作区和会话。

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 多模型互相讨论

2–10 个模型讨论同一个问题：分别作答，互相评审，最后由领导者给出结论和分歧。

</td>
<td width="50%" valign="top">

### 多项目、多模型同时开发

一个工作区包含多个仓库，每个仓库可指定不同的 agent 和模型，在独立 worktree 中并行开发。

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Computer Use

agent 操作电脑上的其他应用，不移动鼠标、不抢前台（macOS，Claude Code、Codex）。

</td>
<td width="50%" valign="top">

### Browser Use

agent 操作已登录的 Chrome，会改变页面的动作可逐个批准（Claude Code）。

</td>
</tr>
</table>

## 下载

| 平台 | 安装包（[Releases](https://github.com/flowForges/myFlowForge/releases/latest)） |
|------|------|
| macOS · Apple 芯片 | `myFlowForge-<版本>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<版本>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<版本>-x64-setup.exe` / `-arm64-setup.exe` |
| 安卓 | `myFlowForge-<版本>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) 搜索 **myFlowForge Assistant** |
| Linux 服务器（无界面） | `myFlowForge-daemon-<版本>-linux.tar.gz`，见[部署说明](docs/linux-deploy.md) |

- macOS 包已签名并公证。Windows 包未签名，SmartScreen 提示时选「更多信息 → 仍要运行」。
- iOS 版在中国大陆与欧盟区未上架，可用自己的 Apple ID 从 [`mobile/`](mobile/) 编译安装。

**第一次使用**

1. 装好并登录至少一个编码 CLI，例如 Claude Code 或 Codex。
2. 打开 myFlowForge，新建工作区或打开本地目录。设置里会标出哪些 CLI 可用。
3. 在输入框选 agent 和模型，开始对话。

## 功能详解

### 同一会话切换 agent 和模型

每一轮都可以重选 agent、模型和权限档，切换后保留之前的对话。一家额度用完，可以换另一家继续。

- **插话**：agent 运行时发送的消息会排队，点「插话」可并入当前这一轮，不中断执行（Claude Code、Codex）。
- **与官方 App 互通会话**：Claude、Codex 官方 App 里的会话可以「在 myFlowForge 继续」，这边的会话也能「在 Codex / Claude 中继续」，两边是同一个会话。

### 多端互相连接

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS 上的会话" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows 上的同一会话" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone 上的同一会话" /></td>
</tr>
</table>

同一个会话在 macOS、Windows 和手机上同步。

| 设备 | 能做什么 |
|---|---|
| **macOS · Windows** | 完整桌面端；可以连接别的机器，也可以被连接 |
| **Linux** | 无界面服务端，agent、仓库、终端都在服务器上，从桌面或手机操作 |
| **iOS · 安卓** | 实时看对话与改动、发消息、批权限、审方案、在讨论中插话、切换主机 |

| 连接方式 | 适合 |
|---|---|
| **局域网直连** | 同一网络，令牌鉴权 |
| **SSH** | 已有 SSH 登录，不用多开端口 |
| **端到端加密中转** | 两台机器不能互通；中转只转发密文，可[自行部署](relay/README.md) |

每台设备单独配对、可随时移除。也可以在钉钉、Telegram、飞书里审批和发起对话。

### AI 共商：多模型互相讨论

```mermaid
flowchart LR
    Q[问题] --> A1[Claude Code] & A2[Codex] & A3[Gemini]
    A1 & A2 & A3 --> C[互相评审 · 多轮] --> R[结论 · 候选方案 · 分歧]
    U([用户插话、追问]) -.-> C
```

- 最多 10 位讨论方，各自指定 agent 与模型；可按固定轮数，也可**讨论到共识**。
- 可以附上项目代码、文件和未提交的改动；讨论方只有**只读**权限，不会修改代码。
- 每轮结束后可暂停补充，也可随时结束并输出结论。
- 可参与讨论：Claude Code、Codex、Gemini、Qwen、Copilot、qoder、Pi、opencode、Trae、Kimi。

### 多项目、多模型同时开发

```mermaid
flowchart LR
    A[需求] --> B[方案] --> C{{人工审批}}
    C --> D1[前端仓库 · Claude Code] & D2[后端仓库 · Codex] & D3[SDK 仓库 · Cursor]
    D1 & D2 & D3 --> E[测试] --> F[评审]
    C -. 打回 .-> B
```

- **并行开发**：每个仓库一个 agent，各自在独立的 git worktree 里工作，共同遵循同一份已批准的方案。
- **按阶段选模型**：每个阶段单独指定 agent、模型和权限；阶段可增删、重排、跳过，存成模板复用。
- **人工确认**：方案可通过、打回或提问；确认后才进入下一阶段。
- **多视角评审**：评审阶段可由多个 agent 从不同角度评审，合并成一份报告。
- **阶段 Hook**：阶段之间自动拉代码、跑 lint、发通知，失败时选择重试、跳过或中止。

### 操作电脑和浏览器

| | Computer Use（电脑操作） | Browser Use（浏览器操作） |
|---|---|---|
| **操作对象** | 电脑上的其他应用 | 你的 Chrome，沿用已登录的账号 |
| **方式** | 优先通过应用控件操作，不移动鼠标、不抢前台；找不到控件时用截图加坐标 | 通过 Claude 的 Chrome 扩展操作网页 |
| **支持的 agent** | Claude Code、Codex（需完全访问） | Claude Code |
| **平台** | macOS | 装有 Chrome 和 Claude 扩展的电脑 |
| **授权** | 关闭 / 每次询问 / 放行，在屏幕顶部的浮窗里批准 | 关闭 / 每次询问 / 放行（需完全访问） |

- 两者默认关闭，在输入框旁按会话开启。
- Computer Use 拦截密码类应用和系统设置，操作终端和浏览器每次都要批准；按 <kbd>⌃⌥⌘Esc</kbd> 急停。读到的界面内容和截图会发给所用模型；首次使用需授权屏幕录制和辅助功能。

<details>
<summary><b>更多功能</b></summary>

<br/>

| | |
|---|---|
| **权限档** | 只读审阅 / 自动（工作区）/ 完全访问，按会话或阶段设置 |
| **文件与改动** | 文件树、语法高亮预览、diff，汇总多个仓库的改动 |
| **内置终端** | 真实 pty；连远程主机时运行在远程机器上 |
| **额度与用量** | 各家剩余额度与重置时间，按工作区、agent、日期统计 |
| **MCP 与技能** | 查看和授权各 CLI 的 MCP 服务器，从市场安装技能 |
| **斜杠命令** | 输入 `/` 列出本机实际存在的命令、技能与工作流 |
| **会话导入** | 只读扫描 Claude Code、Codex、Cursor、qoder 的历史会话 |
| **记忆** | 按工作区保存笔记，供 agent 读取 |
| **桌面宠物** | 实时反映运行状态、弹出确认；兼容 Codex 宠物 |
| **外观** | 多套皮肤、强调色与壁纸，支持自定义图片 |
| **图片与可视化** | 本地图片直接显示；HTML 片段可渲染为卡片和图示（默认关闭） |

</details>

## 支持的 agent

**Claude Code · Codex · Cursor · Gemini · qoder · opencode · Qwen · Copilot · Pi · Kimi · Reasonix · Trae · Antigravity · DeepSeek**

<details>
<summary><b>各 agent 的能力对照</b></summary>

<br/>

| Agent | 对话 | 工作流 | 原生续聊 | MCP | 模型 |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | 从 CLI 读取 |
| **Codex** | ✅ | ✅ | ✅ | ✅ | 从 CLI 读取 |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | 从 CLI 读取 |
| **qoder** | ✅ | ✅ | ✅ | ✅ | 读取 + 自定义 |
| **opencode** | ✅ | ✅ | ✅ | ✅ | 多厂商网关 |
| **Gemini** | ✅ | ✅ | — | ✅ | 预置列表 |
| **Qwen** | ✅ | ✅ | — | ✅ | 预置列表 |
| **Copilot** | ✅ | ✅ | — | ✅ | 预置列表 |
| **Pi** | ✅ | ✅ | — | — | 账号默认 / 自定义 |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | 账号默认（`/model` 或 `trae_cli.yaml`） |
| **Antigravity** | ✅ | ✅ | ✅ | — | 通过 `agy models` 刷新 |
| **DeepSeek** | ✅ | ✅ | — | — | 账号默认 |

「原生续聊」的 agent 沿用自己的会话历史，其余由 myFlowForge 重建上下文。

> **DeepSeek** 指 DeepSeek Harness（`npm install -g @deepseek-ai/dsh`）。myFlowForge 使用其 `headless` profile，三档权限分别对应 `read-only` / `workspace-write` / `danger-full-access`。API key 可通过 `dsh web`（Models 页）或环境变量 `DEEPSEEK_API_KEY` 配置。
>
> **Trae**（字节跳动 TraeCode CLI）不在 npm 上发布，需通过官方 `install.sh` 安装到 `~/.local/bin` 并加入 PATH。若需在工作流中无人值守地修改文件，请运行 `traecli config edit` 设置 `permission_mode: bypass_permissions`。

</details>

## 隐私

不保存你的 agent 账号，不代理模型请求；agent 由官方 CLI 直接连接各自的服务。详见 [PRIVACY.md](PRIVACY.md)。

## 参与

个人维护，持续开发中。欢迎提 [issue](https://github.com/flowForges/myFlowForge/issues) 和 PR，构建与开发说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

[MIT License](LICENSE) © 2026 zghua · 友情链接：[LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

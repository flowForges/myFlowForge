<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**多 Agent 管理 App，支持多端互相连接**

支持Claude Code、Codex、Cursor、Gemini 等 14 个 原生agent<br/>
支持 macOS / Windows / Linux / iOS / Android 多端

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=下载&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**下载**](#下载) · [**主要功能**](#主要功能) · [**支持的 agent**](#支持的-agent) · [**参与开发**](CONTRIBUTING.md)

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge 工作区" width="92%" />

</div>

## 主要功能

<p align="center"><img src="assets/features.zh-CN.svg" alt="myFlowForge 功能总览" width="100%" /></p>

### 原生 Agent

- 直接调用本机的 CLI，不修改 agent
- 使用自己的账号和订阅
- 支持 14 个 agent：Claude Code、Codex、Cursor、Gemini、qoder 等
- 同一个会话可以切换 agent 和模型
- 支持继续 Claude、Codex 官方 App 的会话

### 多端连接

- 桌面端：Windows、macOS
- 服务端：Linux
- 手机端：iOS、安卓
- 连接方式：局域网、SSH、中转（端到端加密，可[自己部署](relay/README.md)）
- 机器人：钉钉、飞书、Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### 多模型讨论

- 最多 10 个模型讨论同一个问题
- 可以设置讨论轮数，或者讨论到达成共识
- 讨论过程中可以插话
- 讨论结束后输出结论和不同意见
- 只读，不修改代码

### 多项目开发

- 一个工作区支持多个项目
- 不同项目可以用不同的 agent 和模型，同时开发
- 每个项目使用独立的 git worktree
- 支持工作流：需求、方案、开发、测试、评审，步骤可以自定义
- 方案需要审批，通过后才开始开发

### Computer Use / Browser Use

- Computer Use：操作 macOS 上的应用，支持 Claude Code、Codex
- Browser Use：操作 Chrome，支持 Claude Code，需要安装 Claude 的 Chrome 扩展
- 默认关闭，可以设置每次询问
- 急停快捷键：<kbd>⌃⌥⌘Esc</kbd>（Computer Use）

### 其他

- 消息排队、插话
- 额度和用量查看
- 文件树、diff、内置终端
- MCP 服务器、技能管理
- 会话导入
- 工作流 Hook
- 桌面宠物，兼容 Codex 宠物
- 主题、壁纸

## 下载

| 平台 | 安装包（[Releases](https://github.com/flowForges/myFlowForge/releases/latest)） |
|------|------|
| macOS · Apple 芯片 | `myFlowForge-<版本>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<版本>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<版本>-x64-setup.exe` / `-arm64-setup.exe` |
| 安卓 | `myFlowForge-<版本>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) 搜索 **myFlowForge Assistant** |
| Linux 服务器（无界面） | `myFlowForge-daemon-<版本>-linux.tar.gz`，见[部署说明](docs/linux-deploy.md) |

- 使用前需要安装并登录至少一个 CLI
- Windows 包未签名，SmartScreen 提示时选「更多信息 → 仍要运行」
- iOS 未在中国大陆和欧盟上架，可以从 [`mobile/`](mobile/) 自行编译

## 支持的 agent

Claude Code、Codex、Cursor、Gemini、qoder、opencode、Qwen、Copilot、Pi、Kimi、Reasonix、Trae、Antigravity、DeepSeek。

<details>
<summary>各 agent 支持情况</summary>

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

> **DeepSeek** 指 DeepSeek Harness（`npm install -g @deepseek-ai/dsh`）。myFlowForge 使用其 `headless` profile，三档权限分别对应 `read-only` / `workspace-write` / `danger-full-access`。API key 可通过 `dsh web`（Models 页）或环境变量 `DEEPSEEK_API_KEY` 配置。
>
> **Trae**（字节跳动 TraeCode CLI）不在 npm 上发布，需通过官方 `install.sh` 安装到 `~/.local/bin` 并加入 PATH。若需在工作流中无人值守地修改文件，请运行 `traecli config edit` 设置 `permission_mode: bypass_permissions`。

</details>

## 参与开发

欢迎提 [issue](https://github.com/flowForges/myFlowForge/issues) 和 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT License](LICENSE) © 2026 zghua

[隐私政策](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

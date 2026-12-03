<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**多 Agent 管理 App，支持多端互相连接**

Claude Code、Codex、Cursor、Gemini 等 14 个 agent，装了哪个用哪个。<br/>
macOS / Windows / Linux / iOS / Android

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=下载&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**下载**](#下载) · [**主要功能**](#主要功能) · [**支持的 agent**](#支持的-agent) · [**参与开发**](CONTRIBUTING.md)

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge 工作区" width="92%" />

</div>

## 主要功能

### 用的是原生 agent

myFlowForge 调的就是你电脑上装的那个 CLI，登录的账号、订阅、配置都是你原来的。我没改 agent，也没在中间代理请求，CLI 更新了这边跟着用。

每发一条消息都可以换 agent、换模型。Claude 额度用完了，切到 Codex 接着聊，前面的内容它看得到。

Codex 和 Claude 官方 App 里的会话也能拿到这边继续，聊完还能在官方 App 里接着聊。

### 多端连接

Windows、macOS 有桌面端，Linux 装服务端，iOS 和安卓装手机端。代码和 agent 跑在一台机器上，其他设备连上去用。

比如家里的电脑跑着任务，路上用手机看进度、点一下权限确认；或者在笔记本上直接操作 Linux 服务器上的项目。

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

同一个局域网直接连，或者走 SSH。两台机器互相访问不到就走中转，内容端到端加密，中转服务器看不到，也可以[自己部署](relay/README.md)。不想装手机端的话，钉钉、Telegram、飞书也能接。

### 多个模型一起讨论

输入框里点「AI 共商」，选几个模型（最多 10 个），把问题发出去。它们先各写各的答案，再看别人的答案挑毛病，来回几轮，最后由你指定的领导者写结论。谁不同意、为什么不同意也会写出来。

可以定好讨论几轮，也可以让它们一直讨论到意见一致。中间随时能插话。讨论时它们只能读代码，不能改。

目前能参加讨论的有 Claude Code、Codex、Gemini、Qwen、Copilot、qoder、Pi、opencode、Trae、Kimi。

### 多项目、多模型同时开发

一个工作区可以放好几个仓库。一个需求要同时改前端和后端，就让 Claude Code 写前端、Codex 写后端，两边一起跑，各用各的 git worktree，最后在一个地方看所有改动。

需求大的话可以走工作流，默认是需求、方案、开发、测试、评审几步。方案写完要你同意才会开始写代码，不满意就打回去重写。每一步用哪个 agent、哪个模型自己选，步骤也能增删。

### Computer Use 和 Browser Use

Computer Use 可以操作 Mac 上的其他软件，Claude Code 和 Codex 能用。它优先找界面上的按钮和输入框来操作，一般不会抢你的鼠标。密码类软件和系统设置不让它碰，终端和浏览器每次都会问你，按 <kbd>⌃⌥⌘Esc</kbd> 可以马上停掉。

Browser Use 可以操作你已经登录的 Chrome，目前只有 Claude Code 能用，需要装 Claude 的 Chrome 扩展。

两个默认都是关的，在输入框旁边打开。屏幕和网页内容会发给你正在用的模型。

### 其他

- 排队的消息可以「插话」，不用等这一轮跑完（Claude Code、Codex）
- 查看各家剩余额度和用量
- 文件树、diff、内置终端
- 管理 MCP 服务器，安装技能
- 导入 Claude Code、Codex、Cursor、qoder 的历史会话
- 工作流的步骤之间可以插自己的动作，比如拉代码、跑 lint
- 桌面宠物，能用 Codex 的宠物
- 换皮肤、换壁纸

## 下载

| 平台 | 安装包（[Releases](https://github.com/flowForges/myFlowForge/releases/latest)） |
|------|------|
| macOS · Apple 芯片 | `myFlowForge-<版本>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<版本>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<版本>-x64-setup.exe` / `-arm64-setup.exe` |
| 安卓 | `myFlowForge-<版本>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) 搜索 **myFlowForge Assistant** |
| Linux 服务器（无界面） | `myFlowForge-daemon-<版本>-linux.tar.gz`，见[部署说明](docs/linux-deploy.md) |

macOS 包签过名也公证过。Windows 包没签名，被 SmartScreen 拦了就点「更多信息 → 仍要运行」。

iOS 版没上中国大陆和欧盟区，这两个区可以用自己的 Apple ID 从 [`mobile/`](mobile/) 编译。

至少要先装好并登录一个 CLI，比如 Claude Code 或 Codex，然后新建工作区或打开一个目录就能用。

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

没有「原生续聊」的 agent，由 myFlowForge 把之前的对话带给它。

> **DeepSeek** 指 DeepSeek Harness（`npm install -g @deepseek-ai/dsh`）。myFlowForge 使用其 `headless` profile，三档权限分别对应 `read-only` / `workspace-write` / `danger-full-access`。API key 可通过 `dsh web`（Models 页）或环境变量 `DEEPSEEK_API_KEY` 配置。
>
> **Trae**（字节跳动 TraeCode CLI）不在 npm 上发布，需通过官方 `install.sh` 安装到 `~/.local/bin` 并加入 PATH。若需在工作流中无人值守地修改文件，请运行 `traecli config edit` 设置 `permission_mode: bypass_permissions`。

</details>

## 其他说明

这个项目目前我一个人在维护，有问题提 [issue](https://github.com/flowForges/myFlowForge/issues)，也欢迎 PR。怎么从源码跑起来见 [CONTRIBUTING.md](CONTRIBUTING.md)，隐私说明见 [PRIVACY.md](PRIVACY.md)。

[MIT License](LICENSE) © 2026 zghua

友情链接：[LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

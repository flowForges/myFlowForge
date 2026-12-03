<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**A multi-agent manager that connects across your devices**

14 native agents: Claude Code, Codex, Cursor, Gemini and more<br/>
macOS / Windows / Linux / iOS / Android

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**Download**](#download) · [**Features**](#features) · [**Supported agents**](#supported-agents) · [**Contributing**](CONTRIBUTING.en.md)

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## Features

<p align="center"><img src="assets/features.en.svg" alt="Feature overview" width="100%" /></p>

### Native agents

- Runs the CLIs installed on your machine; the agents are not modified
- Uses your own accounts and subscriptions
- 14 agents: Claude Code, Codex, Cursor, Gemini, qoder and more
- Switch agent and model within the same session
- Continue sessions from the official Claude and Codex apps

### Multi-device

- Desktop: Windows, macOS
- Server: Linux
- Mobile: iOS, Android
- Connection: LAN, SSH, relay (end-to-end encrypted, can be [self-hosted](relay/README.md))
- Bots: DingTalk, Feishu, Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### Multi-model discussion

- Up to 10 models discuss the same question
- Set the number of rounds, or discuss until consensus
- Add your own messages during the discussion
- Ends with a conclusion and the dissenting opinions
- Read-only; code is not changed

### Multi-project development

- Several projects in one workspace
- Each project can use a different agent and model, all at the same time
- Each project has its own git worktree
- Workflow: requirements, design, development, testing, review; steps are customizable
- Development starts only after the design is approved

### Computer Use / Browser Use

- Computer Use: controls macOS apps; Claude Code and Codex
- Browser Use: controls Chrome; Claude Code, requires the Claude extension for Chrome
- Off by default; can be set to ask every time
- Emergency stop: <kbd>⌃⌥⌘Esc</kbd> (Computer Use)

### Other

- Message queue and interjecting into a running turn
- Quota and usage
- File tree, diff, built-in terminal
- MCP servers and skills
- Session import
- Workflow hooks
- Desktop pet, compatible with Codex pets
- Themes and wallpapers

## Download

| Platform | Installer ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · Apple silicon | `myFlowForge-<version>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<version>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<version>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<version>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · search for **myFlowForge Assistant** |
| Linux server (headless) | `myFlowForge-daemon-<version>-linux.tar.gz` · see the [deployment guide](docs/linux-deploy.md) |

- At least one CLI must be installed and logged in
- The Windows installer is unsigned; if SmartScreen warns, choose "More info → Run anyway"
- The iOS app is not available in mainland China or the EU; you can build it from [`mobile/`](mobile/)

## Supported agents

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>What each agent supports</summary>

<br/>

| Agent | Chat | Workflow | Native resume | MCP | Models |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | Read from CLI |
| **Codex** | ✅ | ✅ | ✅ | ✅ | Read from CLI |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | Read from CLI |
| **qoder** | ✅ | ✅ | ✅ | ✅ | Read + custom |
| **opencode** | ✅ | ✅ | ✅ | ✅ | Multi-vendor gateway |
| **Gemini** | ✅ | ✅ | — | ✅ | Preset list |
| **Qwen** | ✅ | ✅ | — | ✅ | Preset list |
| **Copilot** | ✅ | ✅ | — | ✅ | Preset list |
| **Pi** | ✅ | ✅ | — | — | Account default / custom |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | Account default (`/model` or `trae_cli.yaml`) |
| **Antigravity** | ✅ | ✅ | ✅ | — | Refreshed via `agy models` |
| **DeepSeek** | ✅ | ✅ | — | — | Account default |

> **DeepSeek** refers to DeepSeek Harness (`npm install -g @deepseek-ai/dsh`). myFlowForge uses its `headless` profile, and the three permission levels map to `read-only` / `workspace-write` / `danger-full-access`. The API key can be configured via `dsh web` (Models page) or the `DEEPSEEK_API_KEY` environment variable.
>
> **Trae** (ByteDance's TraeCode CLI) is not published on npm. Install it with the official `install.sh` into `~/.local/bin` and add that directory to PATH. To let it modify files unattended in workflows, run `traecli config edit` and set `permission_mode: bypass_permissions`.

</details>

## Contributing

[Issues](https://github.com/flowForges/myFlowForge/issues) and PRs are welcome. See [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## License

[MIT License](LICENSE) © 2026 zghua

[Privacy policy](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

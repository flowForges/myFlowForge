<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**Verwaltung mehrerer Agents, verbunden über alle Geräte**

14 native Agents: Claude Code, Codex, Cursor, Gemini und weitere<br/>
macOS / Windows / Linux / iOS / Android

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**Download**](#download) · [**Funktionen**](#funktionen) · [**Unterstützte Agents**](#unterstützte-agents) · [**Mitwirken**](CONTRIBUTING.en.md)

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch**

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## Funktionen

<p align="center"><img src="assets/features.de.svg" alt="Funktionsübersicht" width="100%" /></p>

### Native Agents

- Ruft die lokal installierten CLIs auf; die Agents werden nicht verändert
- Verwendet die eigenen Konten und Abos
- 14 Agents: Claude Code, Codex, Cursor, Gemini, qoder und weitere
- Agent und Modell in derselben Sitzung wechseln
- Sitzungen aus den offiziellen Claude- und Codex-Apps fortsetzen

### Mehrere Geräte

- Desktop: Windows, macOS
- Server: Linux
- Mobil: iOS, Android
- Verbindung: LAN, SSH, Relay (Ende-zu-Ende-verschlüsselt, [selbst betreibbar](relay/README.md))
- Bots: DingTalk, Feishu, Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### Diskussion mehrerer Modelle

- Bis zu 10 Modelle diskutieren dieselbe Frage
- Anzahl der Runden einstellbar, oder Diskussion bis zum Konsens
- Eigene Beiträge während der Diskussion möglich
- Am Ende stehen ein Ergebnis und die abweichenden Meinungen
- Nur lesend; Code wird nicht verändert

### Entwicklung mehrerer Projekte

- Mehrere Projekte in einem Arbeitsbereich
- Jedes Projekt kann gleichzeitig einen anderen Agent und ein anderes Modell nutzen
- Jedes Projekt hat einen eigenen git worktree
- Workflow: Anforderungen, Entwurf, Entwicklung, Tests, Review; Schritte anpassbar
- Die Entwicklung beginnt erst nach Freigabe des Entwurfs

### Computer Use / Browser Use

- Computer Use: steuert macOS-Apps; Claude Code und Codex
- Browser Use: steuert Chrome; Claude Code, benötigt die Claude-Erweiterung für Chrome
- Standardmäßig aus; Nachfrage bei jeder Aktion einstellbar
- Notstopp: <kbd>⌃⌥⌘Esc</kbd> (Computer Use)

### Weiteres

- Nachrichtenwarteschlange, Einwurf während eines laufenden Durchgangs
- Kontingente und Nutzung
- Dateibaum, Diff, integriertes Terminal
- MCP-Server und Skills
- Sitzungsimport
- Workflow-Hooks
- Desktop-Haustier, kompatibel mit Codex-Haustieren
- Designs und Hintergrundbilder

## Download

| Plattform | Installationsdatei ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · Apple Silicon | `myFlowForge-<Version>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<Version>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<Version>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<Version>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · nach **myFlowForge Assistant** suchen |
| Linux-Server (ohne Oberfläche) | `myFlowForge-daemon-<Version>-linux.tar.gz` · siehe [Anleitung](docs/linux-deploy.md) |

- Mindestens eine CLI muss installiert und angemeldet sein
- Das Windows-Installationsprogramm ist nicht signiert; bei einer SmartScreen-Warnung „Weitere Informationen → Trotzdem ausführen“ wählen
- Die iOS-App ist in Festlandchina und der EU nicht verfügbar; sie lässt sich aus [`mobile/`](mobile/) bauen

## Unterstützte Agents

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>Unterstützung je Agent</summary>

<br/>

| Agent | Gespräch | Workflow | Native Fortsetzung | MCP | Modelle |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | Aus der CLI gelesen |
| **Codex** | ✅ | ✅ | ✅ | ✅ | Aus der CLI gelesen |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | Aus der CLI gelesen |
| **qoder** | ✅ | ✅ | ✅ | ✅ | Gelesen + benutzerdefiniert |
| **opencode** | ✅ | ✅ | ✅ | ✅ | Gateway für mehrere Anbieter |
| **Gemini** | ✅ | ✅ | — | ✅ | Vorgegebene Liste |
| **Qwen** | ✅ | ✅ | — | ✅ | Vorgegebene Liste |
| **Copilot** | ✅ | ✅ | — | ✅ | Vorgegebene Liste |
| **Pi** | ✅ | ✅ | — | — | Kontostandard / benutzerdefiniert |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | Kontostandard (`/model` oder `trae_cli.yaml`) |
| **Antigravity** | ✅ | ✅ | ✅ | — | Aktualisiert über `agy models` |
| **DeepSeek** | ✅ | ✅ | — | — | Kontostandard |

> **DeepSeek** bezeichnet DeepSeek Harness (`npm install -g @deepseek-ai/dsh`). myFlowForge verwendet dessen Profil `headless`; die drei Berechtigungsstufen entsprechen `read-only` / `workspace-write` / `danger-full-access`. Der API-Schlüssel lässt sich über `dsh web` (Seite Models) oder die Umgebungsvariable `DEEPSEEK_API_KEY` konfigurieren.
>
> **Trae** (TraeCode CLI von ByteDance) wird nicht über npm veröffentlicht. Es muss über das offizielle `install.sh` nach `~/.local/bin` installiert und dem PATH hinzugefügt werden. Sollen in einem Workflow Dateien unbeaufsichtigt geändert werden, führen Sie `traecli config edit` aus und setzen Sie `permission_mode: bypass_permissions`.

</details>

## Mitwirken

[Issues](https://github.com/flowForges/myFlowForge/issues) und PRs sind willkommen. Siehe [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## Lizenz

[MIT License](LICENSE) © 2026 zghua

[Datenschutz](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**Gestionnaire multi-agents, connecté entre vos appareils**

14 agents natifs : Claude Code, Codex, Cursor, Gemini et d'autres<br/>
macOS / Windows / Linux / iOS / Android

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**Téléchargement**](#téléchargement) · [**Fonctionnalités**](#fonctionnalités) · [**Agents pris en charge**](#agents-pris-en-charge) · [**Contribuer**](CONTRIBUTING.en.md)

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## Fonctionnalités

<p align="center"><img src="assets/features.fr.svg" alt="Vue d'ensemble" width="100%" /></p>

### Agents natifs

- Lance les CLI installés sur votre machine ; les agents ne sont pas modifiés
- Utilise vos propres comptes et abonnements
- 14 agents : Claude Code, Codex, Cursor, Gemini, qoder et d'autres
- Changement d'agent et de modèle dans la même session
- Reprise des sessions des apps officielles Claude et Codex

### Multi-appareils

- Bureau : Windows, macOS
- Serveur : Linux
- Mobile : iOS, Android
- Connexion : réseau local, SSH, relais (chiffré de bout en bout, [auto-hébergeable](relay/README.md))
- Bots : DingTalk, Feishu, Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### Discussion entre modèles

- Jusqu'à 10 modèles discutent de la même question
- Nombre de tours réglable, ou discussion jusqu'au consensus
- Vous pouvez intervenir pendant la discussion
- Se termine par une conclusion et les avis divergents
- Lecture seule ; le code n'est pas modifié

### Développement multi-projets

- Plusieurs projets dans un même espace de travail
- Chaque projet peut utiliser un agent et un modèle différents, en même temps
- Chaque projet a son propre git worktree
- Workflow : besoins, conception, développement, tests, revue ; étapes personnalisables
- Le développement ne commence qu'après validation de la conception

### Computer Use / Browser Use

- Computer Use : contrôle les apps macOS ; Claude Code et Codex
- Browser Use : contrôle Chrome ; Claude Code, nécessite l'extension Claude pour Chrome
- Désactivé par défaut ; peut être réglé pour demander à chaque fois
- Arrêt d'urgence : <kbd>⌃⌥⌘Esc</kbd> (Computer Use)

### Autres

- File d'attente des messages, intervention pendant un tour en cours
- Quotas et consommation
- Arborescence de fichiers, diff, terminal intégré
- Serveurs MCP et skills
- Import de sessions
- Hooks de workflow
- Animal de bureau, compatible avec ceux de Codex
- Thèmes et fonds d'écran

## Téléchargement

| Plateforme | Installateur ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · puce Apple | `myFlowForge-<version>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<version>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<version>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<version>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · recherchez **myFlowForge Assistant** |
| Serveur Linux (sans interface) | `myFlowForge-daemon-<version>-linux.tar.gz` · voir le [guide de déploiement](docs/linux-deploy.md) |

- Au moins un CLI doit être installé et connecté
- L'installateur Windows n'est pas signé ; si SmartScreen s'affiche, choisissez « Informations complémentaires → Exécuter quand même »
- L'app iOS n'est pas disponible en Chine continentale ni dans l'UE ; elle peut être compilée depuis [`mobile/`](mobile/)

## Agents pris en charge

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>Ce que chaque agent prend en charge</summary>

<br/>

| Agent | Conversation | Workflow | Reprise native | MCP | Modèles |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | Lus depuis la CLI |
| **Codex** | ✅ | ✅ | ✅ | ✅ | Lus depuis la CLI |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | Lus depuis la CLI |
| **qoder** | ✅ | ✅ | ✅ | ✅ | Lus + personnalisés |
| **opencode** | ✅ | ✅ | ✅ | ✅ | Passerelle multi-fournisseurs |
| **Gemini** | ✅ | ✅ | — | ✅ | Liste prédéfinie |
| **Qwen** | ✅ | ✅ | — | ✅ | Liste prédéfinie |
| **Copilot** | ✅ | ✅ | — | ✅ | Liste prédéfinie |
| **Pi** | ✅ | ✅ | — | — | Défaut du compte / personnalisés |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | Défaut du compte (`/model` ou `trae_cli.yaml`) |
| **Antigravity** | ✅ | ✅ | ✅ | — | Actualisés via `agy models` |
| **DeepSeek** | ✅ | ✅ | — | — | Défaut du compte |

> **DeepSeek** désigne DeepSeek Harness (`npm install -g @deepseek-ai/dsh`). myFlowForge utilise son profil `headless`, et les trois niveaux d'autorisation correspondent respectivement à `read-only` / `workspace-write` / `danger-full-access`. La clé API se configure via `dsh web` (page Models) ou la variable d'environnement `DEEPSEEK_API_KEY`.
>
> **Trae** (TraeCode CLI de ByteDance) n'est pas publié sur npm. Il doit être installé dans `~/.local/bin` via le script officiel `install.sh`, puis ajouté au PATH. Pour qu'il modifie des fichiers sans supervision dans un workflow, exécutez `traecli config edit` et définissez `permission_mode: bypass_permissions`.

</details>

## Contribuer

Les [issues](https://github.com/flowForges/myFlowForge/issues) et PR sont les bienvenues. Voir [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## Licence

[MIT License](LICENSE) © 2026 zghua

[Politique de confidentialité](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

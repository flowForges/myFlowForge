<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**Gestor de varios agentes que se conecta entre tus dispositivos**

14 agentes nativos: Claude Code, Codex, Cursor, Gemini y más<br/>
macOS / Windows / Linux / iOS / Android

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**Descarga**](#descarga) · [**Funciones**](#funciones) · [**Agentes compatibles**](#agentes-compatibles) · [**Contribuir**](CONTRIBUTING.en.md)

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## Funciones

<p align="center"><img src="assets/features.es.svg" alt="Resumen de funciones" width="100%" /></p>

### Agentes nativos

- Ejecuta los CLI instalados en tu equipo; no modifica los agentes
- Usa tus propias cuentas y suscripciones
- 14 agentes: Claude Code, Codex, Cursor, Gemini, qoder y más
- Cambia de agente y de modelo en la misma sesión
- Continúa sesiones de las apps oficiales de Claude y Codex

### Varios dispositivos

- Escritorio: Windows, macOS
- Servidor: Linux
- Móvil: iOS, Android
- Conexión: LAN, SSH, relay (cifrado de extremo a extremo, se puede [autoalojar](relay/README.md))
- Bots: DingTalk, Feishu, Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### Debate entre modelos

- Hasta 10 modelos debaten la misma pregunta
- Número de rondas configurable, o debate hasta llegar a un consenso
- Puedes intervenir durante el debate
- Termina con una conclusión y las opiniones discrepantes
- Solo lectura; no cambia el código

### Desarrollo de varios proyectos

- Varios proyectos en un mismo espacio de trabajo
- Cada proyecto puede usar un agente y un modelo distintos, al mismo tiempo
- Cada proyecto tiene su propio git worktree
- Flujo de trabajo: requisitos, diseño, desarrollo, pruebas y revisión; pasos personalizables
- El desarrollo empieza solo cuando se aprueba el diseño

### Computer Use / Browser Use

- Computer Use: controla apps de macOS; Claude Code y Codex
- Browser Use: controla Chrome; Claude Code, requiere la extensión de Claude para Chrome
- Desactivado por defecto; se puede configurar para preguntar cada vez
- Parada de emergencia: <kbd>⌃⌥⌘Esc</kbd> (Computer Use)

### Otras funciones

- Cola de mensajes e intervención durante un turno en curso
- Cuotas y uso
- Árbol de archivos, diff y terminal integrado
- Servidores MCP y skills
- Importación de sesiones
- Hooks de flujo de trabajo
- Mascota de escritorio, compatible con las de Codex
- Temas y fondos

## Descarga

| Plataforma | Instalador ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · Apple Silicon | `myFlowForge-<versión>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<versión>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<versión>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<versión>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · busca **myFlowForge Assistant** |
| Servidor Linux (sin interfaz) | `myFlowForge-daemon-<versión>-linux.tar.gz` · consulta la [guía de despliegue](docs/linux-deploy.md) |

- Es necesario tener al menos un CLI instalado y con la sesión iniciada
- El instalador de Windows no está firmado; si aparece SmartScreen, elige «Más información → Ejecutar de todas formas»
- La app de iOS no está disponible en China continental ni en la UE; se puede compilar desde [`mobile/`](mobile/)

## Agentes compatibles

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>Qué admite cada agente</summary>

<br/>

| Agente | Chat | Flujo de trabajo | Reanudación nativa | MCP | Modelos |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | Leídos de la CLI |
| **Codex** | ✅ | ✅ | ✅ | ✅ | Leídos de la CLI |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | Leídos de la CLI |
| **qoder** | ✅ | ✅ | ✅ | ✅ | Leídos + personalizados |
| **opencode** | ✅ | ✅ | ✅ | ✅ | Pasarela multiproveedor |
| **Gemini** | ✅ | ✅ | — | ✅ | Lista predefinida |
| **Qwen** | ✅ | ✅ | — | ✅ | Lista predefinida |
| **Copilot** | ✅ | ✅ | — | ✅ | Lista predefinida |
| **Pi** | ✅ | ✅ | — | — | Predeterminado de la cuenta / personalizado |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | Predeterminado de la cuenta (`/model` o `trae_cli.yaml`) |
| **Antigravity** | ✅ | ✅ | ✅ | — | Actualizados con `agy models` |
| **DeepSeek** | ✅ | ✅ | — | — | Predeterminado de la cuenta |

> **DeepSeek** se refiere a DeepSeek Harness (`npm install -g @deepseek-ai/dsh`). myFlowForge usa su profile `headless`, y los tres niveles de permisos corresponden a `read-only` / `workspace-write` / `danger-full-access`. La API key se puede configurar mediante `dsh web` (página Models) o la variable de entorno `DEEPSEEK_API_KEY`.
>
> **Trae** (TraeCode CLI de ByteDance) no se publica en npm; debe instalarse con el `install.sh` oficial en `~/.local/bin` y añadirse al PATH. Para que modifique archivos sin supervisión dentro de un flujo de trabajo, ejecuta `traecli config edit` y establece `permission_mode: bypass_permissions`.

</details>

## Contribuir

Se aceptan [issues](https://github.com/flowForges/myFlowForge/issues) y PR. Consulta [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## Licencia

[MIT License](LICENSE) © 2026 zghua

[Política de privacidad](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

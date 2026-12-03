<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**여러 Agent를 관리하고 여러 기기에서 연결하는 앱**

Claude Code, Codex, Cursor, Gemini 등 14개 네이티브 agent 지원<br/>
macOS / Windows / Linux / iOS / Android 지원

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**다운로드**](#다운로드) · [**주요 기능**](#주요-기능) · [**지원 agent**](#지원-agent) · [**개발 참여**](CONTRIBUTING.en.md)

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## 주요 기능

<p align="center"><img src="assets/features.ko.svg" alt="기능 개요" width="100%" /></p>

### 네이티브 Agent

- 로컬 CLI를 직접 호출하며 agent를 수정하지 않음
- 자신의 계정과 구독 사용
- 14개 agent 지원: Claude Code, Codex, Cursor, Gemini, qoder 등
- 같은 세션에서 agent와 모델 전환
- Claude, Codex 공식 앱의 세션 이어가기

### 멀티 디바이스 연결

- 데스크톱: Windows, macOS
- 서버: Linux
- 모바일: iOS, Android
- 연결 방식: LAN, SSH, 릴레이(종단 간 암호화, [직접 배포](relay/README.md) 가능)
- 봇: DingTalk, Feishu, Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### 멀티 모델 토론

- 최대 10개 모델이 같은 문제를 토론
- 라운드 수 지정 또는 합의에 이를 때까지 토론
- 토론 중 의견 추가 가능
- 종료 후 결론과 다른 의견 출력
- 읽기 전용, 코드를 수정하지 않음

### 멀티 프로젝트 개발

- 하나의 워크스페이스에 여러 프로젝트
- 프로젝트마다 다른 agent와 모델로 동시에 개발
- 프로젝트마다 독립된 git worktree 사용
- 워크플로: 요구사항, 설계, 개발, 테스트, 리뷰. 단계는 사용자 지정 가능
- 설계가 승인된 후 개발 시작

### Computer Use / Browser Use

- Computer Use: macOS 앱 조작, Claude Code와 Codex 지원
- Browser Use: Chrome 조작, Claude Code 지원, Claude Chrome 확장 프로그램 필요
- 기본값은 꺼짐, 매번 확인으로 설정 가능
- 긴급 정지: <kbd>⌃⌥⌘Esc</kbd> (Computer Use)

### 기타

- 메시지 대기열, 실행 중 끼어들기
- 한도와 사용량 확인
- 파일 트리, diff, 내장 터미널
- MCP 서버, 스킬 관리
- 세션 가져오기
- 워크플로 Hook
- 데스크톱 펫, Codex 펫 호환
- 테마, 배경화면

## 다운로드

| 플랫폼 | 설치 파일 ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · Apple Silicon | `myFlowForge-<버전>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<버전>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<버전>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<버전>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · **myFlowForge Assistant** 검색 |
| Linux 서버(화면 없음) | `myFlowForge-daemon-<버전>-linux.tar.gz` · [배포 안내](docs/linux-deploy.md) 참고 |

- CLI를 하나 이상 설치하고 로그인해야 합니다
- Windows 설치 파일은 서명되지 않았습니다. SmartScreen 경고가 나오면 "추가 정보 → 실행"을 선택하세요
- iOS 앱은 중국 본토와 EU에는 출시되지 않았으며 [`mobile/`](mobile/)에서 직접 빌드할 수 있습니다

## 지원 agent

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>agent별 지원 현황</summary>

<br/>

| Agent | 대화 | 워크플로 | 네이티브 이어하기 | MCP | 모델 |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | CLI에서 읽기 |
| **Codex** | ✅ | ✅ | ✅ | ✅ | CLI에서 읽기 |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | CLI에서 읽기 |
| **qoder** | ✅ | ✅ | ✅ | ✅ | 읽기 + 사용자 정의 |
| **opencode** | ✅ | ✅ | ✅ | ✅ | 다중 벤더 게이트웨이 |
| **Gemini** | ✅ | ✅ | — | ✅ | 사전 정의 목록 |
| **Qwen** | ✅ | ✅ | — | ✅ | 사전 정의 목록 |
| **Copilot** | ✅ | ✅ | — | ✅ | 사전 정의 목록 |
| **Pi** | ✅ | ✅ | — | — | 계정 기본값 / 사용자 정의 |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | 계정 기본값(`/model` 또는 `trae_cli.yaml`) |
| **Antigravity** | ✅ | ✅ | ✅ | — | `agy models`로 갱신 |
| **DeepSeek** | ✅ | ✅ | — | — | 계정 기본값 |

> **DeepSeek**은 DeepSeek Harness(`npm install -g @deepseek-ai/dsh`)를 가리킵니다. myFlowForge는 그 `headless` profile을 사용하며, 세 가지 권한 모드는 각각 `read-only` / `workspace-write` / `danger-full-access`에 대응합니다. API key는 `dsh web`(Models 페이지) 또는 환경 변수 `DEEPSEEK_API_KEY`로 설정할 수 있습니다.
>
> **Trae**(ByteDance TraeCode CLI)는 npm으로 배포되지 않으므로, 공식 `install.sh`를 통해 `~/.local/bin`에 설치하고 PATH에 추가해야 합니다. 워크플로에서 사람의 개입 없이 파일을 수정하게 하려면 `traecli config edit`을 실행하여 `permission_mode: bypass_permissions`를 설정하십시오.

</details>

## 개발 참여

[issue](https://github.com/flowForges/myFlowForge/issues)와 PR을 환영합니다. [CONTRIBUTING.en.md](CONTRIBUTING.en.md)를 참고하세요.

## 라이선스

[MIT License](LICENSE) © 2026 zghua

[개인정보 처리방침](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

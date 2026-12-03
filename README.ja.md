<div align="center">

<img src="build/icon.png" alt="myFlowForge" width="112" height="112" />

# myFlowForge

**複数の Agent を管理し、複数の端末からつながるアプリ**

Claude Code、Codex、Cursor、Gemini など 14 のネイティブ agent に対応<br/>
macOS / Windows / Linux / iOS / Android に対応

[![Release](https://img.shields.io/github/v/release/flowForges/myFlowForge?label=release&color=2ea44f)](https://github.com/flowForges/myFlowForge/releases/latest)
![Platform](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux%20·%20iOS%20·%20Android-444)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[**ダウンロード**](#ダウンロード) · [**主な機能**](#主な機能) · [**対応 agent**](#対応-agent) · [**開発に参加**](CONTRIBUTING.en.md)

[简体中文](README.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

<br/>

<img src="assets/screenshots/main.png" alt="myFlowForge" width="92%" />

</div>

## 主な機能

<p align="center"><img src="assets/features.ja.svg" alt="機能一覧" width="100%" /></p>

### ネイティブ Agent

- ローカルの CLI を直接呼び出し、agent は変更しない
- 自分のアカウントとサブスクリプションを使用
- 14 の agent に対応：Claude Code、Codex、Cursor、Gemini、qoder など
- 同じセッション内で agent とモデルを切り替え可能
- Claude、Codex 公式アプリのセッションを継続可能

### マルチデバイス接続

- デスクトップ：Windows、macOS
- サーバー：Linux
- モバイル：iOS、Android
- 接続方法：LAN、SSH、リレー（エンドツーエンド暗号化、[セルフホスト](relay/README.md)可）
- ボット：DingTalk、Feishu、Telegram

<table>
<tr>
<td width="40%"><img src="assets/screenshots/devices-mac.jpg" alt="macOS" /></td>
<td width="40%"><img src="assets/screenshots/devices-win.jpg" alt="Windows" /></td>
<td width="20%"><img src="assets/screenshots/devices-ios.jpg" alt="iPhone" /></td>
</tr>
</table>

### マルチモデル討論

- 最大 10 モデルで同じ問題を討論
- ラウンド数を指定、または合意に達するまで討論
- 討論の途中で発言可能
- 終了後に結論と異なる意見を出力
- 読み取り専用、コードは変更しない

### マルチプロジェクト開発

- 1 つのワークスペースに複数のプロジェクト
- プロジェクトごとに異なる agent とモデルで同時に開発
- プロジェクトごとに独立した git worktree
- ワークフロー：要件、設計、開発、テスト、レビュー。ステップはカスタマイズ可能
- 設計が承認されてから開発を開始

### Computer Use / Browser Use

- Computer Use：macOS のアプリを操作。Claude Code、Codex に対応
- Browser Use：Chrome を操作。Claude Code に対応、Claude の Chrome 拡張機能が必要
- 既定でオフ、毎回確認に設定可能
- 緊急停止：<kbd>⌃⌥⌘Esc</kbd>（Computer Use）

### その他

- メッセージの待機列、実行中の割り込み
- クォータと使用量の表示
- ファイルツリー、diff、内蔵ターミナル
- MCP サーバー、スキルの管理
- セッションのインポート
- ワークフロー Hook
- デスクトップペット、Codex のペットに対応
- テーマ、壁紙

## ダウンロード

| プラットフォーム | インストーラー ([Releases](https://github.com/flowForges/myFlowForge/releases/latest)) |
|------|------|
| macOS · Apple シリコン | `myFlowForge-<バージョン>-arm64.dmg` |
| macOS · Intel | `myFlowForge-<バージョン>.dmg` |
| Windows · x64 / ARM | `myFlowForge-<バージョン>-x64-setup.exe` / `-arm64-setup.exe` |
| Android | `myFlowForge-<バージョン>.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6812357643) · **myFlowForge Assistant** で検索 |
| Linux サーバー（画面なし） | `myFlowForge-daemon-<バージョン>-linux.tar.gz` · [デプロイ手順](docs/linux-deploy.md)を参照 |

- CLI を 1 つ以上インストールし、ログインしておく必要があります
- Windows 版は未署名です。SmartScreen が表示されたら「詳細情報 → 実行」を選択してください
- iOS 版は中国本土と EU では未公開です。[`mobile/`](mobile/) からビルドできます

## 対応 agent

Claude Code, Codex, Cursor, Gemini, qoder, opencode, Qwen, Copilot, Pi, Kimi, Reasonix, Trae, Antigravity, DeepSeek

<details>
<summary>各 agent の対応状況</summary>

<br/>

| Agent | 会話 | ワークフロー | ネイティブ再開 | MCP | モデル |
|------|:----:|:------:|:--------:|:---:|------|
| **Claude Code** | ✅ | ✅ | ✅ | ✅ | CLI から読み取り |
| **Codex** | ✅ | ✅ | ✅ | ✅ | CLI から読み取り |
| **Cursor** | ✅ | ✅ | ✅ | ✅ | CLI から読み取り |
| **qoder** | ✅ | ✅ | ✅ | ✅ | 読み取り + カスタム |
| **opencode** | ✅ | ✅ | ✅ | ✅ | マルチベンダーゲートウェイ |
| **Gemini** | ✅ | ✅ | — | ✅ | プリセット一覧 |
| **Qwen** | ✅ | ✅ | — | ✅ | プリセット一覧 |
| **Copilot** | ✅ | ✅ | — | ✅ | プリセット一覧 |
| **Pi** | ✅ | ✅ | — | — | アカウントのデフォルト / カスタム |
| **Kimi** | ✅ | ✅ | — | — | kimi-k2.5 · 256K |
| **Reasonix** | ✅ | ✅ | — | — | deepseek-flash / reasoner |
| **Trae** | ✅ | ✅ | — | — | アカウントのデフォルト（`/model` または `trae_cli.yaml`） |
| **Antigravity** | ✅ | ✅ | ✅ | — | `agy models` で更新 |
| **DeepSeek** | ✅ | ✅ | — | — | アカウントのデフォルト |

> **DeepSeek** は DeepSeek Harness（`npm install -g @deepseek-ai/dsh`）を指します。myFlowForge はその `headless` profile を使用し、3 段階の権限はそれぞれ `read-only` / `workspace-write` / `danger-full-access` に対応します。API key は `dsh web`（Models ページ）または環境変数 `DEEPSEEK_API_KEY` で設定できます。
>
> **Trae**（ByteDance の TraeCode CLI）は npm では公開されていないため、公式の `install.sh` で `~/.local/bin` にインストールし、PATH に追加する必要があります。ワークフローで無人のままファイルを変更させる場合は、`traecli config edit` を実行して `permission_mode: bypass_permissions` を設定してください。

</details>

## 開発に参加

[issue](https://github.com/flowForges/myFlowForge/issues) と PR を歓迎します。[CONTRIBUTING.en.md](CONTRIBUTING.en.md) を参照してください。

## ライセンス

[MIT License](LICENSE) © 2026 zghua

[プライバシーポリシー](PRIVACY.md) · [LINUX DO](https://linux.do/latest) · [V2EX](https://www.v2ex.com/)

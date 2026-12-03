# Contributing

Issues and PRs are welcome. The project follows test-driven development; when submitting changes, please add or update the corresponding tests and make sure `npm test` and `npm run typecheck` pass.

## Running from source

**Requirements:** macOS 11+ / Windows 10+ / a mainstream Linux distribution, Node.js ≥ 20, git, and at least one coding CLI that is installed and signed in.

```bash
git clone https://github.com/flowForges/myFlowForge.git
cd myFlowForge
npm install
npm run dev          # development mode, hot reload for the renderer
```

| Command | Description |
|------|------|
| `npm run dev` | Start in development mode (hot reload) |
| `npm test` | Run the full test suite (Vitest) |
| `npm run typecheck` | Check both the main-process and renderer tsconfigs |
| `npm run build` | Production build |
| `npm run dist:mac-all` | Package both Intel and Apple silicon `.dmg` files |
| `npm run dist:win` | Package the Windows x64 installer |
| `npm run check:daemon` | End-to-end verification of the headless daemon |

The mobile app is in `mobile/` (Expo / React Native) and the relay service is in `relay/`, each with its own `package.json`.

Build output goes to `release/`. After changing `src/main/**`, Electron must be fully restarted; hot reload only applies to the renderer.

## Tech stack

| Category | Technology |
|------|------|
| Desktop shell | [Electron](https://www.electronjs.org/) 42 · [electron-vite](https://electron-vite.org/) |
| UI | [React](https://react.dev/) 19 · TypeScript 6 |
| Mobile | [Expo](https://expo.dev/) · [React Native](https://reactnative.dev/) |
| Terminal | [xterm.js](https://xtermjs.org/) · [node-pty](https://github.com/microsoft/node-pty) |
| Agent bridge | [Model Context Protocol SDK](https://modelcontextprotocol.io/) |
| Process control | [execa](https://github.com/sindresorhus/execa) |
| Data validation | [zod](https://zod.dev/) |
| File watching | [chokidar](https://github.com/paulmillr/chokidar) |
| Testing | [Vitest](https://vitest.dev/) · Testing Library |
| Packaging | [electron-builder](https://www.electron.build/) |

## Project structure

```
src/
├── main/              # Electron main process
│   ├── agents/        # CLI adapters, provider registry, detection and permissions
│   ├── run/           # Workflow engine: stages, approvals, fan-out, hooks, handoff
│   ├── chat/          # Workspace conversations, queue and memory
│   ├── mcp/           # Forge MCP server (agent → app bridge)
│   ├── remote/        # Remote hosts: direct / SSH / relay, routing, E2E encrypted channel
│   ├── daemon/        # Headless daemon and terminal QR code pairing
│   ├── bot/           # Bot bridge (DingTalk / Telegram / Feishu)
│   ├── plugins/       # Plugin host, catalog, scheduling and extension points
│   ├── sessionImport/ # Native session scanning and import
│   ├── usage/         # Per-provider quota adapters
│   ├── pet/           # Desktop pet window
│   └── ...            # git, file system, terminal, updates, watching, windows, appearance
├── renderer/          # React UI (views, components, settings, themes, pets)
├── preload/           # Context-isolated IPC bridge
└── shared/            # Types and pure logic shared across processes
mobile/                # iOS and Android clients (Expo / React Native)
relay/                 # End-to-end encrypted relay (Node or Cloudflare Worker)
```

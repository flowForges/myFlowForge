import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { buildSysDirName, buildTestFlag } from './src/main/config/sysDirName'
import { MAIN_CHUNK_DIR } from './src/main/agents/mainEntry'

const defineStr = (v: string | undefined) => (v ? JSON.stringify(v) : 'undefined')

export default defineConfig({
  main: {
    // Side-by-side test package (scripts/build-mac-test.sh): MFF_SYS_DIR_NAME=.myFlowForge-test names the data dir;
    // MFF_TEST_BUILD=1 turns self-update off and needs MFF_SYS_DIR_NAME. Both unset -> the release build, unchanged.
    define: {
      __MFF_SYS_DIR_NAME__: defineStr(buildSysDirName(process.env.MFF_SYS_DIR_NAME)),
      __MFF_TEST_BUILD__: JSON.stringify(buildTestFlag(process.env.MFF_TEST_BUILD, process.env.MFF_SYS_DIR_NAME)),
    },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          forgeMcp: resolve('src/main/mcp/forgeMcp.ts'),
          // 无头 daemon 入口(第二期 B)。跟 index 装载同一份核心,只是宿主能力换成无头实现。
          daemon: resolve('src/main/daemon/index.ts'),
          // PATH shim 的运行时。★必须是**独立入口**:它不跑在 Electron 主进程里,而是被 shim 脚本
          // 以 `electron --run-as-node agentShim.js <命令名> …` 单独拉起,跑在 agent 的环境中。
          agentShim: resolve('src/main/agents/shim/shimMain.ts'),
        },
        // mainEntryPath finds out/main/<entry>.js from code in this directory; pinned here, checked after every build
        output: { chunkFileNames: `${MAIN_CHUNK_DIR}/[name]-[hash].js` },
      },
    },
    resolve: { alias: { '@shared': resolve('src/shared') } },
  },
  preload: { build: { outDir: 'out/preload' }, resolve: { alias: { '@shared': resolve('src/shared') } } },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: { outDir: 'out/renderer', rollupOptions: { input: { index: resolve('src/renderer/index.html'), pet: resolve('src/renderer/pet.html'), cuOverlay: resolve('src/renderer/cu-overlay.html'), shot: resolve('src/renderer/shot.html') } } }
  }
})

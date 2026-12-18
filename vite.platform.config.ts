import { builtinModules } from 'node:module'
import { defineConfig } from 'vite'

// 平台服务端打包成 CJS：运行时只带 dist-platform 与 db/migrations，不需要 TS。
// hono、drizzle、postgres 是纯 JS 包，与 electron 不同，这里直接内联，产物开箱即用。
export default defineConfig({
  build: {
    outDir: 'dist-platform',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: true,
    ssr: true,
    rollupOptions: {
      input: { main: 'platform/server/main.ts' },
      external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { format: 'es', entryFileNames: 'main.js' }, // main.ts 用顶层 await 迁移数据库，必须 ESM
    },
  },
})

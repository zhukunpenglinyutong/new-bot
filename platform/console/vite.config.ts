import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 控制台构建进 platform/server/console/dist，由平台服务托管（同一进程，不单独部署）。
export default defineConfig({
  root: __dirname,
  base: '/console/', // 由平台服务挂载在 /console/ 下，资源路径要跟着走
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.resolve(__dirname, '../server/console/dist'),
    emptyOutDir: true,
  },
})

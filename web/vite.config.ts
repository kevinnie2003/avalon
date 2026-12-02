import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 部署到 GitHub Pages 时网站在 /avalon/ 下面，由部署流程传 BASE_PATH 进来；本机开发还是 /
// 规则和协议在仓库根目录的 shared/，网页和中转共用
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
})

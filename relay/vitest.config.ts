// 中转的自动测试：在本机模拟的 Workers 运行环境里开房间、连 WebSocket、调账号和战绩接口（npm test）
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: { bindings: { PEPPER: 'test-pepper', TEST_MIGRATIONS: await readD1Migrations('./migrations') } },
    })),
  ],
  test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000 },
})

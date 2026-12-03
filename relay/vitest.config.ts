// 中转的自动测试：在本机模拟的 Workers 运行环境里开房间、连 WebSocket、调账号和战绩接口（npm test）
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { readFileSync } from 'node:fs'

// 测试用的假 Google 公钥，签名用的私钥在测试里
const testKey = JSON.parse(readFileSync('./test/google-test-key.json', 'utf8')) as { public: object }

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: { bindings: { PEPPER: 'test-pepper', GOOGLE_JWKS: JSON.stringify({ keys: [testKey.public] }), TEST_MIGRATIONS: await readD1Migrations('./migrations') } },
    })),
  ],
  test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000 },
})

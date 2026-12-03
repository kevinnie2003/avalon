# 阿瓦隆

线下《阿瓦隆》的手机网页，每人一台手机。网址 https://kevinnie2003.github.io/avalon/

## 和用户交流

- 一律用中文，简短，少用破折号。段落不要在句子中间手动换行。
- 只有用户说“提交推送”时才 commit 和 push。推送后 CI 自动部署，不用手动 `wrangler deploy`。

## 目录

- `shared/`：规则引擎和协议，网页和中转共用（直接按相对路径 import，不是 npm 包）。
  - `engine.ts` 事件溯源的纯函数引擎，`view.ts` 按座位裁剪出每个人能看的视图，`config.ts` 人数配置，`roles.ts` 角色，`stats.ts` 战绩统计，`protocol.ts` 消息格式。
  - 测试在 `test/rules.test.ts`。
- `relay/`：Cloudflare Workers。每个房间一个 Durable Object（`room.ts`），账号和战绩在 D1（`auth.ts`、`games.ts`，表结构在 `migrations/`）。
  - 测试在 `test/`，包括“拿不到别人身份和任务票”“战绩只返回自己能看的”。
- `web/`：Vite + React + TypeScript + zustand，hash 路由（`nav.ts`）。界面在 `src/screens/`，共用组件在 `src/ui/kit.tsx`，样式全在 `src/styles.css`。

## 安全要求（不能破）

- 只用 Google 登录，没有密码。中转验 ID token（签名、iss、aud、exp），用户键是 HMAC(PEPPER, "google:"+sub)；库里不存 sub 原文、邮箱、Google 名字和头像。昵称自己起、能改，账号能自己删（打过的局留着但解除关联）。会话、认领令牌只存 SHA-256。
- 客户端 ID 在 `shared/src/protocol.ts` 的 `GOOGLE_CLIENT_ID`，Google Cloud 项目 `avalon-login-516620`，已发布。同意屏幕要求的隐私说明是 `web/public/privacy.html`，改存储内容时一起改。不需要也不要记客户端密钥。
- 日志里不写个人信息，不存 IP。
- 隐藏信息只由服务器发给该看的人，前端拿不到别人的身份和任务票；战绩接口只返回自己能看的。改这些地方要补测试。

## 常用命令

```bash
cd shared && npm run typecheck && npm test
cd relay && npm run dev                      # http://localhost:8788，要 .dev.vars 里有 PEPPER
cd relay && npm run typecheck && npm test
cd web && npm run dev                        # 网页在 localhost 上会自动连 8788
cd web && npm run lint && npm test && npm run build
```

桌面版 Claude 的预览配置在 `.claude/launch.json`：`web`（5190）、`web-lan`（5191）、`relay`（8788）。

## 部署

- `.github/workflows/deploy.yml`：先跑 shared 测试；改了 `relay/` 就跑测试、`wrangler d1 migrations apply --remote`、`wrangler deploy`；改了 `web/` 就 lint、测试、打包发到 Pages。改 `shared/` 两个都发。推送后用 `gh run watch` 确认。
- 仓库 Secrets：`CLOUDFLARE_API_TOKEN`（Workers 和 D1 编辑权限）。Variables：`CLOUDFLARE_ACCOUNT_ID`、`RELAY_URL`。
- 中转名 `avalon-relay`，数据库 `avalon-db`。PEPPER 已用 `wrangler secret put PEPPER` 存好，换了它所有人的账号都会对不上，不要动。

## 测试的经验

- 多人流程用 ws 机器人入座，在浏览器里用 375 宽度看手机效果。
- 开发服务器热更新后偶尔留着旧的报错，刷新页面就好。
- 中转测试用 `relay/test/google-test-key.json` 里的假 RSA 密钥签 Google token（`helpers.ts` 的 `googleToken`、`signIn`），公钥经 `GOOGLE_JWKS` 绑定传进去，线上没有这个绑定。
- 本地看登录后的界面：往本地 D1 插一个用户和会话（token 存 SHA-256），把原 token 放进 localStorage 的 `avalon.session`。真的 Google 登录只能本人点。

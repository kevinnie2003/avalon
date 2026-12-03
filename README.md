# 阿瓦隆

线下玩《阿瓦隆》用的手机网页。每人一台手机，扫码或输房间号进同一个房间，系统发身份、记录组队投票、收任务牌、处理湖中仙女和王者之剑，最后公布结果。不做语音，也不做匹配，大家坐在一起玩。

网址：https://kevinnie2003.github.io/avalon/

## 有什么

- 5 到 10 人，推荐配置一键套用，也可以自己挑角色：梅林、刺客、派西维尔、莫甘娜、莫德雷德、奥伯伦、兰斯洛特。
- 扩展规则：湖中仙女、王者之剑、提前刺杀。
- 队长选人时大家实时看到，点发车后才投票。投票、任务、查验结果会弹出来，按钮有防连点。
- 首页和游戏里都能打开玩法说明，包括每种人数的配置。
- 用 Google 账号登录后有战绩：总胜率、好坏阵营胜率、每个角色的胜率，每局都能复盘。没登录玩的局，登录后可以认领。

## 隐私和安全

- 身份、任务牌、查验结果只由服务器发给该看的人，网页拿不到别人的。
- 战绩接口只返回自己能看的内容。
- 只用 Google 登录，不存邮箱、头像和 Google 上的名字，Google 账号编号也只存 HMAC 后的值。昵称自己起，账号可以自己删。
- 登录令牌只存哈希。不记 IP，日志里没有个人信息。详见 [隐私说明](https://kevinnie2003.github.io/avalon/privacy.html)。

这些都有测试（`shared/test`、`relay/test`）。

## 本机开发

```bash
cd relay && npm install && npm run dev   # 中转 http://localhost:8788
cd web && npm install && npm run dev     # 网页 http://localhost:5173
```

中转需要 `relay/.dev.vars` 里有一行 `PEPPER=随便一串字`。

## 部署

推到 main 后 GitHub Actions 自动跑测试，然后部署中转（Cloudflare Workers + D1）和网页（GitHub Pages）。见 `.github/workflows/deploy.yml`。

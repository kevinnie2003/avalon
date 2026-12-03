-- 改成只用 Google 登录，不再有用户名和密码。上线前的账号只有测试用的，直接清掉
-- users 只存 HMAC(PEPPER, Google 账号的 sub)，不存 sub 原文、邮箱、头像、Google 上的名字；昵称自己起
PRAGMA defer_foreign_keys = true;

DELETE FROM sessions;
UPDATE game_players SET user_id = NULL;
DROP TABLE login_failures;
DROP TABLE passkeys;
DROP TABLE users;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

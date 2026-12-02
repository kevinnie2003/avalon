-- 第一版：账号、会话、每局的完整记录和每个座位的结果。
-- 以后加功能（同桌战绩、常玩的一群人、AI 复盘、按角色看打法）都从 game_players 和 games.events_json 里算，加新表就行，不改旧数据

-- 账号：不存邮箱、手机号这些个人信息。密码是 PBKDF2 + pepper 的哈希，恢复码只存哈希
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  pw_iter INTEGER NOT NULL,
  recovery_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 登录会话：只存 token 的哈希
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- 连续输错密码（或恢复码）的次数，超过就要等一会儿。不记 IP
CREATE TABLE login_failures (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fails INTEGER NOT NULL,
  locked_until INTEGER NOT NULL
);

-- 通行密钥（以后做免密登录用，先留表）
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- 每局：配置、结果和完整的事件记录（shared/src/engine.ts 的 LoggedEvent[]）
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  player_count INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  winner TEXT NOT NULL,
  end_reason TEXT NOT NULL,
  rules_version INTEGER NOT NULL,
  events_version INTEGER NOT NULL,
  events_json TEXT NOT NULL
);
CREATE INDEX games_ended ON games(ended_at);

-- 每局每个座位：昵称、身份、最后的阵营、输赢、是谁（没登录也没认领是 NULL）
-- claim_hash 是认领码的哈希：没登录的人结束后拿到认领码，登录后用它把这局记到自己名下
CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  team TEXT NOT NULL,
  won INTEGER NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  claim_hash TEXT,
  claim_expires_at INTEGER,
  PRIMARY KEY (game_id, seat)
);
CREATE INDEX game_players_user ON game_players(user_id, game_id);

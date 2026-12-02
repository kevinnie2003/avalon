-- 不再用恢复码：忘了密码没法找回，登录后可以改密码
ALTER TABLE users DROP COLUMN recovery_hash;

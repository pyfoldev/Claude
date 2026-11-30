// Шифрование секретов в базе (токены коннекторов, GitHub, refresh-токен Google): AES-256-GCM, ключ выводится из секрета сервера.
// Формат: «enc1:» + base64(iv|tag|шифртекст). Старые значения без префикса читаются как есть и перешифровываются миграцией при старте.
import crypto from 'node:crypto';
import { config } from './config.js';
import { db } from './db.js';

const key = crypto.hkdfSync('sha256', Buffer.from(config.jwtSecret), Buffer.alloc(0), 'openagent-secretbox-v1', 32);
const PREFIX = 'enc1:';

export function seal(plain) {
  if (plain == null || plain === '') return plain;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
/** Расшифровывает; значение без префикса (старые данные) возвращает как есть; при неверном ключе/порче — null. */
export function unseal(s) {
  if (typeof s !== 'string' || !s.startsWith(PREFIX)) return s;
  try {
    const b = Buffer.from(s.slice(PREFIX.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

/** Строка пользователя с расшифрованным github_token — замена прямого SELECT github_token FROM users. */
export const ghRow = (uid) => { const r = db.prepare('SELECT github_token FROM users WHERE id=?').get(uid); return r ? { github_token: unseal(r.github_token) } : r; };
export const saveGhToken = (uid, token, login) => db.prepare('UPDATE users SET github_token=?, github_login=? WHERE id=?').run(token ? seal(token) : null, login, uid);

/** Разовая миграция: шифрует всё, что ещё лежит открытым текстом. */
export function migrateSecrets() {
  let n = 0;
  const tx = db.transaction(() => {
    for (const r of db.prepare("SELECT id, github_token FROM users WHERE github_token IS NOT NULL AND github_token!='' AND github_token NOT LIKE 'enc1:%'").all()) { db.prepare('UPDATE users SET github_token=? WHERE id=?').run(seal(r.github_token), r.id); n++; }
    for (const r of db.prepare("SELECT user_id, connector, creds FROM integrations WHERE creds NOT LIKE 'enc1:%'").all()) { db.prepare('UPDATE integrations SET creds=? WHERE user_id=? AND connector=?').run(seal(r.creds), r.user_id, r.connector); n++; }
  });
  tx();
  if (n) console.log(`secretbox: зашифровано записей: ${n}`);
  return n;
}

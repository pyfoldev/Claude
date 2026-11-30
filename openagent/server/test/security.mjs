// Тесты защитных мер: симлинки, аргументы git, публикация папок, окружение, подпись вебхука, JWT-секрет. Без сети и модели.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-sec-'));
process.env.DATA_DIR = path.join(tmp, 'data'); process.env.WORKSPACES_DIR = path.join(tmp, 'ws');
delete process.env.JWT_SECRET;
const { config } = await import('../src/config.js');
const { resolvePath, workspaceOf } = await import('../src/workspace.js');
const { checkpointFiles } = await import('../src/checkpoints.js');
const { deploySite } = await import('../src/sites.js');
const { cleanEnv } = await import('../src/envclean.js');
const { deployHook } = await import('../src/deployHook.js');
const { runTool } = await import('../src/tools.js');
const { db, now } = await import('../src/db.js');

// 1. JWT-секрет: без JWT_SECRET генерируется случайный и сохраняется
assert.ok(config.jwtSecret.length >= 32 && !/dev-insecure|change-me/.test(config.jwtSecret), 'секрет должен быть случайным');
assert.equal(fs.readFileSync(path.join(process.env.DATA_DIR, '.jwt_secret'), 'utf8').trim(), config.jwtSecret);

const mk = (email, role) => { const id = db.prepare('INSERT INTO users(email,name,role,created_at) VALUES (?,?,?,?)').run(email, email, role, now()).lastInsertRowid; return db.prepare('SELECT * FROM users WHERE id=?').get(id); };
const owner = mk('o@x.test', 'owner'), guest = mk('g@x.test', 'user');
const ws = workspaceOf(guest.id);

// 2. симлинк внутри папки не-владельца не выводит наружу
const outside = path.join(tmp, 'secret.txt'); fs.writeFileSync(outside, 'top-secret');
fs.symlinkSync(outside, path.join(ws, 'link.txt')); fs.symlinkSync(tmp, path.join(ws, 'dirlink'));
assert.throws(() => resolvePath(guest, 'link.txt'), /вне рабочей папки/);
assert.throws(() => resolvePath(guest, 'dirlink/new.txt'), /вне рабочей папки/);
assert.throws(() => resolvePath(guest, '../x'), /вне рабочей папки/);
fs.writeFileSync(path.join(ws, 'ok.txt'), 'x'); assert.equal(resolvePath(guest, 'ok.txt'), path.join(ws, 'ok.txt'));
assert.doesNotThrow(() => resolvePath(guest, 'new/dir/file.txt'));
assert.doesNotThrow(() => resolvePath(owner, '/etc/hostname'));

// 3. checkpointFiles: хэш не может быть опцией git
assert.deepEqual(checkpointFiles(ws, '--output=/tmp/pwned'), []);
assert.ok(!fs.existsSync('/tmp/pwned'));

// 4. deploySite: не-владелец не публикует папки вне своей рабочей области; .env не копируется
assert.throws(() => deploySite(guest, { name: 'x', dir: tmp }, ws), /вне рабочей папки/);
assert.throws(() => deploySite(guest, { name: 'x', dir: '/etc' }, ws), /вне рабочей папки/);
fs.mkdirSync(path.join(ws, 'site')); fs.writeFileSync(path.join(ws, 'site', 'index.html'), '<h1>hi</h1>'); fs.writeFileSync(path.join(ws, 'site', '.env'), 'SECRET=1');
const r = deploySite(guest, { name: 'ok-site', dir: 'site' }, ws);
const pub = path.join(process.env.DATA_DIR, 'sites', r.slug);
assert.ok(fs.existsSync(path.join(pub, 'index.html')) && !fs.existsSync(path.join(pub, '.env')));
// data:-префикс декодируется корректно
const png = Buffer.from([137, 80, 78, 71, 1, 2, 3]);
const r2 = deploySite(owner, { name: 'img', files: { 'index.html': '<img src=a.png>', 'a.png': `data:image/png;base64,${png.toString('base64')}` } }, ws);
assert.deepEqual(fs.readFileSync(path.join(process.env.DATA_DIR, 'sites', r2.slug, 'a.png')), png);

// 5. окружение: секреты не попадают в shell
const env = cleanEnv({ PATH: '/bin', HOME: '/root', JWT_SECRET: 'a', KIE_API_KEY: 'b', PUTER_AUTH_TOKEN: 'c', GOOGLE_OAUTH_CLIENT_SECRET: 'd', SMTP_PASS: 'e', DEEPGRAM_API_KEY: 'f', LANG: 'C', KEYBOARD: 'us' }, { X: '1' });
assert.deepEqual(Object.keys(env).sort(), ['HOME', 'KEYBOARD', 'LANG', 'PATH', 'X']);
process.env.KIE_API_KEY = 'leak-me';
const out = await runTool(owner, 'bash', { command: 'echo "[$KIE_API_KEY][$JWT_SECRET]"' }, { autonomy: 'auto' });
assert.match(out, /\[\]\[\]/, 'секреты не должны быть видны в bash: ' + out);

// 6. вебхук GitHub: подпись проверяется по СЫРОМУ телу (при JSON-теле раньше всегда 401)
const secret = 's3cret'; let ran = 0;
const app = express(); app.use(express.json({ verify: (q, _s, b) => { q.rawBody = b; } }));
app.post('/hooks/deploy', express.raw({ type: '*/*' }), deployHook({ DEPLOY_WEBHOOK_SECRET: secret, DEPLOY_BRANCH: 'main' }, () => { ran++; }));
const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const body = '{ "ref" : "refs/heads/main",\n  "x":"\\u0416"}';            // нестандартные пробелы/escape: JSON.stringify дал бы другие байты
const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
const res = await fetch(`${base}/hooks/deploy`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig, 'x-github-event': 'push' }, body });
assert.equal(res.status, 202, 'подпись JSON-доставки должна проходить'); assert.equal(ran, 1);
const bad = await fetch(`${base}/hooks/deploy`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00', 'x-github-event': 'push' }, body });
assert.equal(bad.status, 401);
srv.close();
console.log('security: всё прошло'); process.exit(0);

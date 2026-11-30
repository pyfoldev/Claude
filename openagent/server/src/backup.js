// Ежедневная резервная копия базы (консистентный снимок SQLite, пока сервер работает) + хранение последних N копий.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';

const DIR = () => path.resolve(config.dataDir, 'backups');
const KEEP = Math.max(1, +process.env.BACKUP_KEEP || 7);

export async function backupNow() {
  fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 });
  const name = `openagent-${new Date().toISOString().slice(0, 10)}.db`;
  const file = path.join(DIR(), name);
  const tmp = file + '.tmp';
  await db.backup(tmp);
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
  const old = fs.readdirSync(DIR()).filter((n) => /^openagent-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().slice(0, -KEEP);
  for (const n of old) fs.rmSync(path.join(DIR(), n), { force: true });
  return { file, size: fs.statSync(file).size, removed: old.length };
}

/** Первая копия через минуту после старта, дальше раз в сутки. BACKUP=0 выключает. */
export function startBackups() {
  if (process.env.BACKUP === '0') return;
  const run = () => backupNow().then((r) => console.log(`backup: ${r.file} (${Math.round(r.size / 1024)} КБ)`)).catch((e) => console.error('backup failed:', e.message));
  setTimeout(run, 60e3).unref();
  setInterval(run, 24 * 3600e3).unref();
}

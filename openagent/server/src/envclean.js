// Окружение для процессов, которые запускает агент/терминал: без секретов самого сервера.
// Раньше вычищался короткий список ключей — новые провайдеры (KIE, PUTER, GROQ, GOOGLE_OAUTH_CLIENT_SECRET…) утекали в shell.
const SECRET_NAME = /(^|_)(KEY|SECRET|TOKEN|PASS|PASSWORD|PASSWD|CREDENTIALS?|AUTH|COOKIE|DSN|PRIVATE)(_|$)|API_?KEY|ACCESS_?KEY|JWT/i;
const KEEP = new Set(['SSH_AUTH_SOCK', 'GPG_AGENT_INFO', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_SESSION_ID']);

export function cleanEnv(base = process.env, extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v == null || KEEP.has(k)) { if (v != null) env[k] = v; continue; }
    if (SECRET_NAME.test(k)) continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

// Защита от SSRF для инструментов http_request / web_fetch / MCP / коннекторов у НЕ-владельцев: только публичные http(s)-адреса.
// Проверка делается и до запроса, и В МОМЕНТ соединения (lookup-хук) — это закрывает DNS-rebinding, когда имя сначала
// резолвится в публичный адрес, а при самом подключении — во внутренний.
import dns from 'node:dns';
import dnsp from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';

/** Разворачивает любой IPv6 в 8 групп по 16 бит (или null). Понимает «::», IPv4-хвост (::ffff:1.2.3.4) и зону (%eth0). */
function expandV6(ip) {
  let s = ip.toLowerCase().split('%')[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const p = v4[1].split('.').map(Number);
    if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) return null;
    s = s.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const g = [...head, ...Array(fill).fill('0'), ...tail].map((x) => parseInt(x || '0', 16));
  return g.length === 8 && g.every((x) => x >= 0 && x <= 0xffff) ? g : null;
}

function privateV4(a, b, c) {
  return a === 0 || a === 10 || a === 127 || a >= 224                              // «этот» хост, частные, loopback, multicast/reserved/broadcast
    || (a === 100 && b >= 64 && b <= 127)                                          // CGNAT
    || (a === 169 && b === 254)                                                    // link-local, метаданные облака
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && c === 0)                                           // IETF protocol assignments
    || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)   // документационные
    || (a === 198 && (b === 18 || b === 19));                                      // benchmark
}

export function privateIp(ip) {
  ip = String(ip || '');
  if (net.isIPv6(ip)) {
    const g = expandV6(ip);
    if (!g) return true;                                                           // не смогли разобрать — считаем небезопасным
    const [g0, g1, g2, g3, g4, g5, g6, g7] = g;
    if (g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g7 === 1)) return true;           // :: и ::1
    const v4 = (hi, lo) => privateV4(hi >> 8, hi & 255, lo >> 8);
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) return v4(g6, g7);        // ::ffff:a.b.c.d (в любой записи)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true;                  // ::a.b.c.d (устаревший совместимый)
    if (g0 === 0x64 && g1 === 0xff9b) return v4(g6, g7);                                                      // NAT64 64:ff9b::/96
    if (g0 === 0x2002) return v4(g1, g2);                                                                     // 6to4 — внутри зашит IPv4
    if (g0 === 0x2001 && g1 === 0) return true;                                                               // Teredo
    return (g0 & 0xfe00) === 0xfc00 || (g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0 || (g0 & 0xff00) === 0xff00 || (g0 === 0x2001 && g1 === 0xdb8);
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  return privateV4(p[0], p[1], p[2]);
}

const BAD_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home|.*\.corp|metadata\.google\.internal)$/i;

/** Бросает ошибку, если адрес не http(s) или ведёт на внутреннюю сеть/loopback/метаданные облака. Возвращает URL. */
export async function assertPublicUrl(raw) {
  let u; try { u = new URL(String(raw)); } catch { throw new Error('Некорректный URL'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Разрешены только http(s)-адреса');
  if (u.username || u.password) throw new Error('Адрес с логином/паролем запрещён');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (BAD_HOST.test(host)) throw new Error('Внутренние адреса запрещены');
  const ips = net.isIP(host) ? [host] : (await dnsp.lookup(host, { all: true })).map((x) => x.address);
  if (!ips.length || ips.some(privateIp)) throw new Error('Внутренние адреса запрещены');
  return u;
}

/** dns.lookup, который отказывает во внутренних адресах прямо в момент подключения. */
function guardedLookup(hostname, opts, cb) {
  dns.lookup(hostname, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: net.isIPv6(addrs) ? 6 : 4 }];
    if (!list.length || list.some((a) => privateIp(a.address))) return cb(new Error('Внутренние адреса запрещены'));
    if (opts?.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

const MAX_BODY = 25 * 1024 * 1024;
function once(urlStr, init) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'https:' ? https : http;
    const headers = { 'Accept-Encoding': 'gzip, deflate, br', ...(init.headers || {}) };
    const body = init.body == null ? null : (typeof init.body === 'string' || Buffer.isBuffer(init.body) ? init.body : String(init.body));
    if (body != null && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')) headers['Content-Length'] = Buffer.byteLength(body);
    const req = lib.request(u, { method: init.method || 'GET', headers, lookup: guardedLookup, signal: init.signal }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) res.resume();
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      let got = 0;
      const limited = new Readable({ read() {} });
      stream.on('data', (c) => { got += c.length; if (got > MAX_BODY) { limited.destroy(new Error('Ответ слишком большой')); res.destroy(); } else limited.push(c); });
      stream.on('end', () => limited.push(null));
      stream.on('error', (e) => limited.destroy(e));
      const h = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (!['content-encoding', 'content-length'].includes(k)) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      const st = res.statusCode;
      resolve(new Response([204, 205, 304].includes(st) || (st >= 300 && st < 400) ? null : Readable.toWeb(limited), { status: st, statusText: res.statusMessage, headers: h }));
    });
    req.setTimeout(30000, () => req.destroy(new Error('Таймаут соединения')));
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

/** fetch с проверкой каждого редиректа (до 5) и защитой от DNS-rebinding. Возвращает стандартный Response. */
export async function safeFetch(url, init = {}) {
  let cur = String(url), method = (init.method || 'GET').toUpperCase(), body = init.body;
  for (let i = 0; i < 6; i++) {
    await assertPublicUrl(cur);
    const r = await once(cur, { ...init, method, body });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      cur = new URL(r.headers.get('location'), cur).toString();
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) { method = 'GET'; body = undefined; }
      continue;
    }
    return r;
  }
  throw new Error('Слишком много перенаправлений');
}

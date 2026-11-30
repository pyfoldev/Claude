// Тест защиты от SSRF (без сети): разбор адресов и блокировка внутренних хостов.
import assert from 'node:assert/strict';
import http from 'node:http';
import { privateIp, assertPublicUrl, safeFetch } from '../src/safeurl.js';

const bad = ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.16.0.1', '172.31.255.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '198.18.0.1', '192.0.0.8',
  '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', 'fec0::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::ffff:c0a8:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::1', '0:0:0:0:0:ffff:7f00:1', '::127.0.0.1'];
const good = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '::ffff:808:808', '64:ff9b::808:808'];
for (const ip of bad) assert.ok(privateIp(ip), `должен блокироваться: ${ip}`);
for (const ip of good) assert.ok(!privateIp(ip), `не должен блокироваться: ${ip}`);

for (const u of ['http://127.0.0.1/', 'http://[::ffff:127.0.0.1]/', 'http://[::1]:8080/', 'http://localhost/', 'http://2130706433/', 'http://0x7f.1/', 'http://foo.local/', 'http://metadata.google.internal/', 'http://169.254.169.254/latest', 'ftp://example.com/', 'file:///etc/passwd', 'http://user:pw@8.8.8.8/'])
  await assert.rejects(() => assertPublicUrl(u), undefined, `должен блокироваться: ${u}`);
await assert.doesNotReject(() => assertPublicUrl('http://8.8.8.8/'));

// локальный сервер: safeFetch не должен до него достучаться (даже по редиректу)
let hits = 0;
const srv = http.createServer((q, r) => { hits++; r.end('secret'); }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const port = srv.address().port;
await assert.rejects(() => safeFetch(`http://127.0.0.1:${port}/`));
await assert.rejects(() => safeFetch(`http://[::ffff:127.0.0.1]:${port}/`));
assert.equal(hits, 0, 'до внутреннего сервера дойти не должно');
srv.close();
console.log('safeurl: всё прошло');

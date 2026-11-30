// Проверка виджетов в настоящем браузере (Chromium через Playwright): отрисовка всех образцов без ошибок JS + интерактив.
// Запуск: node test/widgets-browser.mjs [папка для скриншотов]. Без playwright тест пропускается.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
let chromium; try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('widgets-browser: playwright не установлен — пропуск'); process.exit(0); }
const { buildWidget } = await import('../src/widgets.js');
const { SAMPLES } = await import('./widget-samples.mjs');
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(); const bad = [];
for (const [name, cfg] of Object.entries(SAMPLES)) {
  const c = await b.newContext({ viewport: { width: 400, height: 760 }, deviceScaleFactor: 2 }); const p = await c.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.setContent(buildWidget(cfg).html, { waitUntil: 'load' }); await p.waitForTimeout(900);
  const txt = await p.evaluate(() => [...document.querySelectorAll('.err')].map((e) => e.textContent).join('|'));
  if (errs.length || txt) bad.push(name + ': ' + errs.join(';') + ' ' + txt);
  if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
  await c.close();
}
if (bad.length) { console.log('ПРОБЛЕМЫ:\n' + bad.join('\n')); process.exit(1); }
console.log('отрисовка: ' + Object.keys(SAMPLES).length + ' виджетов без ошибок');
(async () => {
    const ctx = await b.newContext({ viewport: { width: 420, height: 800 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const open = async (cfg) => { await p.setContent(buildWidget(cfg).html); await p.waitForTimeout(700); };
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
  const norm = (s) => s.replace(/[  ]/g, ' ');
  await open({ kind: 'calculator', preset: 'loan' });
  let t = await p.textContent('.out.big b'); ok(/72 954/.test(norm(t)), 'loan платёж ' + t);
  const ranges = await p.$$('input[type=range]');
  await ranges[2].evaluate((e) => { e.value = 10; e.dispatchEvent(new Event('input', { bubbles: true })); });
  t = await p.textContent('.out.big b'); ok(/50 25/.test(norm(t)), 'loan 10 лет -> ' + t);
  await open({ kind: 'calculator', preset: 'bmi', values: { h: 180, w: 90 } });
  t = await p.textContent('.out[data-k=cat] b'); ok(/Избыточный/.test(t), 'bmi категория ' + t);
  await open({ kind: 'calculator', fields: [{ id: 'a', label: 'A', type: 'number', value: 4 }], outputs: [{ id: 'ok', label: 'ok', expr: 'a^2+sqrt(a)' }, { id: 'evil', label: 'evil', expr: 'constructor.constructor("return 1")()' }, { id: 'evil2', label: 'e2', expr: 'window.location' }] });
  const o = await p.$$eval('.out b', (n) => n.map((x) => x.textContent)); ok(o[0] === '18' && o[1] === '—' && o[2] === '—', 'expr: ' + o.join(' | '));
  await open({ kind: 'calculator', preset: 'units' }); t = await p.textContent('.out.big b'); ok(/0,62/.test(t), 'км->миля ' + t);
  await p.selectOption('select >> nth=0', 'temperature'); await p.waitForTimeout(100);
  const opts = await p.$$eval('select', (s) => [...s[1].options].map((x) => x.value)); ok(opts.join() === '°C,°F,K', 'dependsOn ' + opts.join());
  const rows = Array.from({ length: 25 }, (_, i) => ({ name: 'Item ' + i, v: (i * 37) % 11 }));
  await open({ kind: 'table', columns: ['name', { key: 'v', label: 'Значение', type: 'bar' }], rows });
  await p.click('th >> nth=1'); const first = await p.textContent('tbody tr:first-child td:nth-child(2)'); ok(/10/.test(first), 'sort desc ' + first);
  await p.fill('input[type=search]', 'Item 2'); const cnt = await p.$$eval('tbody tr', (n) => n.length); ok(cnt >= 1 && cnt <= 11, 'search ' + cnt);
  await open({ kind: 'quiz', questions: [{ q: 'q?', options: ['a', 'b'], answer: 1 }], shuffle: false });
  await p.click('.opt >> nth=1'); ok((await p.$('.opt.good')) != null, 'quiz good');
  await open({ kind: 'chart', type: 'bar', labels: ['a', 'b'], series: [{ name: 'S1', data: [1, 2] }, { name: 'S2', data: [3, 4] }] });
  const before = await p.$$eval('.bar', (n) => n.length); await p.click('.chip >> nth=0'); const after = await p.$$eval('.bar', (n) => n.length); ok(after < before, 'legend toggle ' + before + '->' + after);
  await open({ kind: 'chart', type: 'bar', title: '<img src=x onerror=window.__x=1>', labels: ['</script><script>window.__x=2</script>'], values: [1] }); ok(await p.evaluate(() => !window.__x), 'XSS заблокирован');
  await open({ kind: 'climatogram', style: 'walter', station: 'Афины', temps: [10, 11, 13, 17, 22, 26, 29, 29, 25, 20, 15, 11], precip: [55, 40, 38, 25, 18, 8, 5, 6, 12, 40, 55, 60] });
  await p.screenshot({ path: path.join(OUT, 'athens.png'), fullPage: true });
  ok(errs.length === 0, 'нет ошибок JS ' + errs.join(';'));
})().then(async () => { await b.close(); process.exit(process.exitCode || 0); });

// Тесты виджетов: сборка всех видов, валидация, выполнение инструмента, автоподключение. Без сети и модели.
// Визуальная проверка в браузере: node test/widgets-browser.mjs (нужен playwright).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-wd-'));
process.env.DATA_DIR = path.join(tmp, 'data'); process.env.WORKSPACES_DIR = path.join(tmp, 'ws');
const { buildWidget, normalizeWidget, KINDS, CHART_TYPES, PRESETS } = await import('../src/widgets.js');
const { SAMPLES } = await import('./widget-samples.mjs');
const { runTool, toolDefs } = await import('../src/tools.js');
const { db, now } = await import('../src/db.js');
const { pruneApps } = await import('../src/sites.js');

// 1. все образцы собираются в самодостаточную страницу
for (const [name, cfg] of Object.entries(SAMPLES)) {
  const { html } = buildWidget(cfg);
  assert.ok(html.startsWith('<!doctype html>') && html.includes('window.__WIDGET__=') && html.includes('use strict'), name);
  assert.ok(!/<script[^>]*src=|<link[^>]*href=|https?:\/\/(?!www\.w3\.org)/.test(html.replace(/xmlns="[^"]+"/g, '')), `${name}: внешние зависимости недопустимы (виджет должен работать офлайн)`);
}
// покрытие: каждый вид графика и каждый kind есть среди образцов
const used = new Set(Object.values(SAMPLES).map((c) => c.type));
for (const t of CHART_TYPES) assert.ok(used.has(t) || t === 'line', `нет образца для типа ${t}`);
for (const k of KINDS) assert.ok(Object.values(SAMPLES).some((c) => c.kind === k), `нет образца для kind ${k}`);
for (const p of Object.keys(PRESETS)) assert.ok(Object.values(SAMPLES).some((c) => c.preset === p), `нет образца для preset ${p}`);

// 2. нормализация: модель может прислать данные по-разному
assert.equal(normalizeWidget({ labels: ['a'], values: [1] }).kind, 'chart');
assert.equal(normalizeWidget({ temps: [1, 2, 3], precip: [4, 5, 6] }).kind, 'climatogram');
assert.equal(normalizeWidget({ kind: 'climate', temps: [1, 2, 3], precip: [4, 5, 6] }).kind, 'climatogram');
assert.equal(normalizeWidget({ preset: 'loan' }).kind, 'calculator');
assert.equal(normalizeWidget({ kind: 'stats', cards: [{ label: 'a', value: '1 200' }] }).cards[0].value, 1200);
assert.deepEqual(normalizeWidget({ kind: 'chart', type: 'bar', data: { A: 1, B: '2,5' } }).values, [1, 2.5]);
assert.equal(normalizeWidget({ spec: { kind: 'chart', type: 'pie', labels: ['a'], values: [1] } }).type, 'pie');
assert.equal(normalizeWidget(JSON.stringify({ kind: 'timer', minutes: 5 })).minutes, 5);
assert.equal(normalizeWidget({ kind: 'calculator', preset: 'loan', values: { years: 12 } }).fields.find((f) => f.id === 'years').value, 12);

// 3. понятные ошибки (модель исправит вызов)
for (const [bad, re] of [[{ kind: 'foo' }, /Неизвестный kind/], [{ kind: 'calculator', preset: 'nope' }, /готового калькулятора/], [{ kind: 'climatogram', temps: [1, 2], precip: [1] }, /одинаковой длины/], [{ kind: 'calculator', fields: [{ id: 'a' }] }, /outputs/], [{ kind: 'quiz', questions: [] }, /questions/], [{ kind: 'table', columns: ['a'], rows: [] }, /rows/]])
  assert.throws(() => normalizeWidget(bad), re);
assert.throws(() => buildWidget({ kind: 'chart', labels: ['a'], values: Array(200000).fill(123456.789) }), /Слишком много/);

// 4. данные не ломают страницу (закрывающий </script> и разделители строк)
const evil = buildWidget({ kind: 'chart', type: 'bar', title: '</script><script>alert(1)</script>', labels: [' '], values: [1] }).html;
assert.equal((evil.match(/<script>/g) || []).length, 2); assert.ok(!evil.includes('</script><script>alert'));

// 5. инструмент widget: публикует страницу и возвращает ссылку
const id = db.prepare('INSERT INTO users(email,name,role,created_at) VALUES (?,?,?,?)').run('w@x.test', 'w', 'user', now()).lastInsertRowid;
const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
process.env.PUBLIC_URL = 'https://example.test';
const out = await runTool(user, 'widget', { kind: 'climatogram', station: 'Тест', temps: [-5, -4, 0, 8, 14, 18, 20, 18, 12, 6, 0, -3], precip: [40, 35, 30, 35, 50, 70, 80, 75, 60, 55, 50, 45] }, { cwd: tmp });
assert.match(out, /Виджет «Климатограмма: Тест» показан/); const slug = /\/s\/([\w-]+)\//.exec(out)[1];
assert.ok(fs.readFileSync(path.join(process.env.DATA_DIR, 'sites', slug, 'index.html'), 'utf8').includes('"kind":"climatogram"'));
assert.match(await runTool(user, 'widget', { kind: 'calculator', preset: 'wat' }, { cwd: tmp }), /Ошибка виджета/);
// сборка мусора старых виджетов
db.prepare('UPDATE sites SET updated_at=? WHERE slug=?').run(now() - 100 * 864e5, slug); assert.equal(pruneApps(90), 1); assert.ok(!fs.existsSync(path.join(process.env.DATA_DIR, 'sites', slug)));

// 6. автоподключение: инструмент появляется сам, когда запрос про данные/расчёты, и не мешает обычному разговору
const has = (text, mode = 'chat') => toolDefs(user, mode, { text }).some((t) => t.function.name === 'widget');
for (const t of ['построй климатограмму Москвы', 'сравни ВВП США, Китая и Индии', 'посчитай ипотеку на 8 млн под 12%', 'сколько платить по кредиту', 'какая динамика продаж по месяцам', 'мой ИМТ при росте 180 и весе 90', 'сделай таймер помодоро', 'покажи доли рынка смартфонов', 'конвертер валют и единиц'])
  assert.ok(has(t), `widget должен подключаться на: ${t}`);
for (const t of ['привет', 'расскажи анекдот', 'как дела']) assert.ok(!has(t), `widget не нужен на: ${t}`);
assert.ok(!toolDefs(user, 'chat', { text: 'построй график', voice: true }).some((t) => t.function.name === 'widget'), 'в голосовом режиме виджетов нет');
const def = toolDefs(user, 'chat', { text: 'построй график' }).find((t) => t.function.name === 'widget');
assert.ok(def.function.description.includes('climatogram') && def.function.description.length < 4500, 'описание инструмента: полное, но компактное (' + def.function.description.length + ' симв.)');
console.log('widgets: всё прошло (' + Object.keys(SAMPLES).length + ' образцов, описание инструмента ' + def.function.description.length + ' симв.)'); process.exit(0);

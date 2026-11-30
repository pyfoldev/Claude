// Отказоустойчивость обращений к модели: повторы при 429/5xx/обрыве сети, запасная модель, повтор без reasoning_effort, движок чата на AI SDK. Локальный фейковый провайдер, без сети.
import assert from 'node:assert/strict';
import http from 'node:http';
import { resilientFetch } from '../src/llm.js';
import { runChatAI } from '../src/chatEngine.js';

const log = []; let plan = [];
const sse = (res, text) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunk = (delta, fin = null, extra = {}) => `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: fin }], ...extra })}\n\n`;
  res.write(chunk({ role: 'assistant', content: '' })); for (const w of text.split(' ')) res.write(chunk({ content: w + ' ' }));
  res.write(chunk({}, 'stop')); res.write(`data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })}\n\n`); res.end('data: [DONE]\n\n');
};
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    const body = JSON.parse(b || '{}'); log.push(body); const step = plan.shift() || { ok: true };
    if (step.drop) return req.socket.destroy();
    if (step.status) { res.writeHead(step.status, { 'content-type': 'application/json', ...(step.retryAfter != null ? { 'retry-after': String(step.retryAfter) } : {}) }); return res.end(JSON.stringify({ error: { message: step.msg || 'err' } })); }
    sse(res, step.text || 'Привет из теста');
  });
}).listen(0);
await new Promise((r) => srv.once('listening', r));
const prov = (id) => ({ id, name: 'Тест', baseUrl: `http://127.0.0.1:${srv.address().port}`, apiKey: 'k', effort: true });
const call = (f, model = 'A') => f(`${prov().baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [], stream: true }) });
const reset = (p) => { log.length = 0; plan = p; };

// 1. обрыв соединения → повтор, ответ приходит
reset([{ drop: true }, { ok: true }]);
let r = await call(resilientFetch(prov('t1'), {}));
assert.equal(r.status, 200); assert.equal(log.length, 2);   // первый запрос оборван, второй дошёл
assert.match(await r.text(), /Привет/);

// 2. 503 → повтор с паузой, затем успех
reset([{ status: 503 }, { ok: true }]);
const t0 = Date.now(); r = await call(resilientFetch(prov('t2'), {})); assert.equal(r.status, 200); assert.ok(Date.now() - t0 >= 1400, 'пауза перед повтором');

// 3. 429 на модели A → запрос уходит на запасную модель B сразу, без долгого ожидания
reset([{ status: 429, retryAfter: 0 }, { ok: true }]);
const t1 = Date.now(); r = await call(resilientFetch(prov('t3'), { fallbacks: ['B'] }), 'A');
assert.equal(r.status, 200); assert.deepEqual(log.map((b) => b.model), ['A', 'B']); assert.ok(Date.now() - t1 < 2500, 'переключение на B, а не ожидание остывания A');

// 4. 400 из-за reasoning_effort → повтор без него
reset([{ status: 400, msg: 'unknown param' }, { ok: true }]);
r = await call(resilientFetch(prov('t4'), { effort: 'low' })); assert.equal(r.status, 200);
assert.equal(log[0].reasoning_effort, 'low'); assert.equal(log[1].reasoning_effort, undefined);

// 5. неповторяемая ошибка (401) → понятное сообщение, один запрос
reset([{ status: 401 }]);
await assert.rejects(() => call(resilientFetch(prov('t5'), {})), /неверный или неактивный API-ключ/); assert.equal(log.length, 1);

// 6. квота — не повторяем
reset([{ status: 429, msg: 'You exceeded your current quota' }]);
await assert.rejects(() => call(resilientFetch(prov('t6'), {})), /исчерпан лимит/); assert.equal(log.length, 1);

// 7. движок чата целиком: 503 в начале не ломает ответ, текст и usage доходят
reset([{ status: 503 }, { ok: true, text: 'Ответ модели готов' }]);
const got = { text: '', usage: 0, assistant: [] };
await runChatAI({ prov: prov('t7'), model: 'A', system: 'sys', messages: [{ role: 'user', content: 'hi' }], toolDefs: [], execTool: async () => ({ result: '' }), shouldStop: () => false, maxSteps: 3, maxTokens: 100, effort: 'auto', fallbacks: [],
  cb: { delta: (d) => (got.text += d), usage: () => got.usage++, assistant: (c) => got.assistant.push(c), tool: () => {} } });
assert.match(got.text, /Ответ модели готов/); assert.equal(got.assistant.length, 1); assert.ok(got.usage >= 1);
assert.equal(log.length, 2, 'ровно один повтор, без дублей текста');
srv.close(); console.log('resilience: всё прошло'); process.exit(0);

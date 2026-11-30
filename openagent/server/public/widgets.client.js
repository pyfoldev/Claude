/* OpenAgent widgets — клиентский движок интерактивных виджетов (без зависимостей, офлайн).
   Конфиг приходит в window.__WIDGET__ = { kind, title, ... }. Рисует графики, климатограммы, таблицы, дашборды, калькуляторы, графопостроитель, таймлайн, таймер, тесты и карточки. */
(function () {
  'use strict';
  const CFG = window.__WIDGET__ || {};
  const PAL = ['#8B7CFF', '#34D399', '#FBBF24', '#60A5FA', '#F87171', '#F472B6', '#2DD4BF', '#A3E635', '#FB923C', '#C084FC'];
  const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const NS = 'http://www.w3.org/2000/svg';
  const num = (v, d = 0) => { const n = typeof v === 'string' ? parseFloat(v.replace(/\s/g, '').replace(',', '.')) : +v; return Number.isFinite(n) ? n : d; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  // ---------- DOM ----------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'style' && typeof v === 'object') { for (const [sk, sval] of Object.entries(v)) sk.startsWith('--') ? e.style.setProperty(sk, sval) : (e.style[sk] = sval); }
      else if (k === 'text') e.textContent = v; else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  function sv(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v);
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- форматирование ----------
  function fmt(v, o = {}) {
    if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return '—';
    if (typeof v === 'string') return v;
    const f = o.format, unit = o.unit || '';
    let s;
    if (f === 'percent') s = v.toLocaleString('ru-RU', { maximumFractionDigits: o.digits ?? 1 }) + ' %';
    else if (f === 'money') s = v.toLocaleString('ru-RU', { maximumFractionDigits: o.digits ?? 0 }) + ' ' + (unit || '₽');
    else if (f === 'int') s = Math.round(v).toLocaleString('ru-RU') + (unit ? ' ' + unit : '');
    else if (f === 'compact' || (f == null && Math.abs(v) >= 1e6 && o.compact !== false)) {
      const a = Math.abs(v); const [d, suf] = a >= 1e12 ? [1e12, ' трлн'] : a >= 1e9 ? [1e9, ' млрд'] : a >= 1e6 ? [1e6, ' млн'] : a >= 1e3 ? [1e3, ' тыс.'] : [1, ''];
      s = (v / d).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + suf + (unit ? ' ' + unit : '');
    } else s = v.toLocaleString('ru-RU', { maximumFractionDigits: o.digits ?? (Math.abs(v) < 10 ? 2 : Math.abs(v) < 1000 ? 1 : 0) }) + (unit ? (/^[%°]/.test(unit) ? '' : ' ') + unit : '');
    return s;
  }
  const axisFmt = (v, unit) => { const a = Math.abs(v); return (a >= 1e9 ? +(v / 1e9).toFixed(2) + ' млрд' : a >= 1e6 ? +(v / 1e6).toFixed(2) + ' млн' : a >= 1e4 ? +(v / 1e3).toFixed(1) + ' тыс.' : (+v.toFixed(4)).toLocaleString('ru-RU', { maximumFractionDigits: 4 })) + (unit && /^[%°]/.test(unit) ? unit : ''); };
  function niceScale(min, max, n = 5) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
    if (min === max) { max = min + 1; }
    const span = max - min, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10;
    const lo = Math.floor(min / step + 1e-9) * step, hi = Math.ceil(max / step - 1e-9) * step, ticks = [];
    for (let v = lo; v <= hi + step * 1e-9; v += step) ticks.push(+v.toFixed(10));
    return { lo, hi, ticks, step };
  }

  // ---------- подсказка ----------
  const tipEl = el('div', { class: 'tip' }); document.body.append(tipEl);
  function showTip(html, x, y) {
    tipEl.innerHTML = html; tipEl.style.opacity = 1;
    const r = tipEl.getBoundingClientRect(); let L = x + 14, T = y - r.height - 12;
    if (L + r.width > innerWidth - 6) L = x - r.width - 14; if (L < 6) L = 6; if (T < 6) T = y + 18;
    tipEl.style.transform = `translate(${L}px,${T}px)`;
  }
  const hideTip = () => { tipEl.style.opacity = 0; };
  function tipDelegate(root) {
    const go = (e) => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t && root.contains(t)) showTip(t.getAttribute('data-tip'), e.clientX, e.clientY); else hideTip(); };
    root.addEventListener('pointermove', go); root.addEventListener('pointerdown', go); root.addEventListener('pointerleave', hideTip);
    root.addEventListener('scroll', hideTip, true);
  }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('[data-tip],.hit')) hideTip(); });

  // ---------- вычисление выражений (калькуляторы, графопостроитель) ----------
  const MATH = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, log2: Math.log2, floor: Math.floor, ceil: Math.ceil, sign: Math.sign,
    min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot, pi: Math.PI, e: Math.E, PI: Math.PI,
    round: (x, d = 0) => { const m = 10 ** d; return Math.round(x * m) / m; },
    pmt: (r, n, pv) => (r === 0 ? pv / n : (pv * r) / (1 - (1 + r) ** -n)),
    fv: (r, n, pm, pv = 0) => (r === 0 ? pv + pm * n : pv * (1 + r) ** n + pm * (((1 + r) ** n - 1) / r)),
    bal: (r, pm, pv, k) => (r === 0 ? pv - pm * k : pv * (1 + r) ** k - pm * (((1 + r) ** k - 1) / r)),
    iff: (c, a, b) => (c ? a : b), clamp,
    convert: (cat, from, to, v) => convertUnit(cat, from, to, v),
  };
  const UNITS = {
    length: { 'мм': 0.001, 'см': 0.01, 'м': 1, 'км': 1000, 'дюйм': 0.0254, 'фут': 0.3048, 'ярд': 0.9144, 'миля': 1609.344 },
    mass: { 'мг': 1e-6, 'г': 0.001, 'кг': 1, 'т': 1000, 'унция': 0.0283495, 'фунт': 0.45359237 },
    volume: { 'мл': 0.001, 'л': 1, 'м³': 1000, 'галлон (US)': 3.78541, 'пинта (US)': 0.473176, 'чашка (US)': 0.236588 },
    area: { 'см²': 1e-4, 'м²': 1, 'га': 1e4, 'км²': 1e6, 'акр': 4046.856, 'фут²': 0.092903 },
    speed: { 'м/с': 1, 'км/ч': 1 / 3.6, 'миль/ч': 0.44704, 'узел': 0.514444 },
    time: { 'сек': 1, 'мин': 60, 'час': 3600, 'сутки': 86400, 'неделя': 604800, 'год': 31557600 },
    data: { 'бит': 0.125, 'Б': 1, 'КБ': 1024, 'МБ': 1048576, 'ГБ': 1073741824, 'ТБ': 1099511627776 },
    energy: { 'Дж': 1, 'кДж': 1000, 'ккал': 4184, 'Вт·ч': 3600, 'кВт·ч': 3.6e6 },
  };
  function convertUnit(cat, from, to, v) {
    if (cat === 'temperature') { const c = from === '°C' ? v : from === '°F' ? (v - 32) / 1.8 : v - 273.15; return to === '°C' ? c : to === '°F' ? c * 1.8 + 32 : c + 273.15; }
    const t = UNITS[cat]; return t && t[from] && t[to] ? (v * t[from]) / t[to] : NaN;
  }
  const UNIT_OPTIONS = Object.assign({ temperature: ['°C', '°F', 'K'] }, Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [k, Object.keys(v)])));
  const exprCache = new Map();
  function compile(src, vars) {
    const key = src + '|' + vars.join(',');
    if (exprCache.has(key)) return exprCache.get(key);
    let s = String(src).replace(/\^/g, '**');
    const strs = []; s = s.replace(/'([^'\\]*)'|"([^"\\]*)"/g, (m, a, b) => { strs.push(a ?? b); return `__s${strs.length - 1}__`; });
    if (/[\[\]{};`\\$@#]|=>|\bthis\b|\bfunction\b|constructor|__proto__|\bwindow\b|\bdocument\b/.test(s.replace(/__s\d+__/g, ''))) throw new Error('недопустимое выражение');
    const ids = s.match(/[A-Za-zА-Яа-яЁё_][\w\u0400-\u04FF]*/g) || [];
    const allowed = new Set([...vars, ...Object.keys(MATH), 'true', 'false', 'Infinity', 'NaN', 'x', 't']);
    for (const id of ids) if (!/^__s\d+__$/.test(id) && !allowed.has(id) && !/^\d/.test(id)) throw new Error('неизвестное имя «' + id + '»');
    const body = s.replace(/__s(\d+)__/g, (m, i) => JSON.stringify(strs[+i]));
    let fn;
    try { fn = new Function(...Object.keys(MATH), ...vars, '"use strict"; return (' + body + ');'); } catch (e) { throw new Error('ошибка в выражении: ' + e.message); }
    const f = (scope) => fn(...Object.values(MATH), ...vars.map((v) => scope[v]));
    exprCache.set(key, f); return f;
  }
  const idsOf = (o) => Object.keys(o);
  const safeEval = (src, scope) => { try { const r = compile(src, idsOf(scope))(scope); return typeof r === 'boolean' ? +r : r; } catch (e) { return NaN; } };

  // ---------- графики ----------
  const uid = (() => { let n = 0; return () => 'u' + ++n; })();
  const anim = { first: true };
  function legendFor(items, hid, redraw, host) {
    const box = el('div', { class: 'legend' });
    items.forEach((it, i) => {
      const b = el('button', { class: 'chip' + (hid.has(i) ? ' off' : ''), type: 'button', onclick: () => { hid.has(i) ? hid.delete(i) : hid.add(i); redraw(); b.classList.toggle('off'); } },
        el('i', { style: { background: it.color } }), it.name);
      box.append(b);
    });
    host.append(box);
  }
  function mountChart(host, c) {
    const type = norm(c.type);
    const wrap = el('div', { class: 'chartbox' }); host.append(wrap); tipDelegate(wrap);
    const surface = el('div', { class: 'surface' }); wrap.append(surface);
    const hid = new Set();
    let items = null;
    const series = (c.series || (c.values ? [{ name: c.title || '', data: c.values }] : [])).map((s, i) => ({ ...s, color: s.color || PAL[i % PAL.length] }));
    if (['pie', 'donut', 'funnel', 'treemap'].includes(type)) {
      const L = c.labels || [], V = c.values || series[0]?.data || [];
      items = (c.items || L.map((l, i) => ({ name: l, value: V[i] }))).map((d, i) => ({ name: d.name ?? d.label, value: num(d.value), color: d.color || PAL[i % PAL.length] }));
    } else if (series.length > 1 || type === 'combo') items = series.map((s) => ({ name: s.name || '', color: s.color }));
    const draw = () => {
      const W = Math.max(260, Math.floor(wrap.clientWidth || host.clientWidth || 360));
      const H = c.height || ({ pie: Math.min(W, 340), donut: Math.min(W, 340), radar: Math.min(W, 380), gauge: Math.min(W * 0.62, 230), hbar: Math.max(220, (c.labels || items || []).length * 34 + 60) }[type] || clamp(W * 0.62, 240, 380));
      surface.innerHTML = '';
      let svg;
      try { svg = (R[type] || R.bar)(c, W, H, hid, series, items); } catch (e) { svg = el('div', { class: 'err' }, 'Не удалось построить график: ' + e.message); }
      surface.append(svg);
    };
    draw();
    if (items && type !== 'treemap') legendFor(items, hid, draw, wrap);
    anim.first = false;
    let lw = wrap.clientWidth; new ResizeObserver(() => { if (Math.abs(wrap.clientWidth - lw) > 8) { lw = wrap.clientWidth; draw(); } }).observe(wrap);
  }
  const ALIAS = { column: 'bar', columns: 'bar', bars: 'bar', horizontal: 'hbar', barh: 'hbar', doughnut: 'donut', ring: 'donut', spider: 'radar', polar: 'radar', candles: 'candlestick', ohlc: 'candlestick', box: 'boxplot', violin: 'boxplot', 'stacked-bar': 'bar', stacked: 'bar', bubbles: 'bubble', heat: 'heatmap', sparkline: 'line', speedometer: 'gauge', dial: 'gauge', tree: 'treemap', stepped: 'line' };
  const norm = (t) => { t = String(t || 'bar').toLowerCase(); return ALIAS[t] || t; };

  const R = {};
  const gridLines = (g, ticks, Y, ml, pw, side, unit) => ticks.forEach((t) => {
    if (side === 0) g.append(sv('line', { x1: ml, x2: ml + pw, y1: Y(t), y2: Y(t), class: 'grid' }));
    g.append(sv('text', { x: side === 0 ? ml - 8 : ml + pw + 8, y: Y(t) + 4, 'text-anchor': side === 0 ? 'end' : 'start', class: 'tick' }, axisFmt(t, unit)));
  });
  function monotone(p) {
    const n = p.length; if (n < 3) return p.map((q, i) => (i ? 'L' : 'M') + q[0] + ',' + q[1]).join('');
    const dx = [], dy = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; dy[i] = p[i + 1][1] - p[i][1]; m[i] = dy[i] / (dx[i] || 1); }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
    let d = `M${p[0][0]},${p[0][1]}`;
    for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${p[i][0] + h},${p[i][1] + t[i] * h} ${p[i + 1][0] - h},${p[i + 1][1] - t[i + 1] * h} ${p[i + 1][0]},${p[i + 1][1]}`; }
    return d;
  }
  // столбцы/линии/области/комбо, две оси, стопка, 100 %
  R.bar = R.line = R.area = R.combo = function (c, W, H, hid, series) {
    const type = norm(c.type), L = c.labels || [];
    const S = series.map((s, i) => ({ ...s, i, kind: s.type || (type === 'combo' ? 'bar' : type === 'line' ? 'line' : type === 'area' ? 'area' : 'bar'), ax: s.axis === 1 || s.axis === 'right' ? 1 : 0, data: (s.data || []).map((v) => (v == null ? null : num(v))) }));
    const vis = S.filter((s) => !hid.has(s.i)), n = Math.max(L.length, ...S.map((s) => s.data.length), 1);
    const hasR = S.some((s) => s.ax === 1);
    const longest = Math.max(...L.map((l) => String(l).length), 1), pre = 44 + (hasR ? 44 : 0);
    const rot = longest > 6 && (W - pre) / n < longest * 6.6 + 8;   // короткие подписи прореживаем, а не наклоняем
    const ml = 46, mr = hasR ? 46 : 14, mt = 14, mb = rot ? 62 : 30, pw = W - ml - mr, ph = H - mt - mb;
    const stacked = !!c.stacked || c.percent, pct = !!c.percent;
    const dom = [0, 1].map((ax) => {
      const ss = vis.filter((s) => s.ax === ax); if (!ss.length) return null;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) {
        let pos = 0, neg = 0;
        for (const s of ss) { let v = s.data[i]; if (v == null) continue; if (pct) v = (v / (sum(ss.filter((q) => q.kind !== 'line').map((q) => Math.abs(q.data[i] || 0))) || 1)) * 100;
          if (stacked && s.kind !== 'line') { v >= 0 ? (pos += v) : (neg += v); hi = Math.max(hi, pos); lo = Math.min(lo, neg); } else { hi = Math.max(hi, v); lo = Math.min(lo, v); } }
      }
      if (ss.some((s) => s.kind !== 'line') || type === 'area' || c.zero !== false && lo > 0 && lo / (hi || 1) < 0.5) lo = Math.min(lo, 0);
      if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
      return niceScale(lo, hi, clamp(Math.round(ph / 48), 3, 7));
    });
    const d0 = dom[0] || dom[1], d1 = dom[1] || dom[0];
    const Ys = [(v) => mt + ph - ((v - d0.lo) / (d0.hi - d0.lo || 1)) * ph, (v) => mt + ph - ((v - d1.lo) / (d1.hi - d1.lo || 1)) * ph];
    const bandW = pw / n, X = (i) => ml + bandW * i + bandW / 2;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    const g = sv('g'); svg.append(g);
    gridLines(g, d0.ticks, Ys[0], ml, pw, 0, c.unit); if (hasR) gridLines(g, d1.ticks, Ys[1], ml, pw, 1, c.unit2);
    g.append(sv('line', { x1: ml, x2: ml + pw, y1: Ys[0](0 >= d0.lo && 0 <= d0.hi ? 0 : d0.lo), y2: Ys[0](0 >= d0.lo && 0 <= d0.hi ? 0 : d0.lo), class: 'axis' }));
    const step = Math.max(1, Math.ceil((rot ? 14 : longest * 6.6 + 14) / bandW));
    for (let i = 0; i < n; i += step) { const x = X(i), t = sv('text', { x, y: H - mb + (rot ? 14 : 20), 'text-anchor': rot ? 'end' : 'middle', class: 'tick', transform: rot ? `rotate(-38 ${x} ${H - mb + 14})` : null }, L[i] ?? i + 1); g.append(t); }
    if (c.xlabel) g.append(sv('text', { x: ml + pw / 2, y: H - 4, 'text-anchor': 'middle', class: 'axl' }, c.xlabel));
    if (c.ylabel) g.append(sv('text', { x: 12, y: mt + ph / 2, 'text-anchor': 'middle', class: 'axl', transform: `rotate(-90 12 ${mt + ph / 2})` }, c.ylabel));
    const bars = vis.filter((s) => s.kind === 'bar'), nb = stacked ? 1 : bars.length;
    const acc = Array.from({ length: n }, () => ({ pos: 0, neg: 0 }));
    const totals = Array.from({ length: n }, (_, i) => sum(vis.filter((s) => s.kind !== 'line').map((s) => Math.abs(s.data[i] || 0))) || 1);
    const val = (s, i) => (pct && s.kind !== 'line' ? ((s.data[i] || 0) / totals[i]) * 100 : s.data[i]);
    const bw = Math.min(56, (bandW * 0.74) / nb);
    bars.forEach((s, bi) => {
      for (let i = 0; i < n; i++) {
        const v = val(s, i); if (v == null) continue;
        const Y = Ys[s.ax]; let y0, y1;
        if (stacked) { const a = acc[i]; if (v >= 0) { y0 = Y(a.pos); y1 = Y(a.pos + v); a.pos += v; } else { y0 = Y(a.neg); y1 = Y(a.neg + v); a.neg += v; } } else { y0 = Y(0); y1 = Y(v); }
        const x = stacked ? X(i) - bw / 2 : X(i) - (bw * nb) / 2 + bw * bi;
        const r = sv('rect', { x: x + 1, y: Math.min(y0, y1), width: Math.max(1, bw - 2), height: Math.max(0, Math.abs(y1 - y0)), rx: Math.min(6, bw / 3), fill: s.color, class: 'bar' + (anim.first ? ' grow' : ''), style: `animation-delay:${i * 30}ms` });
        g.append(r);
        if (!stacked && n * nb <= 22 && c.valueLabels !== false) g.append(sv('text', { x: x + bw / 2, y: v >= 0 ? Math.min(y0, y1) - 5 : Math.max(y0, y1) + 13, 'text-anchor': 'middle', class: 'vl' }, fmt(v, { compact: true })));
      }
    });
    const lines = vis.filter((s) => s.kind !== 'bar');
    const lineAcc = Array(n).fill(0);
    lines.forEach((s) => {
      const Y = Ys[s.ax], pts = [];
      for (let i = 0; i < n; i++) { let v = val(s, i); if (v == null) continue; if (stacked && s.kind === 'area') { lineAcc[i] += v; v = lineAcc[i]; } pts.push([X(i), Y(v), i]); }
      if (!pts.length) return;
      const d = c.smooth === false || c.stepped ? pts.map((p, k) => (k ? 'L' : 'M') + p[0] + ',' + p[1]).join('') : monotone(pts);
      if (s.kind === 'area') { const base = Y(Math.max(d0.lo, Math.min(0, d0.hi))); const id = uid(); svg.prepend(sv('defs', {}, sv('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, sv('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': 0.42 }), sv('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0.02 }))));
        g.append(sv('path', { d: `${d}L${pts.at(-1)[0]},${base}L${pts[0][0]},${base}Z`, fill: `url(#${id})`, class: anim.first ? 'fade' : '' })); }
      g.append(sv('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1, class: 'ln' + (anim.first ? ' draw' : '') }));
      if (pts.length <= 40) pts.forEach((p) => g.append(sv('circle', { cx: p[0], cy: p[1], r: 3.6, fill: 'var(--bg)', stroke: s.color, 'stroke-width': 2.2 })));
    });
    if (c.trend && S[0]) { const s = vis[0], p = s.data.map((v, i) => [i, v]).filter((q) => q[1] != null), m = p.length, sx = sum(p.map((q) => q[0])), sy = sum(p.map((q) => q[1])), sxy = sum(p.map((q) => q[0] * q[1])), sxx = sum(p.map((q) => q[0] ** 2)), k = (m * sxy - sx * sy) / (m * sxx - sx * sx || 1), b = (sy - k * sx) / m;
      g.append(sv('line', { x1: X(0), y1: Ys[s.ax](b), x2: X(n - 1), y2: Ys[s.ax](k * (n - 1) + b), stroke: s.color, 'stroke-dasharray': '6 5', 'stroke-width': 2, opacity: 0.8 })); }
    // подсказка по столбцу категории
    const cross = sv('line', { y1: mt, y2: mt + ph, class: 'cross', opacity: 0 }); g.append(cross);
    const hit = sv('rect', { x: ml, y: mt, width: pw, height: ph, fill: 'transparent', class: 'hit' }); g.append(hit);
    const move = (e) => { const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W, i = clamp(Math.floor((x - ml) / bandW), 0, n - 1);
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('opacity', 0.5);
      showTip(`<b>${esc(L[i] ?? i + 1)}</b>` + vis.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.name || '')} <b>${fmt(s.data[i], { unit: s.unit || (s.ax ? c.unit2 : c.unit) })}</b></div>`).join(''), e.clientX, e.clientY); };
    hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => { cross.setAttribute('opacity', 0); hideTip(); });
    return svg;
  };
  R.hbar = function (c, W, H, hid, series) {
    const L = c.labels || [], s0 = series.filter((s, i) => !hid.has(i)), n = Math.max(L.length, ...series.map((s) => (s.data || []).length));
    const ml = clamp(Math.max(...L.map((l) => String(l).length), 1) * 6.8 + 14, 60, W * 0.42), mr = 70, mt = 8, mb = 26, pw = W - ml - mr, ph = H - mt - mb;
    let lo = 0, hi = 0; series.forEach((s, i) => { if (!hid.has(i)) (s.data || []).forEach((v) => { lo = Math.min(lo, num(v)); hi = Math.max(hi, num(v)); }); });
    const sc = niceScale(lo, hi, 4), X = (v) => ml + ((v - sc.lo) / (sc.hi - sc.lo || 1)) * pw, svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    sc.ticks.forEach((t) => { svg.append(sv('line', { x1: X(t), x2: X(t), y1: mt, y2: mt + ph, class: 'grid' }), sv('text', { x: X(t), y: H - 8, 'text-anchor': 'middle', class: 'tick' }, axisFmt(t, c.unit))); });
    const bh = ph / n, k = s0.length || 1, gh = Math.min(26, (bh * 0.74) / k);
    for (let i = 0; i < n; i++) {
      svg.append(sv('text', { x: ml - 8, y: mt + bh * i + bh / 2 + 4, 'text-anchor': 'end', class: 'tick lbl' }, String(L[i] ?? i + 1).slice(0, 34)));
      series.forEach((s, si) => { if (hid.has(si)) return; const v = num(s.data?.[i]), kk = s0.indexOf(s), y = mt + bh * i + (bh - gh * k) / 2 + gh * kk;
        svg.append(sv('rect', { x: X(Math.min(0, v)), y: y + 1, width: Math.max(1, Math.abs(X(v) - X(0))), height: gh - 3, rx: Math.min(6, gh / 2.4), fill: s.color, class: 'bar hgrow', style: `animation-delay:${i * 35}ms`, 'data-tip': `<b>${esc(L[i] ?? '')}</b><div><i style="background:${s.color}"></i>${esc(s.name || '')} <b>${fmt(v, { unit: c.unit })}</b></div>` }),
          sv('text', { x: X(v) + (v >= 0 ? 6 : -6), y: y + gh / 2 + 3, 'text-anchor': v >= 0 ? 'start' : 'end', class: 'vl' }, fmt(v, { unit: c.unit, compact: true }))); });
    }
    svg.append(sv('line', { x1: X(0), x2: X(0), y1: mt, y2: mt + ph, class: 'axis' }));
    return svg;
  };
  function arcPath(cx, cy, r0, r1, a0, a1) {
    const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)], big = a1 - a0 > Math.PI ? 1 : 0, A = p(r1, a0), B = p(r1, a1), C = p(r0, a1), D = p(r0, a0);
    return r0 > 0 ? `M${A}A${r1},${r1} 0 ${big} 1 ${B}L${C}A${r0},${r0} 0 ${big} 0 ${D}Z` : `M${cx},${cy}L${A}A${r1},${r1} 0 ${big} 1 ${B}Z`;
  }
  R.pie = R.donut = function (c, W, H, hid, series, items) {
    const type = norm(c.type), svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    const cx = W / 2, cy = H / 2, r1 = Math.min(W, H) / 2 - 10, r0 = type === 'donut' ? r1 * 0.62 : 0;
    const vis = items.map((d, i) => ({ ...d, i })).filter((d) => !hid.has(d.i) && d.value > 0), total = sum(vis.map((d) => d.value)) || 1;
    let a = -Math.PI / 2;
    vis.forEach((d) => { const da = (d.value / total) * Math.PI * 2 - (vis.length > 1 ? 0.012 : 0), pth = sv('path', { d: arcPath(cx, cy, r0, r1, a, a + Math.max(da, 0.001)), fill: d.color, class: 'slice' + (anim.first ? ' pop' : ''), 'data-tip': `<div><i style="background:${d.color}"></i>${esc(d.name)} <b>${fmt(d.value, { unit: c.unit })}</b> · ${(d.value / total * 100).toFixed(1)}%</div>` });
      svg.append(pth); const mid = a + da / 2; if (d.value / total > 0.05) { const rr = r0 ? (r0 + r1) / 2 : r1 * 0.66; svg.append(sv('text', { x: cx + rr * Math.cos(mid), y: cy + rr * Math.sin(mid) + 4, 'text-anchor': 'middle', class: 'slabel' }, Math.round((d.value / total) * 100) + '%')); } a += da + 0.012; });
    if (r0) { svg.append(sv('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'big' }, fmt(c.center ?? total, { unit: c.unit, compact: true })), sv('text', { x: cx, y: cy + 20, 'text-anchor': 'middle', class: 'tick' }, c.centerLabel || 'всего')); }
    return svg;
  };
  R.scatter = R.bubble = function (c, W, H, hid, series) {
    const type = norm(c.type), vis = series.map((s, i) => ({ ...s, i })).filter((s) => !hid.has(s.i));
    const pts = vis.map((s) => (s.data || []).map((p) => (Array.isArray(p) ? { x: num(p[0]), y: num(p[1]), r: num(p[2], 1), n: p[3] } : { x: num(p.x), y: num(p.y), r: num(p.r, 1), n: p.name })));
    const all = pts.flat(); const ml = 52, mr = 16, mt = 14, mb = 38, pw = W - ml - mr, ph = H - mt - mb;
    const xs = niceScale(Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)), 5), ys = niceScale(Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y)), 5);
    const X = (v) => ml + ((v - xs.lo) / (xs.hi - xs.lo || 1)) * pw, Y = (v) => mt + ph - ((v - ys.lo) / (ys.hi - ys.lo || 1)) * ph, rmax = Math.max(...all.map((p) => p.r), 1);
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    gridLines(svg, ys.ticks, Y, ml, pw, 0, c.unit); xs.ticks.forEach((t) => svg.append(sv('line', { x1: X(t), x2: X(t), y1: mt, y2: mt + ph, class: 'grid' }), sv('text', { x: X(t), y: H - mb + 18, 'text-anchor': 'middle', class: 'tick' }, axisFmt(t))));
    if (c.xlabel) svg.append(sv('text', { x: ml + pw / 2, y: H - 4, 'text-anchor': 'middle', class: 'axl' }, c.xlabel)); if (c.ylabel) svg.append(sv('text', { x: 12, y: mt + ph / 2, 'text-anchor': 'middle', class: 'axl', transform: `rotate(-90 12 ${mt + ph / 2})` }, c.ylabel));
    pts.forEach((arr, k) => { const col = vis[k].color; arr.forEach((p, j) => svg.append(sv('circle', { cx: X(p.x), cy: Y(p.y), r: type === 'bubble' ? 6 + 26 * Math.sqrt(p.r / rmax) : 5.5, fill: col, 'fill-opacity': 0.72, stroke: col, class: 'dot' + (anim.first ? ' pop' : ''), style: `animation-delay:${j * 12}ms`, 'data-tip': `<b>${esc(p.n || vis[k].name || '')}</b><div>x: <b>${fmt(p.x)}</b> · y: <b>${fmt(p.y)}</b>${type === 'bubble' ? ` · размер: <b>${fmt(p.r)}</b>` : ''}</div>` })));
      if (c.trend && arr.length > 1) { const m = arr.length, sx = sum(arr.map((p) => p.x)), sy = sum(arr.map((p) => p.y)), sxy = sum(arr.map((p) => p.x * p.y)), sxx = sum(arr.map((p) => p.x * p.x)), kk = (m * sxy - sx * sy) / (m * sxx - sx * sx || 1), b = (sy - kk * sx) / m; svg.append(sv('line', { x1: X(xs.lo), y1: Y(kk * xs.lo + b), x2: X(xs.hi), y2: Y(kk * xs.hi + b), stroke: col, 'stroke-dasharray': '6 5', 'stroke-width': 2, opacity: 0.85 })); } });
    return svg;
  };
  R.radar = function (c, W, H, hid, series) {
    const L = c.labels || [], n = Math.max(L.length, 3), svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    const cx = W / 2, cy = H / 2 + 4, r = Math.min(W, H) / 2 - 64, mx = c.max ?? niceScale(0, Math.max(...series.flatMap((s) => (s.data || []).map(num)), 1), 4).hi;
    const P = (i, k) => [cx + r * k * Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n), cy + r * k * Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / n)];
    for (let ring = 1; ring <= 4; ring++) svg.append(sv('polygon', { points: Array.from({ length: n }, (_, i) => P(i, ring / 4).join(',')).join(' '), class: 'gridp' }));
    for (let i = 0; i < n; i++) { svg.append(sv('line', { x1: cx, y1: cy, x2: P(i, 1)[0], y2: P(i, 1)[1], class: 'grid' })); const q = P(i, 1.14); svg.append(sv('text', { x: q[0], y: q[1] + 4, 'text-anchor': q[0] < cx - 6 ? 'end' : q[0] > cx + 6 ? 'start' : 'middle', class: 'tick lbl' }, L[i] ?? '')); }
    series.forEach((s, si) => { if (hid.has(si)) return; const pts = Array.from({ length: n }, (_, i) => P(i, clamp(num(s.data?.[i]) / mx, 0, 1.05)));
      svg.append(sv('polygon', { points: pts.map((p) => p.join(',')).join(' '), fill: s.color, 'fill-opacity': 0.22, stroke: s.color, 'stroke-width': 2.5, class: anim.first ? 'pop' : '' }));
      pts.forEach((p, i) => svg.append(sv('circle', { cx: p[0], cy: p[1], r: 4.5, fill: s.color, 'data-tip': `<b>${esc(L[i] ?? '')}</b><div><i style="background:${s.color}"></i>${esc(s.name || '')} <b>${fmt(num(s.data?.[i]), { unit: c.unit })}</b></div>` }))); });
    return svg;
  };
  R.heatmap = function (c, W, H) {
    const rows = c.ylabels || c.rows || [], cols = c.labels || c.columns || [], M = (c.matrix || c.data || []).map((r) => r.map((v) => (v == null ? null : num(v))));
    const flat = M.flat().filter((v) => v != null), lo = c.min ?? Math.min(...flat), hi = c.max ?? Math.max(...flat);
    const ml = clamp(Math.max(...rows.map((r) => String(r).length), 1) * 6.6 + 12, 40, W * 0.3), mt = 26, cw = (W - ml - 8) / Math.max(cols.length, 1), ch = Math.min(40, (H - mt - 8) / Math.max(rows.length, 1));
    const hh = mt + ch * rows.length + 8, svg = sv('svg', { viewBox: `0 0 ${W} ${hh}`, width: W, height: hh, class: 'svgc' });
    const col = (v) => { const t = clamp((v - lo) / (hi - lo || 1), 0, 1); const a = [40, 52, 96], b = [139, 124, 255], d = [52, 211, 153]; const m = t < 0.5 ? [a, b, t * 2] : [b, d, (t - 0.5) * 2]; return `rgb(${m[0].map((x, i) => Math.round(x + (m[1][i] - x) * m[2])).join(',')})`; };
    cols.forEach((l, j) => svg.append(sv('text', { x: ml + cw * j + cw / 2, y: 17, 'text-anchor': 'middle', class: 'tick' }, String(l).slice(0, 10))));
    rows.forEach((l, i) => { svg.append(sv('text', { x: ml - 8, y: mt + ch * i + ch / 2 + 4, 'text-anchor': 'end', class: 'tick lbl' }, String(l).slice(0, 24)));
      cols.forEach((cl, j) => { const v = M[i]?.[j]; if (v == null) return; svg.append(sv('rect', { x: ml + cw * j + 1.5, y: mt + ch * i + 1.5, width: cw - 3, height: ch - 3, rx: 6, fill: col(v), class: 'cell' + (anim.first ? ' pop' : ''), style: `animation-delay:${(i + j) * 18}ms`, 'data-tip': `<b>${esc(l)} × ${esc(cl)}</b><div>${fmt(v, { unit: c.unit })}</div>` }));
        if (cw > 38 && ch > 20) svg.append(sv('text', { x: ml + cw * j + cw / 2, y: mt + ch * i + ch / 2 + 4, 'text-anchor': 'middle', class: 'slabel' }, fmt(v, { compact: true }))); }); });
    return svg;
  };
  R.waterfall = function (c, W, H) {
    const L = c.labels || [], V = (c.values || c.series?.[0]?.data || []).map(num), totalsIdx = new Set(c.totals || []);
    const steps = []; let run = 0; V.forEach((v, i) => { if (totalsIdx.has(i) || (c.totalLast && i === V.length - 1)) { steps.push({ a: 0, b: run, v: run, tot: true }); } else { steps.push({ a: run, b: run + v, v }); run += v; } });
    const ml = 48, mr = 12, mt = 14, mb = 72, pw = W - ml - mr, ph = H - mt - mb, sc = niceScale(Math.min(0, ...steps.flatMap((s) => [s.a, s.b])), Math.max(...steps.flatMap((s) => [s.a, s.b])), 5);
    const Y = (v) => mt + ph - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ph, n = steps.length, bw = pw / n, svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    gridLines(svg, sc.ticks, Y, ml, pw, 0, c.unit);
    steps.forEach((s, i) => { const col = s.tot ? PAL[0] : s.v >= 0 ? PAL[1] : PAL[4], x = ml + bw * i + bw * 0.14;
      svg.append(sv('rect', { x, y: Math.min(Y(s.a), Y(s.b)), width: bw * 0.72, height: Math.max(2, Math.abs(Y(s.a) - Y(s.b))), rx: 5, fill: col, class: 'bar' + (anim.first ? ' grow' : ''), style: `animation-delay:${i * 45}ms`, 'data-tip': `<b>${esc(L[i] ?? '')}</b><div>${s.tot ? 'итого' : (s.v >= 0 ? '+' : '') + fmt(s.v, { unit: c.unit })}${s.tot ? ' <b>' + fmt(s.v, { unit: c.unit }) + '</b>' : ''}</div>` }),
        sv('text', { x: x + bw * 0.36, y: Math.min(Y(s.a), Y(s.b)) - 5, 'text-anchor': 'middle', class: 'vl' }, (s.tot ? '' : s.v >= 0 ? '+' : '') + fmt(s.v, { compact: true })), sv('text', { x: x + bw * 0.36, y: H - mb + 16, 'text-anchor': bw < 70 ? 'end' : 'middle', class: 'tick', transform: bw < 70 ? `rotate(-32 ${x + bw * 0.4} ${H - mb + 16})` : null }, String(L[i] ?? '').slice(0, 14)));
      if (i < n - 1) svg.append(sv('line', { x1: x + bw * 0.72, x2: x + bw * 1.14, y1: Y(s.b), y2: Y(s.b), class: 'grid', 'stroke-dasharray': '3 3' })); });
    return svg;
  };
  R.funnel = function (c, W, H, hid, series, items) {
    const vis = items.map((d, i) => ({ ...d, i })).filter((d) => !hid.has(d.i)), mx = Math.max(...vis.map((d) => d.value), 1), h = (H - 10) / Math.max(vis.length, 1), svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    vis.forEach((d, i) => { const w1 = (d.value / mx) * (W - 20), w2 = ((vis[i + 1]?.value ?? d.value * 0.7) / mx) * (W - 20), y = 5 + h * i, cx = W / 2;
      svg.append(sv('path', { d: `M${cx - w1 / 2},${y}L${cx + w1 / 2},${y}L${cx + w2 / 2},${y + h - 3}L${cx - w2 / 2},${y + h - 3}Z`, fill: d.color, class: 'slice' + (anim.first ? ' pop' : ''), style: `animation-delay:${i * 60}ms`, 'data-tip': `<b>${esc(d.name)}</b><div>${fmt(d.value, { unit: c.unit })} · ${(d.value / (vis[0].value || 1) * 100).toFixed(0)}% от начала${i ? ` · ${(d.value / (vis[i - 1].value || 1) * 100).toFixed(0)}% от прошлого` : ''}</div>` }),
        sv('text', { x: cx, y: y + h / 2 + 2, 'text-anchor': 'middle', class: 'slabel big2' }, `${d.name} · ${fmt(d.value, { compact: true })}`)); });
    return svg;
  };
  R.gauge = function (c, W, H) {
    const mn = num(c.min, 0), mx = num(c.max, 100), v = clamp(num(c.value ?? c.values?.[0]), mn, mx), zones = c.zones || [{ to: mx * 0.4, color: PAL[1] }, { to: mx * 0.75, color: PAL[2] }, { to: mx, color: PAL[4] }];
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H + 24}`, width: W, height: H + 24, class: 'svgc' }), cx = W / 2, cy = H - 6, r1 = Math.min(W / 2 - 14, H - 24), r0 = r1 * 0.74, A = (x) => Math.PI + ((x - mn) / (mx - mn || 1)) * Math.PI;
    let from = mn; zones.forEach((z) => { const to = Math.min(num(z.to, mx), mx); if (to > from) svg.append(sv('path', { d: arcPath(cx, cy, r0, r1, A(from), A(to)), fill: z.color || PAL[0], opacity: 0.28 })); from = to; });
    const col = (zones.find((z) => v <= num(z.to, mx)) || zones.at(-1)).color || PAL[0];
    svg.append(sv('path', { d: arcPath(cx, cy, r0, r1, A(mn), A(v)), fill: col, class: anim.first ? 'pop' : '' }));
    const ang = A(v), nx = cx + (r1 - 4) * Math.cos(ang), ny = cy + (r1 - 4) * Math.sin(ang);
    svg.append(sv('line', { x1: cx, y1: cy, x2: nx, y2: ny, stroke: 'var(--fg)', 'stroke-width': 3, 'stroke-linecap': 'round' }), sv('circle', { cx, cy, r: 7, fill: 'var(--fg)' }),
      sv('text', { x: cx, y: cy - r0 * 0.45, 'text-anchor': 'middle', class: 'big' }, fmt(v, { unit: c.unit, digits: c.digits })), sv('text', { x: cx - (r0 + r1) / 2, y: cy + 18, 'text-anchor': 'middle', class: 'tick' }, fmt(mn)), sv('text', { x: cx + (r0 + r1) / 2, y: cy + 18, 'text-anchor': 'middle', class: 'tick' }, fmt(mx)));
    if (c.label) svg.append(sv('text', { x: cx, y: cy + 18, 'text-anchor': 'middle', class: 'tick' }, c.label));
    return svg;
  };
  R.candlestick = function (c, W, H) {
    const L = c.labels || [], D = (c.data || c.series?.[0]?.data || []).map((r) => (Array.isArray(r) ? r.map(num) : [num(r.open), num(r.high), num(r.low), num(r.close)])), n = D.length;
    const ml = 52, mr = 12, mt = 14, mb = 34, pw = W - ml - mr, ph = H - mt - mb, sc = niceScale(Math.min(...D.map((d) => d[2])), Math.max(...D.map((d) => d[1])), 5);
    const Y = (v) => mt + ph - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ph, bw = pw / n, svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    gridLines(svg, sc.ticks, Y, ml, pw, 0, c.unit);
    D.forEach((d, i) => { const up = d[3] >= d[0], col = up ? PAL[1] : PAL[4], x = ml + bw * i + bw / 2, w = Math.max(3, Math.min(22, bw * 0.62));
      svg.append(sv('line', { x1: x, x2: x, y1: Y(d[1]), y2: Y(d[2]), stroke: col, 'stroke-width': 2 }), sv('rect', { x: x - w / 2, y: Math.min(Y(d[0]), Y(d[3])), width: w, height: Math.max(2, Math.abs(Y(d[0]) - Y(d[3]))), rx: 2, fill: col, class: 'bar', 'data-tip': `<b>${esc(L[i] ?? i + 1)}</b><div>откр. ${fmt(d[0])} · макс. ${fmt(d[1])}</div><div>мин. ${fmt(d[2])} · закр. <b>${fmt(d[3])}</b></div>` }));
      const step = Math.ceil(46 / bw); if (i % step === 0) svg.append(sv('text', { x, y: H - 12, 'text-anchor': 'middle', class: 'tick' }, String(L[i] ?? i + 1).slice(0, 7))); });
    return svg;
  };
  R.boxplot = function (c, W, H, hid, series) {
    const L = c.labels || series.map((s) => s.name), groups = (c.groups || series.map((s) => s.data || [])).map((a) => a.map(num).sort((x, y) => x - y));
    const q = (a, p) => { const i = (a.length - 1) * p, f = Math.floor(i); return a[f] + (a[Math.min(f + 1, a.length - 1)] - a[f]) * (i - f); };
    const st = groups.map((a) => { const q1 = q(a, 0.25), q3 = q(a, 0.75), iq = q3 - q1, lo = a.find((v) => v >= q1 - 1.5 * iq), hi = [...a].reverse().find((v) => v <= q3 + 1.5 * iq); return { q1, q3, med: q(a, 0.5), lo, hi, out: a.filter((v) => v < lo || v > hi), mean: sum(a) / a.length, n: a.length }; });
    const ml = 48, mr = 12, mt = 14, mb = 34, pw = W - ml - mr, ph = H - mt - mb, all = groups.flat(), sc = niceScale(Math.min(...all), Math.max(...all), 5), Y = (v) => mt + ph - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ph, bw = pw / groups.length, svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
    gridLines(svg, sc.ticks, Y, ml, pw, 0, c.unit);
    st.forEach((s, i) => { const x = ml + bw * i + bw / 2, w = Math.min(54, bw * 0.5), col = PAL[i % PAL.length];
      svg.append(sv('line', { x1: x, x2: x, y1: Y(s.lo), y2: Y(s.hi), stroke: col, 'stroke-width': 2 }), sv('rect', { x: x - w / 2, y: Y(s.q3), width: w, height: Math.max(2, Y(s.q1) - Y(s.q3)), rx: 6, fill: col, 'fill-opacity': 0.35, stroke: col, 'stroke-width': 2, 'data-tip': `<b>${esc(L[i] ?? '')}</b><div>медиана <b>${fmt(s.med)}</b> · среднее ${fmt(s.mean)}</div><div>Q1 ${fmt(s.q1)} · Q3 ${fmt(s.q3)}</div><div>мин ${fmt(s.lo)} · макс ${fmt(s.hi)} · n=${s.n}</div>` }),
        sv('line', { x1: x - w / 2, x2: x + w / 2, y1: Y(s.med), y2: Y(s.med), stroke: col, 'stroke-width': 3 }), ...s.out.map((v) => sv('circle', { cx: x, cy: Y(v), r: 3.5, fill: 'none', stroke: col, 'stroke-width': 2 })), sv('text', { x, y: H - 12, 'text-anchor': 'middle', class: 'tick' }, String(L[i] ?? '').slice(0, 12))); });
    return svg;
  };
  R.histogram = function (c, W, H, hid, series) {
    const vals = (c.values || series[0]?.data || []).map(num).filter(Number.isFinite), bins = clamp(c.bins || Math.ceil(Math.sqrt(vals.length)) || 8, 2, 60), mn = Math.min(...vals), mx = Math.max(...vals), w = (mx - mn) / bins || 1, counts = Array(bins).fill(0);
    vals.forEach((v) => counts[Math.min(bins - 1, Math.floor((v - mn) / w))]++);
    return R.bar({ ...c, type: 'bar', labels: counts.map((_, i) => fmt(mn + i * w, { compact: false, digits: 1 })), valueLabels: counts.length <= 22, unit: '' }, W, H, hid, [{ name: 'Частота', data: counts, color: PAL[0] }]);
  };
  R.treemap = function (c, W, H, hid, series, items) {
    const vis = items.map((d, i) => ({ ...d, i })).filter((d) => d.value > 0 && !hid.has(d.i)).sort((a, b) => b.value - a.value), total = sum(vis.map((d) => d.value)), hh = clamp(W * 0.62, 240, 420), svg = sv('svg', { viewBox: `0 0 ${W} ${hh}`, width: W, height: hh, class: 'svgc' });
    const rects = []; (function lay(arr, x, y, w, h) {
      if (!arr.length) return; if (arr.length === 1) { rects.push({ d: arr[0], x, y, w, h }); return; }
      const tot = sum(arr.map((d) => d.value)); let acc = 0, k = 0; const half = tot / 2; while (k < arr.length - 1 && acc + arr[k].value / 2 < half) acc += arr[k++].value;
      k = Math.max(1, k); const a = arr.slice(0, k), b = arr.slice(k), fa = sum(a.map((d) => d.value)) / tot;
      if (w >= h) { lay(a, x, y, w * fa, h); lay(b, x + w * fa, y, w * (1 - fa), h); } else { lay(a, x, y, w, h * fa); lay(b, x, y + h * fa, w, h * (1 - fa)); }
    })(vis, 0, 0, W, hh);
    rects.forEach((r, i) => { svg.append(sv('rect', { x: r.x + 2, y: r.y + 2, width: Math.max(0, r.w - 4), height: Math.max(0, r.h - 4), rx: 10, fill: r.d.color, 'fill-opacity': 0.85, class: 'cell' + (anim.first ? ' pop' : ''), style: `animation-delay:${i * 40}ms`, 'data-tip': `<b>${esc(r.d.name)}</b><div>${fmt(r.d.value, { unit: c.unit })} · ${(r.d.value / total * 100).toFixed(1)}%</div>` }));
      if (r.w > 60 && r.h > 28) svg.append(sv('text', { x: r.x + 12, y: r.y + 22, class: 'tl' }, String(r.d.name).slice(0, Math.floor(r.w / 8)))); if (r.w > 60 && r.h > 48) svg.append(sv('text', { x: r.x + 12, y: r.y + 40, class: 'tl dim' }, fmt(r.d.value, { unit: c.unit, compact: true }))); });
    return svg;
  };

  // ---------- климатограмма ----------
  function mountClimate(host, c) {
    const T = (c.temps || c.temperature || []).map(num), P = (c.precip || c.precipitation || []).map(num), n = Math.min(T.length || 12, P.length || 12, 12) || 12;
    const months = c.months || MONTHS, style = c.style === 'walter' ? 'walter' : 'bars';
    const wrap = el('div', { class: 'chartbox' }); host.append(wrap); tipDelegate(wrap);
    const stats = (() => { const mean = sum(T) / T.length, ap = sum(P), hot = T.indexOf(Math.max(...T)), cold = T.indexOf(Math.min(...T)), wet = P.indexOf(Math.max(...P)), dry = P.indexOf(Math.min(...P)); return { mean, ap, amp: Math.max(...T) - Math.min(...T), hot, cold, wet, dry }; })();
    const pU = (p) => (p <= 100 ? p / 2 : 50 + (p - 100) / 10), pBack = (u) => (u <= 50 ? u * 2 : 100 + (u - 50) * 10);
    const draw = () => {
      wrap.querySelector('.surface')?.remove();
      const W = Math.max(280, Math.floor(wrap.clientWidth || host.clientWidth || 360)), H = clamp(W * 0.8, 280, 430), ml = 44, mr = 46, mt = 22, mb = 30, pw = W - ml - mr, ph = H - mt - mb;
      const tLo = Math.min(...T) < 0 ? Math.floor(Math.min(...T) / 10) * 10 : 0, need = Math.max(...P.map(pU)), tHi = Math.max(Math.ceil((Math.max(...T) + 1) / 10) * 10, Math.ceil(need / 10) * 10, tLo + 20);
      const Y = (u) => mt + ph - ((u - tLo) / (tHi - tLo)) * ph, bw = pw / n, X = (i) => ml + bw * i + bw / 2;
      const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc' });
      for (let u = tLo; u <= tHi; u += 10) { svg.append(sv('line', { x1: ml, x2: ml + pw, y1: Y(u), y2: Y(u), class: 'grid' }), sv('text', { x: ml - 7, y: Y(u) + 4, 'text-anchor': 'end', class: 'tick', style: 'fill:#F87171' }, u + '°'), sv('text', { x: ml + pw + 7, y: Y(u) + 4, 'text-anchor': 'start', class: 'tick', style: 'fill:#60A5FA' }, Math.round(pBack(u)))); }
      svg.append(sv('text', { x: ml - 7, y: 11, 'text-anchor': 'end', class: 'axl', style: 'fill:#F87171' }, '°C'), sv('text', { x: ml + pw + 7, y: 11, 'text-anchor': 'start', class: 'axl', style: 'fill:#60A5FA' }, 'мм'), sv('line', { x1: ml, x2: ml + pw, y1: Y(0), y2: Y(0), class: 'axis' }));
      const tp = Array.from({ length: n }, (_, i) => [X(i), Y(T[i])]);
      if (style === 'bars') {
        for (let i = 0; i < n; i++) { const u = pU(P[i]), over = P[i] > 100; svg.append(sv('rect', { x: X(i) - bw * 0.34, y: Y(Math.min(u, over ? 50 : u)), width: bw * 0.68, height: Math.max(1, Y(0) - Y(Math.min(u, over ? 50 : u))), rx: 5, fill: '#60A5FA', 'fill-opacity': 0.75, class: 'bar' + (anim.first ? ' grow' : ''), style: `animation-delay:${i * 35}ms` }));
          if (over) svg.append(sv('rect', { x: X(i) - bw * 0.34, y: Y(u), width: bw * 0.68, height: Math.max(1, Y(50) - Y(u)), rx: 5, fill: '#1E3A8A', 'fill-opacity': 0.9 })); }
      } else {
        const pp = Array.from({ length: n }, (_, i) => [X(i), Y(pU(P[i]))]); const seg = [];
        for (let i = 0; i < n - 1; i++) { const a = T[i] - pU(P[i]), b = T[i + 1] - pU(P[i + 1]); const humid = (a <= 0 && b <= 0), dry = (a >= 0 && b >= 0); const piece = (x0, x1, t0, t1, p0, p1) => `${x0},${t0} ${x1},${t1} ${x1},${p1} ${x0},${p0}`;
          if (humid || dry) seg.push([dry, piece(pp[i][0], pp[i + 1][0], tp[i][1], tp[i + 1][1], pp[i][1], pp[i + 1][1])]);
          else { const f = a / (a - b), xm = pp[i][0] + (pp[i + 1][0] - pp[i][0]) * f, ym = tp[i][1] + (tp[i + 1][1] - tp[i][1]) * f; seg.push([a > 0, `${pp[i][0]},${tp[i][1]} ${xm},${ym} ${pp[i][0]},${pp[i][1]}`], [b > 0, `${xm},${ym} ${pp[i + 1][0]},${tp[i + 1][1]} ${pp[i + 1][0]},${pp[i + 1][1]}`]); } }
        const hid = uid(); svg.append(sv('defs', {}, sv('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, sv('circle', { cx: 2, cy: 2, r: 1.2, fill: '#F87171' }))));
        seg.forEach(([dry, pts]) => svg.append(sv('polygon', { points: pts, fill: dry ? `url(#${hid})` : '#60A5FA', 'fill-opacity': dry ? 0.9 : 0.45, class: anim.first ? 'fade' : '' })));
        svg.append(sv('path', { d: monotone(pp), fill: 'none', stroke: '#60A5FA', 'stroke-width': 3, 'stroke-linecap': 'round', pathLength: 1, class: 'ln' + (anim.first ? ' draw' : '') }));
      }
      svg.append(sv('path', { d: monotone(tp), fill: 'none', stroke: '#F87171', 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1, class: 'ln' + (anim.first ? ' draw' : '') }));
      tp.forEach((p) => svg.append(sv('circle', { cx: p[0], cy: p[1], r: 4, fill: 'var(--bg)', stroke: '#F87171', 'stroke-width': 2.4 })));
      for (let i = 0; i < n; i++) { svg.append(sv('text', { x: X(i), y: H - 10, 'text-anchor': 'middle', class: 'tick' }, bw < 31 ? String(months[i] ?? MONTHS[i]).slice(0, 1).toUpperCase() : (months[i] ?? MONTHS[i])), sv('rect', { x: X(i) - bw / 2, y: mt, width: bw, height: ph, fill: 'transparent', class: 'hit', 'data-tip': `<b>${esc(months[i] ?? MONTHS[i])}</b><div><i style="background:#F87171"></i>температура <b>${fmt(T[i], { unit: '°C' })}</b></div><div><i style="background:#60A5FA"></i>осадки <b>${fmt(P[i], { unit: 'мм' })}</b></div>` })); }
      const s = el('div', { class: 'surface' }); s.append(svg); wrap.prepend(s);
    };
    draw();
    const m = (i) => months[i] ?? MONTHS[i];
    wrap.append(el('div', { class: 'legend' }, el('span', { class: 'chip' }, el('i', { style: { background: '#F87171' } }), 'температура, °C'), el('span', { class: 'chip' }, el('i', { style: { background: '#60A5FA' } }), 'осадки, мм' + (style === 'walter' ? ' · синее — влажный период, точки — засушливый' : ''))));
    host.append(el('div', { class: 'facts' }, ...[['Средняя годовая температура', fmt(stats.mean, { unit: '°C', digits: 1 })], ['Сумма осадков за год', fmt(stats.ap, { unit: 'мм', digits: 0 })], ['Амплитуда температур', fmt(stats.amp, { unit: '°C', digits: 1 })],
      ['Самый тёплый месяц', `${m(stats.hot)} (${fmt(T[stats.hot], { unit: '°C', digits: 1 })})`], ['Самый холодный месяц', `${m(stats.cold)} (${fmt(T[stats.cold], { unit: '°C', digits: 1 })})`], ['Больше всего осадков', `${m(stats.wet)} (${fmt(P[stats.wet], { unit: 'мм', digits: 0 })})`], ['Меньше всего осадков', `${m(stats.dry)} (${fmt(P[stats.dry], { unit: 'мм', digits: 0 })})`]].map(([k, v]) => el('div', { class: 'fact' }, el('span', {}, k), el('b', {}, v)))));
    let lw = wrap.clientWidth; new ResizeObserver(() => { if (Math.abs(wrap.clientWidth - lw) > 8) { lw = wrap.clientWidth; draw(); } }).observe(wrap);
    anim.first = false;
  }

  // ---------- таблица ----------
  function mountTable(host, c) {
    const cols = (c.columns || []).map((k, i) => (typeof k === 'string' ? { key: k, label: k } : { ...k, key: k.key ?? k.label ?? String(i), label: k.label ?? k.key }));
    let rows = (c.rows || []).map((r) => (Array.isArray(r) ? Object.fromEntries(cols.map((cc, i) => [cc.key, r[i]])) : r));
    if (!cols.length && rows[0]) Object.keys(rows[0]).forEach((k) => cols.push({ key: k, label: k }));
    cols.forEach((cc) => { if (!cc.type) { const vs = rows.map((r) => r[cc.key]).filter((v) => v != null && v !== ''); cc.type = vs.length && vs.every((v) => typeof v === 'number' || (/^-?[\d\s.,]+%?$/.test(String(v)) && String(v).trim() !== '')) ? 'num' : 'text'; } });
    const numOf = (v) => num(v, NaN);
    const colRange = (k) => { const v = rows.map((r) => numOf(r[k])).filter(Number.isFinite); return [Math.min(...v), Math.max(...v)]; };
    const bars = new Set(c.bars || cols.filter((x) => x.type === 'bar').map((x) => x.key)), heat = new Set(c.heat || cols.filter((x) => x.type === 'heat').map((x) => x.key)), delta = new Set(c.delta || cols.filter((x) => x.type === 'delta').map((x) => x.key));
    let sortK = c.sortBy ?? null, sortD = c.sortDir === 'asc' ? 1 : -1, q = '', page = 0; const size = c.pageSize || (rows.length > 15 ? 10 : 9999);
    const box = el('div', { class: 'tablebox' }); host.append(box);
    const tools = el('div', { class: 'tools' }); const search = el('input', { type: 'search', placeholder: 'Поиск…', class: 'inp', oninput: (e) => { q = e.target.value.toLowerCase(); page = 0; draw(); } });
    if (c.search !== false && rows.length > 6) tools.append(search);
    tools.append(el('button', { class: 'btn ghost', type: 'button', onclick: () => { const t = [cols.map((x) => x.label).join('\t'), ...view().map((r) => cols.map((x) => r[x.key] ?? '').join('\t'))].join('\n'); (navigator.clipboard?.writeText(t) || Promise.reject()).then(() => flash('Скопировано'), () => flash('Не удалось')); } }, 'Копировать'));
    const flash = (t) => { const f = el('span', { class: 'flash' }, t); tools.append(f); setTimeout(() => f.remove(), 1400); };
    box.append(tools); const scroller = el('div', { class: 'tscroll' }), pager = el('div', { class: 'pager' }); box.append(scroller, pager);
    const view = () => { let v = rows.filter((r) => !q || cols.some((x) => String(r[x.key] ?? '').toLowerCase().includes(q))); if (sortK != null) { const cc = cols.find((x) => x.key === sortK); v = [...v].sort((a, b) => (cc.type === 'text' ? String(a[sortK] ?? '').localeCompare(String(b[sortK] ?? ''), 'ru') : (numOf(a[sortK]) || 0) - (numOf(b[sortK]) || 0)) * sortD); } return v; };
    function draw() {
      const v = view(), pages = Math.max(1, Math.ceil(v.length / size)); page = Math.min(page, pages - 1); const cur = v.slice(page * size, page * size + size);
      const table = el('table', { class: 'tbl' }); const trh = el('tr');
      cols.forEach((x) => trh.append(el('th', { class: (x.type === 'text' ? '' : 'r') + (sortK === x.key ? ' sorted' : ''), onclick: () => { if (c.sortable === false) return; if (sortK === x.key) sortD = -sortD; else { sortK = x.key; sortD = x.type === 'text' ? 1 : -1; } draw(); } }, x.label, sortK === x.key ? el('em', {}, sortD === 1 ? ' ▲' : ' ▼') : '')));
      table.append(el('thead', {}, trh)); const tb = el('tbody');
      cur.forEach((r) => { const tr = el('tr'); cols.forEach((x) => { const raw = r[x.key], nv = numOf(raw); let td;
        const shown = typeof raw === 'number' ? fmt(raw, { unit: x.unit, format: x.format, digits: x.digits, compact: false }) : (raw ?? '');
        if (bars.has(x.key) && Number.isFinite(nv)) { const [lo, hi] = colRange(x.key); td = el('td', { class: 'r barcell' }, el('div', { class: 'barbg', style: { width: clamp(((nv - Math.min(0, lo)) / ((hi - Math.min(0, lo)) || 1)) * 100, 0, 100) + '%' } }), el('span', {}, shown)); }
        else if (heat.has(x.key) && Number.isFinite(nv)) { const [lo, hi] = colRange(x.key), t = clamp((nv - lo) / (hi - lo || 1), 0, 1); td = el('td', { class: 'r', style: { background: `rgba(139,124,255,${0.08 + t * 0.5})` } }, shown); }
        else if (delta.has(x.key) && Number.isFinite(nv)) td = el('td', { class: 'r ' + (nv > 0 ? 'up' : nv < 0 ? 'down' : '') }, (nv > 0 ? '▲ ' : nv < 0 ? '▼ ' : '') + (typeof raw === 'number' ? fmt(Math.abs(raw), { unit: x.unit || '%', digits: x.digits ?? 1 }) : String(raw).replace('-', '')));
        else if (x.type === 'badge') td = el('td', {}, el('span', { class: 'badge', style: { '--c': (c.badges?.[raw]) || PAL[Math.abs(String(raw).split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)) % PAL.length] } }, shown));
        else td = el('td', { class: x.type === 'text' ? '' : 'r' }, shown); tr.append(td); }); tb.append(tr); });
      if (!cur.length) tb.append(el('tr', {}, el('td', { colspan: cols.length, class: 'empty' }, 'Ничего не найдено')));
      table.append(tb);
      if (c.totals) { const tf = el('tr', { class: 'tot' }); cols.forEach((x, i) => tf.append(el('td', { class: x.type === 'text' ? '' : 'r' }, x.type !== 'text' ? fmt(sum(v.map((r) => numOf(r[x.key])).filter(Number.isFinite)), { unit: x.unit, digits: x.digits, compact: false }) : i === 0 ? 'Итого' : ''))); table.append(el('tfoot', {}, tf)); }
      scroller.innerHTML = ''; scroller.append(table);
      pager.innerHTML = ''; if (pages > 1) pager.append(el('button', { class: 'btn ghost', type: 'button', disabled: page === 0, onclick: () => { page--; draw(); } }, '‹'), el('span', {}, `${page + 1} / ${pages} · ${v.length}`), el('button', { class: 'btn ghost', type: 'button', disabled: page >= pages - 1, onclick: () => { page++; draw(); } }, '›'));
    }
    draw();
  }

  // ---------- карточки показателей и дашборд ----------
  function spark(vals, color) {
    const w = 96, h = 34, v = vals.map(num), mn = Math.min(...v), mx = Math.max(...v), P = v.map((y, i) => [(i / Math.max(v.length - 1, 1)) * w, h - 3 - ((y - mn) / (mx - mn || 1)) * (h - 8)]), id = uid();
    return sv('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'spark' }, sv('defs', {}, sv('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, sv('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.35 }), sv('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }))),
      sv('path', { d: monotone(P) + `L${w},${h}L0,${h}Z`, fill: `url(#${id})` }), sv('path', { d: monotone(P), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round' }));
  }
  function countUp(node, to, o) { const t0 = performance.now(), d = 700, from = 0; const f = (t) => { const k = clamp((t - t0) / d, 0, 1), e = 1 - (1 - k) ** 3; node.textContent = fmt(from + (to - from) * e, o); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
  function mountCards(host, cards) {
    const grid = el('div', { class: 'cards' }); host.append(grid);
    cards.forEach((k, i) => { const col = k.color || PAL[i % PAL.length], isN = typeof k.value === 'number' || (k.value != null && Number.isFinite(parseFloat(k.value)) && /^-?[\d.,\s]+$/.test(String(k.value))), val = el('div', { class: 'kv' });
      const o = { unit: k.unit, format: k.format, digits: k.digits }; if (isN) countUp(val, num(k.value), o); else val.textContent = k.value ?? '—';
      const d = k.delta != null ? num(k.delta, NaN) : NaN;
      grid.append(el('div', { class: 'card kpi', style: { '--c': col } }, el('div', { class: 'kl' }, el('i', {}), k.label), val, Number.isFinite(d) ? el('div', { class: 'kd ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') }, (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '') + Math.abs(d).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%', k.note ? el('span', {}, ' ' + k.note) : '') : (k.note ? el('div', { class: 'kd' }, k.note) : ''), k.trend?.length > 1 ? spark(k.trend, col) : ''));
    });
  }
  function mountBlock(host, b) {
    const kind = b.kind || (b.cards ? 'cards' : b.columns || b.rows ? 'table' : 'chart');
    const card = el('section', { class: 'card block' + (b.wide ? ' wide' : '') }); host.append(card);
    if (b.title && kind !== 'cards') card.append(el('h3', {}, b.title)); if (b.subtitle) card.append(el('p', { class: 'sub' }, b.subtitle));
    ({ chart: () => mountChart(card, b), climatogram: () => mountClimate(card, b), table: () => mountTable(card, b), cards: () => mountCards(card, b.cards || []), gauge: () => mountChart(card, { ...b, type: 'gauge' }) }[kind] || (() => mountChart(card, b)))();
    if (b.note) card.append(el('p', { class: 'note' }, b.note));
  }
  function mountDashboard(host, c) {
    if (c.cards?.length) mountCards(host, c.cards);
    const grid = el('div', { class: 'grid2' }); host.append(grid);
    (c.blocks || c.charts?.map((x) => ({ ...x, kind: 'chart' })) || []).forEach((b) => mountBlock(grid, b));
    if (c.table) mountBlock(grid, { ...c.table, kind: 'table', wide: true });
  }

  // ---------- калькулятор ----------
  function mountCalc(host, c) {
    const fields = c.fields || [], state = {};
    fields.forEach((f) => { state[f.id] = f.value ?? (f.type === 'select' ? (f.options?.[0]?.value ?? f.options?.[0]) : f.type === 'toggle' ? false : f.type === 'date' ? new Date().toISOString().slice(0, 10) : f.min ?? 0); });
    const inputs = el('div', { class: 'card fields' }), out = el('div', { class: 'outs' }), charts = el('div', { class: 'grid2' });
    host.append(el('div', { class: 'calc' }, inputs, out, charts));
    const refs = {};
    fields.forEach((f) => { if (f.dependsOn) { const l = (f.optionsMap?.[state[f.dependsOn]] || []).map(String); if (!l.includes(String(state[f.id]))) state[f.id] = l[0] ?? ''; } });
    const optVal = (o) => (typeof o === 'object' ? o.value : o), optLab = (o) => (typeof o === 'object' ? o.label ?? o.value : o);
    fields.forEach((f) => {
      const row = el('div', { class: 'field' }); const lab = el('label', {}, f.label || f.id, f.unit ? el('small', {}, ' ' + f.unit) : '');
      let ctl, val = el('output', { class: 'fv' });
      const upd = () => { val.textContent = f.type === 'select' || f.type === 'date' || f.type === 'toggle' ? '' : fmt(num(state[f.id]), { digits: f.digits ?? (f.step && f.step < 1 ? 2 : 0), compact: false, unit: f.unit && /^[%°₽$€]/.test(f.unit) ? f.unit : '' }); };
      const optsOf = () => (f.dependsOn ? f.optionsMap?.[state[f.dependsOn]] || [] : f.options || []);
      const fillOpts = () => { if (f.dependsOn) { const list = optsOf(); if (!list.map(optVal).map(String).includes(String(state[f.id]))) state[f.id] = list[0] != null ? optVal(list[0]) : ''; } ctl.innerHTML = ''; optsOf().forEach((o) => ctl.append(el('option', { value: optVal(o), selected: String(optVal(o)) === String(state[f.id]) }, optLab(o)))); };
      if (f.type === 'select') { ctl = el('select', { class: 'inp', onchange: (e) => { state[f.id] = e.target.value; fields.forEach((g) => { if (g.dependsOn === f.id) refs[g.id].fill(); }); compute(); } }); fillOpts(); }
      else if (f.type === 'toggle') ctl = el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: !!state[f.id], onchange: (e) => { state[f.id] = e.target.checked; compute(); } }), el('span', {}));
      else if (f.type === 'date') ctl = el('input', { type: 'date', class: 'inp', value: state[f.id], onchange: (e) => { state[f.id] = e.target.value; compute(); } });
      else if (f.type === 'number') { ctl = el('input', { type: 'number', class: 'inp', inputmode: 'decimal', value: state[f.id], min: f.min, max: f.max, step: f.step || 'any', oninput: (e) => { state[f.id] = num(e.target.value); compute(); } }); }
      else { const mn = num(f.min, 0), mx = num(f.max, 100); ctl = el('input', { type: 'range', min: mn, max: mx, step: f.step || (mx - mn > 50 ? 1 : (mx - mn) / 100), value: state[f.id], oninput: (e) => { state[f.id] = num(e.target.value); upd(); compute(); } }); }
      upd(); refs[f.id] = { ctl, val, upd, fill: f.type === 'select' ? fillOpts : () => {} };
      row.append(el('div', { class: 'frow' }, lab, f.type === 'range' || !f.type ? val : ''), ctl); inputs.append(row);
    });
    const scope = () => { const s = {}; for (const f of fields) { const v = state[f.id]; s[f.id] = f.type === 'select' ? (Number.isFinite(parseFloat(v)) && /^-?[\d.]+$/.test(String(v)) ? parseFloat(v) : v) : f.type === 'date' ? (new Date(v).getTime() / 864e5) : f.type === 'toggle' ? +v : num(v); } return s; };
    function compute() {
      const sc = scope(), vals = {};
      (c.vars || []).forEach((v) => { sc[v.id] = safeEval(v.expr, sc); });
      out.innerHTML = '';
      (c.outputs || []).forEach((o) => { const v = safeEval(o.expr, sc); sc[o.id || o.label] = v; vals[o.id] = v;
        out.append(el('div', { class: 'card out' + (o.big ? ' big' : ''), 'data-k': o.id }, el('span', {}, o.label), el('b', {}, typeof v === 'string' ? v : fmt(v, { unit: o.unit, format: o.format, digits: o.digits })), o.note ? el('small', {}, o.note) : ''));
      });
      charts.innerHTML = '';
      (c.charts || []).forEach((ch) => { const card = el('section', { class: 'card block' }); if (ch.title) card.append(el('h3', {}, ch.title)); charts.append(card);
        try {
          if (ch.parts) { const parts = ch.parts.map((p, i) => ({ name: p.label, value: Math.max(0, safeEval(p.expr, sc)), color: p.color })); mountChart(card, { type: ch.type || 'donut', items: parts, unit: ch.unit, center: ch.center != null ? safeEval(ch.center, sc) : undefined, centerLabel: ch.centerLabel }); }
          else { const n = clamp(Math.round(safeEval(String(ch.n ?? 12), sc)), 1, 600), step = clamp(Math.ceil(n / 60), 1, 60), ts = []; for (let t = 0; t <= n; t += step) ts.push(t); if (ts.at(-1) !== n) ts.push(n);
            const lab = ch.xlabel ? (t) => (ch.labelExpr ? safeEval(ch.labelExpr, { ...sc, t }) : t) : (t) => t;
            mountChart(card, { type: ch.type || 'area', labels: ts.map(lab), series: (ch.series || []).map((s) => ({ name: s.name, color: s.color, data: ts.map((t) => safeEval(s.expr, { ...sc, t })) })), unit: ch.unit, xlabel: ch.xlabel, stacked: ch.stacked, valueLabels: false }); }
        } catch (e) { card.append(el('div', { class: 'err' }, e.message)); } });
    }
    compute();
    if (c.notes) host.append(el('p', { class: 'note' }, c.notes));
  }

  // ---------- графопостроитель с ползунками ----------
  function mountGrapher(host, c) {
    const params = (c.params || []).map((p) => ({ ...p, value: p.value ?? p.min ?? 1 })), fns = (c.functions || ['sin(x)']).map(String);
    const st = { x0: num(c.xmin, -10), x1: num(c.xmax, 10), y0: num(c.ymin, -6), y1: num(c.ymax, 6) }, vals = Object.fromEntries(params.map((p) => [p.name, p.value]));
    const box = el('div', { class: 'card chartbox' }), ctl = el('div', { class: 'card fields' }); host.append(box, ctl);
    params.forEach((p) => { const out = el('output', { class: 'fv' }, String(p.value)); ctl.append(el('div', { class: 'field' }, el('div', { class: 'frow' }, el('label', {}, p.name, el('small', {}, p.label ? ' — ' + p.label : '')), out), el('input', { type: 'range', min: p.min ?? -5, max: p.max ?? 5, step: p.step ?? 0.1, value: p.value, oninput: (e) => { vals[p.name] = num(e.target.value); out.textContent = vals[p.name]; draw(); } }))); });
    const vars = ['x', ...params.map((p) => p.name)], cf = fns.map((f) => { try { return compile(f.replace(/^\s*[a-z]\w*\(x\)\s*=\s*/i, '').replace(/^\s*y\s*=\s*/i, ''), vars); } catch (e) { return null; } });
    const tag = el('div', { class: 'legend' }); fns.forEach((f, i) => tag.append(el('span', { class: 'chip' }, el('i', { style: { background: PAL[i % PAL.length] } }), 'y = ' + f))); host.append(tag);
    const draw = () => {
      box.innerHTML = ''; const W = Math.max(260, box.clientWidth || 340), H = clamp(W * 0.8, 260, 420), svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'svgc', style: 'touch-action:none;cursor:grab' });
      const X = (v) => ((v - st.x0) / (st.x1 - st.x0)) * W, Y = (v) => H - ((v - st.y0) / (st.y1 - st.y0)) * H, ix = (px) => st.x0 + (px / W) * (st.x1 - st.x0), iy = (py) => st.y0 + ((H - py) / H) * (st.y1 - st.y0);
      const xs = niceScale(st.x0, st.x1, 8), ys = niceScale(st.y0, st.y1, 6);
      xs.ticks.forEach((t) => { if (t < st.x0 || t > st.x1) return; svg.append(sv('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: t === 0 ? 'axis' : 'grid' }), sv('text', { x: X(t) + 3, y: clamp(Y(0) + 13, 12, H - 4), class: 'tick' }, t === 0 ? '' : axisFmt(t))); });
      ys.ticks.forEach((t) => { if (t < st.y0 || t > st.y1) return; svg.append(sv('line', { x1: 0, x2: W, y1: Y(t), y2: Y(t), class: t === 0 ? 'axis' : 'grid' }), sv('text', { x: clamp(X(0) + 4, 2, W - 36), y: Y(t) - 3, class: 'tick' }, t === 0 ? '' : axisFmt(t))); });
      cf.forEach((f, k) => { if (!f) return; let d = '', pen = false, prev = null; const N = Math.min(900, Math.floor(W * 1.5));
        for (let i = 0; i <= N; i++) { const x = st.x0 + ((st.x1 - st.x0) * i) / N; let y; try { y = f({ x, ...vals }); } catch { y = NaN; } if (!Number.isFinite(y) || Math.abs(y) > 1e6 || (prev != null && Math.abs(y - prev) > (st.y1 - st.y0) * 4)) { pen = false; prev = null; continue; } d += (pen ? 'L' : 'M') + X(x).toFixed(1) + ',' + Y(y).toFixed(1); pen = true; prev = y; }
        svg.append(sv('path', { d, fill: 'none', stroke: PAL[k % PAL.length], 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); });
      const dot = sv('g', { opacity: 0 }), vl = sv('line', { y1: 0, y2: H, class: 'cross' }); dot.append(vl); const dots = cf.map((f, k) => { const cc = sv('circle', { r: 5, fill: PAL[k % PAL.length], stroke: 'var(--bg)', 'stroke-width': 2 }); dot.append(cc); return cc; }); svg.append(dot);
      const pt = new Map(); let dragPrev = null, pinch = null;
      const rel = (e) => { const r = svg.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
      svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); pt.set(e.pointerId, rel(e)); dragPrev = [...pt.values()][0]; pinch = pt.size === 2 ? Math.hypot(...[...pt.values()].reduce((a, p, i, arr) => (i ? [p[0] - arr[0][0], p[1] - arr[0][1]] : a), [0, 0])) : null; });
      svg.addEventListener('pointermove', (e) => { const p = rel(e);
        if (pt.has(e.pointerId)) { pt.set(e.pointerId, p);
          if (pt.size === 1 && dragPrev) { const dx = (p[0] - dragPrev[0]) / W * (st.x1 - st.x0), dy = (p[1] - dragPrev[1]) / H * (st.y1 - st.y0); st.x0 -= dx; st.x1 -= dx; st.y0 += dy; st.y1 += dy; dragPrev = p; draw(); return; }
          if (pt.size === 2) { const [a, b] = [...pt.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / dist, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = dist; return; } }
        const x = ix(p[0]); dot.setAttribute('opacity', 1); vl.setAttribute('x1', p[0]); vl.setAttribute('x2', p[0]); let tip = `<b>x = ${fmt(+x.toFixed(3))}</b>`;
        cf.forEach((f, k) => { if (!f) return; let y; try { y = f({ x, ...vals }); } catch { y = NaN; } dots[k].setAttribute('opacity', Number.isFinite(y) ? 1 : 0); if (Number.isFinite(y)) { dots[k].setAttribute('cx', p[0]); dots[k].setAttribute('cy', Y(y)); tip += `<div><i style="background:${PAL[k % PAL.length]}"></i>${esc(fns[k])} = <b>${fmt(+y.toFixed(4))}</b></div>`; } }); showTip(tip, e.clientX, e.clientY); });
      const up = (e) => { pt.delete(e.pointerId); dragPrev = pt.size ? [...pt.values()][0] : null; pinch = null; }; svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('pointerleave', () => { dot.setAttribute('opacity', 0); hideTip(); });
      const zoom = (k, px, py) => { const cx = ix(px), cy = iy(py); k = clamp(k, 0.5, 2); st.x0 = cx - (cx - st.x0) * k; st.x1 = cx + (st.x1 - cx) * k; st.y0 = cy - (cy - st.y0) * k; st.y1 = cy + (st.y1 - cy) * k; draw(); };
      svg.addEventListener('wheel', (e) => { e.preventDefault(); const p = rel(e); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, p[0], p[1]); }, { passive: false });
      box.append(svg);
    };
    draw(); host.append(el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => { Object.assign(st, { x0: num(c.xmin, -10), x1: num(c.xmax, 10), y0: num(c.ymin, -6), y1: num(c.ymax, 6) }); draw(); } }, 'Сбросить вид'), el('span', { class: 'note' }, 'Тяните график, чтобы двигать; щипок или колесо — масштаб.')));
    new ResizeObserver(() => draw()).observe(box);
  }

  // ---------- таймлайн, таймер, тест, карточки ----------
  function mountTimeline(host, c) {
    const list = el('div', { class: 'tl-list' }); host.append(list);
    (c.events || []).forEach((e, i) => { const col = e.color || PAL[i % PAL.length], body = el('div', { class: 'tl-body' }, e.text || ''); const it = el('div', { class: 'tl-item', style: { '--c': col, animationDelay: i * 60 + 'ms' }, onclick: () => it.classList.toggle('open') }, el('div', { class: 'tl-dot' }), el('div', { class: 'tl-card' }, el('div', { class: 'tl-date' }, e.date || ''), el('div', { class: 'tl-title' }, e.title || ''), e.text ? body : '')); if (i === 0) it.classList.add('open'); list.append(it); });
  }
  function mountTimer(host, c) {
    const total = Math.round(num(c.minutes, 25) * 60), card = el('div', { class: 'card timer' }); host.append(card);
    let left = total, run = false, t = null, rounds = 0; const R0 = 92, circ = 2 * Math.PI * R0;
    const ring = sv('circle', { cx: 110, cy: 110, r: R0, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': circ, transform: 'rotate(-90 110 110)' });
    const label = el('div', { class: 'tt' }), sub = el('div', { class: 'note' }, c.label || 'Сфокусируйтесь на одной задаче');
    const svg = sv('svg', { viewBox: '0 0 220 220', width: 220, height: 220 }, sv('circle', { cx: 110, cy: 110, r: R0, fill: 'none', stroke: 'var(--grid)', 'stroke-width': 12 }), ring);
    const show = () => { const m = Math.floor(left / 60), s = left % 60; label.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; ring.setAttribute('stroke-dashoffset', circ * (1 - left / total)); };
    const b1 = el('button', { class: 'btn', type: 'button', onclick: () => { run = !run; b1.textContent = run ? 'Пауза' : 'Старт'; if (run) t = setInterval(() => { left--; show(); if (left <= 0) { clearInterval(t); run = false; rounds++; b1.textContent = 'Старт'; left = total; show(); sub.textContent = `Готово! Завершено подходов: ${rounds}`; try { navigator.vibrate?.([200, 100, 200]); } catch {} } }, 1000); else clearInterval(t); } }, 'Старт');
    const b2 = el('button', { class: 'btn ghost', type: 'button', onclick: () => { clearInterval(t); run = false; left = total; b1.textContent = 'Старт'; show(); } }, 'Сброс');
    card.append(el('div', { class: 'ringwrap' }, svg, label), sub, el('div', { class: 'row' }, b1, b2, ...(c.presets || [5, 15, 25, 50]).map((m) => el('button', { class: 'btn ghost', type: 'button', onclick: () => { clearInterval(t); run = false; b1.textContent = 'Старт'; left = Math.round(m * 60); show(); } }, m + ' мин')))); show();
  }
  function mountQuiz(host, c) {
    const Q = c.questions || [], card = el('div', { class: 'card quiz' }); host.append(card); let i = 0, score = 0; const shuffle = c.shuffle !== false;
    const step = () => { card.innerHTML = ''; if (i >= Q.length) { const pct = Math.round((score / Q.length) * 100); card.append(el('div', { class: 'result' }, el('div', { class: 'big' }, `${score} / ${Q.length}`), el('p', { class: 'sub' }, pct >= 80 ? 'Отлично!' : pct >= 50 ? 'Неплохо, есть что повторить' : 'Стоит повторить тему'), el('button', { class: 'btn', type: 'button', onclick: () => { i = 0; score = 0; step(); } }, 'Пройти ещё раз'))); return; }
      const q = Q[i], opts = q.options.map((o, k) => ({ o, ok: k === q.answer })); if (shuffle) opts.sort(() => Math.random() - 0.5); let done = false;
      card.append(el('div', { class: 'qprog' }, el('i', { style: { width: (i / Q.length) * 100 + '%' } })), el('div', { class: 'note' }, `Вопрос ${i + 1} из ${Q.length}`), el('h3', {}, q.q || q.question), ...opts.map((x) => { const b = el('button', { class: 'opt', type: 'button', onclick: () => { if (done) return; done = true; if (x.ok) score++; b.classList.add(x.ok ? 'good' : 'bad'); card.querySelectorAll('.opt').forEach((n, k) => { if (opts[k].ok) n.classList.add('good'); }); if (q.explain) card.append(el('p', { class: 'expl' }, q.explain)); card.append(el('button', { class: 'btn', type: 'button', onclick: () => { i++; step(); } }, i + 1 < Q.length ? 'Дальше' : 'Результат')); } }, x.o); return b; })); };
    step();
  }
  function mountCards2(host, c) {
    const cards = c.cards || [], wrap = el('div', { class: 'fc' }); host.append(wrap); let i = 0, flipped = false;
    const face = el('div', { class: 'card fcface', onclick: () => { flipped = !flipped; draw(); } }), cnt = el('div', { class: 'note' });
    const draw = () => { const k = cards[i] || {}; face.classList.toggle('back', flipped); face.innerHTML = ''; face.append(el('small', {}, flipped ? 'ответ' : 'вопрос'), el('div', { class: 'fct' }, flipped ? k.back : k.front)); cnt.textContent = `${i + 1} / ${cards.length}`; };
    wrap.append(face, el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => { i = (i - 1 + cards.length) % cards.length; flipped = false; draw(); } }, '‹'), cnt, el('button', { class: 'btn ghost', type: 'button', onclick: () => { i = (i + 1) % cards.length; flipped = false; draw(); } }, '›'), el('button', { class: 'btn ghost', type: 'button', onclick: () => { cards.sort(() => Math.random() - 0.5); i = 0; flipped = false; draw(); } }, 'Перемешать'))); draw();
  }

  // ---------- запуск ----------
  const root = document.getElementById('app'), K = CFG.kind || 'chart';
  document.documentElement.dataset.theme = CFG.theme === 'light' ? 'light' : CFG.theme === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : 'dark';
  const head = el('header', {}, el('h1', {}, CFG.title || ''), CFG.subtitle ? el('p', { class: 'sub' }, CFG.subtitle) : ''); if (CFG.title) root.append(head);
  const body = el('main', { class: 'k-' + K }); root.append(body);
  try {
    ({
      chart: () => { const card = el('section', { class: 'card block' }); body.append(card); mountChart(card, CFG); },
      climatogram: () => { const card = el('section', { class: 'card block' }); body.append(card); mountClimate(card, CFG); },
      table: () => { const card = el('section', { class: 'card block' }); body.append(card); mountTable(card, CFG); },
      stats: () => mountDashboard(body, CFG), dashboard: () => mountDashboard(body, CFG),
      calculator: () => mountCalc(body, CFG), grapher: () => mountGrapher(body, CFG),
      timeline: () => mountTimeline(body, CFG), timer: () => mountTimer(body, CFG), quiz: () => mountQuiz(body, CFG), flashcards: () => mountCards2(body, CFG),
    }[K] || (() => { throw new Error('неизвестный тип виджета: ' + K); }))();
  } catch (e) { body.append(el('div', { class: 'err' }, 'Ошибка виджета: ' + e.message)); }
  if (CFG.note) body.append(el('p', { class: 'note' }, CFG.note));
  if (CFG.source) body.append(el('p', { class: 'note src' }, 'Источник: ' + CFG.source));
  window.__widgetReady = true;
  window.__widgetTest = { compile, safeEval, convertUnit, fmt };
})();

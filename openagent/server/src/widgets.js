// Интерактивные виджеты для чата: графики (20+ видов), климатограмма, таблицы, дашборды со статистикой, калькуляторы (готовые и любые по описанию),
// графопостроитель с ползунками, таймлайн, таймер, тесты и карточки. Модель описывает ДАННЫЕ (JSON), а страницу строит сервер — это быстрее, дешевле и надёжнее,
// чем писать HTML вручную. Результат — самодостаточная HTML-страница (движок public/widgets.client.js вшит внутрь), которая показывается в чате «живой».
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let ENGINE = null;
const engine = () => (ENGINE ??= fs.readFileSync(path.join(HERE, '..', 'public', 'widgets.client.js'), 'utf8'));

export const KINDS = ['chart', 'climatogram', 'table', 'dashboard', 'calculator', 'grapher', 'timeline', 'timer', 'quiz', 'flashcards'];
export const CHART_TYPES = ['bar', 'hbar', 'line', 'area', 'combo', 'pie', 'donut', 'scatter', 'bubble', 'radar', 'heatmap', 'histogram', 'boxplot', 'waterfall', 'funnel', 'gauge', 'candlestick', 'treemap'];
const KIND_ALIAS = { stats: 'dashboard', statistics: 'dashboard', kpi: 'dashboard', cards: 'dashboard', calc: 'calculator', graph: 'grapher', plot: 'grapher', climate: 'climatogram', climograph: 'climatogram', climatograph: 'climatogram', cards_study: 'flashcards', pomodoro: 'timer', stopwatch: 'timer', test: 'quiz', diagram: 'chart', graphic: 'chart' };

const CSS = `
:root{--bg:#0F0F14;--fg:#ECE9F5;--dim:#9B97AB;--grid:#2A2836;--card:#181822;--card2:#1F1F2C;--accent:#8B7CFF;--good:#34D399;--bad:#F87171;--r:20px;color-scheme:dark}
:root[data-theme=light]{--bg:#F4F3F8;--fg:#1B1A24;--dim:#6C6879;--grid:#E3E1EC;--card:#FFFFFF;--card2:#F0EFF6;--accent:#5B45E0;--good:#12945A;--bad:#D6264A;color-scheme:light}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
#app{max-width:980px;margin:0 auto;padding:14px 12px 28px}header h1{font-size:21px;margin:6px 4px 2px;font-weight:650;letter-spacing:-.2px}.sub{color:var(--dim);margin:2px 4px 10px;font-size:13.5px}
.note{color:var(--dim);font-size:12.5px;margin:10px 4px 0}.src{opacity:.8}h3{margin:2px 4px 10px;font-size:15.5px;font-weight:620}
.card{background:var(--card);border-radius:var(--r);padding:14px;box-shadow:0 1px 0 rgba(255,255,255,.04) inset,0 6px 24px rgba(0,0,0,.18);animation:up .45s both}
:root[data-theme=light] .card{box-shadow:0 1px 3px rgba(40,30,90,.08),0 6px 20px rgba(40,30,90,.06)}
.block{margin-bottom:12px;overflow:hidden}.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:12px}.grid2 .block{margin:0}.wide{grid-column:1/-1}
.chartbox{position:relative;width:100%}.surface{width:100%;overflow:hidden}.svgc{display:block;width:100%;height:auto;overflow:visible}
.grid{stroke:var(--grid);stroke-width:1}.gridp{fill:none;stroke:var(--grid)}.axis{stroke:var(--dim);stroke-width:1;opacity:.7}.cross{stroke:var(--dim);stroke-dasharray:3 3}
.tick{fill:var(--dim);font-size:11.5px}.lbl{fill:var(--fg)}.axl{fill:var(--dim);font-size:12px}.vl{fill:var(--dim);font-size:11px;font-weight:600}.slabel{fill:#fff;font-size:12px;font-weight:650;pointer-events:none}.big2{font-size:13px}
.big{fill:var(--fg);font-size:26px;font-weight:700}.tl{fill:#fff;font-size:13px;font-weight:650;pointer-events:none}.tl.dim{opacity:.8;font-weight:500;font-size:12px}
.bar,.slice,.dot,.cell{transition:filter .15s,opacity .15s}.bar:hover,.slice:hover,.cell:hover{filter:brightness(1.18)}.dot:hover{fill-opacity:1}.hit{cursor:crosshair}
.grow{transform-box:fill-box;transform-origin:50% 100%;animation:grow .75s cubic-bezier(.2,.8,.2,1) both}.hgrow{transform-box:fill-box;transform-origin:0 50%;animation:hgrow .75s cubic-bezier(.2,.8,.2,1) both}
.pop{transform-box:fill-box;transform-origin:center;animation:pop .6s cubic-bezier(.2,.9,.3,1.2) both}.fade{animation:fade .9s both}.ln.draw{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 1.1s ease forwards}
@keyframes grow{from{transform:scaleY(0)}}@keyframes hgrow{from{transform:scaleX(0)}}@keyframes pop{from{transform:scale(.4);opacity:0}}@keyframes fade{from{opacity:0}}@keyframes draw{to{stroke-dashoffset:0}}@keyframes up{from{opacity:0;transform:translateY(8px)}}
.legend{display:flex;flex-wrap:wrap;gap:6px;margin:8px 2px 0}.chip{display:inline-flex;align-items:center;gap:7px;background:var(--card2);color:var(--fg);border:0;border-radius:99px;padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer}.chip i{width:10px;height:10px;border-radius:50%;display:inline-block}.chip.off{opacity:.4;text-decoration:line-through}
.tip{position:fixed;left:0;top:0;z-index:9;pointer-events:none;background:rgba(20,20,28,.96);color:#F1EEFA;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:8px 11px;font-size:12.5px;line-height:1.5;opacity:0;transition:opacity .12s;max-width:260px;box-shadow:0 8px 28px rgba(0,0,0,.4)}
.tip i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px}.err{color:var(--bad);padding:10px;font-size:13px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px;margin-top:10px}.fact{display:flex;justify-content:space-between;gap:10px;background:var(--card2);border-radius:12px;padding:8px 12px;font-size:12.5px}.fact span{color:var(--dim)}
.tools{display:flex;gap:8px;align-items:center;margin-bottom:10px}.inp{flex:1;min-width:0;background:var(--card2);color:var(--fg);border:1px solid transparent;border-radius:12px;padding:10px 12px;font:inherit;outline:0}.inp:focus{border-color:var(--accent)}
.btn{background:var(--accent);color:#fff;border:0;border-radius:99px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer}.btn.ghost{background:var(--card2);color:var(--fg);font-weight:500;padding:9px 14px}.btn:disabled{opacity:.4}.btn:active{transform:scale(.97)}.flash{color:var(--good);font-size:12.5px}
.tscroll{overflow:auto;border-radius:14px;max-height:68vh}.tbl{border-collapse:collapse;width:100%;font-size:13.5px}.tbl th{position:sticky;top:0;background:var(--card2);text-align:left;padding:10px 12px;font-weight:600;white-space:nowrap;cursor:pointer;user-select:none}.tbl th.sorted{color:var(--accent)}.tbl th em{font-style:normal;font-size:10px}
.tbl td{padding:9px 12px;border-bottom:1px solid var(--grid);white-space:nowrap}.tbl tbody tr:hover{background:var(--card2)}.r{text-align:right!important;font-variant-numeric:tabular-nums}.tbl tfoot td{font-weight:700;border-top:2px solid var(--grid);border-bottom:0}.empty{text-align:center;color:var(--dim);padding:22px!important}
.up{color:var(--good)}.down{color:var(--bad)}.barcell{position:relative;min-width:110px}.barbg{position:absolute;left:0;top:18%;bottom:18%;background:var(--accent);opacity:.28;border-radius:6px}.barcell span{position:relative}.badge{background:color-mix(in srgb,var(--c) 22%,transparent);color:var(--c);border-radius:99px;padding:3px 10px;font-size:12px;font-weight:600}
.pager{display:flex;justify-content:center;align-items:center;gap:12px;margin-top:10px;color:var(--dim);font-size:13px}.pager:empty{display:none}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;margin-bottom:12px}.kpi{position:relative;padding:14px 14px 12px;overflow:hidden}.kpi:before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:var(--c)}
.kl{display:flex;align-items:center;gap:7px;color:var(--dim);font-size:12.5px}.kl i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--c)}.kv{font-size:26px;font-weight:700;margin:6px 0 2px;letter-spacing:-.5px;font-variant-numeric:tabular-nums}.kd{font-size:12.5px;color:var(--dim)}.kd.up{color:var(--good)}.kd.down{color:var(--bad)}.kd span{color:var(--dim)}.spark{position:absolute;right:8px;bottom:8px;opacity:.95}
.calc{display:grid;gap:12px}.fields{display:grid;gap:14px}.field{display:grid;gap:7px}.frow{display:flex;justify-content:space-between;align-items:baseline;gap:8px}.frow label{font-size:13.5px}.frow small{color:var(--dim)}.fv{font-weight:650;font-variant-numeric:tabular-nums}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:30px;background:transparent}input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:9px;background:var(--grid)}input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;margin-top:-9px;border-radius:50%;background:var(--accent);border:3px solid var(--card);box-shadow:0 2px 8px rgba(0,0,0,.4)}
input[type=range]::-moz-range-track{height:6px;border-radius:9px;background:var(--grid)}input[type=range]::-moz-range-thumb{width:20px;height:20px;border-radius:50%;background:var(--accent);border:3px solid var(--card)}
.outs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px}.out{display:grid;gap:4px;padding:13px 14px}.out span{color:var(--dim);font-size:12.5px}.out b{font-size:20px;font-variant-numeric:tabular-nums}.out.big{grid-column:1/-1;background:linear-gradient(135deg,var(--accent),#5B45E0);color:#fff}.out.big span{color:rgba(255,255,255,.8)}.out.big b{font-size:30px}.out small{color:var(--dim);font-size:12px}.out.big small{color:rgba(255,255,255,.8)}
.switch{position:relative;display:inline-block;width:52px;height:30px}.switch input{opacity:0;width:0;height:0}.switch span{position:absolute;inset:0;background:var(--grid);border-radius:99px;transition:.2s}.switch span:before{content:"";position:absolute;width:24px;height:24px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.2s}.switch input:checked+span{background:var(--accent)}.switch input:checked+span:before{transform:translateX(22px)}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;margin-top:12px}select.inp{appearance:none}
.tl-list{position:relative;padding-left:22px}.tl-list:before{content:"";position:absolute;left:7px;top:6px;bottom:6px;width:2px;background:var(--grid)}.tl-item{position:relative;margin-bottom:12px;cursor:pointer;animation:up .5s both}.tl-dot{position:absolute;left:-21px;top:14px;width:16px;height:16px;border-radius:50%;background:var(--c);border:3px solid var(--bg);box-shadow:0 0 0 2px var(--c)}
.tl-card{background:var(--card);border-radius:16px;padding:11px 14px;border-left:3px solid var(--c)}.tl-date{color:var(--c);font-size:12px;font-weight:650}.tl-title{font-weight:620}.tl-body{display:none;color:var(--dim);font-size:13.5px;margin-top:6px}.tl-item.open .tl-body{display:block}
.timer{text-align:center;padding:22px 14px}.ringwrap{position:relative;width:220px;height:220px;margin:0 auto}.ringwrap svg{display:block}.tt{position:absolute;inset:0;display:grid;place-items:center;font-size:42px;font-weight:700;font-variant-numeric:tabular-nums}
.quiz h3{font-size:18px;margin:10px 0 14px}.qprog{height:5px;background:var(--grid);border-radius:9px;overflow:hidden}.qprog i{display:block;height:100%;background:var(--accent);transition:width .3s}.opt{display:block;width:100%;text-align:left;background:var(--card2);color:var(--fg);border:2px solid transparent;border-radius:14px;padding:13px 14px;margin-bottom:8px;font:inherit;cursor:pointer}
.opt.good{border-color:var(--good);background:color-mix(in srgb,var(--good) 16%,var(--card2))}.opt.bad{border-color:var(--bad);background:color-mix(in srgb,var(--bad) 16%,var(--card2))}.expl{background:var(--card2);border-radius:12px;padding:10px 12px;color:var(--dim);font-size:13.5px}.result{text-align:center;padding:18px 0}.result .big{font-size:44px}
.fcface{min-height:200px;display:grid;place-items:center;text-align:center;cursor:pointer;position:relative;font-size:19px;padding:26px;transition:background .25s}.fcface small{position:absolute;top:12px;left:16px;color:var(--dim);font-size:12px}.fcface.back{background:linear-gradient(135deg,var(--accent),#5B45E0);color:#fff}.fcface.back small{color:rgba(255,255,255,.8)}
@media(max-width:480px){#app{padding:10px 8px 24px}.card{padding:12px}.tt{font-size:36px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

// ---------- готовые калькуляторы ----------
const money = (u = '₽') => ({ format: 'money', unit: u });
export const PRESETS = {
  loan: () => ({
    title: 'Кредитный калькулятор', subtitle: 'Аннуитетные платежи',
    fields: [{ id: 'amount', label: 'Сумма кредита', type: 'range', min: 50000, max: 30000000, step: 10000, value: 3000000, unit: '₽' }, { id: 'rate', label: 'Ставка', type: 'range', min: 1, max: 40, step: 0.1, value: 16, unit: '% годовых' }, { id: 'years', label: 'Срок', type: 'range', min: 1, max: 30, step: 1, value: 5, unit: 'лет' }],
    vars: [{ id: 'r', expr: 'rate/1200' }, { id: 'n', expr: 'years*12' }],
    outputs: [{ id: 'pay', label: 'Ежемесячный платёж', expr: 'pmt(r,n,amount)', ...money(), big: true }, { id: 'total', label: 'Всего выплатите', expr: 'pay*n', ...money() }, { id: 'over', label: 'Переплата', expr: 'pay*n-amount', ...money() }, { id: 'share', label: 'Доля переплаты', expr: 'over/amount*100', format: 'percent' }],
    charts: [{ type: 'donut', title: 'Из чего состоят выплаты', parts: [{ label: 'Основной долг', expr: 'amount' }, { label: 'Проценты', expr: 'over' }], unit: '₽', center: 'total', centerLabel: 'всего' },
      { type: 'area', title: 'Остаток долга по месяцам', n: 'n', series: [{ name: 'Остаток', expr: 'max(0,bal(r,pay,amount,t))' }], unit: '₽', xlabel: 'месяц' }],
  }),
  mortgage: () => ({
    title: 'Ипотечный калькулятор', subtitle: 'С первоначальным взносом',
    fields: [{ id: 'price', label: 'Стоимость жилья', type: 'range', min: 500000, max: 50000000, step: 50000, value: 8000000, unit: '₽' }, { id: 'down', label: 'Первоначальный взнос', type: 'range', min: 0, max: 90, step: 1, value: 20, unit: '%' }, { id: 'rate', label: 'Ставка', type: 'range', min: 1, max: 30, step: 0.1, value: 12, unit: '% годовых' }, { id: 'years', label: 'Срок', type: 'range', min: 1, max: 30, step: 1, value: 20, unit: 'лет' }],
    vars: [{ id: 'amount', expr: 'price*(1-down/100)' }, { id: 'r', expr: 'rate/1200' }, { id: 'n', expr: 'years*12' }],
    outputs: [{ id: 'pay', label: 'Ежемесячный платёж', expr: 'pmt(r,n,amount)', ...money(), big: true }, { id: 'dp', label: 'Первоначальный взнос', expr: 'price*down/100', ...money() }, { id: 'amount2', label: 'Сумма кредита', expr: 'amount', ...money() }, { id: 'over', label: 'Переплата', expr: 'pay*n-amount', ...money() }, { id: 'inc', label: 'Нужный доход (платёж ≤ 40%)', expr: 'pay/0.4', ...money() }],
    charts: [{ type: 'donut', title: 'Куда уходят деньги', parts: [{ label: 'Взнос', expr: 'price*down/100' }, { label: 'Основной долг', expr: 'amount' }, { label: 'Проценты', expr: 'over' }], unit: '₽' }, { type: 'area', title: 'Остаток долга', n: 'n', series: [{ name: 'Остаток', expr: 'max(0,bal(r,pay,amount,t))' }], unit: '₽', xlabel: 'месяц' }],
  }),
  deposit: () => ({
    title: 'Вклад и сложный процент', subtitle: 'С ежемесячным пополнением и капитализацией',
    fields: [{ id: 'start', label: 'Начальная сумма', type: 'range', min: 0, max: 10000000, step: 10000, value: 500000, unit: '₽' }, { id: 'add', label: 'Пополнение в месяц', type: 'range', min: 0, max: 500000, step: 1000, value: 20000, unit: '₽' }, { id: 'rate', label: 'Ставка', type: 'range', min: 0, max: 30, step: 0.1, value: 14, unit: '% годовых' }, { id: 'years', label: 'Срок', type: 'range', min: 1, max: 40, step: 1, value: 10, unit: 'лет' }],
    vars: [{ id: 'r', expr: 'rate/1200' }, { id: 'n', expr: 'years*12' }],
    outputs: [{ id: 'final', label: 'Итоговая сумма', expr: 'fv(r,n,add,start)', ...money(), big: true }, { id: 'put', label: 'Вы вложите', expr: 'start+add*n', ...money() }, { id: 'inc', label: 'Доход от процентов', expr: 'final-put', ...money() }, { id: 'x', label: 'Рост капитала', expr: 'final/(start+add*n||1)', format: 'number', unit: '×', digits: 2 }],
    charts: [{ type: 'area', title: 'Рост капитала', n: 'n', series: [{ name: 'Всего', expr: 'fv(r,t,add,start)' }, { name: 'Ваши вложения', expr: 'start+add*t' }], unit: '₽', xlabel: 'месяц' }, { type: 'donut', title: 'Структура итога', parts: [{ label: 'Вложения', expr: 'put' }, { label: 'Проценты', expr: 'inc' }], unit: '₽', center: 'final' }],
  }),
  bmi: () => ({
    title: 'Индекс массы тела (ИМТ)', fields: [{ id: 'h', label: 'Рост', type: 'range', min: 120, max: 220, step: 1, value: 175, unit: 'см' }, { id: 'w', label: 'Вес', type: 'range', min: 30, max: 200, step: 0.5, value: 72, unit: 'кг' }],
    vars: [{ id: 'bmi', expr: 'w/pow(h/100,2)' }],
    outputs: [{ id: 'v', label: 'Ваш ИМТ', expr: 'bmi', format: 'number', digits: 1, big: true }, { id: 'cat', label: 'Категория', expr: "bmi<16?'Выраженный дефицит':bmi<18.5?'Недостаточный вес':bmi<25?'Норма':bmi<30?'Избыточный вес':bmi<35?'Ожирение I степени':bmi<40?'Ожирение II степени':'Ожирение III степени'" }, { id: 'lo', label: 'Нормальный вес от', expr: '18.5*pow(h/100,2)', unit: 'кг', digits: 1 }, { id: 'hi', label: 'до', expr: '24.9*pow(h/100,2)', unit: 'кг', digits: 1 }, { id: 'd', label: 'До нормы', expr: "w>hi?'−'+round(w-hi,1)+' кг':w<lo?'+'+round(lo-w,1)+' кг':'в норме'" }],
    notes: 'ИМТ — ориентир и не учитывает мышечную массу, возраст и телосложение. При вопросах о здоровье обратитесь к врачу.',
  }),
  tip: () => ({
    title: 'Чаевые и деление счёта', fields: [{ id: 'bill', label: 'Сумма счёта', type: 'number', value: 4500, unit: '₽' }, { id: 'tip', label: 'Чаевые', type: 'range', min: 0, max: 30, step: 1, value: 10, unit: '%' }, { id: 'n', label: 'Человек', type: 'range', min: 1, max: 20, step: 1, value: 3 }],
    outputs: [{ id: 'per', label: 'С каждого', expr: 'bill*(1+tip/100)/n', ...money(), big: true }, { id: 't', label: 'Чаевые', expr: 'bill*tip/100', ...money() }, { id: 'tot', label: 'Всего к оплате', expr: 'bill*(1+tip/100)', ...money() }],
  }),
  discount: () => ({
    title: 'Скидки и НДС', fields: [{ id: 'price', label: 'Цена', type: 'number', value: 12990, unit: '₽' }, { id: 'd1', label: 'Скидка', type: 'range', min: 0, max: 90, step: 1, value: 20, unit: '%' }, { id: 'd2', label: 'Дополнительная скидка (промокод)', type: 'range', min: 0, max: 50, step: 1, value: 5, unit: '%' }, { id: 'vat', label: 'НДС', type: 'select', options: [{ value: 0, label: 'без НДС' }, { value: 10, label: '10%' }, { value: 20, label: '20%' }], value: 0 }],
    outputs: [{ id: 'fin', label: 'Итоговая цена', expr: 'price*(1-d1/100)*(1-d2/100)', ...money(), big: true }, { id: 'save', label: 'Вы экономите', expr: 'price-fin', ...money() }, { id: 'eff', label: 'Общая скидка', expr: '(1-fin/price)*100', format: 'percent' }, { id: 'withvat', label: 'С НДС', expr: 'fin*(1+vat/100)', ...money() }],
  }),
  percent: () => ({
    title: 'Проценты', fields: [{ id: 'mode', label: 'Что посчитать', type: 'select', value: 1, options: [{ value: 1, label: 'X% от числа' }, { value: 2, label: 'Сколько % составляет A от B' }, { value: 3, label: 'Изменение от A к B, %' }] }, { id: 'a', label: 'A / процент', type: 'number', value: 15 }, { id: 'b', label: 'B / число', type: 'number', value: 2000 }],
    outputs: [{ id: 'res', label: 'Результат', expr: "mode==1?a/100*b:mode==2?a/b*100:(b-a)/a*100", format: 'number', digits: 2, big: true }, { id: 'hint', label: 'Формула', expr: "mode==1?'B × A / 100':mode==2?'A / B × 100':'(B − A) / A × 100'" }],
  }),
  calories: () => ({
    title: 'Калории и КБЖУ', fields: [{ id: 'sex', label: 'Пол', type: 'select', value: 1, options: [{ value: 1, label: 'Мужской' }, { value: 0, label: 'Женский' }] }, { id: 'age', label: 'Возраст', type: 'range', min: 14, max: 90, step: 1, value: 30, unit: 'лет' }, { id: 'h', label: 'Рост', type: 'range', min: 130, max: 220, step: 1, value: 175, unit: 'см' }, { id: 'w', label: 'Вес', type: 'range', min: 35, max: 200, step: 0.5, value: 75, unit: 'кг' }, { id: 'act', label: 'Активность', type: 'select', value: 1.55, options: [{ value: 1.2, label: 'Сидячий образ жизни' }, { value: 1.375, label: 'Лёгкая (1–3 тренировки)' }, { value: 1.55, label: 'Средняя (3–5 тренировок)' }, { value: 1.725, label: 'Высокая (6–7 тренировок)' }, { value: 1.9, label: 'Очень высокая' }] }],
    vars: [{ id: 'bmr', expr: '10*w+6.25*h-5*age+iff(sex,5,-161)' }],
    outputs: [{ id: 'tdee', label: 'Поддержание веса', expr: 'bmr*act', unit: 'ккал/день', format: 'int', big: true }, { id: 'cut', label: 'Похудение (−15%)', expr: 'bmr*act*0.85', unit: 'ккал', format: 'int' }, { id: 'bulk', label: 'Набор массы (+10%)', expr: 'bmr*act*1.1', unit: 'ккал', format: 'int' }, { id: 'bm', label: 'Базовый обмен', expr: 'bmr', unit: 'ккал', format: 'int' }],
    charts: [{ type: 'donut', title: 'Примерный КБЖУ на поддержании', parts: [{ label: 'Белки (2 г/кг)', expr: 'w*2*4' }, { label: 'Жиры (1 г/кг)', expr: 'w*9' }, { label: 'Углеводы', expr: 'max(0,bmr*act-w*8-w*9)' }], unit: 'ккал', center: 'bmr*act', centerLabel: 'ккал' }],
    notes: 'Формула Миффлина — Сан-Жеора. Это оценка, а не медицинская рекомендация.',
  }),
  fuel: () => ({
    title: 'Расход топлива и стоимость поездки', fields: [{ id: 'km', label: 'Расстояние', type: 'number', value: 450, unit: 'км' }, { id: 'cons', label: 'Расход', type: 'range', min: 2, max: 25, step: 0.1, value: 8.5, unit: 'л/100 км' }, { id: 'price', label: 'Цена литра', type: 'number', value: 58, unit: '₽' }, { id: 'p', label: 'Пассажиров (делим стоимость)', type: 'range', min: 1, max: 6, step: 1, value: 1 }],
    outputs: [{ id: 'l', label: 'Нужно топлива', expr: 'km*cons/100', unit: 'л', digits: 1, format: 'number' }, { id: 'c', label: 'Стоимость поездки', expr: 'km*cons/100*price', ...money(), big: true }, { id: 'pp', label: 'С человека', expr: 'c/p', ...money() }, { id: 'pk', label: 'Цена за 1 км', expr: 'c/km', ...money(), digits: 2 }],
  }),
};
function CATS() { return { length: 'Длина', mass: 'Масса', volume: 'Объём', area: 'Площадь', speed: 'Скорость', time: 'Время', data: 'Данные', energy: 'Энергия', temperature: 'Температура' }; }
const UNIT_LISTS = { length: ['мм', 'см', 'м', 'км', 'дюйм', 'фут', 'ярд', 'миля'], mass: ['мг', 'г', 'кг', 'т', 'унция', 'фунт'], volume: ['мл', 'л', 'м³', 'галлон (US)', 'пинта (US)', 'чашка (US)'], area: ['см²', 'м²', 'га', 'км²', 'акр', 'фут²'], speed: ['м/с', 'км/ч', 'миль/ч', 'узел'], time: ['сек', 'мин', 'час', 'сутки', 'неделя', 'год'], data: ['бит', 'Б', 'КБ', 'МБ', 'ГБ', 'ТБ'], energy: ['Дж', 'кДж', 'ккал', 'Вт·ч', 'кВт·ч'], temperature: ['°C', '°F', 'K'] };
PRESETS.units = () => ({
  title: 'Конвертер единиц',
  fields: [{ id: 'cat', label: 'Величина', type: 'select', value: 'length', options: Object.entries(CATS()).map(([value, label]) => ({ value, label })) }, { id: 'v', label: 'Значение', type: 'number', value: 1 },
    { id: 'from', label: 'Из', type: 'select', value: 'км', dependsOn: 'cat', optionsMap: UNIT_LISTS }, { id: 'to', label: 'В', type: 'select', value: 'миля', dependsOn: 'cat', optionsMap: UNIT_LISTS }],
  outputs: [{ id: 'res', label: 'Результат', expr: 'convert(cat,from,to,v)', format: 'number', digits: 6, big: true }, { id: 'inv', label: 'Обратное значение', expr: 'convert(cat,to,from,1)', format: 'number', digits: 6, note: '1 «В» в единицах «Из»' }],
});

// ---------- нормализация ----------
const toNum = (v) => (typeof v === 'number' ? v : Number.parseFloat(String(v).replace(/\s/g, '').replace(',', '.')));
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
function normChart(c) {
  c = { ...c };
  c.type = String(c.type || (c.series?.length > 1 ? 'line' : 'bar')).toLowerCase();
  if (c.series && !Array.isArray(c.series) && typeof c.series === 'object') c.series = Object.entries(c.series).map(([name, data]) => ({ name, data }));
  if (Array.isArray(c.data) && !c.series && !['heatmap', 'candlestick'].includes(c.type)) c.series = [{ name: c.title || '', data: c.data }];
  if (c.data && typeof c.data === 'object' && !Array.isArray(c.data) && !c.series && !c.labels) { c.labels = Object.keys(c.data); c.values = Object.values(c.data).map(toNum); }
  if (Array.isArray(c.values)) c.values = c.values.map((v) => (v == null ? null : toNum(v)));
  if (Array.isArray(c.series)) c.series = c.series.slice(0, 12).map((s) => ({ ...s, data: arr(s.data).slice(0, 2000).map((d) => (Array.isArray(d) || (d && typeof d === 'object') ? d : d == null ? null : toNum(d))) }));
  if (Array.isArray(c.labels)) c.labels = c.labels.slice(0, 2000).map(String);
  return c;
}
export function normalizeWidget(a) {
  let o = { ...(typeof a === 'string' ? JSON.parse(a) : a) };
  if (o.spec && typeof o.spec === 'object') o = { ...o.spec, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'spec')) };
  if (typeof o.config === 'object') o = { ...o.config, ...o };
  let kind = String(o.kind || o.type_widget || '').toLowerCase();
  if (!kind) kind = o.preset ? 'calculator' : o.fields || o.outputs ? 'calculator' : o.questions ? 'quiz' : o.events ? 'timeline' : o.functions ? 'grapher' : o.temps || o.precip ? 'climatogram' : o.columns || o.rows ? 'table' : o.cards || o.blocks ? 'dashboard' : 'chart';
  kind = KIND_ALIAS[kind] || kind;
  if (kind === 'cards' || kind === 'stats') kind = 'dashboard';
  if (!KINDS.includes(kind)) throw new Error(`Неизвестный kind «${kind}». Доступны: ${KINDS.join(', ')}`);
  o.kind = kind;
  if (kind === 'calculator' && o.preset) {
    const key = String(o.preset).toLowerCase(); const f = PRESETS[key];
    if (!f) throw new Error(`Нет готового калькулятора «${o.preset}». Есть: ${Object.keys(PRESETS).join(', ')} — или опиши свой через fields/outputs.`);
    const base = f(); const over = { ...o }; delete over.preset;
    o = { ...base, ...over, kind, fields: base.fields.map((fd) => ({ ...fd, ...(o.values?.[fd.id] != null ? { value: o.values[fd.id] } : {}), ...(o.defaults?.[fd.id] != null ? { value: o.defaults[fd.id] } : {}) })), outputs: over.outputs || base.outputs, vars: over.vars || base.vars, charts: over.charts || base.charts };
  }
  if (kind === 'chart') Object.assign(o, normChart(o));
  if (kind === 'dashboard') {
    if (Array.isArray(o.cards)) o.cards = o.cards.slice(0, 24).map((k) => ({ ...k, value: typeof k.value === 'string' && /^-?[\d\s.,]+$/.test(k.value) ? toNum(k.value) : k.value, trend: k.trend ? arr(k.trend).map(toNum).filter(Number.isFinite) : undefined }));
    const blocks = [...arr(o.blocks), ...arr(o.charts).map((c) => ({ kind: 'chart', ...c }))]; if (o.table) { blocks.push({ kind: 'table', wide: true, ...o.table }); delete o.table; }
    o.blocks = blocks.slice(0, 12).map((b) => ((b.kind || 'chart') === 'chart' ? { kind: 'chart', ...normChart(b) } : b)); delete o.charts;
  }
  if (kind === 'calculator') {
    if (!Array.isArray(o.fields) || !o.fields.length) throw new Error('Для calculator нужен preset (loan, mortgage, deposit, bmi, tip, discount, percent, calories, fuel, units) или fields + outputs');
    if (!Array.isArray(o.outputs) || !o.outputs.length) throw new Error('Для calculator нужен список outputs: [{id,label,expr}] — expr может использовать id полей');
    o.fields = o.fields.slice(0, 16).map((f, i) => ({ ...f, id: String(f.id || `f${i + 1}`).replace(/[^\wА-Яа-яЁё]/g, '_'), type: f.type || (f.options ? 'select' : f.min != null && f.max != null ? 'range' : 'number') }));
  }
  if (kind === 'climatogram') {
    const T = arr(o.temps ?? o.temperature).map(toNum), P = arr(o.precip ?? o.precipitation).map(toNum);
    if (T.length < 3 || T.length !== P.length || T.some((v) => !Number.isFinite(v)) || P.some((v) => !Number.isFinite(v))) throw new Error('Для climatogram нужны temps и precip — массивы одинаковой длины (обычно 12 месяцев, температура °C и осадки мм)');
    o.temps = T; o.precip = P;
    if (!o.title) o.title = `Климатограмма${o.station ? ': ' + o.station : ''}`;
  }
  if (kind === 'timer') o.minutes = Math.min(Math.max(toNum(o.minutes) || 25, 0.1), 600);
  if (kind === 'quiz') { o.questions = arr(o.questions).slice(0, 40).map((q) => ({ ...q, options: arr(q.options).map(String), answer: Math.max(0, parseInt(q.answer, 10) || 0) })).filter((q) => (q.q || q.question) && q.options.length >= 2); if (!o.questions.length) throw new Error('Для quiz нужен список questions: [{q, options:[...], answer: индекс верного, explain?}]'); }
  if (kind === 'flashcards') { o.cards = arr(o.cards).slice(0, 200).filter((c) => c.front != null && c.back != null); if (!o.cards.length) throw new Error('Для flashcards нужен список cards: [{front, back}]'); }
  if (kind === 'timeline' && !arr(o.events).length) throw new Error('Для timeline нужен список events: [{date, title, text?}]');
  if (kind === 'grapher') o.functions = arr(o.functions).slice(0, 8).map(String);
  if (kind === 'table' && !arr(o.rows).length) throw new Error('Для table нужны rows (и columns)');
  return o;
}

/** Собирает самодостаточную HTML-страницу виджета. */
export function buildWidget(args) {
  const cfg = normalizeWidget(args);
  const json = JSON.stringify(cfg);
  if (json.length > 600_000) throw new Error('Слишком много данных для виджета (>600 КБ) — сократи или агрегируй');
  const safe = json.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const title = String(cfg.title || 'Виджет').replace(/[<>&"]/g, '');
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${title}</title><style>${CSS}</style></head><body><div id="app"></div><script>window.__WIDGET__=${safe};</script><script>${engine().replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
  return { html, cfg };
}

/** Короткое описание для модели (используется в описании инструмента). */
export const WIDGET_SPEC = `kind: chart|climatogram|table|dashboard|calculator|grapher|timeline|timer|quiz|flashcards. Общее: title, subtitle, note, source, theme(dark|light|auto).
chart: type=${CHART_TYPES.join('|')}; labels+series[{name,data,type?:bar|line|area,axis?:right,color?}] (bar/line/area/combo/hbar; stacked, percent, smooth, trend, unit, unit2), labels+values (pie/donut/funnel/treemap/histogram/waterfall{totals:[idx]}), scatter/bubble: series[{name,data:[[x,y(,r)]]}], radar: labels+series, heatmap: labels(колонки)+ylabels(строки)+matrix, boxplot: labels+groups[[...]], candlestick: labels+data[[open,high,low,close]], gauge: value,min,max,zones[{to,color}].
climatogram: temps[12] °C, precip[12] мм, station, style(bars|walter) — Вальтер-Лит строится сам.
table: columns[{key,label,type?:text|num|bar|heat|delta|badge,unit}], rows[{..}], totals, pageSize, sortBy.
dashboard: cards[{label,value,delta(%),unit,trend[],note}] + blocks[{kind:chart|table|climatogram,...}].
calculator: preset(loan|mortgage|deposit|bmi|tip|discount|percent|calories|fuel|units)+values{id:значение} ИЛИ свой: fields[{id,label,type:range|number|select|toggle|date,min,max,step,value,unit,options}], vars[{id,expr}], outputs[{id,label,expr,format:money|percent|int|number,unit,big}], charts[{type:area|line|bar|donut,title,n,series[{name,expr}] (t=0..n) | parts[{label,expr}]}]; expr — формула из id полей, + - * / ^ ?: , функции sqrt pow round min max abs log pmt fv bal iff.
grapher: functions["a*sin(b*x)"], params[{name,min,max,value,step}], xmin,xmax,ymin,ymax.
timeline: events[{date,title,text}]. timer: minutes,label. quiz: questions[{q,options[],answer(индекс),explain}]. flashcards: cards[{front,back}].`;

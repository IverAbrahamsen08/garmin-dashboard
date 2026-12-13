/* Garmin Performance Dashboard – visualisering og brukergrensesnitt.
   Leser window.GARMIN_DATA (bygget av scripts/build_data.py). Ingen data sendes noe sted;
   eneste nettverkskall er til den lokale serveren (/api/*) når start-dashboard.bat brukes. */
'use strict';

let D = window.GARMIN_DATA;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DAY = 864e5;
const C = {
  blue: '#338ced', orange: '#e76624', aqua: '#00a888', yellow: '#d28e05', magenta: '#e24d8b',
  violet: '#9887ef', red: '#eb6263', text: '#efefef', text2: '#9c9c9c', text3: '#6f6f6f',
  grid: '#303030', axis: '#474747', surface: '#191919', neutral: '#383838',
};
const KIND = {
  easy: { label: 'Rolig', color: C.blue }, interval: { label: 'Intervall', color: C.orange },
  test: { label: 'Test', color: C.violet }, other: { label: 'Annet', color: '#8a8a8a' },
};
const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' };
const RAMP = ['#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7'];
const ZONE_COL = ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7'];
const PROTO_STYLE = ['circle', 'rectRot', 'triangle', 'rect', 'star'];
const finePointer = matchMedia('(pointer: fine)').matches;
const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, '0');

/* ================================================================== formatering */
const clean = a => a.filter(x => x != null && !Number.isNaN(x));
const mean = a => { const v = clean(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const sum = a => clean(a).reduce((s, x) => s + x, 0);
const sd = a => { const v = clean(a); if (v.length < 2) return null; const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)); };
const rnd = (x, d) => { const v = Number(Number(x).toFixed(d)); return v === 0 ? 0 : v; }; // unngår «−0»
const nf = (x, d = 1) => (x == null || Number.isNaN(x)) ? '–' : rnd(x, d).toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (x, d = 1) => x == null || Number.isNaN(x) ? '–' : (rnd(x, d) > 0 ? '+' : '') + nf(x, d);
const pace = s => { if (!s) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ts = ds => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const addDays = (t, n) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
const fmtD = t => new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'short' }).format(t);
const fmtFull = t => new Intl.DateTimeFormat('nb-NO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const fmtMonth = t => new Intl.DateTimeFormat('nb-NO', { month: 'long', year: 'numeric' }).format(t);
const fmtClock = h => { if (h == null) return '–'; const m = Math.round((((h % 24) + 24) % 24) * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const isoWeek = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / DAY - 3 + (w1.getDay() + 6) % 7) / 7); };

/* ================================================================== statistikk */
function tcrit(df) {
  const T = [[1, 12.71], [2, 4.30], [3, 3.18], [4, 2.78], [5, 2.57], [6, 2.45], [7, 2.36], [8, 2.31], [9, 2.26], [10, 2.23], [12, 2.18], [15, 2.13], [20, 2.09], [25, 2.06], [30, 2.04], [40, 2.02], [60, 2.00], [120, 1.98]];
  let v = 1.96; for (const [d, t] of T) if (df >= d) v = t; else break;
  return df < 1 ? Infinity : v;
}
function linreg(xs, ys) {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => x != null && y != null);
  const n = p.length; if (n < 3) return null;
  const mx = mean(p.map(q => q[0])), my = mean(p.map(q => q[1]));
  let sxx = 0, sxy = 0; for (const [x, y] of p) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); }
  if (!sxx) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  const s2 = p.reduce((s, [x, y]) => s + (y - intercept - slope * x) ** 2, 0) / (n - 2);
  const se = Math.sqrt(s2 / sxx), tc = tcrit(n - 2);
  return { n, slope, intercept, se, ci: [slope - tc * se, slope + tc * se] };
}
function pearson(xs, ys) {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => x != null && y != null);
  if (p.length < 3) return { r: null, n: p.length };
  const mx = mean(p.map(q => q[0])), my = mean(p.map(q => q[1]));
  let a = 0, b = 0, c = 0; for (const [x, y] of p) { a += (x - mx) * (y - my); b += (x - mx) ** 2; c += (y - my) ** 2; }
  return { r: b && c ? a / Math.sqrt(b * c) : null, n: p.length };
}

/* ================================================================== tilstand og periode */
const S = { period: 'all', agg: 'day', tab: 'overview', cmp: 'month', session: null, proto: null };
try { Object.assign(S, JSON.parse(localStorage.getItem('gpd-state') || '{}')); } catch (e) { /* privat modus */ }
const saveState = () => { try { localStorage.setItem('gpd-state', JSON.stringify({ period: S.period, agg: S.agg, tab: S.tab, cmp: S.cmp })); } catch (e) { /* ignorer */ } };

const PERIOD_DAYS = { all: null, '12m': 365, '6m': 182, '3m': 91, '30d': 30, '7d': 7 };
let START, END;
const setBounds = () => { START = ts(D.meta.dataStart); END = ts(D.meta.dataEnd); };
const range = () => { const n = PERIOD_DAYS[S.period]; return [n ? Math.max(START, addDays(END, -(n - 1))) : START, END]; };
const inRange = t => { const [a, b] = range(); return t >= a && t <= b; };
const periodDays = () => { const [a, b] = range(); return Math.round((b - a) / DAY) + 1; };
const days = () => D.daily.filter(r => inRange(ts(r.d)));
const acts = kind => D.activities.filter(a => inRange(ts(a.date)) && (!kind || a.kind === kind));

const weekStart = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7).getTime(); };
const monthStart = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const bucketFn = agg => agg === 'week' ? weekStart : agg === 'month' ? monthStart : (t => t);
const volAgg = () => S.agg === 'month' ? 'month' : 'week';
function buckets(agg) {
  const [a, b] = range(), out = []; let t = bucketFn(agg)(a);
  while (t <= b) { out.push(t); const d = new Date(t); t = agg === 'month' ? new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() : addDays(t, agg === 'week' ? 7 : 1); }
  return out;
}
/* Grupperer daglige rader til dag/uke/måned. Returnerer {x, y, n}. */
function aggregate(rows, getV, agg = S.agg, how = 'mean') {
  const m = new Map();
  for (const r of rows) {
    const k = bucketFn(agg)(ts(r.d)); if (!m.has(k)) m.set(k, []);
    const v = getV(r); if (v != null) m.get(k).push(v);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0])
    .map(([x, v]) => ({ x, y: v.length ? (how === 'sum' ? sum(v) : mean(v)) : null, n: v.length }));
}
/* Glidende snitt over kalenderdager, beregnet på alle data og deretter klippet til perioden. */
function rolling(key, win, minN) {
  const all = D.daily, out = [];
  for (let i = 0; i < all.length; i++) {
    const t = ts(all[i].d); if (!inRange(t)) continue;
    const v = []; for (let j = i; j >= 0 && ts(all[j].d) > t - win * DAY; j--) if (all[j][key] != null) v.push(all[j][key]);
    out.push({ x: t, y: v.length >= minN ? mean(v) : null });
  }
  return out;
}
const rampColor = t => RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round((t - START) / Math.max(DAY, END - START) * (RAMP.length - 1))))];
const titleFor = (t, agg = S.agg) => agg === 'week' ? `Uke ${isoWeek(t)} · ${fmtD(t)}–${fmtD(addDays(t, 6))}` : agg === 'month' ? fmtMonth(t) : fmtFull(t);

/* ================================================================== Chart.js-oppsett */
if (window.ChartZoom) Chart.register(window.ChartZoom);
if (window['chartjs-plugin-annotation']) Chart.register(window['chartjs-plugin-annotation']);
Chart.register({
  id: 'crosshair', defaults: { enabled: false },
  afterDatasetsDraw(chart, _a, opts) {
    if (!opts.enabled) return;
    const act = chart.tooltip && chart.tooltip.getActiveElements(); if (!act || !act.length) return;
    const x = act[0].element.x, { top, bottom } = chart.chartArea, ctx = chart.ctx;
    ctx.save(); ctx.strokeStyle = '#5a5a5a'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
  },
});
Object.assign(Chart.defaults, { color: C.text2, borderColor: C.grid, maintainAspectRatio: false });
Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
Chart.defaults.font.size = 11.5;
Chart.defaults.animation.duration = 450;
Chart.defaults.plugins.legend.display = false;
Object.assign(Chart.defaults.plugins.tooltip, {
  backgroundColor: '#262626', borderColor: '#3a3a3a', borderWidth: 1, titleColor: C.text, bodyColor: '#d4d4d4',
  footerColor: C.text2, padding: 10, cornerRadius: 8, boxWidth: 8, boxHeight: 8, usePointStyle: true,
  titleFont: { weight: '600' }, footerFont: { weight: '400', size: 11 },
});
Object.assign(Chart.defaults.elements.point, { radius: 0, hoverRadius: 5, hitRadius: 8, hoverBorderWidth: 2 });
Object.assign(Chart.defaults.elements.line, { borderWidth: 2, cubicInterpolationMode: 'monotone' });
Object.assign(Chart.defaults.elements.bar, { borderRadius: 3 });

const charts = {};
function mk(id, cfg, emptyMsg) {
  if (charts[id]) { charts[id].destroy(); delete charts[id]; }
  const cv = document.getElementById('c-' + id); if (!cv) return null;
  const em = cv.parentElement.querySelector('.empty');
  const ok = cfg.data.datasets.some(ds => !ds._decor && (ds.data || []).some(p => p != null && (typeof p !== 'object' || p.y != null)));
  showReset(id, false);
  if (!ok) { cv.style.visibility = 'hidden'; if (em) { em.hidden = false; em.textContent = emptyMsg || 'Ingen data i valgt periode'; } return null; }
  cv.style.visibility = ''; if (em) em.hidden = true;
  charts[id] = new Chart(cv, cfg);
  return charts[id];
}
const showReset = (id, on) => { const b = $(`[data-reset="${id}"]`); if (b) b.classList.toggle('show', on); };
const zoomOpts = id => ({
  zoom: { drag: { enabled: finePointer, backgroundColor: 'rgba(51,140,237,.12)', borderColor: 'rgba(51,140,237,.5)', borderWidth: 1 },
    pinch: { enabled: true }, mode: 'x', onZoomComplete: () => showReset(id, true) },
  pan: { enabled: true, mode: 'x', modifierKey: 'shift', onPanComplete: () => showReset(id, true) },
  limits: { x: { min: 'original', max: 'original' } },
});
function timeX(opts = {}) {
  const [a, b] = range(), span = (b - a) / DAY;
  const unit = opts.unit || (S.agg === 'month' || span > 200 ? 'month' : span <= 14 ? 'day' : 'week');
  const x = {
    type: 'time', time: { unit, isoWeekday: true }, grid: { display: false }, border: { color: C.axis },
    ticks: { maxRotation: 0, autoSkipPadding: 14, callback: v => unit === 'month' ? new Intl.DateTimeFormat('nb-NO', { month: 'short' }).format(v) : fmtD(v) },
  };
  if (!opts.bars) { x.min = a - DAY * 0.6; x.max = b + DAY * 0.6; }
  return x;
}
const yAx = (title, extra = {}) => ({ grid: { color: C.grid }, border: { display: false }, title: { display: !!title, text: title, color: C.text2 }, ...extra });
/* Tempoakse: raskere opp, ticks på hele 15/30/60 sekunder */
const paceAx = (title = 'min/km', extra = {}) => yAx(title, {
  reverse: true, ticks: { callback: v => pace(v) },
  afterBuildTicks: ax => {
    const span = ax.max - ax.min, step = span > 360 ? 60 : span > 150 ? 30 : span > 50 ? 15 : 5;
    ax.ticks = []; for (let v = Math.ceil(ax.min / step) * step; v <= ax.max; v += step) ax.ticks.push({ value: v });
  }, ...extra });
function legend(id, items) {
  const el = $('#lg-' + id); if (!el) return;
  el.innerHTML = items.map(i => i.type === 'ramp' ? `<span><span class="ramp"></span>${esc(i.label)}</span>` :
    `<span><i class="${i.type || ''}" style="background:${i.color};border-color:${i.color}"></i>${esc(i.label)}</span>`).join('');
}
const foot = (id, html) => { const el = $('#f-' + id); if (el) el.innerHTML = html; };
const trendText = (lr, unit, dec = 2, per = 'uke') => !lr ? 'For få datapunkter til å beregne trend.' :
  `Lineær trend: <b>${sgn(lr.slope, dec)} ${unit}/${per}</b> (95 % KI ${nf(lr.ci[0], dec)} til ${nf(lr.ci[1], dec)}, n = ${lr.n}) – ${lr.ci[0] > 0 || lr.ci[1] < 0 ? 'intervallet utelukker null, altså en reell tendens i perioden' : 'intervallet inneholder null, så endringen kan være naturlig variasjon'}.`;
const tooltipTime = (agg = S.agg) => ({ title: items => items.length ? titleFor(items[0].parsed.x, agg) : '' });
function lineOpts(id, yAxis, extra = {}) {
  return {
    interaction: { mode: extra.mode || 'nearest', axis: 'x', intersect: false },
    scales: { x: timeX(extra.x), y: yAxis },
    plugins: { crosshair: { enabled: extra.crosshair !== false }, zoom: zoomOpts(id),
      tooltip: { filter: i => !i.dataset._decor && i.parsed.y != null, callbacks: tooltipTime(), ...(extra.tooltip || {}) },
      annotation: { annotations: extra.annotations || {} } },
  };
}
function trendDataset(rows, getT, getY, unitPerDay = 7) {
  const t0 = rows.length ? getT(rows[0]) : 0;
  const lr = linreg(rows.map(r => (getT(r) - t0) / DAY / unitPerDay), rows.map(getY));
  if (!lr || rows.length < 5) return { lr, ds: null };
  const xs = [getT(rows[0]), getT(rows[rows.length - 1])];
  return { lr, ds: { label: 'Lineær trend', data: xs.map(x => ({ x, y: lr.intercept + lr.slope * (x - t0) / DAY / unitPerDay })), borderColor: '#8a8a8a', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, _decor: true, order: 0 } };
}

/* ================================================================== kort */
function hydrateCards() {
  for (const el of $$('.card[data-c]')) {
    if (el.dataset.ready) continue; el.dataset.ready = '1';
    const id = el.dataset.c, src = el.dataset.src;
    const badge = src === 'garmin' ? '<span class="badge garmin" title="Målt eller estimert av Garmin">Garmin</span>' : src === 'calc' ? '<span class="badge calc" title="Egen beregning fra Garmin-data">Beregnet</span>' : '';
    const zoom = el.dataset.zoom ? `<button class="btn reset-zoom" data-reset="${id}">Nullstill zoom</button>` : '';
    const sel = el.dataset.select ? `<select class="sel" id="sel-${id}" aria-label="Velg"></select>` : '';
    el.innerHTML = `<div class="card-head"><div><h3>${el.dataset.title}</h3>${el.dataset.sub ? `<div class="sub" id="sub-${id}">${el.dataset.sub}</div>` : ''}</div><div class="right">${sel}${zoom}${badge}</div></div>
      <div class="legend" id="lg-${id}"></div><div class="chart ${el.dataset.h || ''}"><canvas id="c-${id}" role="img" aria-label="${el.dataset.title}"></canvas><div class="empty" hidden></div></div>
      ${el.dataset.foot ? `<div class="card-foot">${el.dataset.foot}</div>` : ''}<div class="card-foot" id="f-${id}"></div>`;
  }
}
const ICON = {
  improvement: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16l6-6 4 4 6-7"/><path d="M15 7h5v5"/></svg>',
  watch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  neutral: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
  flat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  na: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="8"/></svg>',
};
/* h = overskriftsnivå: 4 inne i kort (under h3), 3 rett under fanens h2 */
const insightHTML = (i, h = 4) => `<div class="insight ${i.kind}"><div class="icon">${ICON[i.kind]}</div><div><h${h}>${esc(i.title)}</h${h}><p>${esc(i.text)}</p>
  <div class="meta"><span class="pill">n = ${i.n}</span><span class="pill">Konfidens: ${esc(i.confidence)}</span><span class="pill">${esc(i.source)}</span></div></div></div>`;
const chip = a => `<span class="chip ${a.cls}">${a.cls === 'na' ? ICON.na : a.cls === 'stable' ? ICON.flat : a.up ? ICON.up : ICON.down}${esc(a.label)}</span>`;
const evClass = e => e === 'tydelig' ? 'ev-tydelig' : e === 'mulig' ? 'ev-mulig' : e === 'for få data' ? 'ev-few' : 'ev-ikke';

/* Vurderer retning med lineær trend: endring bare når 95 %-KI ikke inneholder null. */
function assess(points, better, minN = 7) {
  if (points.length < minN) return { cls: 'na', label: 'For lite data' };
  const t0 = points[0].x, lr = linreg(points.map(p => (p.x - t0) / DAY / 7), points.map(p => p.y));
  if (!lr) return { cls: 'na', label: 'For lite data' };
  const sig = lr.ci[0] > 0 || lr.ci[1] < 0, up = lr.slope > 0;
  if (!sig) return { cls: 'stable', label: 'Stabil', lr };
  if (better === 'none') return { cls: 'neutral', label: up ? 'Økende' : 'Synkende', lr, up };
  const good = up === (better === 'high');
  return { cls: good ? 'good' : 'bad', label: good ? 'Forbedring' : 'Tilbakegang', lr, up };
}

/* ================================================================== A. Oversikt */
function renderBanner() {
  const el = $('#banner'), n = D.meta.days;
  const longer = PERIOD_DAYS[S.period] && PERIOD_DAYS[S.period] > n;
  let html = '';
  if (n < 120) html += `<div class="banner"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
    <div><b>Foreløpig datagrunnlag:</b> ${n} dager siden klokka ble tatt i bruk (${fmtD(START)} – ${fmtD(END)}) og ${D.meta.nActivities} løpeøkter. Kortsiktige endringer kan være naturlig variasjon, og Garmin kalibrerer VO2 max og HRV-baseline de første ukene. Analysene blir sikrere for hver dag som kommer til.${longer ? ` <b>Valgt periode er lengre enn datagrunnlaget, så alle ${n} dager vises.</b>` : ''}</div></div>`;
  const last = D.daily[D.daily.length - 1];
  if (last && last.sleep == null && last.rhr == null) html += `<div class="banner info"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg><div>Garmin har ingen søvn- eller hvilepulsdata for ${fmtD(ts(last.d))} ennå – klokka har trolig ikke synkronisert. Dagen hentes på nytt ved neste oppdatering.</div></div>`;
  el.innerHTML = html;
}

function kpiDaily(key, better) {
  const rows = days().filter(r => r[key] != null);
  if (!rows.length) return null;
  const last7 = rows.filter(r => ts(r.d) > addDays(END, -7));
  const k = Math.max(1, Math.min(7, Math.floor(rows.length / 2)));
  return {
    cur: last7.length ? mean(last7.map(r => r[key])) : rows[rows.length - 1][key],
    curLabel: last7.length ? `snitt siste 7 d (${last7.length})` : `siste ${fmtD(ts(rows[rows.length - 1].d))}`,
    avg: mean(rows.map(r => r[key])),
    change: rows.length >= 4 ? mean(rows.slice(-k).map(r => r[key])) - mean(rows.slice(0, k).map(r => r[key])) : null,
    changeLabel: `første → siste ${k}`,
    a: assess(rows.map(r => ({ x: ts(r.d), y: r[key] })), better), n: rows.length,
  };
}
function renderKPIs() {
  const el = $('#kpis'), P = periodDays();
  const easy = acts('easy').filter(a => a.activePace);
  const runs = acts();
  const dd = days();
  const defs = [];
  // VO2 max
  const vo = dd.filter(r => r.vo2 != null);
  defs.push({ label: 'VO2 max', src: 'garmin', unit: '', dec: 1, color: C.yellow,
    d: vo.length ? { cur: vo[vo.length - 1].vo2, curLabel: `siste måling ${fmtD(ts(vo[vo.length - 1].d))}`, avg: mean(vo.map(r => r.vo2)),
      change: vo.length > 1 ? vo[vo.length - 1].vo2 - vo[0].vo2 : null, changeLabel: 'første → siste måling',
      a: assess(vo.map(r => ({ x: ts(r.d), y: r.vo2 })), 'high', 4), n: vo.length } : null,
    spark: vo.map(r => ({ x: ts(r.d), y: r.vo2 })), sparkType: 'points', note: 'Garmin-estimat, ikke laboratoriemåling' });
  const daily = [['rhr', 'Hvilepuls', 'bpm', 0, C.magenta, 'low'], ['sleep', 'Søvnlengde', 't', 1, C.blue, 'high'],
    ['sleepScore', 'Søvnscore', '', 0, C.blue, 'high'], ['hrv', 'HRV (natt)', 'ms', 0, C.aqua, 'high']];
  for (const [key, label, unit, dec, color, better] of daily) {
    defs.push({ label, src: 'garmin', unit, dec, color, d: kpiDaily(key, better),
      spark: P > 30 ? rolling(key, 7, 3) : dd.map(r => ({ x: ts(r.d), y: r[key] })) });
  }
  // Treningsbelastning (TRIMP)
  const load7 = sum(dd.filter(r => ts(r.d) > addDays(END, -7)).map(r => r.load));
  const loadAvg = sum(dd.map(r => r.load)) / dd.length * 7;
  const first7 = sum(dd.slice(0, 7).map(r => r.load));
  const lc = loadAvg ? load7 / loadAvg - 1 : 0;
  defs.push({ label: 'Treningsbelastning', src: 'calc', unit: 'TRIMP', dec: 0, color: C.orange,
    d: { cur: load7, curLabel: 'sum siste 7 d', avg: loadAvg, avgLabel: 'snitt per 7 d', change: dd.length >= 14 ? load7 - first7 : null, changeLabel: 'første → siste 7 d',
      a: dd.length < 14 ? { cls: 'na', label: 'For lite data' } : Math.abs(lc) < 0.2 ? { cls: 'stable', label: 'Som normalt' } : { cls: 'neutral', label: lc > 0 ? 'Over snittet' : 'Under snittet', up: lc > 0 } },
    spark: dd.map(r => ({ x: ts(r.d), y: r.atl })), note: 'Banister-TRIMP fra puls – akutt belastning i grafen' });
  // Løpsfart, rolige turer
  const lastE = easy[easy.length - 1];
  let ea = { cls: 'na', label: 'For lite data' };
  if (easy.length >= 4) {
    const t0 = ts(easy[0].date), lr = linreg(easy.map(a => (ts(a.date) - t0) / DAY / 7), easy.map(a => a.ef));
    if (lr) ea = lr.ci[0] > 0 ? { cls: 'good', label: 'Mer effektiv', up: true } : lr.ci[1] < 0 ? { cls: 'bad', label: 'Mindre effektiv', up: false } : { cls: 'stable', label: 'Stabil effektivitet' };
  }
  defs.push({ label: 'Løpsfart, rolige turer', src: 'calc', unit: '/km', dec: 0, color: C.blue, fmt: pace,
    d: lastE ? { cur: lastE.activeGapPace || lastE.activePace, curLabel: `siste tur, ${nf(lastE.activeHr, 0)} bpm`, avg: mean(easy.map(a => a.activeGapPace || a.activePace)),
      change: easy.length > 1 ? (lastE.activeGapPace || lastE.activePace) - (easy[0].activeGapPace || easy[0].activePace) : null, changeLabel: 'første → siste tur', changeFmt: v => `${sgn(v, 0)} s/km`, a: ea, n: easy.length } : null,
    spark: easy.map(a => ({ x: ts(a.date), y: a.activeGapPace || a.activePace })), sparkType: 'points', reverse: true, note: 'Løpedelen, terrengjustert. Vurdert som fart per pulsslag (EF), ikke fart alene.' });
  // Ukentlig treningsmengde
  const wk = buckets('week').map(w => ({ x: w, y: sum(runs.filter(a => weekStart(ts(a.date)) === w).map(a => a.km)) }));
  const km7 = sum(runs.filter(a => ts(a.date) > addDays(END, -7)).map(a => a.km));
  const full = wk.filter(w => w.x >= range()[0] && addDays(w.x, 6) <= END);
  defs.push({ label: 'Ukentlig løpsmengde', src: 'garmin', unit: 'km', dec: 1, color: C.blue,
    d: { cur: km7, curLabel: `siste 7 d · ${runs.filter(a => ts(a.date) > addDays(END, -7)).length} økter`, avg: sum(runs.map(a => a.km)) / P * 7, avgLabel: 'snitt per uke',
      change: full.length >= 2 ? full[full.length - 1].y - full[0].y : null, changeLabel: 'første → siste hele uke',
      a: assess(full, 'none', 4) },
    spark: wk, sparkType: 'bars' });

  el.innerHTML = defs.map((k, i) => {
    const d = k.d, f = k.fmt || (v => nf(v, k.dec));
    if (!d) return `<div class="card kpi"><div class="kpi-top"><span class="kpi-label">${k.label}</span></div><div class="kpi-value">–</div><div class="kpi-note">Ingen data i valgt periode</div></div>`;
    return `<div class="card kpi"><div class="kpi-top"><span class="kpi-label">${k.label}</span>${k.src === 'garmin' ? '<span class="badge garmin">Garmin</span>' : '<span class="badge calc">Beregnet</span>'}</div>
      <div class="kpi-value">${f(d.cur)}<small>${k.unit}</small></div>
      <div class="kpi-note">${d.curLabel}</div>
      ${chip(d.a)}
      <div class="chart"><canvas id="c-kpi${i}" aria-hidden="true"></canvas></div>
      <div class="kpi-meta"><span>${d.avgLabel || 'Snitt periode'}</span><span>${d.changeLabel}</span><b>${f(d.avg)}${k.unit && k.unit !== '/km' ? ' ' + k.unit : ''}</b><b>${d.change == null ? '–' : d.changeFmt ? d.changeFmt(d.change) : sgn(d.change, k.dec) + (k.unit ? ' ' + k.unit : '')}</b></div>
      ${k.note ? `<div class="kpi-note">${k.note}</div>` : ''}</div>`;
  }).join('');
  defs.forEach((k, i) => {
    if (!k.d) return;
    const pts = k.spark.filter(p => p.y != null);
    const bars = k.sparkType === 'bars', points = k.sparkType === 'points';
    mk('kpi' + i, {
      type: bars ? 'bar' : 'line',
      data: { datasets: [{ data: pts, borderColor: k.color, backgroundColor: bars ? alpha(k.color, 0.6) : alpha(k.color, 0.12), fill: !bars && !points, pointRadius: points ? 3 : 0, pointBackgroundColor: k.color, showLine: !points || pts.length > 1, borderWidth: points ? 1.5 : 2 }] },
      options: { animation: false, events: [], scales: { x: { type: 'time', display: false, ...(bars ? {} : { min: range()[0], max: END }) }, y: { display: false, reverse: !!k.reverse, grace: '10%', ...(bars ? { beginAtZero: true } : {}) } }, plugins: { tooltip: { enabled: false } } },
    });
  });
}

function renderOverview() {
  const dd = days(), r7 = D.daily.filter(r => ts(r.d) > addDays(END, -7)), a7 = D.activities.filter(a => ts(a.date) > addDays(END, -7));
  $('#ov-status').innerHTML = `Siste 7 dager: <b>${a7.length}</b> løpeøkter · <b>${nf(sum(a7.map(a => a.km)))}</b> km · søvn <b>${nf(mean(r7.map(r => r.sleep)))}</b> t · HRV <b>${nf(mean(r7.map(r => r.hrv)), 0)}</b> ms · hvilepuls <b>${nf(mean(r7.map(r => r.rhr)), 0)}</b> bpm`;
  renderKPIs();
  const imp = D.insights.filter(i => i.kind === 'improvement'), w = D.insights.filter(i => i.kind === 'watch');
  $('#ov-improve').innerHTML = imp.length ? imp.slice(0, 4).map(i => insightHTML(i)).join('') : '<p class="muted">Ingen tydelige forbedringer funnet ennå.</p>';
  $('#ov-watch').innerHTML = w.length ? w.slice(0, 4).map(i => insightHTML(i)).join('') : '<p class="muted">Ingenting som skiller seg ut.</p>';

  // Relativ utvikling (indeksert)
  const series = [['rhr', 'Hvilepuls', C.magenta], ['hrv', 'HRV', C.aqua], ['sleep', 'Søvnlengde', C.blue], ['sleepScore', 'Søvnscore', C.yellow]];
  const ds = series.map(([k, label, color]) => {
    const r = rolling(k, 7, 4), base = (r.find(p => p.y != null) || {}).y;
    return { label, data: r.map(p => ({ x: p.x, y: p.y == null || !base ? null : (p.y / base - 1) * 100 })), borderColor: color, backgroundColor: color, pointHoverBackgroundColor: color };
  });
  legend('ov-rel', series.map(([, l, c]) => ({ label: l, color: c, type: 'line' })));
  mk('ov-rel', { type: 'line', data: { datasets: ds }, options: lineOpts('ov-rel', yAx('% endring', { ticks: { callback: v => sgn(v, 0) + ' %' } }), { mode: 'index',
    tooltip: { callbacks: { ...tooltipTime('day'), label: c => ` ${c.dataset.label}: ${sgn(c.parsed.y, 1)} %` } },
    annotations: { zero: { type: 'line', yMin: 0, yMax: 0, borderColor: C.axis, borderWidth: 1 } } }) }, 'For kort periode til 7-dagers snitt');
  renderCompare();
}

function renderCompare() {
  $$('#cmp-mode button').forEach(b => b.classList.toggle('active', b.dataset.v === S.cmp));
  let A, B, la, lb;
  if (S.cmp === 'month') { A = [START, addDays(START, 29)]; B = [addDays(END, -29), END]; la = 'Første 30 d'; lb = 'Siste 30 d'; }
  else if (S.cmp === 'q') { A = [START, addDays(START, 89)]; B = [addDays(END, -89), END]; la = 'Første 3 mnd'; lb = 'Siste 3 mnd'; }
  else { A = [addDays(END, -59), addDays(END, -30)]; B = [addDays(END, -29), END]; la = 'Forrige 30 d'; lb = 'Siste 30 d'; }
  const inW = (t, w) => t >= w[0] && t <= w[1];
  const dA = D.daily.filter(r => inW(ts(r.d), A)), dB = D.daily.filter(r => inW(ts(r.d), B));
  const xA = D.activities.filter(a => inW(ts(a.date), A)), xB = D.activities.filter(a => inW(ts(a.date), B));
  const covA = Math.max(0, Math.round((Math.min(A[1], END) - Math.max(A[0], START)) / DAY) + 1);
  const covB = Math.max(0, Math.round((Math.min(B[1], END) - Math.max(B[0], START)) / DAY) + 1);
  const overlap = Math.max(0, Math.round((A[1] - B[0]) / DAY) + 1);
  const rows = [
    ['Hvilepuls', 'bpm', 0, 'low', r => r.rhr], ['HRV', 'ms', 0, 'high', r => r.hrv], ['Søvnlengde', 't', 2, 'high', r => r.sleep],
    ['Søvnscore', '', 0, 'high', r => r.sleepScore], ['Body Battery morgen', '', 0, 'high', r => r.bbWake], ['Stress', '', 0, 'low', r => r.stress],
    ['VO2 max', '', 1, 'high', r => r.vo2],
  ].map(([label, unit, dec, better, g]) => {
    const a = clean(dA.map(g)), b = clean(dB.map(g));
    const ma = mean(a), mb = mean(b), diff = ma != null && mb != null ? mb - ma : null;
    const pooled = mean([sd(a), sd(b)].filter(x => x != null));
    let ass = { cls: 'na', label: 'For lite data' };
    if (a.length >= 5 && b.length >= 5 && pooled) ass = Math.abs(diff) < 0.5 * pooled ? { cls: 'stable', label: 'Stabil' } :
      ((diff > 0) === (better === 'high') ? { cls: 'good', label: 'Bedre', up: diff > 0 } : { cls: 'bad', label: 'Dårligere', up: diff > 0 });
    else if (label === 'VO2 max' && a.length && b.length) ass = Math.abs(diff) < 1 ? { cls: 'stable', label: 'Stabil' } : (diff > 0 ? { cls: 'good', label: 'Bedre', up: true } : { cls: 'bad', label: 'Dårligere', up: false });
    return { label, unit, dec, ma, mb, na: a.length, nb: b.length, diff, ass };
  });
  const perW = (xs, cov, f) => cov ? f(xs) / cov * 7 : null;
  const easyEf = xs => mean(xs.filter(a => a.kind === 'easy').map(a => a.ef));
  for (const [label, unit, dec, f] of [['Løpsmengde', 'km/uke', 1, xs => sum(xs.map(a => a.km))], ['Løpeøkter', 'per uke', 1, xs => xs.length], ['Belastning', 'TRIMP/uke', 0, xs => sum(xs.map(a => a.trimp))]]) {
    const ma = perW(xA, covA, f), mb = perW(xB, covB, f);
    rows.push({ label, unit, dec, ma, mb, na: xA.length, nb: xB.length, diff: ma != null && mb != null ? mb - ma : null, ass: { cls: 'neutral', label: mb > ma * 1.1 ? 'Mer' : mb < ma * 0.9 ? 'Mindre' : 'Likt', up: mb > ma } });
  }
  const ea = easyEf(xA), eb = easyEf(xB), nea = xA.filter(a => a.kind === 'easy').length, neb = xB.filter(a => a.kind === 'easy').length;
  rows.push({ label: 'EF rolige turer', unit: '', dec: 3, ma: ea, mb: eb, na: nea, nb: neb, diff: ea != null && eb != null ? eb - ea : null,
    ass: nea >= 3 && neb >= 3 ? (Math.abs(eb - ea) / ea < 0.02 ? { cls: 'stable', label: 'Stabil' } : eb > ea ? { cls: 'good', label: 'Bedre', up: true } : { cls: 'bad', label: 'Dårligere', up: false }) : { cls: 'na', label: 'For få turer' } });
  let warn = '';
  if (overlap > 0) warn = `<div class="banner" style="margin:0 0 10px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="10"/></svg><div>Vinduene overlapper med ${overlap} dager fordi det bare finnes ${D.meta.days} dager med data. Forskjellene blir derfor mindre enn de egentlig er.</div></div>`;
  else if (covA < 20) warn = `<div class="banner" style="margin:0 0 10px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg><div>«${la}» har bare ${covA} dager med data.</div></div>`;
  $('#ov-compare').innerHTML = warn + `<div class="table-wrap"><table><thead><tr><th>Måling</th><th>${la}<br><span class="muted">${fmtD(Math.max(A[0], START))}–${fmtD(Math.min(A[1], END))}</span></th><th>${lb}<br><span class="muted">${fmtD(B[0])}–${fmtD(B[1])}</span></th><th>Endring</th><th class="l">Vurdering</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${r.label} <span class="muted">${r.unit}</span></td><td>${nf(r.ma, r.dec)} <span class="muted">n=${r.na}</span></td><td>${nf(r.mb, r.dec)} <span class="muted">n=${r.nb}</span></td><td>${sgn(r.diff, r.dec)}</td><td class="l">${chip(r.ass)}</td></tr>`).join('')}</tbody></table></div>
    <div class="card-foot">Daglige målinger: «Stabil» når forskjellen er under en halv standardavvik (minste meningsfulle endring). Volum er normalisert til per uke ut fra antall dager med data i vinduet.</div>`;
}

/* ================================================================== B. Løping */
function renderRunning() {
  const all = acts(), easy = acts('easy'), ints = acts('interval'), tests = D.activities.filter(a => a.kind === 'test');
  const lt = tests[tests.length - 1];
  $('#run-stats').innerHTML = [
    ['Økter', all.length, ''], ['Distanse', nf(sum(all.map(a => a.km)), 1), 'km'], ['Tid', nf(sum(all.map(a => a.movingMin)) / 60, 1), 't'],
    ['Rolige turer', easy.length, ''], ['Intervalløkter', ints.length, ''],
    ['Siste test', lt ? `${pace(lt.testSec)}` : '–', lt ? `${nf(lt.testDist / 1000, 0)} km · ${fmtD(ts(lt.date))}` : ''],
  ].map(([l, v, u]) => `<div class="stat"><div class="v">${v}<small>${u}</small></div><div class="l">${l}</div></div>`).join('');

  // Fart mot puls (rolige turer)
  const bins = [], means = [];
  for (const a of easy) {
    const t = ts(a.date), col = rampColor(t);
    for (const [h, p] of a.bins || []) bins.push({ x: h, y: p, t, col });
    if (a.activeHr) means.push({ x: a.activeHr, y: a.activeGapPace || a.activePace, t, col, a });
  }
  legend('run-eff', [{ type: 'ramp', label: 'eldre → nyere' }, { label: 'Snitt per tur', color: C.blue }, { label: 'Ett minutt', color: alpha(C.blue, 0.45) }]);
  mk('run-eff', { type: 'scatter', data: { datasets: [
    { label: 'Ett minutt', data: bins, pointRadius: 2.5, pointHoverRadius: 4, backgroundColor: bins.map(b => alpha(b.col, 0.7)), borderWidth: 0 },
    { label: 'Snitt per tur', data: means, pointRadius: 8, pointHoverRadius: 10, backgroundColor: means.map(m => m.col), borderColor: C.surface, borderWidth: 2 },
  ] }, options: { scales: { x: yAx('Puls (bpm)', { grid: { color: C.grid } }), y: paceAx('Tempo (min/km)') },
    plugins: { tooltip: { callbacks: { title: () => '', label: c => {
      const p = c.raw; if (c.datasetIndex === 0) return ` ${fmtD(p.t)} – ett minutt: ${pace(p.y)}/km ved ${nf(p.x, 0)} bpm`;
      return [` ${fmtD(p.t)}: ${pace(p.y)}/km ved ${nf(p.x, 0)} bpm`, ` ${nf(p.a.activeKm, 1)} km · ${p.a.tempC != null ? nf(p.a.tempC, 0) + ' °C' : 'temp. mangler'}${p.a.activeGapPace ? ' · terrengjustert' : ' · ikke terrengjustert'}`];
    } } } } } }, 'Ingen rolige turer i valgt periode');
  foot('run-eff', `<b>Slik leser du grafen:</b> bedre aerob form vises som at punktene flytter seg <b>oppover</b> (raskere) eller <b>mot venstre</b> (lavere puls) over tid – altså at de lyse (nye) punktene ligger over/venstre for de mørke. Minuttpunktene utelater de første 5 minuttene av løpedelen, når pulsen ennå stiger, og er ikke terrengjustert.`);

  // EF per rolig tur
  const ef = easy.filter(a => a.ef);
  const efTrend = trendDataset(ef, a => ts(a.date), a => a.ef);
  mk('run-ef', { type: 'line', data: { datasets: [
    { label: 'EF', data: ef.map(a => ({ x: ts(a.date), y: a.ef, a })), borderColor: C.blue, backgroundColor: ef.map(a => a.efSource === 'gap' ? C.blue : C.surface), pointBorderColor: C.blue, pointRadius: 5, pointBorderWidth: 2 },
    ...(efTrend.ds ? [efTrend.ds] : []),
  ] }, options: lineOpts('run-ef', yAx('m/min per slag', { grace: '15%' }), { crosshair: false, tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => [` EF ${nf(c.parsed.y, 3)}`, ` ${pace(c.raw.a.activeGapPace || c.raw.a.activePace)}/km ved ${nf(c.raw.a.activeHr, 0)} bpm`] } } }) }, 'Ingen rolige turer i valgt periode');
  foot('run-ef', `${ef.length < 5 ? `<b>${ef.length} turer</b> – for få til å skille trend fra variasjon. ` : trendText(efTrend.lr, '', 3)} Hul prikk = ikke terrengjustert (Garmin mangler gradientjustert fart for økta).`);

  // Tempo i pulsbånd
  const band = D.hrBand, bandRuns = band ? band.runs.filter(r => inRange(ts(r.date))) : [];
  if (band) $('#sub-run-band').textContent = `Medianfart i minutter med puls ${band.lo}–${band.hi} bpm (båndet som flest turer har minst 8 minutter i)`;
  mk('run-band', { type: 'line', data: { datasets: [{ label: 'Tempo', data: bandRuns.map(r => ({ x: ts(r.date), y: r.pace, m: r.minutes })), borderColor: C.blue, backgroundColor: C.blue, pointRadius: 5 }] },
    options: lineOpts('run-band', paceAx('min/km', { grace: '10%' }), { tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => ` ${pace(c.parsed.y)}/km · ${c.raw.m} minutter i båndet` } } }) },
    'Ingen felles pulsbånd med minst 8 minutter på flere turer');
  foot('run-band', band ? `Direkte svar på «fart ved samme puls» uten modell. ${bandRuns.length} turer har nok minutter i båndet. Tidlige minutter i en tur kan gi litt for rask fart for pulsen (pulsen henger etter), og terreng er ikke justert.` : '');

  // Decoupling
  const dec = easy.filter(a => a.decoupling != null), paused = easy.filter(a => a.pauseMin);
  mk('run-dec', { type: 'bar', data: { datasets: [{ label: 'Decoupling', data: dec.map(a => ({ x: ts(a.date), y: a.decoupling, a })), backgroundColor: dec.map(a => a.decoupling > 5 ? STATUS.serious : C.blue), maxBarThickness: 34 }] },
    options: { scales: { x: timeX({ bars: true }), y: yAx('%', { ticks: { callback: v => nf(v, 0) + ' %' } }) }, plugins: {
      tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => [` Decoupling ${sgn(c.parsed.y, 1)} %`, ` Pulsdrift ${sgn(c.raw.a.hrDrift, 1)} bpm`, ` Puls-SD ${nf(c.raw.a.hrSd, 1)} bpm`] } },
      annotation: { annotations: { five: { type: 'line', yMin: 5, yMax: 5, borderColor: '#8a8a8a', borderDash: [5, 4], borderWidth: 1, label: { display: true, content: '5 %', position: 'end', backgroundColor: 'transparent', color: C.text2, font: { size: 10.5 }, yAdjust: -9 } } } } } } });
  legend('run-dec', [{ label: 'Under 5 %', color: C.blue }, { label: 'Over 5 % (mer drift)', color: STATUS.serious }]);
  foot('run-dec', `Under ca. 5 % regnes som god aerob utholdenhet for turens fart og lengde (Friel). Mindre drift over tid = mer stabil puls. Ikke terrengjustert, og de første 5 min er utelatt.${paused.length ? ` Utelatt pga. pause i opptaket: ${paused.map(a => fmtD(ts(a.date))).join(', ')}.` : ''}`);

  // Puls på rolige turer vs sone 2
  const z = D.meta.zones;
  mk('run-easyhr', { type: 'line', data: { datasets: [{ label: 'Snittpuls løpedel', data: easy.filter(a => a.activeHr).map(a => ({ x: ts(a.date), y: a.activeHr, a })), borderColor: C.blue, backgroundColor: C.blue, pointRadius: 5 }] },
    options: lineOpts('run-easyhr', yAx('bpm', { suggestedMin: z[0] + 10, suggestedMax: z[2] + 8 }), {
      tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => [` ${nf(c.parsed.y, 0)} bpm · ${pace(c.raw.a.activePace)}/km`, ` RPE ${nf(c.raw.a.rpe, 0)} · ${esc(c.raw.a.name)}`] } },
      annotations: { z2: { type: 'box', yMin: z[1], yMax: z[2], backgroundColor: 'rgba(51,140,237,.08)', borderWidth: 0, label: { display: true, content: `Garmin sone 2 (${z[1]}–${z[2] - 1})`, position: { x: 'start', y: 'start' }, color: C.text2, font: { size: 10.5 } } } } }) });
  const eh = easy.filter(a => a.activeHr).map(a => a.activeHr);
  foot('run-easyhr', eh.length ? `Snitt ${nf(mean(eh), 0)} bpm, spredning ${nf(Math.min(...eh), 0)}–${nf(Math.max(...eh), 0)} bpm. Garmins soner bygger på makspuls ${D.meta.hrMax}. Høyere puls på en «rolig» tur gjør at fart ikke kan sammenlignes direkte med de andre turene.` : '');

  renderIntervals(ints);
  renderSession();
  renderVolume(all);
  renderRunTable(all);
}

function protocols(ints) { return [...new Set(ints.map(a => a.protocol))]; }
function renderIntervals(ints) {
  const protos = protocols(D.activities.filter(a => a.kind === 'interval'));
  const ds = protos.map((p, i) => ({ label: p, data: ints.filter(a => a.protocol === p).map(a => ({ x: ts(a.date), y: a.repGapPace || a.repPace, a })),
    borderColor: C.orange, backgroundColor: C.orange, pointStyle: PROTO_STYLE[i % 5], pointRadius: 6, pointHoverRadius: 8, borderWidth: 1.5 }));
  $('#lg-int-pace').innerHTML = protos.map((p, i) => `<span>${['●', '◆', '▲', '■', '★'][i % 5]} ${esc(p)}</span>`).join('');
  mk('int-pace', { type: 'line', data: { datasets: ds }, options: lineOpts('int-pace', paceAx('min/km', { grace: '15%' }), { crosshair: false, tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => {
    const a = c.raw.a; return [` ${a.protocol}: snitt ${pace(c.parsed.y)}/km`, ` Beste ${pace(a.repBest)} · svakeste ${pace(a.repWorst)} · CV ${nf(a.repCv, 1)} %`, ` Puls i dragene ${nf(a.workHr, 0)} · ${a.tempC != null ? nf(a.tempC, 0) + ' °C' : ''} · RPE ${nf(a.rpe, 0)}`];
  } } } }) }, 'Ingen intervalløkter i valgt periode');
  const byP = protos.map(p => ints.filter(a => a.protocol === p)).filter(x => x.length);
  foot('int-pace', byP.map(r => `<b>${esc(r[0].protocol)}</b>: ${r.length} økter, ${pace(r[0].repGapPace || r[0].repPace)} → ${pace(r[r.length - 1].repGapPace || r[r.length - 1].repPace)}/km`).join(' · ') + '. Lavere = raskere. Med så få økter per protokoll er dette observasjoner, ikke trender.');

  mk('int-hr', { type: 'line', data: { datasets: [
    { label: 'Snittpuls i dragene', data: ints.map(a => ({ x: ts(a.date), y: a.workHr, a })), borderColor: C.orange, backgroundColor: C.orange, pointRadius: 5 },
    { label: 'Makspuls i økta', data: ints.map(a => ({ x: ts(a.date), y: a.maxHr, a })), borderColor: alpha(C.orange, 0.5), backgroundColor: C.surface, pointBorderColor: C.orange, pointRadius: 5, pointBorderWidth: 2, borderDash: [4, 4] },
  ] }, options: lineOpts('int-hr', yAx('bpm', { grace: '8%' }), { mode: 'index', tooltip: { callbacks: { title: i => `${fmtFull(i[0].parsed.x)} · ${i[0].raw.a.protocol}`, label: c => ` ${c.dataset.label}: ${nf(c.parsed.y, 0)} bpm` } },
    annotations: { max: { type: 'line', yMin: D.meta.hrMax, yMax: D.meta.hrMax, borderColor: '#8a8a8a', borderDash: [5, 4], borderWidth: 1, label: { display: true, content: `Høyeste målte ${D.meta.hrMax}`, position: 'start', backgroundColor: 'transparent', color: C.text2, font: { size: 10.5 }, yAdjust: -9 } } } }) }, 'Ingen intervalløkter i valgt periode');
  legend('int-hr', [{ label: 'Snittpuls i dragene', color: C.orange }, { label: 'Makspuls', color: C.orange, type: 'dash' }]);
  foot('int-hr', 'På korte drag (1 min) henger pulsen etter, så snittpulsen i dragene blir lavere enn på 4-minuttersdrag. Sammenlign derfor innen samme protokoll.');

  // Fart per drag
  const sel = $('#sel-int-reps');
  const avail = protocols(ints);
  if (!S.proto || !avail.includes(S.proto)) S.proto = avail[avail.length - 1] || null;
  sel.innerHTML = avail.map(p => `<option ${p === S.proto ? 'selected' : ''}>${esc(p)}</option>`).join('');
  sel.onchange = () => { S.proto = sel.value; renderIntervals(acts('interval')); };
  const sess = ints.filter(a => a.protocol === S.proto);
  const sc = i => RAMP[sess.length < 2 ? RAMP.length - 1 : Math.round(1 + i / (sess.length - 1) * (RAMP.length - 2))]; // spres over rampen
  mk('int-reps', { type: 'line', data: { datasets: sess.map((a, i) => ({ label: fmtD(ts(a.date)), data: a.reps.map(r => ({ x: r.n, y: r.gapPace || r.pace, r })), borderColor: sc(i), backgroundColor: sc(i), pointRadius: 3.5, a })) },
    options: { interaction: { mode: 'nearest', intersect: false }, scales: { x: { type: 'linear', title: { display: true, text: 'Drag nr.' }, ticks: { stepSize: 1 }, grid: { display: false } }, y: paceAx() },
      plugins: { tooltip: { callbacks: { title: i => `Drag ${i[0].parsed.x}`, label: c => ` ${c.dataset.label}: ${pace(c.parsed.y)}/km · puls ${nf(c.raw.r.hr, 0)} (maks ${c.raw.r.hrMax ?? '–'})` } } } } }, 'Ingen økter med denne protokollen i perioden');
  legend('int-reps', sess.map((a, i) => ({ label: `${fmtD(ts(a.date))} · CV ${nf(a.repCv, 1)} %`, color: sc(i), type: 'line' })));
  foot('int-reps', `CV = variasjonskoeffisient for farten mellom dragene (lavere = jevnere). Endring første → siste tredjedel av dragene: ${sess.map(a => `${fmtD(ts(a.date))} ${sgn(a.fade, 1)} %`).join(', ')} (positivt = raskere mot slutten).`);

  // Intervall vs rolig fart
  const all = acts();
  mk('run-cmp', { type: 'line', data: { datasets: [
    { label: 'Intervalldrag', data: all.filter(a => a.kind === 'interval').map(a => ({ x: ts(a.date), y: a.repGapPace || a.repPace, a })), borderColor: C.orange, backgroundColor: C.orange, pointRadius: 4.5 },
    { label: 'Rolige turer', data: all.filter(a => a.kind === 'easy').map(a => ({ x: ts(a.date), y: a.activeGapPace || a.activePace, a })), borderColor: C.blue, backgroundColor: C.blue, pointRadius: 4.5 },
    { label: 'Test', data: all.filter(a => a.kind === 'test').map(a => ({ x: ts(a.date), y: a.testPace, a })), borderColor: C.violet, backgroundColor: C.violet, pointRadius: 6, showLine: false },
  ] }, options: lineOpts('run-cmp', paceAx(), { crosshair: false, tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => ` ${c.dataset.label}: ${pace(c.parsed.y)}/km · ${c.raw.a.name}` } } }) });
  legend('run-cmp', [{ label: 'Intervalldrag', color: C.orange, type: 'line' }, { label: 'Rolige turer (løpedel)', color: C.blue, type: 'line' }, { label: '3000 m-test', color: C.violet }]);
  const gap = mean(all.filter(a => a.kind === 'easy').map(a => a.activeGapPace || a.activePace)) - mean(all.filter(a => a.kind === 'interval').map(a => a.repGapPace || a.repPace));
  foot('run-cmp', gap ? `Rolig tempo er i snitt <b>${nf(gap, 0)} s/km</b> langsommere enn intervalltempo i perioden. Et stort sprik er normalt og ønsket: rolige turer skal være rolige.` : '');
}

function renderSession() {
  const list = acts().slice().reverse();
  const sel = $('#ses-select');
  if (!list.length) { sel.innerHTML = ''; $('#ses-title').textContent = 'Ingen økter i valgt periode'; mk('ses-hr', { data: { datasets: [] } }); mk('ses-pace', { data: { datasets: [] } }); return; }
  if (!S.session || !list.some(a => a.id === S.session)) S.session = list[0].id;
  sel.innerHTML = list.map(a => `<option value="${a.id}" ${a.id === S.session ? 'selected' : ''}>${fmtD(ts(a.date))} – ${esc(a.name)}</option>`).join('');
  sel.onchange = () => { S.session = Number(sel.value); renderSession(); };
  const a = D.activities.find(x => x.id === S.session), s = a.series;
  $('#ses-title').textContent = a.name;
  $('#ses-sub').textContent = `${fmtFull(ts(a.date))} kl. ${a.start} · ${KIND[a.kind].label}${a.protocol ? ' ' + a.protocol : ''} · ${nf(a.km, 2)} km · ${nf(a.movingMin, 0)} min · snittpuls ${a.avgHr ?? '–'} · maks ${a.maxHr ?? '–'}${a.tempC != null ? ` · ${nf(a.tempC, 0)} °C` : ''}${a.rpe ? ` · RPE ${nf(a.rpe, 0)}/10` : ''}`;
  if (!s) { mk('ses-hr', { data: { datasets: [] } }, 'Ingen FIT-data for denne økta'); mk('ses-pace', { data: { datasets: [] } }); return; }
  const boxes = {}; let start = null;
  s.ph.forEach((p, i) => { const act = p === 'A'; if (act && start == null) start = s.t[i]; if ((!act || i === s.ph.length - 1) && start != null) { boxes['b' + i] = { type: 'box', xMin: start, xMax: s.t[i], backgroundColor: 'rgba(231,102,36,.10)', borderWidth: 0 }; start = null; } });
  const z = D.meta.zones, zoneLines = {};
  z.slice(1).forEach((v, i) => { zoneLines['z' + i] = { type: 'line', yMin: v, yMax: v, borderColor: '#3a3a3a', borderWidth: 1, borderDash: [2, 3] }; });
  const PH = { W: 'Oppvarming', A: 'Aktiv', R: 'Pause', C: 'Nedtrapping' };
  const opts = (y, annotations, label) => ({
    interaction: { mode: 'index', intersect: false },
    scales: { x: { type: 'linear', min: 0, max: s.t[s.t.length - 1], grid: { display: false }, ticks: { callback: v => `${Math.round(v)} min`, maxTicksLimit: 10 } }, y },
    plugins: { crosshair: { enabled: true }, annotation: { annotations: JSON.parse(JSON.stringify(annotations)) },
      tooltip: { filter: i => i.parsed.y != null, callbacks: { title: i => `${nf(i[0].parsed.x, 1)} min · ${PH[s.ph[i[0].dataIndex]] || ''}`, label } } },
  });
  mk('ses-hr', { type: 'line', data: { datasets: [{ label: 'Puls', data: s.t.map((t, i) => ({ x: t, y: s.hr[i] })), borderColor: C.magenta, borderWidth: 1.6, tension: 0.1 }] },
    options: opts(yAx('bpm', { suggestedMin: 90 }), { ...boxes, ...zoneLines }, c => ` Puls ${c.parsed.y} bpm`) });
  mk('ses-pace', { type: 'line', data: { datasets: [{ label: 'Tempo', data: s.t.map((t, i) => ({ x: t, y: s.pace[i] })), borderColor: C.blue, borderWidth: 1.6, tension: 0.1, spanGaps: false }] },
    options: opts(paceAx('min/km', { max: 720 }), boxes, c => ` Tempo ${pace(c.parsed.y)}/km`) });
  $('#lg-ses').innerHTML = `<span><i class="line" style="background:${C.magenta}"></i>Puls</span><span><i class="line" style="background:${C.blue}"></i>Tempo (brudd = gange/stopp)</span><span><i style="background:rgba(231,102,36,.35)"></i>Aktive runder</span><span><i class="dash" style="border-color:#5a5a5a"></i>Grenser for Garmin-pulssone 2–5 (${z.slice(1).join(' / ')} bpm)</span>`;
  const extra = a.kind === 'interval' ? `Drag: snitt ${pace(a.repPace)}/km, beste ${pace(a.repBest)}, CV ${nf(a.repCv, 1)} %, pulsfall i pausene ${nf(a.hrDrop, 0)} bpm.` :
    a.kind === 'easy' ? `Løpedel: ${nf(a.activeKm, 2)} km på ${pace(a.activePace)}/km, ${nf(a.activeHr, 0)} bpm, decoupling ${a.decoupling != null ? sgn(a.decoupling, 1) + ' %' : '–'}${a.pauseMin ? ` (pause ${nf(a.pauseMin, 1)} min i opptaket)` : ''}.` :
    a.kind === 'test' ? `Test: ${nf(a.testDist, 0)} m på ${pace(a.testSec)} (${pace(a.testPace)}/km), snittpuls ${nf(a.testHr, 0)}.` : '';
  $('#f-ses').innerHTML = `${extra} Training Effect aerob ${nf(a.te, 1)} / anaerob ${nf(a.ana, 1)} (Garmin). Belastning ${nf(a.trimp, 0)} TRIMP (beregnet).`;
}

function renderVolume(all) {
  const agg = volAgg(), bk = buckets(agg), kinds = ['easy', 'interval', 'test', 'other'].filter(k => all.some(a => a.kind === k));
  const bOf = a => bucketFn(agg)(ts(a.date));
  const mkStack = (id, val, ylab, dec) => {
    mk(id, { type: 'bar', data: { datasets: kinds.map(k => ({ label: KIND[k].label, data: bk.map(b => ({ x: b, y: sum(all.filter(a => a.kind === k && bOf(a) === b).map(val)) })), backgroundColor: KIND[k].color, borderColor: C.surface, borderWidth: { top: 2 }, borderSkipped: 'start', maxBarThickness: 42 })) },
      options: { interaction: { mode: 'index', intersect: false }, scales: { x: { ...timeX({ bars: true, unit: agg === 'month' ? 'month' : 'week' }), stacked: true, offset: true }, y: yAx(ylab, { stacked: true, beginAtZero: true, ticks: { precision: 0 } }) },
        plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => c.parsed.y ? ` ${c.dataset.label}: ${nf(c.parsed.y, dec)} ${ylab}` : null, footer: i => `Totalt: ${nf(sum(i.map(x => x.parsed.y)), dec)} ${ylab}` } } } } });
    legend(id, kinds.map(k => ({ label: KIND[k].label, color: KIND[k].color })));
  };
  mkStack('run-weekkm', a => a.km, 'km', 1);
  mkStack('run-weekn', () => 1, 'økter', 0);
  const perWeek = all.length / periodDays() * 7;
  foot('run-weekkm', `Snitt ${nf(sum(all.map(a => a.km)) / periodDays() * 7, 1)} km per uke. Første og siste ${agg === 'week' ? 'uke' : 'måned'} kan være delvis.`);
  foot('run-weekn', `Snitt ${nf(perWeek, 1)} økter per uke (planen er 2: én intervall og én rolig).`);

  mk('run-dist', { type: 'bar', data: { labels: all.map(a => fmtD(ts(a.date))), datasets: [{ label: 'km', data: all.map(a => a.km), backgroundColor: all.map(a => KIND[a.kind].color), maxBarThickness: 30, borderSkipped: 'start' }] },
    options: { scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 8 } }, y: yAx('km', { beginAtZero: true }) },
      plugins: { tooltip: { callbacks: { title: i => { const a = all[i[0].dataIndex]; return `${fmtFull(ts(a.date))} · ${KIND[a.kind].label}`; }, label: c => { const a = all[c.dataIndex]; return [` ${nf(a.km, 2)} km · ${nf(a.movingMin, 0)} min`, ` ${esc(a.name)}`]; } } } } } });
  legend('run-dist', ['easy', 'interval', 'test'].filter(k => all.some(a => a.kind === k)).map(k => ({ label: KIND[k].label, color: KIND[k].color })));

  const metrics = [['Økter', a => 1, 0, ''], ['Distanse', a => a.km, 1, ' km'], ['Tid', a => a.movingMin / 60, 1, ' t'], ['Belastning', a => a.trimp || 0, 0, ' TRIMP']];
  $('#run-split').innerHTML = all.length ? metrics.map(([l, f, d, u]) => {
    const tot = sum(all.map(f)); return `<div class="split-row"><span>${l}</span><div class="split-bar">${kinds.map(k => { const v = sum(all.filter(a => a.kind === k).map(f)); const p = v / tot * 100; return p > 0 ? `<div style="width:${p}%;background:${KIND[k].color}" title="${KIND[k].label}: ${nf(v, d)}${u} (${nf(p, 0)} %)">${p > 14 ? `${nf(p, 0)} %` : ''}</div>` : ''; }).join('')}</div></div>`;
  }).join('') + `<div class="legend" style="margin-top:12px">${kinds.map(k => `<span><i style="background:${KIND[k].color}"></i>${KIND[k].label}</span>`).join('')}</div>
    <div class="card-foot">Intervalløktene inkluderer oppvarming og nedjogg, så de står for mer tid enn selve dragene. Selve dragene utgjør ${nf(sum(all.filter(a => a.kind === 'interval').map(a => a.repMin || 0)) / sum(all.map(a => a.movingMin)) * 100, 0)} % av løpetiden.</div>` : '<p class="muted">Ingen økter i perioden.</p>';
}

/* Navnet uten stedsprefiks, og tomt hvis det bare gjentar protokollen («10x1 min»). */
function shortName(a) {
  const n = (a.name || '').replace(/^[^-]+ - /, '');
  const norm = s => (s || '').toLowerCase().replace(/[x×\s]/g, '');
  return norm(n) === norm(a.protocol) ? '' : esc(n.slice(0, 34));
}
function renderRunTable(all) {
  const rows = all.slice().reverse();
  const flag = (cond, title) => cond ? ` <span class="flag" title="${esc(title)}">⚑</span>` : '';
  $('#run-table').innerHTML = rows.length ? `<table><thead><tr><th>Dato</th><th class="l">Økt</th><th>Km</th><th>Tid</th><th>Tempo*</th><th>Puls*</th><th>Maks</th><th>EF / CV</th><th>Drift</th><th>Pulsfall</th><th>TRIMP</th><th>Temp</th><th>RPE</th><th>VO2</th></tr></thead><tbody>
    ${rows.map(a => {
      const p = a.kind === 'interval' ? a.repGapPace || a.repPace : a.kind === 'easy' ? a.activeGapPace || a.activePace : a.kind === 'test' ? a.testPace : a.pace;
      const h = a.kind === 'interval' ? a.workHr : a.kind === 'easy' ? a.activeHr : a.kind === 'test' ? a.testHr : a.avgHr;
      return `<tr><td>${fmtD(ts(a.date))}</td><td class="l"><span class="kind-dot" style="background:${KIND[a.kind].color}"></span>${esc(a.protocol || KIND[a.kind].label)} <span class="muted">${shortName(a)}</span>${flag(!a.hasGap, 'Ikke terrengjustert (mangler GAP)')}${flag(!a.hasWeather, 'Mangler værdata')}${flag(a.pauseMin, 'Pause i opptaket')}</td>
        <td>${nf(a.km, 2)}</td><td>${nf(a.movingMin, 0)}</td><td>${pace(p)}</td><td>${nf(h, 0)}</td><td>${a.maxHr ?? '–'}</td>
        <td>${a.kind === 'easy' ? nf(a.ef, 3) : a.kind === 'interval' ? nf(a.repCv, 1) + ' %' : '–'}</td><td>${a.decoupling != null ? sgn(a.decoupling, 1) + ' %' : '–'}</td><td>${a.hrDrop != null ? nf(a.hrDrop, 0) : '–'}</td>
        <td>${nf(a.trimp, 0)}</td><td>${a.tempC != null ? nf(a.tempC, 0) + '°' : '–'}</td><td>${a.rpe ? nf(a.rpe, 0) : '–'}</td><td>${a.vo2 ? nf(a.vo2, 1) : '–'}</td></tr>`;
    }).join('')}</tbody></table><div class="card-foot">* Tempo og puls er for den delen som sammenlignes: dragene (intervall), løpedelen uten oppvarming/nedtrapping (rolig) eller teststrekningen. Tempo er terrengjustert der Garmin har det. ⚑ = mangler data (hold musa over).</div>` : '<p class="muted">Ingen økter i perioden.</p>';
}

/* ================================================================== C. Hjerte */
function dailyChart(id, key, color, unit, opts = {}) {
  const dd = days(), pts = dd.filter(r => r[key] != null);
  const ds = [];
  let tr = { lr: null };
  if (S.agg === 'day') {
    ds.push({ label: 'Dag', data: dd.map(r => ({ x: ts(r.d), y: r[key] })), showLine: false, pointRadius: 2.5, backgroundColor: alpha(color, 0.5), borderColor: alpha(color, 0.5), order: 3 });
    ds.push({ label: '7-dagers snitt', data: rolling(key, 7, 4), borderColor: color, backgroundColor: color, order: 2, spanGaps: true });
    if (periodDays() >= 42) ds.push({ label: '28-dagers snitt', data: rolling(key, 28, 14), borderColor: alpha(color, 0.55), borderDash: [6, 4], borderWidth: 1.5, order: 2, spanGaps: true });
  } else {
    ds.push({ label: S.agg === 'week' ? 'Ukesnitt' : 'Månedssnitt', data: aggregate(dd, r => r[key]), borderColor: color, backgroundColor: color, pointRadius: 4, order: 2 });
  }
  if (opts.extra) ds.push(...opts.extra);
  tr = trendDataset(pts, r => ts(r.d), r => r[key]);
  if (tr.ds && opts.trend !== false) ds.push(tr.ds);
  const leg = S.agg === 'day' ? [{ label: 'Enkeltdag', color: alpha(color, 0.6) }, { label: '7-dagers snitt (kortsiktig)', color, type: 'line' }] : [{ label: S.agg === 'week' ? 'Ukesnitt' : 'Månedssnitt', color, type: 'line' }];
  if (S.agg === 'day' && periodDays() >= 42) leg.push({ label: '28-dagers snitt (langsiktig)', color: alpha(color, 0.6), type: 'dash' });
  if (opts.legendExtra) leg.push(...opts.legendExtra);
  if (tr.ds && opts.trend !== false) leg.push({ label: 'Lineær trend', color: '#8a8a8a', type: 'dash' });
  legend(id, leg);
  mk(id, { type: 'line', data: { datasets: ds }, options: lineOpts(id, yAx(unit, { grace: '6%', ...(opts.y || {}) }), { mode: S.agg === 'day' ? 'index' : 'nearest', annotations: opts.annotations, tooltip: { callbacks: { ...tooltipTime(), label: c => ` ${c.dataset.label}: ${nf(c.parsed.y, opts.dec ?? 0)} ${unit}` } } }) });
  return tr.lr;
}

function renderCardio() {
  const lrR = dailyChart('rhr', 'rhr', C.magenta, 'bpm');
  foot('rhr', `${trendText(lrR, 'bpm')} Garmins hvilepuls er laveste 30-minutters snitt i løpet av døgnet. Første dag (registrering) er utelatt.`);
  const dd = days();
  const band = S.agg === 'day' ? [
    { label: 'Baseline lav', data: dd.map(r => ({ x: ts(r.d), y: r.hrvLow })), borderColor: 'transparent', pointRadius: 0, _decor: true, fill: false, spanGaps: true, order: 5 },
    { label: 'Baseline høy', data: dd.map(r => ({ x: ts(r.d), y: r.hrvHigh })), borderColor: 'transparent', backgroundColor: 'rgba(156,156,156,.12)', pointRadius: 0, _decor: true, fill: '-1', spanGaps: true, order: 5 },
  ] : [];
  const lrH = dailyChart('hrv', 'hrv', C.aqua, 'ms', { extra: band, legendExtra: band.length ? [{ label: 'Garmin normalområde', color: 'rgba(156,156,156,.35)' }] : [] });
  const firstBase = dd.find(r => r.hrvLow);
  foot('hrv', `${trendText(lrH, 'ms', 1)} Garmin trenger ca. 3 uker for å etablere baseline${firstBase ? ` (første baseline ${fmtD(ts(firstBase.d))})` : ''}. HRV varierer mye fra natt til natt – se på 7-dagers snittet.`);

  // VO2 max
  const vo = dd.filter(r => r.vo2 != null);
  const vt = trendDataset(vo, r => ts(r.d), r => r.vo2);
  mk('vo2', { type: 'line', data: { datasets: [{ label: 'VO2 max', data: vo.map(r => ({ x: ts(r.d), y: r.vo2 })), borderColor: C.yellow, backgroundColor: C.yellow, stepped: 'after', pointRadius: 4 }, ...(vt.ds ? [vt.ds] : [])] },
    options: lineOpts('vo2', yAx('ml/kg/min', { grace: '15%' }), { tooltip: { callbacks: { ...tooltipTime('day'), label: c => ` ${c.dataset.label}: ${nf(c.parsed.y, 1)}` } } }) });
  legend('vo2', [{ label: 'Garmin VO2 max', color: C.yellow, type: 'line' }, ...(vt.ds ? [{ label: 'Lineær trend', color: '#8a8a8a', type: 'dash' }] : [])]);
  foot('vo2', vo.length ? `${nf(vo[0].vo2, 1)} → ${nf(vo[vo.length - 1].vo2, 1)} (${sgn(vo[vo.length - 1].vo2 - vo[0].vo2, 1)}) over ${vo.length} målinger. ${trendText(vt.lr, '', 2)} De første 2–4 ukene med ny klokke er Garmins estimat under kalibrering.` : '');

  // Puls under trening
  const all = acts();
  const kinds = ['easy', 'interval', 'test'].filter(k => all.some(a => a.kind === k));
  mk('trhr', { type: 'scatter', data: { datasets: [
    ...kinds.map(k => ({ label: `${KIND[k].label} – snitt`, data: all.filter(a => a.kind === k).map(a => ({ x: ts(a.date), y: a.avgHr, a })), backgroundColor: KIND[k].color, pointRadius: 5 })),
    { label: 'Makspuls', data: all.map(a => ({ x: ts(a.date), y: a.maxHr, a })), backgroundColor: 'transparent', borderColor: all.map(a => KIND[a.kind].color), borderWidth: 2, pointRadius: 5 },
  ] }, options: { scales: { x: timeX(), y: yAx('bpm', { grace: '5%' }) }, plugins: { zoom: zoomOpts('trhr'), tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => ` ${c.dataset.label}: ${c.parsed.y} bpm · ${esc(c.raw.a.name)}` } } } } });
  legend('trhr', [...kinds.map(k => ({ label: KIND[k].label, color: KIND[k].color })), { label: '○ = makspuls', color: 'transparent' }]);
  foot('trhr', 'Snitt for hele økta inkl. oppvarming og nedtrapping (Garmin). Høyeste registrerte makspuls brukes i belastningsberegningen.');

  // Pulsfall i pausene
  const ints = acts('interval'), protos = protocols(D.activities.filter(a => a.kind === 'interval'));
  mk('hrdrop', { type: 'line', data: { datasets: protos.map((p, i) => ({ label: p, data: ints.filter(a => a.protocol === p && a.hrDrop != null).map(a => ({ x: ts(a.date), y: a.hrDrop, a })), borderColor: C.orange, backgroundColor: C.orange, pointStyle: PROTO_STYLE[i % 5], pointRadius: 6, borderWidth: 1.5 })) },
    options: lineOpts('hrdrop', yAx('bpm', { beginAtZero: true }), { crosshair: false, tooltip: { callbacks: { title: i => fmtFull(i[0].parsed.x), label: c => ` ${c.dataset.label}: −${nf(c.parsed.y, 0)} bpm på ${c.raw.a.reps[0].restSec ?? '–'} s pause` } } }) }, 'Ingen intervalløkter i perioden');
  $('#lg-hrdrop').innerHTML = protos.map((p, i) => `<span>${['●', '◆', '▲', '■', '★'][i % 5]} ${esc(p)}</span>`).join('');
  foot('hrdrop', 'Større fall = raskere pulsrestitusjon. Pausene er aktive (gange/jogg) og har ulik lengde per protokoll, så bare samme protokoll kan sammenlignes. Garmin måler ikke egen «heart rate recovery» på Forerunner 165; dette er beregnet fra pulsserien.');

  const lrS = dailyChart('sleephr', 'sleepHr', C.magenta, 'bpm');
  foot('sleephr', trendText(lrS, 'bpm'));

  // Små multipler: belastning, hvilepuls, HRV
  const agg = volAgg(), x = { ...timeX({ bars: true, unit: agg }), offset: true };
  const wl = aggregate(dd, r => r.load, agg, 'sum'), wr = aggregate(dd, r => r.rhr, agg), wh = aggregate(dd, r => r.hrv, agg);
  const small = (id, type, data, color, unit, dec) => mk(id, { type, data: { datasets: [{ data, borderColor: color, backgroundColor: type === 'bar' ? alpha(color, 0.75) : color, pointRadius: 3.5, maxBarThickness: 30 }] },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x, y: yAx('', type === 'bar' ? { beginAtZero: true } : { grace: '10%' }) }, plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => ` ${nf(c.parsed.y, dec)} ${unit} (${c.raw.n} dager)` } } } } });
  small('cm-load', 'bar', wl, C.orange, 'TRIMP', 0); small('cm-rhr', 'line', wr, C.magenta, 'bpm', 1); small('cm-hrv', 'line', wh, C.aqua, 'ms', 1);
  const pick = ids => D.correlations.filter(c => ids.includes(c.id));
  $('#cardio-corr').innerHTML = `<div class="card-head"><div><h3>Henger treningsmengden sammen med hvilepuls og HRV?</h3><div class="sub">Fra korrelasjonsanalysen (hele perioden)</div></div><div class="right"><span class="badge calc">Beregnet</span></div></div>
    ${pick(['load7Prev-rhr', 'loadPrev-rhr', 'loadPrev-hrv']).map(c => `<div style="margin:10px 0"><b>${esc(c.x)} → ${esc(c.y)}</b> <span class="muted">(${esc(c.note)})</span><div class="corr-stats"><span class="pill">r = ${nf(c.r, 2)}</span><span class="pill">95 % KI ${c.ci ? nf(c.ci[0], 2) + ' til ' + nf(c.ci[1], 2) : '–'}</span><span class="pill">n = ${c.n}</span><span class="pill">p = ${nf(c.p, 3)}</span><span class="pill ${evClass(c.evidence)}">${esc(c.evidence)}</span></div></div>`).join('')}
    <div class="card-foot">En positiv sammenheng mellom belastning siste 7 dager og hvilepuls er forventet på kort sikt (kroppen jobber med restitusjon). Langsiktig aerob forbedring vises heller som en fallende trend i hvilepulsen over mange uker.</div>`;
}

/* ================================================================== D. Søvn */
function renderSleep() {
  const dd = days(), sl = dd.filter(r => r.sleep != null);
  const need = mean(sl.map(r => r.sleepNeed)) || 9;
  const bedSd = sd(sl.map(r => r.bed));
  $('#sleep-stats').innerHTML = [
    ['Snitt søvn', nf(mean(sl.map(r => r.sleep)), 1), 't'], ['Søvnscore', nf(mean(sl.map(r => r.sleepScore)), 0), ''],
    ['Dyp søvn', nf(mean(sl.map(r => r.deepPct)), 0), '%'], ['REM', nf(mean(sl.map(r => r.remPct)), 0), '%'],
    ['Snitt leggetid', fmtClock(mean(sl.map(r => r.bed))), ''], ['Variasjon leggetid', bedSd != null ? nf(bedSd * 60, 0) : '–', 'min SD'],
    ['Netter under 8 t', `${sl.filter(r => r.sleep < 8).length}/${sl.length}`, ''],
  ].map(([l, v, u]) => `<div class="stat"><div class="v">${v}<small>${u}</small></div><div class="l">${l}</div></div>`).join('');

  const st = [['deep', 'Dyp', '#1b64be'], ['light', 'Lett', '#84b9f3'], ['rem', 'REM', C.violet], ['awake', 'Våken', '#5c5c5c']];
  const agg = S.agg;
  mk('sleep-stages', { type: 'bar', data: { datasets: st.map(([k, l, c]) => ({ label: l, data: aggregate(dd, r => r.sleep != null ? r[k] : null, agg), backgroundColor: c, borderColor: C.surface, borderWidth: { top: 1.5 }, borderSkipped: 'start', maxBarThickness: 26, borderRadius: 2 })) },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x: { ...timeX({ bars: true, unit: agg === 'day' ? undefined : agg }), stacked: true, offset: true }, y: yAx('timer', { stacked: true, beginAtZero: true, suggestedMax: 10 }) },
      plugins: { zoom: zoomOpts('sleep-stages'), tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => c.parsed.y == null ? null : ` ${c.dataset.label}: ${fmtDur(c.parsed.y)}`, footer: i => `Søvn: ${fmtDur(sum(i.filter(x => x.dataset.label !== 'Våken').map(x => x.parsed.y)))}` } },
        annotation: { annotations: { need: { type: 'line', yMin: need, yMax: need, borderColor: '#bdbdbd', borderDash: [5, 4], borderWidth: 1, label: { display: true, content: `Garmins anbefaling ${nf(need, 1)} t`, position: 'end', backgroundColor: 'rgba(25,25,25,.85)', color: C.text, font: { size: 10.5 } } } } } } } });
  legend('sleep-stages', st.map(([, l, c]) => ({ label: l, color: c })));
  const lrSl = linreg(sl.map(r => (ts(r.d) - START) / DAY / 7), sl.map(r => r.sleep));
  foot('sleep-stages', `${trendText(lrSl, 't')} Søvnfasene er Garmins estimater fra puls og bevegelse – de er mindre presise enn total søvnlengde.`);

  const lrSc = dailyChart('sleep-score', 'sleepScore', C.blue, 'poeng');
  foot('sleep-score', trendText(lrSc, 'poeng', 1));

  // Leggetid og oppvåkning
  const tdata = S.agg === 'day' ? sl.map(r => ({ x: ts(r.d), y: [r.bed, r.wake] })) :
    aggregate(sl, r => r.bed, S.agg).map((b, i) => ({ x: b.x, y: [b.y, aggregate(sl, r => r.wake, S.agg)[i].y] }));
  mk('sleep-times', { type: 'bar', data: { datasets: [{ label: 'Søvn', data: tdata, backgroundColor: alpha(C.blue, 0.7), maxBarThickness: 18, borderRadius: 4, borderSkipped: false }] },
    options: { scales: { x: { ...timeX({ bars: true, unit: S.agg === 'day' ? undefined : S.agg }), offset: true }, y: yAx('', { reverse: true, beginAtZero: false, ticks: { callback: v => fmtClock(v), stepSize: 2 },
      min: Math.floor(Math.min(22, ...clean(sl.map(r => r.bed)))), max: Math.ceil(Math.max(32, ...clean(sl.map(r => r.wake)))) }) },
      plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x), label: c => ` ${fmtClock(c.raw.y[0])} – ${fmtClock(c.raw.y[1])}` } } } } });
  foot('sleep-times', `Snitt innsovning ${fmtClock(mean(sl.map(r => r.bed)))}, oppvåkning ${fmtClock(mean(sl.map(r => r.wake)))}. Standardavvik for leggetid: ${bedSd != null ? nf(bedSd * 60, 0) : '–'} min – jevn døgnrytme gir ofte bedre søvnkvalitet.`);

  // Body Battery
  const bbs = [['bbWake', 'Ved oppvåkning', C.yellow], ['bbCharged', 'Ladet om natten', C.aqua], ['bbLow', 'Dagens laveste', '#8a8a8a']];
  mk('bb', { type: 'line', data: { datasets: bbs.map(([k, l, c]) => ({ label: l, data: S.agg === 'day' ? dd.map(r => ({ x: ts(r.d), y: r[k] })) : aggregate(dd, r => r[k]), borderColor: c, backgroundColor: c, pointRadius: S.agg === 'day' ? 0 : 3, spanGaps: true })) },
    options: lineOpts('bb', yAx('', { min: 0, max: 100 }), { mode: 'index', tooltip: { callbacks: { ...tooltipTime(), label: c => ` ${c.dataset.label}: ${nf(c.parsed.y, 0)}` } } }) });
  legend('bb', bbs.map(([, l, c]) => ({ label: l, color: c, type: 'line' })));
  const lrBB = linreg(dd.filter(r => r.bbWake != null).map(r => (ts(r.d) - START) / DAY / 7), dd.filter(r => r.bbWake != null).map(r => r.bbWake));
  foot('bb', `Ved oppvåkning: ${trendText(lrBB, '', 1)} Body Battery er Garmins estimat basert på HRV, stress og søvn.`);

  const lrSt = dailyChart('stress', 'stress', C.red, '');
  foot('stress', `${trendText(lrSt, '', 1)} Garmins stress bygger på HRV i hvile; perioder med aktivitet er holdt utenfor.`);

  // Ukedager
  const names = ['Man', 'Tir', 'Ons', 'Tor', 'Fre', 'Lør', 'Søn'];
  const dow = names.map((_, i) => sl.filter(r => (new Date(ts(r.d)).getDay() + 6) % 7 === i).map(r => r.sleepScore).filter(v => v != null));
  mk('sleep-dow', { type: 'bar', data: { labels: names.map((n, i) => `${n} (${dow[i].length})`), datasets: [{ label: 'Søvnscore', data: dow.map(v => v.length ? mean(v) : null), backgroundColor: alpha(C.blue, 0.8), maxBarThickness: 40, borderSkipped: 'start' }] },
    options: { scales: { x: { grid: { display: false } }, y: yAx('poeng', { beginAtZero: true, max: 100 }) }, plugins: { tooltip: { callbacks: { label: c => ` Snitt ${nf(c.parsed.y, 1)} (${dow[c.dataIndex].length} netter, SD ${nf(sd(dow[c.dataIndex]), 1)})` } } } } });
  foot('sleep-dow', `Datoen er dagen du våknet (f.eks. «Man» = natt til mandag). Med ${nf(sl.length / 7, 0)} netter per ukedag er forskjeller på noen få poeng innenfor naturlig variasjon.`);

  $('#sleep-groups').innerHTML = groupTable(D.groups.filter(g => g.a === 'Etter treningsdag')) + `<div class="card-foot">«Etter treningsdag» = natten/morgenen etter en dag med løpeøkt. Beregnet på hele perioden.</div>`;
}
const fmtDur = h => h == null ? '–' : `${Math.floor(h)} t ${String(Math.round((h % 1) * 60)).padStart(2, '0')} min`;
function groupTable(gs) {
  if (!gs.length) return '<p class="muted">For få data.</p>';
  return `<div class="table-wrap"><table class="wrap"><thead><tr><th>Måling</th><th>${esc(gs[0].a)}</th><th>${esc(gs[0].b)}</th><th>Forskjell</th></tr></thead><tbody>
    ${gs.map(g => `<tr><td>${esc(g.metric)}${g.a !== gs[0].a ? `<br><span class="muted">${esc(g.a)} vs. ${esc(g.b)}</span>` : ''}</td><td>${nf(g.ma, 1)}${esc(g.unit)}<br><span class="muted">n = ${g.na}</span></td><td>${nf(g.mb, 1)}${esc(g.unit)}<br><span class="muted">n = ${g.nb}</span></td>
      <td><b>${sgn(g.diff, 1)}</b> ${g.p < 0.05 ? `<span class="pill ev-mulig">påvist</span>` : ''}<br><span class="muted">KI ${nf(g.ci[0], 1)} til ${nf(g.ci[1], 1)} · p ${nf(g.p, 2)}</span></td></tr>`).join('')}</tbody></table></div>
    <div class="card-foot">${gs.some(g => g.p < 0.05) ? '' : 'Ingen av forskjellene er statistisk påvist – konfidensintervallene inneholder null. '}KI = 95 % konfidensintervall for forskjellen.</div>`;
}

/* ================================================================== E. Belastning */
function renderLoad() {
  const dd = days(), all = acts(), last = dd[dd.length - 1] || {};
  const wl = aggregate(dd, r => r.load, 'week', 'sum');
  const best = wl.reduce((m, w) => (w.y > (m ? m.y : -1) ? w : m), null);
  $('#load-stats').innerHTML = [
    ['TRIMP i perioden', nf(sum(dd.map(r => r.load)), 0), ''], ['Snitt per uke', nf(sum(dd.map(r => r.load)) / dd.length * 7, 0), 'TRIMP'],
    ['Akutt (7 d)', nf(last.atl, 0), '/dag'], ['Kronisk (42 d)', nf(last.ctl, 0), '/dag'], ['Form (kronisk − akutt)', sgn(last.tsb, 0), ''],
    ['Tyngste uke', best ? nf(best.y, 0) : '–', best ? `uke ${isoWeek(best.x)}` : ''],
  ].map(([l, v, u]) => `<div class="stat"><div class="v">${v}<small>${u}</small></div><div class="l">${l}</div></div>`).join('');

  const calib = D.daily.filter(r => r.ctlCalibrating);
  const ann = calib.length ? { cal: { type: 'box', xMin: ts(calib[0].d), xMax: ts(calib[calib.length - 1].d), backgroundColor: 'rgba(255,255,255,.03)', borderWidth: 0, label: { display: true, content: 'Kronisk belastning under oppbygging', position: { x: 'center', y: 'start' }, color: C.text3, font: { size: 10.5 } } } } : {};
  const ds = S.agg === 'day' ? [
    { type: 'bar', label: 'TRIMP', data: dd.map(r => ({ x: ts(r.d), y: r.load || null })), backgroundColor: alpha(C.blue, 0.7), maxBarThickness: 16, order: 3, borderSkipped: 'start' },
    { type: 'line', label: 'Akutt (7 d)', data: dd.map(r => ({ x: ts(r.d), y: r.atl })), borderColor: C.orange, backgroundColor: C.orange, order: 1 },
    { type: 'line', label: 'Kronisk (42 d)', data: dd.map(r => ({ x: ts(r.d), y: r.ctl })), borderColor: C.aqua, backgroundColor: C.aqua, order: 2 },
  ] : [{ type: 'bar', label: 'TRIMP', data: aggregate(dd, r => r.load, S.agg, 'sum'), backgroundColor: alpha(C.blue, 0.75), maxBarThickness: 40, borderSkipped: 'start' }];
  mk('load-daily', { type: 'bar', data: { datasets: ds }, options: { interaction: { mode: 'index', intersect: false }, scales: { x: { ...timeX({ bars: true, unit: S.agg === 'day' ? undefined : S.agg }), offset: true }, y: yAx('TRIMP', { beginAtZero: true }) },
    plugins: { crosshair: { enabled: true }, zoom: zoomOpts('load-daily'), annotation: { annotations: S.agg === 'day' ? ann : {} }, tooltip: { callbacks: { ...tooltipTime(), label: c => c.parsed.y == null ? null : ` ${c.dataset.label}: ${nf(c.parsed.y, 0)}` } } } } });
  legend('load-daily', S.agg === 'day' ? [{ label: 'TRIMP per dag', color: alpha(C.blue, 0.8) }, { label: 'Akutt (7 d)', color: C.orange, type: 'line' }, { label: 'Kronisk (42 d)', color: C.aqua, type: 'line' }] : [{ label: `TRIMP per ${S.agg === 'week' ? 'uke' : 'måned'}`, color: C.blue }]);
  foot('load-daily', `TRIMP (Banister) = minutter × relativ pulsreserve × 0,64·e<sup>1,92·x</sup>, med makspuls ${D.meta.hrMax} og hvilepuls fra Garmin samme uke. Akutt > kronisk (negativ «form») betyr at du trener mer enn du er vant til. De første 42 dagene er den kroniske verdien kunstig lav fordi den bygges opp fra null.`);

  const agg = volAgg(), bk = buckets(agg);
  const wsum = aggregate(dd, r => r.load, agg, 'sum');
  mk('load-week', { type: 'bar', data: { datasets: [{ label: 'TRIMP', data: wsum, backgroundColor: alpha(C.blue, 0.8), maxBarThickness: 42, borderSkipped: 'start' }] },
    options: { scales: { x: { ...timeX({ bars: true, unit: agg }), offset: true }, y: yAx('TRIMP', { beginAtZero: true }) }, plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => ` ${nf(c.parsed.y, 0)} TRIMP (${c.raw.n} dager med data)` } } } } });
  const wv = wsum.map(w => w.y).filter(v => v != null);
  foot('load-week', wv.length ? `Snitt ${nf(mean(wv), 0)}, spredning ${nf(Math.min(...wv), 0)}–${nf(Math.max(...wv), 0)} TRIMP per ${agg === 'week' ? 'uke' : 'måned'}. Ukeendringer på over ca. 30 % er verdt å merke seg.` : '');

  const kinds = ['easy', 'interval', 'test'].filter(k => all.some(a => a.kind === k));
  mk('load-time', { type: 'bar', data: { datasets: kinds.map(k => ({ label: KIND[k].label, data: bk.map(b => ({ x: b, y: sum(all.filter(a => a.kind === k && bucketFn(agg)(ts(a.date)) === b).map(a => a.movingMin)) })), backgroundColor: KIND[k].color, borderColor: C.surface, borderWidth: { top: 2 }, maxBarThickness: 42, borderSkipped: 'start' })) },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x: { ...timeX({ bars: true, unit: agg }), stacked: true, offset: true }, y: yAx('min', { stacked: true, beginAtZero: true }) },
      plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => c.parsed.y ? ` ${c.dataset.label}: ${nf(c.parsed.y, 0)} min` : null, footer: i => `Totalt ${nf(sum(i.map(x => x.parsed.y)), 0)} min` } } } } });
  legend('load-time', kinds.map(k => ({ label: KIND[k].label, color: KIND[k].color })));

  // Sonefordeling
  const z = D.meta.zones, zl = z.map((v, i) => `Z${i + 1} ${v}${i < 4 ? '–' + (z[i + 1] - 1) : '+'}`);
  const zb = bk.map(b => { const xs = all.filter(a => bucketFn(agg)(ts(a.date)) === b); const t = [0, 1, 2, 3, 4].map(i => sum(xs.map(a => a.zones[i] || 0))); const tot = sum(t); return { b, t, tot }; });
  mk('load-zones', { type: 'bar', data: { datasets: [0, 1, 2, 3, 4].map(i => ({ label: zl[i], data: zb.map(w => ({ x: w.b, y: w.tot ? w.t[i] / w.tot * 100 : null, m: w.t[i] / 60 })), backgroundColor: ZONE_COL[i], borderColor: C.surface, borderWidth: { top: 1.5 }, maxBarThickness: 42, borderRadius: 0 })) },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x: { ...timeX({ bars: true, unit: agg }), stacked: true, offset: true }, y: yAx('% av løpetid', { stacked: true, min: 0, max: 100 }) },
      plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, agg), label: c => c.parsed.y == null ? null : ` ${c.dataset.label}: ${nf(c.parsed.y, 0)} % (${nf(c.raw.m, 0)} min)` } } } } });
  legend('load-zones', zl.map((l, i) => ({ label: l, color: ZONE_COL[i] })));
  const tz = [0, 1, 2, 3, 4].map(i => sum(all.map(a => a.zones[i] || 0))), tt = sum(tz);
  foot('load-zones', tt ? `Hele perioden: <b>${nf((tz[0] + tz[1]) / tt * 100, 0)} %</b> lav (Z1–2), <b>${nf(tz[2] / tt * 100, 0)} %</b> moderat (Z3), <b>${nf((tz[3] + tz[4]) / tt * 100, 0)} %</b> høy (Z4–5). Inkluderer oppvarming og nedtrapping. Garmins soner er prosent av makspuls ${D.meta.hrMax}.` : '');

  const im = aggregate(dd, r => r.imMod != null ? r.imMod + 2 * (r.imVig || 0) : null, 'week', 'sum');
  mk('load-im', { type: 'bar', data: { datasets: [{ label: 'Intensitetsminutter', data: im, backgroundColor: alpha(C.aqua, 0.8), maxBarThickness: 42, borderSkipped: 'start' }] },
    options: { scales: { x: { ...timeX({ bars: true, unit: 'week' }), offset: true }, y: yAx('min', { beginAtZero: true }) }, plugins: { tooltip: { callbacks: { title: i => titleFor(i[0].parsed.x, 'week'), label: c => ` ${nf(c.parsed.y, 0)} min (${c.raw.n} dager med data)` } },
      annotation: { annotations: { who: { type: 'line', yMin: 150, yMax: 150, borderColor: '#bdbdbd', borderDash: [5, 4], borderWidth: 1, label: { display: true, content: '150 min', position: 'end', backgroundColor: 'rgba(25,25,25,.85)', color: C.text, font: { size: 10.5 } } } } } } } });
  foot('load-im', 'Garmin teller all aktivitet over en viss intensitet, også sykling og raske gåturer, ikke bare registrerte økter. Første og siste uke kan være delvise.');

  mk('load-rest', { type: 'bar', data: { labels: all.map(a => fmtD(ts(a.date))), datasets: [{ label: 'Hviledager', data: all.map(a => a.restDays), backgroundColor: all.map(a => KIND[a.kind].color), maxBarThickness: 30, borderSkipped: 'start' }] },
    options: { scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 8 } }, y: yAx('dager', { beginAtZero: true, ticks: { stepSize: 1 } }) },
      plugins: { tooltip: { callbacks: { title: i => { const a = all[i[0].dataIndex]; return `${fmtFull(ts(a.date))} · ${KIND[a.kind].label}`; }, label: c => { const a = all[c.dataIndex]; return [` ${a.restDays ?? '–'} hviledager før`, ` ${a.daysSinceHard != null ? a.daysSinceHard + ' dager siden forrige harde økt' : ''}`]; } } } } } });
  legend('load-rest', kinds.map(k => ({ label: KIND[k].label, color: KIND[k].color })));
  const rd = all.map(a => a.restDays).filter(v => v != null);
  foot('load-rest', rd.length ? `Snitt ${nf(mean(rd), 1)} hviledager mellom øktene (min ${Math.min(...rd)}, maks ${Math.max(...rd)}). Styrketrening og annen aktivitet uten klokke er ikke med.` : '');

  // Belastning før økta vs prestasjon
  const pts = all.filter(a => a.perf != null).map(a => {
    const t = ts(a.date), l7 = sum(D.daily.filter(r => ts(r.d) < t && ts(r.d) >= addDays(t, -7)).map(r => r.load));
    return { x: l7, y: a.perf, a };
  });
  const pr = pearson(pts.map(p => p.x), pts.map(p => p.y));
  mk('load-perf', { type: 'scatter', data: { datasets: ['easy', 'interval'].map(k => ({ label: KIND[k].label, data: pts.filter(p => p.a.kind === k), backgroundColor: KIND[k].color, pointRadius: 6, borderColor: C.surface, borderWidth: 2 })) },
    options: { scales: { x: yAx('TRIMP siste 7 dager før økta', { grid: { color: C.grid } }), y: yAx('Prestasjonsindeks (z)') },
      plugins: { tooltip: { callbacks: { title: () => '', label: c => [` ${fmtD(ts(c.raw.a.date))} – ${KIND[c.raw.a.kind].label}${c.raw.a.protocol ? ' ' + c.raw.a.protocol : ''}`, ` Belastning før: ${nf(c.parsed.x, 0)} · indeks ${sgn(c.parsed.y, 2)}`] } } } } }, 'For få økter med prestasjonsindeks');
  legend('load-perf', ['easy', 'interval'].map(k => ({ label: KIND[k].label, color: KIND[k].color })));
  foot('load-perf', `r = ${nf(pr.r, 2)}, n = ${pr.n}. ${pr.n < 15 ? '<b>For få økter til å si noe om sammenhengen</b> – grafen blir mer nyttig etter hvert som flere økter kommer til.' : ''} Prestasjonsindeks: rolige turer = EF, intervaller = dragfart, begge som avvik fra snittet for samme økttype.`);

  // Perioder med redusert aktivitet
  const allRuns = D.activities, out = [];
  for (let i = 1; i < allRuns.length; i++) {
    const g = Math.round((ts(allRuns[i].date) - ts(allRuns[i - 1].date)) / DAY) - 1;
    if (g >= 6) out.push(`<li><b>${g} dager uten løping</b>: ${fmtD(addDays(ts(allRuns[i - 1].date), 1))} – ${fmtD(addDays(ts(allRuns[i].date), -1))}</li>`);
  }
  const sinceLast = allRuns.length ? Math.round((END - ts(allRuns[allRuns.length - 1].date)) / DAY) : null;
  if (sinceLast >= 6) out.push(`<li><b>${sinceLast} dager siden siste løpeøkt</b> (${fmtD(ts(allRuns[allRuns.length - 1].date))})</li>`);
  const wk = buckets('week').filter(w => w >= START && addDays(w, 6) <= END).map(w => ({ w, km: sum(allRuns.filter(a => weekStart(ts(a.date)) === w).map(a => a.km)) }));
  const avgKm = mean(wk.map(x => x.km));
  wk.filter(x => avgKm && x.km < avgKm * 0.5).forEach(x => out.push(`<li><b>Uke ${isoWeek(x.w)}</b>: ${nf(x.km, 1)} km mot snitt ${nf(avgKm, 1)} km</li>`));
  $('#load-gaps').innerHTML = out.length ? `<ul class="method" style="margin:0;padding-left:18px">${out.join('')}</ul>` : `<p class="muted" style="margin:0">Ingen perioder med redusert aktivitet funnet. Lengste opphold mellom løpeøkter: ${allRuns.length > 1 ? Math.max(...allRuns.slice(1).map((a, i) => Math.round((ts(a.date) - ts(allRuns[i].date)) / DAY) - 1)) : '–'} dager. Snitt ${nf(avgKm, 1)} km per hele uke.</p>`;
}

/* ================================================================== F. Sammenhenger */
function divColor(r) {
  if (r == null) return '#232323';
  const t = Math.min(1, Math.abs(r)), to = r >= 0 ? [0x33, 0x8c, 0xed] : [0xe7, 0x66, 0x24], from = [0x38, 0x38, 0x38];
  return `rgb(${from.map((f, i) => Math.round(f + (to[i] - f) * t)).join(',')})`;
}
function renderCorr() {
  const M = D.matrix, n = M.vars.length;
  let html = `<div class="matrix" style="grid-template-columns:92px repeat(${n}, minmax(0,1fr))"><div></div>${M.vars.map(v => `<div class="col-lab">${esc(v)}</div>`).join('')}`;
  M.vars.forEach((v, i) => {
    html += `<div class="lab">${esc(v)}</div>`;
    M.rho[i].forEach((r, j) => {
      const nn = M.n[i][j];
      html += i === j ? `<div class="cell" style="background:#1e1e1e"></div>` : `<div class="cell ${r != null && Math.abs(r) < 0.3 ? 'weak' : ''} ${nn < 8 ? 'few' : ''}" style="background:${divColor(r)}" title="${esc(v)} × ${esc(M.vars[j])}: ρ = ${nf(r, 2)}, n = ${nn}">${r == null ? '' : nf(r, 1)}</div>`;
    });
  });
  $('#corr-matrix').innerHTML = html + `</div><div class="mat-legend"><span>−1</span><span class="bar"></span><span>+1</span><span style="margin-left:8px">Blå = følger hverandre, oransje = motsatt. |ρ| &lt; 0,3 regnes som svak.</span></div>`;
  $('#corr-groups').innerHTML = groupTable(D.groups) + '<div class="card-foot">Netter med ≥ 8 t søvn er få, så den sammenligningen er særlig usikker.</div>';

  const card = (c, i) => `<div class="card"><div class="card-head"><div><h3>${esc(c.x)} → ${esc(c.y)}</h3><div class="sub">${esc(c.note)}</div></div></div>
    <div class="chart short"><canvas id="c-corr${i}"></canvas><div class="empty" hidden></div></div>
    <div class="corr-stats"><span class="pill">r = ${nf(c.r, 2)}</span><span class="pill">95 % KI ${c.ci ? nf(c.ci[0], 2) + ' til ' + nf(c.ci[1], 2) : '–'}</span><span class="pill">n = ${c.n}</span><span class="pill">p = ${c.p != null ? nf(c.p, 3) : '–'}</span><span class="pill">ρ = ${nf(c.rho, 2)}</span><span class="pill ${evClass(c.evidence)}">${esc(c.evidence)}${c.r != null && c.evidence !== 'for få data' ? ' · ' + esc(c.strength) : ''}</span></div></div>`;
  const daily = D.correlations.map((c, i) => ({ c, i })).filter(o => o.c.group === 'daglig');
  const runs = D.correlations.map((c, i) => ({ c, i })).filter(o => o.c.group === 'økt');
  $('#corr-daily').innerHTML = daily.map(o => card(o.c, o.i)).join('');
  $('#corr-runs').innerHTML = runs.map(o => card(o.c, o.i)).join('');
  D.correlations.forEach((c, i) => {
    const runsKind = c.group === 'økt';
    const pts = c.points.map(([x, y, d]) => ({ x, y, d, a: runsKind ? D.activities.find(a => a.date === d) : null }));
    const xs = pts.map(p => p.x), lo = Math.min(...xs), hi = Math.max(...xs);
    const line = c.slope != null && c.n >= 8 ? [{ label: 'Trend', data: [{ x: lo, y: c.intercept + c.slope * lo }, { x: hi, y: c.intercept + c.slope * hi }], type: 'line', borderColor: '#8a8a8a', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, _decor: true }] : [];
    mk('corr' + i, { type: 'scatter', data: { datasets: [{ label: c.y, data: pts, backgroundColor: pts.map(p => p.a ? KIND[p.a.kind].color : alpha(C.blue, 0.7)), pointRadius: runsKind ? 6 : 4, borderColor: C.surface, borderWidth: 1.5 }, ...line] },
      options: { scales: { x: yAx(c.x, { grid: { color: C.grid } }), y: yAx(c.y) }, plugins: { tooltip: { filter: t => !t.dataset._decor, callbacks: { title: () => '', label: t => ` ${fmtD(ts(t.raw.d))}: ${nf(t.parsed.x, 1)} → ${nf(t.parsed.y, 2)}` } } } } }, 'For få datapunkter');
  });
}

/* ================================================================== G. Innsikter */
function renderInsights() {
  $('#ins-all').innerHTML = D.insights.length ? D.insights.map(i => insightHTML(i, 3)).join('') : '<p class="muted">Ingen innsikter ennå – for lite data.</p>';
}

/* ================================================================== Data og metode */
function renderData() {
  const m = D.meta;
  $('#data-coverage').innerHTML = `<table><thead><tr><th>Måling</th><th>Dager</th><th class="l">Dekning</th><th>Første</th><th>Siste</th></tr></thead><tbody>
    ${m.coverage.map(c => `<tr><td>${esc(c.label)}</td><td>${c.n}/${c.of}</td><td class="l"><div class="cov-bar"><div style="width:${c.n / c.of * 100}%"></div></div></td><td>${c.first ? fmtD(ts(c.first)) : '–'}</td><td>${c.last ? fmtD(ts(c.last)) : '–'}</td></tr>`).join('')}
    <tr><td>Løpeøkter</td><td>${m.nActivities}</td><td class="l muted">${D.activities.filter(a => a.hasFit).length} med FIT · ${D.activities.filter(a => a.hasGap).length} terrengjustert · ${D.activities.filter(a => a.hasWeather).length} med vær</td><td>${D.activities.length ? fmtD(ts(D.activities[0].date)) : '–'}</td><td>${D.activities.length ? fmtD(ts(D.activities[D.activities.length - 1].date)) : '–'}</td></tr></tbody></table>
    <div class="card-foot">VO2 max oppdateres bare etter løpeøkter. Registreringsdagen (${fmtD(START)}) og i dag regnes som ufullstendige dager for skritt, stress og Body Battery. Klokke: ${esc(m.device)}.</div>`;
  const src = [
    ['Hvilepuls, HRV, søvn, søvnscore, søvnfaser', 'Garmin', 'Måling/estimat fra klokka'], ['VO2 max, Training Effect', 'Garmin', 'Garmins algoritmer (Firstbeat)'],
    ['Body Battery, stress, intensitetsminutter', 'Garmin', 'Estimater'], ['Distanse, tid, puls, fart, runder', 'Garmin', 'Rå sensordata (FIT)'],
    ['Terrengjustert fart (GAP)', 'Garmin', 'Mangler for sammenslåtte opptak'],
    ['Treningsbelastning (TRIMP, akutt/kronisk)', 'Beregnet', 'FR165 har ikke Garmins belastning'], ['Økttype og intervallprotokoll', 'Beregnet', 'Fra navn og rundestruktur'],
    ['Dragfart, CV, fade, pulsfall i pauser', 'Beregnet', 'Fra runder og 1 Hz-puls'], ['EF, decoupling, pulsdrift, tempo i pulsbånd', 'Beregnet', 'Fra løpedelen av rolige turer'],
    ['Prestasjonsindeks', 'Beregnet', 'z-score innen samme økttype'], ['Trender, korrelasjoner, innsikter', 'Beregnet', 'Statistikk på Garmin-data'],
  ];
  $('#data-sources').innerHTML = `<table><thead><tr><th>Måling</th><th class="l">Kilde</th><th class="l">Merknad</th></tr></thead><tbody>${src.map(([a, b, c]) => `<tr><td style="white-space:normal">${a}</td><td class="l"><span class="badge ${b === 'Garmin' ? 'garmin' : 'calc'}">${b}</span></td><td class="l muted" style="white-space:normal">${c}</td></tr>`).join('')}</tbody></table>`;
  $('#data-methods').innerHTML = `<h4>Beregninger</h4>
    <p><b>Løpedel og drag.</b> Garmin merker hver runde som oppvarming, aktiv, pause eller nedtrapping. Rolige turer analyseres bare på de aktive rundene (gåing før og etter drar ellers tempoet ned). Påfølgende aktive runder slås sammen til ett drag (4×4-drag er noen ganger delt i to runder).</p>
    <p><b>Effektivitetsfaktor (EF)</b> = terrengjustert fart (m/min) ÷ snittpuls i løpedelen. <b>Decoupling</b> = hvor mye fart/puls faller fra første til andre halvdel, etter de første 5 minuttene. <b>Tempo i pulsbånd</b> = medianfart i 1-minutters bolker der snittpulsen ligger i samme 10-slags bånd.</p>
    <p><b>Intervaller.</b> Dragfart = total distanse ÷ total tid i dragene. CV = standardavvik ÷ snitt av dragfarten. Fade = fartsendring fra første til siste tredjedel. Pulsfall = høyeste puls fra 5 s før til 25 s etter draget minus snittpuls de siste 5 s av pausen.</p>
    <p><b>TRIMP</b> (Banister) summerer hvert sekund: Δt (min) × x × 0,64 × e<sup>1,92x</sup>, der x = (puls − hvilepuls) ÷ (makspuls ${m.hrMax} − hvilepuls). Akutt og kronisk belastning er eksponentielle snitt med tidskonstant 7 og 42 dager.</p>
    <p><b>Prestasjonsindeks</b> = (EF eller dragfart − snitt for samme økttype) ÷ standardavvik. Den er relativ til deg selv og gir bare mening innen samme økttype.</p>
    <h4>Statistikk</h4>
    <p><b>Trend</b>: lineær regresjon mot tid, med 95 % konfidensintervall for stigningstallet. «Stabil» = intervallet inneholder null. Daglige målinger påvirker hverandre fra dag til dag, så intervallene er heller for smale enn for brede. <b>Korrelasjon</b>: Pearson r med 95 % KI (Fisher z) og p-verdi, samt Spearman ρ som er robust mot uteliggere. <b>Gruppeforskjeller</b>: Welch t-test.</p>
    <h4>Begrensninger</h4>
    <ul><li>Garmin-målinger er estimater fra en pulsklokke på håndleddet, ikke medisinske målinger.</li><li>Temperatur og terreng er tatt hensyn til der Garmin har data (GAP, værstasjon), men ikke modellert.</li><li>Styrketrening og aktivitet uten klokke er ikke med i belastningen.</li><li>Rådataene endres aldri; alle beregninger kjøres på nytt fra dem ved hver oppdatering.</li></ul>`;
  renderUpdateInfo();
}

/* ================================================================== oppdatering */
const serverMode = location.protocol.startsWith('http') && !window.GARMIN_PAGES;
function setUpdateBadge() {
  const m = D.meta, t = m.lastFetch ? new Date(m.lastFetch) : null;
  $('#upd-time').textContent = t ? new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(t) : 'aldri';
  const dot = $('#upd-dot'), age = t ? (Date.now() - t) / 36e5 : Infinity;
  dot.className = 'dot' + (m.lastError ? ' error' : age > 36 ? ' stale' : '');
  dot.title = m.lastError ? `Siste forsøk feilet: ${m.lastError}` : age > 36 ? 'Mer enn 36 timer siden siste henting' : 'Oppdatert';
  $('#brand-sub').textContent = `${m.device || 'Garmin'} · ${fmtD(START)} – ${fmtD(END)} ${new Date(END).getFullYear()}`;
}
async function renderUpdateInfo() {
  const m = D.meta, sch = m.schedule;
  $('#data-upd-sub').textContent = window.GARMIN_PAGES ? 'Publisert kryptert til GitHub Pages – oppdateres når PC-en kjører den planlagte oppgaven' : serverMode ? 'Kjører via lokal server – Oppdater-knappen henter nye data direkte' : 'Åpnet som fil – bruk start-dashboard.bat for å kunne oppdatere fra knappen';
  let html = `<table class="wrap"><tbody>
    <tr><td>Sist hentet fra Garmin</td><td>${m.lastFetch ? new Date(m.lastFetch).toLocaleString('nb-NO') : '–'}</td></tr>
    <tr><td>Dashboard bygget</td><td>${new Date(m.generatedAt).toLocaleString('nb-NO')}</td></tr>
    <tr><td>Automatisk oppdatering</td><td>${sch && sch.installed ? `Planlagt oppgave «${esc(sch.task)}», ${esc(sch.times.join(' og '))} hver dag` : '<span class="flag">Ikke installert</span> – kjør scripts/install_task.ps1'}</td></tr>
    ${m.lastError ? `<tr><td>Siste feil</td><td class="flag" style="white-space:normal">${esc(m.lastError)}</td></tr>` : ''}
  </tbody></table>`;
  if (serverMode) {
    try {
      const st = await (await fetch('api/status', { cache: 'no-store' })).json();
      if (st.task) html += `<div class="card-foot">Neste planlagte kjøring: <b>${esc(st.task.next || '–')}</b> · forrige: ${esc(st.task.last || '–')} (resultat ${esc(String(st.task.result ?? '–'))})</div>`;
      if (st.log) html += `<div class="card-foot">Siste linjer i data/logs/update.log:</div><div class="log">${esc(st.log)}</div>`;
    } catch (e) { html += '<div class="card-foot">Fikk ikke kontakt med den lokale serveren.</div>'; }
  }
  $('#data-update').innerHTML = html + `<div class="card-foot">Hver oppdatering henter bare nye dager og nye økter (pluss de siste 3 dagene på nytt, siden søvn og HRV kan synkroniseres sent). FIT-filer parses én gang og caches.</div>`;
}
function modal(title, body, actions) {
  $('#modal-title').textContent = title; $('#modal-body').innerHTML = body;
  $('#modal-actions').innerHTML = ''; for (const [label, fn] of actions) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.onclick = () => { $('#modal').classList.remove('show'); fn && fn(); }; $('#modal-actions').appendChild(b); }
  $('#modal').classList.add('show');
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 4000); }
async function refresh() {
  if (window.GARMIN_PAGES) {
    const btn = $('#refresh'); btn.disabled = true; btn.classList.add('spin');
    try { await window.GARMIN_RELOAD(); D = window.GARMIN_DATA; setBounds(); setUpdateBadge(); dirty.clear(); render(true); toast('Hentet siste publiserte data'); }
    catch (e) { toast('Fikk ikke hentet data: ' + e.message); }
    btn.disabled = false; btn.classList.remove('spin');
    return;
  }
  if (!serverMode) {
    modal('Oppdater data', `<p>Dashboardet er åpnet direkte som fil, så nettleseren kan ikke starte Python selv.</p><ul>
      <li>Dobbeltklikk <code>oppdater.bat</code> i dashboard-mappa, og trykk «Last inn på nytt» når den er ferdig, <b>eller</b></li>
      <li>åpne dashboardet med <code>start-dashboard.bat</code> – da virker Oppdater-knappen direkte.</li></ul>
      <p>Den planlagte oppgaven oppdaterer også dataene automatisk hver dag.</p>`, [['Lukk'], ['Last inn på nytt', () => location.reload()]]);
    return;
  }
  const btn = $('#refresh'); btn.disabled = true; btn.classList.add('spin'); btn.querySelector('span').textContent = 'Henter …';
  try {
    const r = await fetch('api/refresh', { method: 'POST' });
    if (!r.ok && r.status !== 409) throw new Error('HTTP ' + r.status);
    let st; do { await new Promise(res => setTimeout(res, 2000)); st = await (await fetch('api/status', { cache: 'no-store' })).json(); } while (st.running);
    await reloadData();
    toast(st.exitCode === 0 ? 'Oppdatert med nye Garmin-data' : 'Oppdateringen feilet – se Data og metode');
  } catch (e) { toast('Oppdatering feilet: ' + e.message); }
  btn.disabled = false; btn.classList.remove('spin'); btn.querySelector('span').textContent = 'Oppdater';
}
function reloadData() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = 'data/dashboard-data.js?t=' + Date.now();
    s.onload = () => { D = window.GARMIN_DATA; setBounds(); setUpdateBadge(); dirty.clear(); render(true); s.remove(); resolve(); };
    s.onerror = reject; document.body.appendChild(s);
  });
}

/* ================================================================== ruting */
const RENDER = { overview: renderOverview, running: renderRunning, cardio: renderCardio, sleep: renderSleep, load: renderLoad, corr: renderCorr, insights: renderInsights, data: renderData };
const dirty = new Set();
function render(all = false) {
  if (all) Object.keys(RENDER).forEach(k => dirty.add(k));
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  $$('.tab-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === S.tab));
  $$('#period button').forEach(b => b.classList.toggle('active', b.dataset.v === S.period));
  $$('#agg button').forEach(b => b.classList.toggle('active', b.dataset.v === S.agg));
  renderBanner();
  if (dirty.has(S.tab)) {
    try { RENDER[S.tab](); } catch (e) { console.error(e); toast('Feil ved tegning av ' + S.tab + ': ' + e.message); }
    dirty.delete(S.tab);
  }
  saveState();
}
function init() {
  if (!D) { document.querySelector('main').innerHTML = '<div class="banner"><div><b>Fant ingen data.</b> Kjør <code>oppdater.bat</code> for å hente Garmin-data og bygge dashboardet.</div></div>'; return; }
  setBounds(); hydrateCards(); setUpdateBadge();
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.tab = b.dataset.tab; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#period').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.period = b.dataset.v; render(true); });
  $('#agg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.agg = b.dataset.v; render(true); });
  $('#cmp-mode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.cmp = b.dataset.v; renderCompare(); saveState(); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-reset]'); if (b && charts[b.dataset.reset]) { charts[b.dataset.reset].resetZoom(); showReset(b.dataset.reset, false); } });
  $('#refresh').addEventListener('click', refresh);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') e.target.classList.remove('show'); });
  if (!RENDER[S.tab]) S.tab = 'overview';
  render(true);
}
init();

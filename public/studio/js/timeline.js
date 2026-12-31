/* The song drawn as ribbons. Only what is on screen is painted. */
/* global Catalog, Bird */
import { song, stems, bars, spb, spanOf, colorOf, nameOf, isTune, chordAt, chordName, change, stepBeats, find, clipBeats, clipOn, spotsOf, secAt, beatAt as beatAt_ } from './song.js';
import { transport, now, seek, levelMeter, audible } from './player.js';
import { h, clamp } from './ui.js';
import { tr } from './i18n.js';
let root, rows, ruler, head, bird, X = 0, ppb = 0, fit = true, W = 0, sel = null, raf = 0, pick, menu; const lanes = new Map();
const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim(); let C = {};
const rgb = c => { const m = c.match(/^#(..)(..)(..)$/); return m ? m.slice(1).map(x => parseInt(x, 16)) : (c.match(/\d+/g) || [0, 0, 0]).map(Number); }, blend = (a, b, k) => { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v * k + y[i] * (1 - k))).join()})`; };
const theme = () => { C = { dark: matchMedia('(prefers-color-scheme:dark)').matches, ink: css('--ink'), soft: css('--soft'), line: css('--line'), lane: css('--lane') }; };
export const total = () => Math.max(bars(), 4) * song.now.beats;
export function mount(el, o) {
  pick = o.pick; menu = o.menu; theme(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { theme(); bird.classList.toggle('night', C.dark); paint(); }); ruler = h('canvas', { class: 'ruler' }); rows = h('div', { class: 'rows' }); bird = Bird.make('fly mini' + (C.dark ? ' night' : '')); head = h('div', { class: 'head', 'aria-hidden': 'true' }, bird); root = el; el.append(h('div', { class: 'rulerrow' }, h('div', { class: 'corner' }), ruler), h('div', { class: 'scroller' }, rows, o.add), head);
  new ResizeObserver(size).observe(el); drag(ruler, 'ruler'); el.addEventListener('wheel', wheel, { passive: false }); transport.on(() => { bird.fly({ flap: transport.playing ? 78 : 170, wave: 0 }); if (transport.playing) loop(); else frame(); });
}
function size() { if (!song.now || !root.offsetWidth) return; W = root.offsetWidth - parseFloat(getComputedStyle(root).getPropertyValue('--hw')); if (fit) ppb = W / total(); X = clamp(X, 0, Math.max(0, total() * ppb - W)); paint(); }
export function zoom(k, at = W / 2) { const b = (X + at) / ppb; if (k === 0) { fit = true; X = 0; } else { fit = false; ppb = clamp(ppb * k, W / total(), 160); if (ppb <= W / total() + 0.01) fit = true; X = b * ppb - at; } size(); }
function wheel(e) { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY / 200), e.clientX - ruler.getBoundingClientRect().left); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); X += e.deltaX || e.deltaY; size(); } }
export function select(id) { sel = id; rows.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.id === id)); paint(); const r = rows.querySelector('.row.sel'); if (r) setTimeout(() => r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); }
export const selected = () => sel;

export function build() {                                       // one row per track, kept across updates so nothing flickers
  const seen = new Set(); song.now.tracks.forEach((t, i) => {
    seen.add(t.id); let r = lanes.get(t.id); if (!r) {
      const cv = h('canvas', { class: 'lane' }), hd = h('button', { class: 'thead', type: 'button', onclick: () => pick(t.id) }, h('span', { class: 'tile' }), h('span', { class: 'tname' })), mute = h('button', { class: 'ms', type: 'button', onclick: () => change(() => { const q = find(t.id); q.mute = !q.mute; }) }, 'M'), solo = h('button', { class: 'ms s', type: 'button', onclick: () => change(() => { const q = find(t.id); q.solo = !q.solo; }) }, 'S');
      r = { el: h('div', { class: 'row', 'data-id': t.id }, h('div', { class: 'side' }, hd, h('div', { class: 'mss' }, mute, solo)), cv), cv, hd, mute, solo }; lanes.set(t.id, r); drag(cv, t.id); r.el.classList.add('new'); setTimeout(() => r.el.classList.remove('new'), 500);
    }
    if (rows.children[i] !== r.el) rows.insertBefore(r.el, rows.children[i] || null); const col = colorOf(t), key = t.inst + col; if (r.key !== key) { r.key = key; r.hd.firstChild.innerHTML = Catalog.icon(t.inst.startsWith('mine-') ? 'mine' : t.inst); r.el.style.setProperty('--tile', col); }
    r.hd.lastChild.textContent = nameOf(t); r.hd.setAttribute('aria-label', nameOf(t) + ', open its settings'); r.mute.setAttribute('aria-pressed', t.mute); r.mute.setAttribute('aria-label', 'Mute ' + nameOf(t)); r.solo.setAttribute('aria-pressed', t.solo); r.solo.setAttribute('aria-label', 'Solo ' + nameOf(t)); r.el.classList.toggle('sel', t.id === sel); r.el.classList.toggle('off', !audible(t));
  });
  for (const [id, r] of lanes) if (!seen.has(id)) { r.el.remove(); lanes.delete(id); } busy(); size();
}
export function busy() { for (const t of song.now.tracks) { const r = lanes.get(t.id), s = stems.get(t.id); if (r) { r.el.classList.toggle('busy', !!(s && s.busy)); r.el.classList.toggle('bad', !!(s && s.error)); } } }
export function clear() { for (const r of lanes.values()) r.el.remove(); lanes.clear(); X = 0; fit = true; sel = null; }

const prep = cv => { const d = Math.min(2.5, devicePixelRatio || 1), w = cv.clientWidth, ht = cv.clientHeight; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(ht * d)) { cv.width = Math.round(w * d); cv.height = Math.round(ht * d); } const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, ht); return [g, w, ht]; };
const rr = (g, x, y, w, ht, r) => { if (ht <= 0) return; r = Math.max(0, r); g.beginPath(); if (g.roundRect) g.roundRect(x, y, Math.max(1, w), ht, r); else g.rect(x, y, Math.max(1, w), ht); g.fill(); };
let queued = 0; export function paint() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!song.now) return; drawRuler(); for (const t of song.now.tracks) { const r = lanes.get(t.id); if (r) drawLane(t, r.cv); } frame(); }); }
/* the shape of a drop or fill, from its own sound */
const shapes = new WeakMap(); const shape = b => { let s = shapes.get(b); if (!s) { const x = b.getChannelData(0), n = 72, k = Math.floor(x.length / n); s = Array.from({ length: n }, (_, i) => { let p = 0; for (let j = i * k; j < (i + 1) * k; j += 3) p = Math.max(p, Math.abs(x[j])); return p; }); const m = Math.max(...s, 1e-4); s = s.map(v => Math.sqrt(v / m)); shapes.set(b, s); } return s; };
const clipWide = k => Math.max(clipBeats(k), 34 / ppb);
/* effects that overlap sit under each other, on up to three shelves */
function shelves(t) { const ends = [], at = new Map(); for (const k of [...t.clips].sort((a, b) => a.at - b.at)) { let i = ends.findIndex(e => e <= k.at + 0.01); if (i < 0) i = ends.length < 3 ? ends.length : ends.indexOf(Math.min(...ends)); ends[i] = k.at + clipWide(k); at.set(k.id, i); } return { at, n: Math.max(1, ends.length) }; }
const hitClip = (t, b, y) => { const s = shelves(t), row = Math.max(0, Math.min(s.n - 1, Math.floor(y * s.n))), on = slack => t.clips.filter(k => b >= k.at - slack && b < k.at + clipWide(k) + slack), pick = L => L.find(k => s.at.get(k.id) === row) || L[0]; return pick(on(0)) || pick(on(5 / ppb)); };
/* only the stretches a part plays in */
const spans = (t, a, z) => (t.on || [[t.start / song.now.beats, bars()]]).map(([x, y]) => [Math.max(a, x * song.now.beats * ppb - X), Math.min(z, y * song.now.beats * ppb - X)]).filter(([x, y]) => y > x);
function drawRuler() {
  const [g, w, ht] = prep(ruler), b = song.now.beats, bw = b * ppb, skip = bw < 14 ? 8 : bw < 26 ? 4 : bw < 40 ? 2 : 1; g.font = '600 12px Anek,sans-serif'; g.textBaseline = 'middle'; const n = total() / b, real = bars();
  const secs = song.now.sections || []; g.font = '650 13px Anek,sans-serif'; for (const s of secs) { const x = s.at * bw - X, wd = s.n * bw; if (x + wd < 0 || x > w) continue; g.fillStyle = s.what === 'Drop' ? (C.dark ? '#FFC629' : '#E3124B') : C.soft; g.globalAlpha = 0.9; rr(g, x + 1.5, ht - 5, wd - 3, 4, 2); if (wd > 40) { g.save(); g.beginPath(); g.rect(x, 0, wd - 4, ht); g.clip(); g.fillText(tr(s.name), Math.max(x + 5, 5), ht / 2 - 2); g.restore(); } g.globalAlpha = 1; } g.font = '600 12px Anek,sans-serif';
  for (let i = Math.floor(X / bw); i <= Math.min(n, (X + w) / bw + 1); i++) { const x = i * bw - X; if (secs.length) { if (secs.some(s => s.at === i) || i === n) continue; g.fillStyle = C.line; if (bw > 5) g.fillRect(x, ht - 9, 1, 3); continue; } g.fillStyle = C.line; g.fillRect(x, ht - 7, 1, 7); if (i < n && i % skip === 0) { g.globalAlpha = i < real ? 1 : 0.45; g.fillStyle = C.soft; g.fillText(String(i + 1), x + 6, ht / 2 - 1); g.globalAlpha = 1; } if (ppb > 24 && i < n) for (let k = 1; k < b; k++) { g.fillStyle = C.line; g.fillRect(x + k * ppb, ht - 4, 1, 4); } }
}
function drawLane(t, cv) {
  const [g, w, ht] = prep(cv), b = song.now.beats, bw = b * ppb, q = spb(), st = stems.get(t.id) || {}, col = C.dark ? blend(colorOf(t), '#ffffff', 0.7) : colorOf(t), off = !audible(t), n = total() / b, pad = 5; g.fillStyle = C.line;
  for (let i = Math.max(0, Math.floor(X / bw)); i <= Math.min(n, (X + w) / bw + 1); i++) g.fillRect(i * bw - X, 0, 1, ht); g.globalAlpha = off ? 0.32 : 1;
  const tint = a => { g.fillStyle = col; g.globalAlpha = (off ? 0.4 : 1) * a; }, H = ht - pad * 2;
  if (t.kind === 'bits') {
    const s_ = shelves(t), rh = H / s_.n; for (const k of t.clips) { const top = pad + s_.at.get(k.id) * rh, hh = rh - (s_.n > 1 ? 2 : 0), x = k.at * ppb - X, wd = clipWide(k) * ppb; if (x + wd < 0 || x > w) continue; const hot = k.id === held, b = clipOn(st, k), len = b ? b.duration / q * ppb : wd; tint(hot ? 0.5 : t.id === sel ? 0.3 : 0.18); rr(g, x + 1, top, wd - 2, hh, s_.n > 1 ? 7 : 11); g.save(); g.beginPath(); g.rect(x + 2, top, wd - 4, hh); g.clip();
      if (b) { const s = shape(b), n = s.length; tint(s_.n > 1 ? 0.4 : 0.55); const lift = s_.n > 1 ? hh - 3 : (hh - 24) * 0.9; g.beginPath(); for (let i = 0; i < n; i++) g.lineTo(x + 3 + i / n * (len - 6), top + hh - 2 - s[i] * lift); for (let i = n - 1; i >= 0; i--) g.lineTo(x + 3 + i / n * (len - 6), top + hh - 1); g.closePath(); g.fill(); }
      g.globalAlpha = off ? 0.4 : 1; g.fillStyle = C.ink; g.font = `650 ${s_.n > 2 ? 11 : 12.5}px Anek,sans-serif`; g.textBaseline = 'middle'; const nm = k.name || tr((Catalog.bitInfo[k.bit] || {}).name || 'Sound'); if (g.measureText(nm).width < wd - 8 || wd > 60) g.fillText(nm, x + 7, s_.n > 1 ? top + hh / 2 + 1 : top + 11); g.restore(); }
  } else if (isTune(t)) {
    const span = Math.max(0.25, spanOf(t)), view = st.view || []; let lo = 200, hi = 0; for (const p of view) for (let i = 0; i < p.midi.length; i += 2) { const m = p.midi[i]; if (m < lo) lo = m; if (m > hi) hi = m; } if (hi < lo) { lo = 55; hi = 67; } const mid = (lo + hi) / 2, half = Math.max(5, (hi - lo) / 2 + 1), Y = m => pad + 9 + (H - 18) * (1 - (m - mid + half) / (2 * half)), lead = view.length ? view[0].t / q : 0;
    spotsOf(t).forEach((at, r) => { const x0 = at * ppb - X, a = x0 + Math.max(0, lead * ppb - 5), z = x0 + span * ppb + 5; if (z < 0 || a > w) return; tint(t.id === sel ? 0.26 : 0.15); rr(g, a, pad, z - a, H, 12); g.globalAlpha = 1; g.strokeStyle = blend(col, C.lane, (off ? 0.4 : 1) * (r ? 0.6 : 1)); g.lineCap = g.lineJoin = 'round';
      for (const p of view) { const m = p.midi, k = Math.max(1, Math.floor(2.2 / (ppb / q / 50))); for (let s = 0; s < m.length - 1; s += k * 6) { const e = Math.min(m.length - 1, s + k * 6); let v = 0, c = 0; for (let i = s; i <= e; i += k) { v += p.rel[i]; c++; } g.lineWidth = clamp(6.5 + v / c * 0.28, 1.6, 7.5); g.beginPath(); for (let i = s; ; i = Math.min(e, i + k)) { const x = x0 + (p.t + i / 50) / q * ppb, y = Y(m[i]); if (i === s) g.moveTo(x, y); else g.lineTo(x, y); if (i === e) break; } g.stroke(); } }
      if (t.id === sel && !r) { const ix = t.cut ? a : x0 + beatAt_(t, t.in || 0) * ppb, ox = t.out && !t.cut ? x0 + beatAt_(t, t.out) * ppb : z; g.fillStyle = C.lane; g.globalAlpha = 0.8; if (ix > a + 6) g.fillRect(a, pad, ix - a, H); if (ox < z - 6) g.fillRect(ox, pad, z - ox, H); g.globalAlpha = 1; g.fillStyle = col; rr(g, Math.max(a, ix > a + 6 ? ix : a) + 4, ht / 2 - 9, 3.5, 18, 2); rr(g, Math.min(z, ox < z - 6 ? ox : z) - 7.5, ht / 2 - 9, 3.5, 18, 2); } });
  } else {
    const a = t.start * ppb - X, z = bars() * b * ppb - X; if (z <= a) return; const parts = spans(t, a, z); tint(t.id === sel ? 0.26 : 0.15); for (const [x, y] of parts) rr(g, x, pad, y - x, H, 12); g.save(); g.beginPath(); for (const [x, y] of parts) g.rect(Math.max(0, x), 0, y - Math.max(0, x), ht); g.clip();
    if (t.kind === 'beat') { const L = Object.keys(t.lanes).filter(l => t.lanes[l].some(v => v)), sb = stepBeats(t), sw = sb * ppb, rh = (H - 10) / Math.max(3, L.length), pl = t.bars * b * ppb; for (let x = a; x < z; x += pl) { if (x + pl < 0 || x > w) continue; L.forEach((l, i) => t.lanes[l].forEach((v, k) => { if (!v) return; tint(0.35 + v * 0.65); const y = pad + 5 + i * rh, s = Math.min(rh - 1.5, Math.max(3, sw - 1.5), 11); rr(g, x + (k + (k % 2 ? t.swing || 0 : 0)) * sw + 1, y + (rh - s) / 2, s, s, s / 2.6); })); } }
    else if (t.kind === 'chords' && t.style !== 'answer') { g.font = '700 14px Anek,sans-serif'; g.textBaseline = 'middle'; for (let i = Math.round(t.start / b); i < bars(); i++) { const x = i * bw - X; if (x + bw < 0 || x > w) continue; const c = chordAt(i); tint(i % 2 ? 0.1 : 0.22); rr(g, x + 2, pad + 3, bw - 4, H - 6, 9); g.globalAlpha = off ? 0.4 : 1; g.fillStyle = C.ink; const nm = chordName(c); if (bw > g.measureText(nm).width + 8) g.fillText(nm, x + 9, ht / 2 + 1); else if (i % 2 === 0) { g.font = '700 11px Anek,sans-serif'; g.fillText(nm, x + 4, ht / 2 + 1); g.font = '700 14px Anek,sans-serif'; } } }
    else for (let c = 0; c < (st.every ? Math.ceil((z - a) / (st.every / q * ppb)) : 1); c++) for (const e of st.notes || []) { const x = a + (e.t + c * (st.every || 0)) / q * ppb, wd = e.d / q * ppb; if (x + wd < 0 || x > w) continue; tint(0.9); const y = pad + 6 + (H - 18) * (1 - clamp(t.style === 'answer' ? (e.midi - 58) / 32 : (e.midi - 28) / 26, 0, 1)); rr(g, x + 1, y, Math.max(3, wd - 2), 7, 3.5); } g.restore();
  } g.globalAlpha = 1;
}
let near = 0; function frame() { if (!song.now) return; const t = now(), x = t / spb() * ppb - X, hw = root.offsetWidth - W; if (transport.playing && !fit && !holding) { if (x > W * 0.72) { X = Math.min(X + (x - W * 0.72) * 0.18 + 1, Math.max(0, total() * ppb - W)); paint(); } else if (x < 0) { X = Math.max(0, t / spb() * ppb - 20); paint(); } } head.style.transform = `translate3d(${hw + x}px,0,0)`; head.style.opacity = x < -2 || x > W + 2 ? 0 : 1; if (transport.playing) { near += (levelMeter() - near) * 0.3; bird.style.transform = `translate3d(0,${-near * 7}px,0)`; bird.fly({ wave: Math.min(1, near * 1.6) }); } }
function loop() { cancelAnimationFrame(raf); const f = () => { frame(); if (transport.playing) raf = requestAnimationFrame(f); }; f(); }

/* ---------- touch and mouse ---------- */
let holding = 0, held = null;
function drag(cv, who) {
  const pts = new Map(); let mode, sx, sX, moved, t0, base, startV, pinch, grab;
  const upAt = e => { const r = cv.getBoundingClientRect(); return (e.clientY - r.top - 5) / (r.height - 10); }, bwOf = () => song.now.beats * ppb, beatAt = e => (e.clientX - cv.getBoundingClientRect().left + X) / ppb;
  cv.addEventListener('pointerdown', e => {
    if (e.button) return; pts.set(e.pointerId, e.clientX); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.abs(a - b), p: ppb }; mode = 'pinch'; return; } sx = e.clientX; sX = X; moved = false; t0 = null; mode = who === 'ruler' ? 'scrub' : 'pan'; holding = 1;
    if (who !== 'ruler') { const t = find(who); if (t && t.kind === 'bits' && (t.id === sel || e.pointerType === 'mouse')) { const k = hitClip(t, beatAt(e), upAt(e)); if (k) { mode = 'clip'; grab = k.id; held = k.id; t0 = t; base = JSON.stringify(song.now); startV = { at: k.at }; paint(); } } if (t && t.id === sel && isTune(t)) { const b = beatAt(e), st = stems.get(t.id), lead = st && st.view && st.view[0] ? st.view[0].t / spb() : 0, a = t.start + lead, z = t.start + spanOf(t), g = (e.pointerType === 'touch' ? 20 : 11) / ppb; if (Math.abs(b - a) < g && b < (a + z) / 2) mode = 'in'; else if (Math.abs(b - z) < g) mode = 'out'; else if (b > a && b < z) mode = 'move'; t0 = t; base = JSON.stringify(song.now); startV = { start: t.start, in: t.in || 0, out: t.out || 0, cut: t.cut, lead, span: spanOf(t) }; } }
    if (mode !== 'pan' || e.pointerType === 'mouse') cv.setPointerCapture(e.pointerId); if (mode === 'scrub') seek(Math.max(0, beatAt(e)) * spb());
  });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) { if (who !== 'ruler' && e.pointerType === 'mouse') { const t = find(who); cv.style.cursor = t && (t.kind === 'bits' ? hitClip(t, beatAt(e), upAt(e)) : t.id === sel && isTune(t)) ? 'grab' : 'pointer'; } return; } pts.set(e.pointerId, e.clientX); const dx = e.clientX - sx;
    if (mode === 'pinch' && pts.size === 2) { const [a, b] = [...pts.values()]; zoom(pinch.p * Math.abs(a - b) / Math.max(20, pinch.d) / ppb, (a + b) / 2 - cv.getBoundingClientRect().left); return; } if (!moved && Math.abs(dx) < 5) return; moved = true;
    if (mode === 'scrub') return seek(Math.max(0, beatAt(e)) * spb()); if (mode === 'pan') { X = sX - dx; size(); return; } const d = dx / ppb, t = find(who), g = e.shiftKey ? 0.01 : ppb > 60 ? 0.25 : 1; if (!t) return;
    if (mode === 'clip') { const k = t.clips.find(c => c.id === grab), step = e.shiftKey ? 0.01 : bwOf() > 60 ? 1 : song.now.beats; if (!k) return; k.at = Math.max(0, e.shiftKey ? startV.at + d : Math.round((startV.at + d) / step) * step); delete k.by; paint(); return; }
    if (mode === 'move') { t.start = Math.max(-startV.lead, e.shiftKey ? startV.start + d : startV.start + Math.round(d / g) * g); } else if (startV.cut) { const [c, z] = startV.cut; if (mode === 'in') { const v = clamp(d, -c, z - c - 1); t.cut = [c + v, z]; t.start = startV.start + v; } else t.cut = [c, Math.max(c + 1, z + d)]; } else if (mode === 'in') t.in = secAt(t, clamp(startV.lead + d, 0, startV.span - 0.5)); else t.out = secAt(t, Math.max(startV.lead + 0.5, startV.span + d));
    paint(); cv.dataset.live = 1;
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return; holding = 0; held = null; if (mode === 'clip' && !moved) paint(); if (mode === 'pinch') { if (!pts.size) mode = ''; return; } if (!moved) { if (who !== 'ruler' && e.type === 'pointerup') pick(who, true); return; }
    if (mode === 'clip') { const v = JSON.stringify(find(who).clips); song.now = JSON.parse(base); change(() => { find(who).clips = JSON.parse(v); }); return; }
    if (t0 && ['move', 'in', 'out'].includes(mode)) { const t = find(who), v = { start: t.start, in: t.in, out: t.out, ...(t.cut ? { cut: t.cut } : {}) }; song.now = JSON.parse(base); change(() => Object.assign(find(who), v)); }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('contextmenu', e => { if (who !== 'ruler' && menu) { e.preventDefault(); menu(who, e); } });
}

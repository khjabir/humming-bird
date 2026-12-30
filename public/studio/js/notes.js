/* Correcting a tune by hand: every note is a pill you can tap, drag up or down, lengthen, shorten or delete. */
/* global Engine */
import { song, stems, change, find, setNotes, spell, spb } from './song.js';
import { audition, wake, play, context, transport, stop } from './player.js';
import { run } from './engine.js';
import { h, btn, clamp } from './ui.js';
const name = m => spell(((m % 12) + 12) % 12);
/* a short sound of one note on this track's instrument */
let last = 0; async function hear(t, midi) {
  const n = ++last, inst = t.inst === 'voice' ? 'epiano' : t.inst; await wake(); try { const r = await run('parts', { inst, lanes: [[{ t: 0, d: 0.45, midi, vel: -4 }]], secs: 0.5, beat: 0.5, rate: context().sampleRate }); if (n !== last || r.empty) return; const b = new AudioBuffer({ numberOfChannels: r.channels.length, length: r.channels[0].length, sampleRate: r.sr }); r.channels.forEach((x, i) => b.copyToChannel(x, i)); audition(b, 0.7); } catch { /* the song itself will tell */ }
}
export function noteEditor(t) {
  const id = t.id, box = h('div', { class: 'notes' }, h('p', { class: 'hint' }, 'Reading your notes…')), say = h('p', { class: 'hint', role: 'status' }); let L = [], line = [], sel = -1, shift = 0, wrap, inner, tools, PX = 110, t0 = 0, lo = 0, hi = 0, ROW = 12; const TALL = matchMedia('(min-width:980px)').matches ? 226 : 148;
  const cur = () => find(id), key = () => ({ key: song.now.key, scale: cur().lock === false ? 'chromatic' : song.now.scale }), step = (m, d) => { const k = key(), S = Engine.SCALES[k.scale]; return S.length === 12 ? m + d : Engine.stepBy(Engine.snapTo(m, S, k.key), d, S, k.key); }, near = m => { const k = key(); return Engine.snapTo(m, Engine.SCALES[k.scale], k.key); };
  const save = (msg, o) => { L.sort((a, b) => a.a - b.a); const out = L.map(({ to, ...n }) => { void to; return n; }); change(() => setNotes(id, out), { quiet: true, merge: 'notes' + id, wait: 60, ...o }); if (msg) say.textContent = msg; };
  const pitch = (n, to, loud = true) => { if (to === n.to) return; n.to = n.set = to; if (loud) hear(cur(), to + shift); };
  const read = async () => { const q = cur(); if (!q) return; const r = await run('notes', { take: q.take, from: q.in || 0, to: q.out || 0, opts: { ...key(), ...(q.notes ? { notes: q.notes } : {}) } }); const f = cur(); if (!f) return; L = r.notes; line = r.line; const st = stems.get(id); if (st && st.notes && st.notes.length && L.length) shift = 12 * Math.round((st.notes[0].midi - L[0].to) / 12); draw(); };
  const Y = m => (hi - m) * ROW + 5, X = s => (s - t0) * PX + 14;
  function draw(keep) {
    const was = wrap ? wrap.scrollLeft : 0, changed = !!cur().notes; if (!L.length) { box.replaceChildren(h('p', { class: 'hint' }, 'There are no notes left here.'), btn('Put back what I sang', 'undo', back, 'wide')); return; }
    if (!keep || !inner) { const v = L.map(n => n.to), mids = L.map(n => n.b - n.a).sort((a, b) => a - b); lo = Math.min(...v) - 3; hi = Math.max(...v) + 3; t0 = Math.max(0, L[0].a - 0.1); PX = clamp(46 / Math.max(0.12, mids[mids.length >> 2]), 80, 230); }
    ROW = clamp((TALL - 26) / (hi - lo), 6, 18); const end = Math.max(...L.map(n => n.b)) + 0.5, W = X(end), H = (hi - lo) * ROW + 26, S = Engine.SCALES[song.now.scale] || Engine.SCALES.major; inner = h('div', { class: 'nroll', style: { width: W + 'px', height: H + 'px' } });
    for (let m = lo; m <= hi; m++) if (S.includes((((m - song.now.key) % 12) + 12) % 12)) inner.append(h('i', { class: 'nl' + ((m - song.now.key) % 12 ? '' : ' home'), style: { top: Y(m) + 8 + 'px' } }));
    const d = line.map(p => p.filter(q => q[0] >= t0 && q[0] <= end).map((q, i) => (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + (Y(q[1]) + 8).toFixed(1)).join('')).join(''); inner.insertAdjacentHTML('beforeend', `<svg width="${W}" height="${H}" aria-hidden="true"><path d="${d}"/></svg>`);
    L.forEach((n, i) => { const w = Math.max(16, (n.b - n.a) * PX - 3), b = h('button', { type: 'button', class: 'npill' + (n.set !== undefined ? ' set' : ''), 'aria-pressed': String(i === sel), 'aria-label': `Note ${i + 1}, ${name(n.to)}`, style: { left: X(n.a) + 'px', top: Y(n.to) - 3 + 'px', width: w + 'px' } }, w > 24 ? name(n.to) : null); hold(b, n, i); inner.append(b); });
    if (!wrap) wrap = h('div', { class: 'nwrap' }); wrap.replaceChildren(inner); const n = L[sel];
    tools = h('div', { class: 'ntools' }, btn('Up', 'up', () => n && go(step(n.to, 1)), '', { disabled: !n }), btn('Down', 'down', () => n && go(step(n.to, -1)), '', { disabled: !n }), btn('Shorter', 'minus', () => size(-1), '', { disabled: !n }), btn('Longer', 'plus', () => size(1), '', { disabled: !n }), btn('Delete', 'trash', kill, '', { disabled: !n }), btn('Add after', 'plus', more, '', { disabled: !n || cur().inst === 'voice' }));
    say.textContent = n ? `Note ${sel + 1} of ${L.length}: ${name(n.to)}. Drag it, or use the buttons.` : 'Tap a note, then move it. The thin line is what you sang.';
    box.replaceChildren(wrap, say, tools, h('div', { class: 'acts' }, btn('Play from here', 'play', from, 'solid'), changed ? btn('Put back what I sang', 'undo', back) : null)); wrap.scrollLeft = was; if (keep !== 'still') show();
  }
  const show = () => { const p = inner.querySelector('[aria-pressed=true]'); if (!p) return; const a = p.offsetLeft - wrap.scrollLeft; if (a < 40 || a + p.offsetWidth > wrap.clientWidth - 60) wrap.scrollLeft = p.offsetLeft - wrap.clientWidth / 2 + p.offsetWidth / 2; };
  const redraw = () => { draw(true); const p = inner.querySelector('[aria-pressed=true]'); if (p) p.focus({ preventScroll: true }); };
  function go(to) { const n = L[sel]; to = clamp(to, n.m - 24, n.m + 24); pitch(n, to); if (to <= lo + 1 || to >= hi - 1) { lo = Math.min(lo, to - 3); hi = Math.max(hi, to + 3); } save(); redraw(); }
  function size(d) { const n = L[sel], q = spb() * song.now.bpm / (cur().takeBpm || song.now.bpm) / 4, N = L[sel + 1]; if (!n.add && !n.o) n.o = [n.a, n.b]; let b = n.b + d * q; if (N && b > N.a - 0.01) { if (N.b - b > 0.1) { if (!N.add && !N.o) N.o = [N.a, N.b]; N.a = +b.toFixed(3); } else b = Math.max(n.b, N.a); } n.b = +Math.max(n.a + 0.08, b).toFixed(3); save(); redraw(); }
  function kill() { L.splice(sel, 1); sel = Math.min(sel, L.length - 1); save('Deleted'); redraw(); }
  function more() { const n = L[sel], N = L[sel + 1], len = clamp(n.b - n.a, 0.15, 0.6), a = n.b; let b = a + len; if (N && N.a - a < 0.1) { const m = (n.a + n.b) / 2; if (!n.add && !n.o) n.o = [n.a, n.b]; b = n.b; n.b = +m.toFixed(3); L.splice(sel + 1, 0, { a: +m.toFixed(3), b, m: n.m, set: step(n.to, 1), to: step(n.to, 1), add: 1 }); } else { if (N) b = Math.min(b, N.a); L.splice(sel + 1, 0, { a: +a.toFixed(3), b: +b.toFixed(3), m: n.m, set: step(n.to, 1), to: step(n.to, 1), add: 1 }); } sel++; hear(cur(), L[sel].to + shift); save('Added'); redraw(); }
  function back() { change(() => setNotes(id, null), { quiet: true, wait: 0 }); sel = -1; inner = null; read(); }
  function from() { const t = cur(), n = L[sel] || L[0], k = (t.takeBpm || song.now.bpm) / song.now.bpm; if (transport.playing) stop(true); wake().then(() => play(Math.max(0, t.start * spb() + n.a * k - 0.05))); }
  /* a drag up or down changes the note, sideways scrolls */
  function hold(b, n, i) {
    let y0 = 0, x0 = 0, was = 0, on = false, moved = false; b.addEventListener('pointerdown', e => { if (e.button) return; y0 = e.clientY; x0 = e.clientX; was = n.to; on = true; moved = false; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', e => { if (!on) return; const d = y0 - e.clientY; if (!moved && Math.abs(d) < 6) { if (Math.abs(e.clientX - x0) > 14 && e.pointerType === 'mouse') wrap.scrollLeft -= e.movementX; return; } moved = true; const to = near(was + Math.round(d / ROW)); if (to !== n.to) { pitch(n, clamp(to, n.m - 24, n.m + 24)); b.style.top = Y(n.to) - 3 + 'px'; if (b.firstChild) b.firstChild.textContent = name(n.to); } });
    const up = e => { if (!on) return; on = false; sel = i; if (moved) { if (n.to <= lo + 1 || n.to >= hi - 1) { lo = Math.min(lo, n.to - 3); hi = Math.max(hi, n.to + 3); } if (n.to !== was) save(); draw(true); } else if (e.type === 'pointerup') { hear(cur(), n.to + shift); draw('still'); } const p = inner.querySelector('[aria-pressed=true]'); if (p) p.focus({ preventScroll: true }); }; b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('keydown', e => { const k = e.key; if (k === 'ArrowUp' || k === 'ArrowDown') { sel = i; go(step(n.to, k === 'ArrowUp' ? 1 : -1)); } else if (k === 'ArrowLeft' || k === 'ArrowRight') { sel = clamp(i + (k === 'ArrowRight' ? 1 : -1), 0, L.length - 1); redraw(); show(); } else if (k === 'Delete' || k === 'Backspace') { sel = i; kill(); } else if (k === 'Enter') { sel = i; redraw(); } else return; e.preventDefault(); e.stopPropagation(); });
  }
  read().catch(() => { box.replaceChildren(h('p', { class: 'hint' }, 'These notes can’t be read. Sing it again to correct it.')); }); return box;
}

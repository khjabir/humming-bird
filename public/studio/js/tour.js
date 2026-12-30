/* The walkthrough: a light on one thing at a time, with a sentence or two about it. */
import { h, btn, glyph, round, sheet, clamp } from './ui.js';
import { tr } from './i18n.js';
let live = null; const wait = ms => new Promise(ok => setTimeout(ok, ms));
/* steps: { at: selector or function, title, text, before, pad }.  end: the last button, [label, what it does] */
export function tour(steps, { end, onclose } = {}) {
  if (live) live(); return new Promise(done => {
    let i = -1, gone = false; const hole = h('div', { class: 'hole', 'aria-hidden': 'true' }), title = h('h2', { id: 'tt' }), text = h('p', {}), count = h('span', { class: 'tcount' }), foot = h('div', { class: 'tfoot' }), card = h('div', { class: 'tcard', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tt' }, h('div', { class: 'thd' }, title, round('close', 'Close the guide', () => shut(false))), text, foot), root = h('div', { class: 'tour' }, hole, card);
    const shut = all => { if (gone) return; gone = true; live = null; removeEventListener('resize', seat); removeEventListener('keydown', keys, true); root.classList.add('out'); setTimeout(() => root.remove(), 200); onclose && onclose(all); done(all); }; live = () => shut(false);
    const target = () => { const a = steps[i].at, e = typeof a === 'function' ? a() : a && document.querySelector(a); return e && e.offsetWidth ? e : null; };
    /* the part of it that is really in view */
    const seen = e => { const q = e.getBoundingClientRect(), r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom }; for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).overflowY !== 'visible') { const b = n.getBoundingClientRect(); r.left = Math.max(r.left, b.left); r.top = Math.max(r.top, b.top); r.right = Math.min(r.right, b.right); r.bottom = Math.min(r.bottom, b.bottom); } return r; };
    function seat() {
      const e = target(), W = innerWidth, H = innerHeight, p = steps[i].pad ?? 8, box = e && seen(e); root.classList.toggle('plain', !e); const r = e ? box : { left: W / 2, top: H / 2, right: W / 2, bottom: H / 2, width: 0, height: 0 }, x0 = clamp(r.left - p, 4, W - 8), y0 = clamp(r.top - p, 4, H - 8), x1 = clamp(r.right + p, x0 + 4, W - 4), y1 = clamp(r.bottom + p, y0 + 4, H - 4); Object.assign(hole.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
      const cw = Math.min(360, W - 24); card.style.width = cw + 'px'; const ch = card.offsetHeight; let x = clamp((x0 + x1) / 2 - cw / 2, 12, W - cw - 12), y = !e ? (H - ch) / 2 : y1 + 14 + ch < H - 8 ? y1 + 14 : y0 - 14 - ch > 8 ? y0 - 14 - ch : null; if (y === null) { y = clamp((y0 + y1 - ch) / 2, 12, H - ch - 12); if (x0 - cw - 14 > 8) x = x0 - cw - 14; else if (x1 + cw + 14 < W - 8) x = x1 + 14; else y = y0 > H - y1 ? 12 : H - ch - 12; } card.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    }
    async function go(d) {
      i += d; if (i >= steps.length) return shut(true); const s = steps[i], n = i; if (s.before) { try { await s.before(); } catch { /* the step still explains itself */ } await wait(s.wait || 260); } if (gone || n !== i) return; if (!target() && s.need) return go(d || 1); const e = target(); if (e && e.scrollIntoView) { e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); await wait(60); }
      title.textContent = tr(s.title); text.textContent = tr(s.text); count.textContent = steps.length > 1 ? `${i + 1} of ${steps.length}` : ''; const last = i === steps.length - 1; foot.replaceChildren(count, h('span', { class: 'grow' }), ...[i ? btn('Back', '', () => go(-1)) : null, last && end ? btn('Close', '', () => shut(true)) : null, last && end ? btn(end[0], '', () => { shut(true); end[1](); }, 'solid') : btn(last ? 'Done' : 'Next', '', () => go(1), 'solid')].filter(Boolean)); if (!root.isConnected) document.body.append(root); root.classList.remove('hide'); seat(); foot.querySelector('.solid').focus({ preventScroll: true });
    }
    function keys(e) { if (e.key === 'Escape') shut(false); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') { if (i) go(-1); } else if (e.key === 'Tab') { const L = [...card.querySelectorAll('button')], k = L.indexOf(document.activeElement); L[(k + (e.shiftKey ? L.length - 1 : 1)) % L.length].focus(); } else if (e.key === 'Enter' || e.key === ' ' && document.activeElement && card.contains(document.activeElement)) return; e.preventDefault(); e.stopPropagation(); }
    addEventListener('resize', seat); addEventListener('keydown', keys, true); go(1);
  });
}
export const touring = () => !!live;
/* the list of things to learn. `topics`: [glyph, title, note, show] */
export function guideSheet(topics, whole, extra) {
  const shut = sheet('Guide', [btn('Take the tour, one minute', 'route', () => { shut(); setTimeout(whole, 240); }, 'solid wide'), h('p', { class: 'hint' }, 'Or tap one thing and I’ll show you where it is.'), h('div', { class: 'topics' }, topics.map(([g, t, n, f]) => h('button', { type: 'button', class: 'card', onclick: () => { shut(); setTimeout(f, 240); } }, h('span', { class: 'cg', html: glyph(g) }), h('span', {}, h('b', {}, t), h('small', {}, n))))), extra], { class: 'gd' }); return shut;
}

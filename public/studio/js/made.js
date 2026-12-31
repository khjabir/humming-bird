/* One tap: a tune goes in, a finished song comes out. This is the screen that shows it being made and lets you try it other ways. */
/* global Catalog, Bird */
import { song, stems, isTune, idle, instName, NOTES, SCALE_NAMES, spb, len } from './song.js';
import { wholeSong, pickStyles } from './arrange.js';
import { transport, wake, play, stop, seek, now } from './player.js';
import { h, glyph, btn, sheet, toast, mmss, seg } from './ui.js';
import { tr } from './i18n.js';
const first = () => song.now && song.now.tracks.find(t => isTune(t) && !t.follow), wait = ms => new Promise(r => setTimeout(r, ms)), calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/* `lead` is who carries the tune: 'voice' or an instrument. `done(what)` runs when the sheet closes: 'tune' to fine-tune, 'save' to save or share */
export function makeIt({ lead, done = () => {} } = {}) {
  const top = first(); if (!top) return null; let order = [], cur = null, run = 0, open = true, raf = 0, at = 0, after = '', turn = 0; const played = top.inst !== 'voice' ? top.inst : lead && lead !== 'voice' ? lead : null, sings = !top.linked;
  lead = lead || top.inst; const bird = Bird.make('fly'); bird.fly({ wave: 0.55, flap: 92 }); const title = h('p', { class: 'mk-t', role: 'status' }), steps = h('ul', { class: 'mk-steps' }), making = h('div', { class: 'making' }, h('div', { class: 'mk-bird', 'aria-hidden': 'true' }, bird), title, steps), box = h('div', { class: 'made' }, making);
  const step = (text, ready = true) => { const li = h('li', { class: ready ? 'ok' : '' }, h('span', { html: glyph('check') }), h('span', {}, text)); steps.append(li); return { ok: t => { li.className = 'ok'; if (t) li.lastChild.textContent = t; }, say: t => { if (li.lastChild.textContent !== t) li.lastChild.textContent = t; } }; };
  const shut = sheet('Your song', box, { class: 'small mk', onclose: () => { open = false; run++; cancelAnimationFrame(raf); clearInterval(at); done(after); } });
  const parts = () => { const T = song.now.tracks, n = T.filter(t => { const s = stems.get(t.id); return s && !s.busy && !s.doing && s.sig === s.want; }).length; return [n, T.length]; };
  async function build(S, version = 0, quick, shift) {
    const me = ++run, ok = () => open && me === run && song.now; await wake(); stop(true); if (!quick) { title.textContent = 'Making your song'; steps.replaceChildren(); box.replaceChildren(making); }
    const s = song.now, pause = () => quick || calm() ? null : wait(420); let line = null, tick = 0;
    if (!quick) { step(`Your speed: ${Math.round(s.bpm)} beats a minute, ${s.beats} in a bar`); await pause(); if (!ok()) return; step('Your key: ' + tr(NOTES[s.key] + ' ' + SCALE_NAMES[s.scale].toLowerCase())); await pause(); await idle(); if (!ok()) return; if (!S) { order = pickStyles(); S = order[0]; } step('Your style: ' + tr(S.name)); line = step('Calling the band…', false); }
    const count = () => { if (!ok()) return; const [n, all] = parts(); const text = `Recording the band, ${n} of ${all}`; if (line) line.say(text); else say.textContent = text; }; tick = setInterval(count, 180); let got = null;
    try { got = await wholeSong({ style: S.id, version, lead, shift }); await idle(); } catch (e) { console.error(e); } clearInterval(tick); if (!ok()) return;
    if (!got) { shut(); toast('That was too short to build on. Sing for ten seconds or more.'); return; }
    if (line) { line.ok('The band is ready: ' + song.now.tracks.length + ' parts'); await pause(); if (!ok()) return; step('Verse, chorus, solo and ending'); await pause(); if (!ok()) return; } cur = S; ready(); play(0);
  }
  const say = h('p', { class: 'hint', role: 'status' }), bar = h('div', { class: 'secbar' }), knob = h('i', {}), clock = h('small', {}), pp = h('button', { class: 'play', type: 'button', onclick: async () => { await wake(); if (transport.playing) stop(); else play(now() >= len() - 0.1 ? 0 : now()); } });
  /* names that do not fit: short sections drop theirs first, so the long ones get the room */
  const fit = () => { const B = [...bar.querySelectorAll('button')], over = b => b.scrollWidth > b.clientWidth + 1; bar.className = 'secbar'; B.forEach(b => b.classList.remove('bare')); if (B.some(over)) { bar.classList.add('few'); B.forEach((b, i) => b.classList.toggle('bare', song.now.sections[i].n <= 4)); if (bar.scrollWidth > bar.clientWidth + 1) { bar.classList.remove('few'); B.forEach(b => b.classList.toggle('bare', over(b))); } } };
  const place = b => { const S = song.now.sections || [], i = Math.max(0, S.findIndex(x => b < x.at + x.n)), x = b >= (S.length ? S[S.length - 1].at + S[S.length - 1].n : 0) ? S.length - 1 : i, e = bar.children[x]; if (e && S[x]) knob.style.transform = `translateX(${e.offsetLeft + Math.min(1, Math.max(0, (b - S[x].at) / S[x].n)) * e.offsetWidth}px)`; };
  function face() { pp.innerHTML = glyph(transport.playing ? 'pause' : 'play'); pp.setAttribute('aria-label', transport.playing ? 'Pause' : 'Play'); }
  function frame() { if (!open) return; raf = requestAnimationFrame(frame); if (!song.now || !bar.isConnected) return; const t = now(), L = len(); place(t / spb() / song.now.beats); const c = mmss(t) + ' / ' + mmss(L); if (clock.textContent !== c) { clock.textContent = c; const b = t / spb() / song.now.beats; [...bar.children].forEach((e, i) => { const x = song.now.sections && song.now.sections[i]; if (x) e.classList.toggle('on', b >= x.at && b < x.at + x.n); }); } }
  /* the finished song: play it, hear it another way, then keep it */
  function ready() {
    const s = song.now, n = s.sections.reduce((a, x) => a + x.n, 0); bar.replaceChildren(...s.sections.map(x => h('button', { type: 'button', class: x.what === 'Drop' ? 'big' : '', style: { '--n': (x.n / n * 100).toFixed(1) }, 'aria-label': x.name, onclick: () => { seek(x.at * s.beats * spb()); if (!transport.playing) play(now()); } }, h('span', {}, x.name))), knob);
    const S = cur, near = [...new Set([played || 'flute', ...(S.solo || []), 'violin', 'piano'])].filter(i => i !== 'voice').slice(0, sings ? 2 : 3), who = [...(sings ? [['voice', 'Your voice']] : []), ...near.map(i => [i, instName(i)])]; if (!who.some(w => w[0] === lead)) who[who.length - 1] = [lead, instName(lead)];
    const again = (S_, v, shift) => { list.querySelectorAll('.sty').forEach(b => { const on = b.dataset.id === S_.id; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('busy', on); }); box.classList.add('busy'); build(S_, v, true, shift).finally(() => box.classList.remove('busy')); };
    const list = h('div', { class: 'styles' }, [S, ...order.filter(x => x !== S).slice(0, 3)].map(x => h('button', { type: 'button', class: 'sty', 'data-id': x.id, style: { '--tile': x.color }, 'aria-pressed': String(x === S), onclick: () => again(x, x === S ? ++turn : 0) }, h('span', { class: 'tile', html: Catalog.icon(x.art) }), h('span', {}, h('b', {}, x.name), h('small', {}, x === S ? 'Tap for another version' : x.about)))));
    say.textContent = tr(S.name) + ', ' + Math.round(s.bpm) + ' bpm, ' + tr(NOTES[s.key] + ' ' + SCALE_NAMES[s.scale].toLowerCase()); face(); frame();
    box.replaceChildren(h('div', { class: 'mk-now' }, pp, h('div', {}, bar, h('div', { class: 'mk-line' }, say, clock))), h('section', { class: 'grp' }, h('h3', {}, 'Who carries the tune'), seg(who, lead, v => { lead = v; again(cur, turn); }, 'Who carries the tune')), h('section', { class: 'grp' }, h('h3', {}, 'Hear it another way'), list, btn('Other styles', 'dice', () => { order = [...order.slice(3), ...order.slice(0, 3)]; const y = box.parentElement.scrollTop; ready(); box.parentElement.scrollTop = y; }, 'wide')), first().map ? h('div', { class: 'inline fitrow' }, h('span', {}, 'Do the drums land in the wrong place?'), btn('Shift by one beat', '', () => again(cur, turn, true))) : null,
      h('div', { class: 'sfoot' }, h('p', { class: 'hint' }, 'Everything can be changed: each part, each note, each chord.'), h('div', { class: 'acts' }, btn('Fine-tune it', 'sliders', () => { after = 'tune'; shut(); }, 'solid'), btn('Save or share', 'share', () => { after = 'save'; shut(); })))); fit(); cancelAnimationFrame(raf); frame();
  }
  transport.on(() => { if (open) face(); }); build(null); return shut;
}

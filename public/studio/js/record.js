/* The recording screen: the bird flies along your melody as you make it. */
/* global Bird, Engine */
import { song, spb, NOTES } from './song.js';
import { openMic, pitchNow, MAX } from './recorder.js';
import { play, stop, click, context } from './player.js';
import { run } from './engine.js';
import { db, prefs, uid } from './db.js';
import { h, glyph, round, mmss, clamp, toggle } from './ui.js';

/* resolves to { take, info } or null. mode: 'tune' | 'beat' */
export function record({ mode = 'tune', at = 0, skip, words, whole } = {}) {
  return new Promise(resolve => {
    const s = song.now, others = s.tracks.some(t => !t.mute && t.id !== skip), first = !others; let mic, state = 'open', zero = 0, raf = 0, clicks = [], quiet = 0, trail = [], y = 0.5, mid = 57, over = 0, ended = false, sm = 0;
    const bird = Bird.make('fly pin'), cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }), msg = h('p', { class: 'say', role: 'status' }), time = h('span', { class: 'time' }), big = h('div', { class: 'count', 'aria-hidden': 'true' }), beats = h('div', { class: 'pulse', 'aria-hidden': 'true' }, Array.from({ length: s.beats }, () => h('i', {}))), note = h('span', { class: 'note' });
    const stopB = h('button', { class: 'stopbtn', type: 'button', 'aria-label': 'Stop recording', onclick: () => finish() }, h('i', {})), opts = h('div', { class: 'ropts' });
    const d = h('dialog', { class: 'recording', 'aria-label': 'Recording' }, cv, h('div', { class: 'flier' }, bird), h('header', {}, round('close', 'Cancel', () => leave(null)), h('div', { class: 'rt' }, time, note), h('span', { class: 'rspace' })), big, h('div', { class: 'low' }, msg, beats, opts, stopB)); document.body.append(d); d.showModal(); d.addEventListener('cancel', e => { e.preventDefault(); leave(null); }); d.addEventListener('keydown', e => { if (e.key === ' ' && !e.target.closest('.toggle')) { e.preventDefault(); if (state === 'rec') finish(); } });
    const fly = d.querySelector('.flier'), done = v => { if (ended) return; ended = true; cancelAnimationFrame(raf); clearTimeout(over); clicks.forEach(c => { try { c.stop(); } catch { /* played */ } }); if (mic) mic.close(); stop(); lock && lock.release && lock.release().catch(() => {}); d.classList.add('out'); setTimeout(() => { d.close(); d.remove(); resolve(v); }, 260); }; const leave = v => done(v); let lock; if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => {});
    const say = t => { if (msg.textContent !== t) msg.textContent = t; };
    const phones = () => prefs.get('phones', null) === true, hear = () => others && phones(), clickOn = () => prefs.get('click', false);
    const show = () => { opts.replaceChildren(...(others || clickOn() ? [toggle('Headphones on', phones(), v => { prefs.set('phones', v); restart(); }, others ? 'Hear the song while you sing' : 'Hear the beat while you sing')] : []), toggle('Keep a beat', clickOn(), v => { prefs.set('click', v); restart(); }, phones() ? 'Clicks at ' + Math.round(s.bpm) + ' a minute' : 'Flashes at ' + Math.round(s.bpm) + ' a minute, so the microphone hears only you')); };
    async function begin() {
      if (others && prefs.get('phones', null) === null) { state = 'ask'; stopB.hidden = beats.hidden = true; fly.style.transform = `translate3d(${d.clientWidth / 2 + 14}px,${d.clientHeight * 0.36}px,0)`; say('Are you wearing headphones?'); opts.replaceChildren(h('button', { class: 'btn solid', type: 'button', onclick: () => { prefs.set('phones', true); begin(); } }, h('span', { class: 'g', html: glyph('phones') }), 'Yes, play the song to me'), h('button', { class: 'btn', type: 'button', onclick: () => { prefs.set('phones', false); begin(); } }, 'No, just flash the beat')); return; }
      stopB.hidden = false; state = 'open'; say('Opening the microphone…'); show(); try { if (!mic) mic = await openMic(); } catch (e) { return fail(e); } if (ended) { mic.close(); return; } go();
    }
    function fail(e) { state = 'fail'; stopB.hidden = true; beats.hidden = true; opts.replaceChildren(h('button', { class: 'btn solid', type: 'button', onclick: () => leave(null) }, 'Back')); say(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'The microphone is blocked. Allow it for this site in your browser settings, then try again.' : e.name === 'NotFoundError' ? 'No microphone found. Plug one in, or add a recording instead.' : e.message === 'nomic' ? 'This browser can’t record here. Open the page over https, or add a recording instead.' : 'The microphone didn’t open. Close other apps that use it and try again.'); }
    function go() {
      const c = context(), q = spb(), timed = others || clickOn(); trail = []; mic.start(); clicks.forEach(k => { try { k.stop(); } catch { /* played */ } }); clicks = []; stop(true); beats.hidden = !timed; big.textContent = '';
      if (timed) { const t0 = c.currentTime + 0.15; zero = t0 + s.beats * q; for (let i = 0; i < s.beats; i++) clicks.push(click(t0 + i * q, i === 0)); if (clickOn() && phones()) for (let i = 0; i < MAX / q; i++) clicks.push(click(zero + i * q, i % s.beats === 0)); if (hear()) { play(at, { when: zero, mode: 'play-and-record', hold: true, once: true }); } } else zero = c.currentTime;
      state = 'rec'; draw();
    }
    const restart = () => { if (state === 'rec') { cancelAnimationFrame(raf); go(); } show(); };
    function draw() {
      raf = requestAnimationFrame(draw); const c = context(), t = c.currentTime - zero, q = spb(), dpr = Math.min(2, devicePixelRatio || 1), W = d.clientWidth, H = d.clientHeight; if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); } const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      if (!beats.hidden) { const k = Math.floor(t / q + 1e-3), on = ((k % s.beats) + s.beats) % s.beats, fr = t / q - Math.floor(t / q); [...beats.children].forEach((b, i) => { b.style.transform = `scale(${i === on ? 1.7 - fr * 0.7 : 1})`; b.classList.toggle('on', i === on); }); big.textContent = t < 0 ? String(Math.ceil(-t / q - 1e-3)) : ''; }
      time.textContent = t < 0 ? 'Get ready' : mmss(t); const p = mode === 'beat' ? { midi: NaN, level: mic.level } : pitchNow(mic.ring, mic.sr), sung = p.midi > 30; if (sung) { if (Math.abs(p.midi - sm) < 1.6) p.midi = sm += (p.midi - sm) * 0.4; else sm = p.midi; if (!trail.some(v => v[1] === v[1])) mid = p.midi; mid += clamp(p.midi - mid, -9, 9) * 0.006 + (Math.abs(p.midi - mid) > 11 ? (p.midi - mid) * 0.06 : 0); note.textContent = t < 0 ? '' : NOTES[((Math.round(p.midi) % 12) + 12) % 12]; }
      trail.push([c.currentTime, sung ? p.midi : NaN, p.level]); const px = W * (W > 700 ? 0.6 : 0.66), sp = Math.min(150, W * 0.24), top = H * 0.2, ht = H * 0.4, Y = m => top + ht * (0.5 - (m - mid) / 24); while (trail.length && c.currentTime - trail[0][0] > px / sp + 1) trail.shift();
      g.strokeStyle = 'rgba(6,51,46,.12)'; g.lineWidth = 1.5; const sc = Engine.SCALES[s.scale] || Engine.SCALES.major; if (mode === 'tune') for (let m = Math.ceil(mid - 12); m <= mid + 12; m++) if (sc.includes((((m - s.key) % 12) + 12) % 12)) { g.beginPath(); g.moveTo(0, Y(m)); g.lineTo(W, Y(m)); g.stroke(); }
      g.lineCap = g.lineJoin = 'round'; if (mode === 'tune') { g.strokeStyle = '#006A5B'; let pr = null; for (const v of trail) { const x = px - (c.currentTime - v[0]) * sp; if (v[1] === v[1]) { if (pr && Math.abs(pr[1] - v[1]) < 5) { g.lineWidth = 4 + Math.min(12, v[2] * 90); g.beginPath(); g.moveTo(pr[0], Y(pr[1])); g.lineTo(x, Y(v[1])); g.stroke(); } pr = [x, v[1]]; } else pr = null; } } else { g.fillStyle = '#006A5B'; for (const v of trail) { const x = px - (c.currentTime - v[0]) * sp, a = Math.min(ht * 0.8, v[2] * ht * 4); g.fillRect(x, top + ht / 2 - a / 2, 2.5, Math.max(2, a)); } }
      const ty = sung ? Y(p.midi) : mode === 'beat' ? top + ht / 2 - Math.min(60, p.level * 400) : Y(mid) + Math.sin(performance.now() / 700) * 8; y += (clamp(ty, H * 0.1, H * 0.66) - y) * 0.22; fly.style.transform = `translate3d(${px}px,${y}px,0)`; bird.fly({ flap: 135 - Math.min(72, p.level * 640), wave: Math.min(1, p.level * 9), pitch: clamp((y - ty) * 0.012, -0.5, 0.5) });
      quiet = p.level < 0.006 ? quiet + 1 : 0; say(t < 0 ? 'Ready…' : mic.peak > 0.985 ? 'That’s very loud. Move back a little.' : quiet > 200 ? 'I can’t hear you. Come closer to the microphone.' : mode === 'beat' ? 'Beatbox it: “boom”, “ts”, “ka”' : t < 4 ? (whole ? 'Sing, or hum, a verse and a chorus' : words ? 'Sing your words' : first ? 'Go on, hum or sing your tune' : 'Sing along') : whole && t < 10 ? 'Lovely. Keep going' : 'Tap the button when you’re done'); if (t > MAX) finish();
    }
    async function finish() {
      if (state !== 'rec') return; if (context().currentTime < zero + 0.3) { leave(null); return; } state = 'work'; cancelAnimationFrame(raf); const timed = others || clickOn(), r = mic.stop(timed ? zero : undefined, phones()); mic.close(); mic = null; stop(); clicks.forEach(c => { try { c.stop(); } catch { /* played */ } }); stopB.hidden = true; beats.hidden = true; opts.replaceChildren(); big.textContent = ''; say(mode === 'beat' ? 'Finding your beat…' : 'Listening back…'); d.classList.add('work');
      try { if (mode === 'beat') { const hits = await run('beatbox', r); if (hits.length < 3) return again('I didn’t catch a beat. Try short, clear sounds close to the microphone.'); return leave({ hits, timed }); } const got = await keep(r); if (!got) return again('I didn’t catch a tune. Hum a little louder, closer to the microphone.'); leave({ ...got, timed, heard: timed && hear() }); } catch { again('Something went wrong while listening back. Try once more.'); }
    }
    function again(t) { d.classList.remove('work'); state = 'fail'; say(t); opts.replaceChildren(h('button', { class: 'btn solid', type: 'button', onclick: () => begin() }, 'Try again'), h('button', { class: 'btn', type: 'button', onclick: () => leave(null) }, 'Cancel')); }
    begin();
  });
}
/* measure a take and store it */
export async function keep({ pcm, sr }) {
  const id = uid('take'), info = await run('analyse', { take: id, pcm, sr }); if (!info.key || !info.notes.length) return null; await db.put('takes', { id, pcm, sr, track: info.track, made: Date.now() }); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); return { take: id, info };
}

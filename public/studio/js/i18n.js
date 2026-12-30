/* The studio in other languages. Every screen is written in English; this layer swaps the words as they appear, so no other file has to know.
   The phrases live in tools/lang/phrases.txt and are packed by tools/lang/build.js. Anything marked translate="no" (names people typed) is left alone. */
import { prefs } from './db.js';
export const LANGS = [['en', 'English'], ['ml', 'മലയാളം'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்']];
const SKIP = 'script,style,[translate="no"]', ATTRS = ['aria-label', 'title', 'placeholder', 'aria-valuetext'], had = new WeakMap(), hadA = new WeakMap(); let words = null, forms = [], code = 'en', watch = null; const wait = [];
export const lang = () => code;
export const onLang = f => wait.push(f);
/* one phrase: the exact words, or a sentence with something in it, such as "Tempo set to 92 to match you" */
export function tr(s) {
  if (!words || !s || !/[A-Za-z]{2}|\d s$/.test(s)) return s; const k = s.trim(), hit = words[k]; if (hit) return s.replace(k, () => hit);
  for (const f of forms) { if (k.length <= f.min || !k.startsWith(f.a) || !k.endsWith(f.z)) continue; const m = k.match(f.re); if (m) return s.replace(k, () => f.to.replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1]))); }
  return s;
}
function text(n) { const was = had.get(n), en = was && was.out === n.data ? was.en : n.data, out = tr(en); if (out !== en) had.set(n, { en, out }); if (n.data !== out) n.data = out; }
function attrs(e) { for (const a of ATTRS) { const v = e.getAttribute(a); if (v === null) continue; const all = hadA.get(e) || {}, was = all[a], en = was && was.out === v ? was.en : v, out = tr(en); if (out !== en) { all[a] = { en, out }; hadA.set(e, all); } if (v !== out) e.setAttribute(a, out); } }
function walk(n) {
  if (n.nodeType === 3) { if (n.parentElement && !n.parentElement.closest(SKIP)) text(n); return; } if (n.nodeType !== 1 || n.closest(SKIP)) return; attrs(n);
  const w = document.createTreeWalker(n, 5, { acceptNode: x => x.nodeType === 1 && x.matches(SKIP) ? 2 : 1 }); while (w.nextNode()) { const x = w.currentNode; if (x.nodeType === 3) text(x); else attrs(x); }
}
export async function setLang(c, keep = true) {
  if (!LANGS.some(l => l[0] === c)) c = 'en'; if (c !== 'en') { const r = await fetch(new URL(`../lang/${c}.json`, import.meta.url)); if (!r.ok) throw new Error('lang'); words = await r.json(); } else words = null; code = c; if (keep) prefs.set('lang', c);
  forms = words ? Object.keys(words).filter(k => /\{\d\}/.test(k)).map(k => { const parts = k.split(/\{\d\}/); return { to: words[k], a: parts[0], z: parts[parts.length - 1], min: parts.join('').length, re: new RegExp('^' + parts.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$') }; }).sort((x, y) => y.min - x.min) : [];
  document.documentElement.lang = c; if (watch) { watch.disconnect(); watch = null; } walk(document.body); for (const f of wait) f(c);
  if (words) { watch = new MutationObserver(l => { for (const m of l) { if (m.type === 'characterData') walk(m.target); else if (m.type === 'attributes') { if (!m.target.closest(SKIP)) attrs(m.target); } else m.addedNodes.forEach(walk); } }); watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS }); }
}
/* the choice made before, or the phone's own language when it is one of these */
export const startLang = () => { const mine = (navigator.languages || []).map(l => l.slice(0, 2)).slice(0, 1).find(l => LANGS.some(x => x[0] === l)); return setLang(prefs.get('lang', mine || 'en'), false).catch(() => setLang('en', false)); };

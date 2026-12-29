/* Microphone in, 16-bit take out, lined up with the song. */
import { wake } from './player.js';
import { prefs } from './db.js';
let ready;
export const MAX = 120;
export async function openMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
  const c = await wake('play-and-record'), stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  if (ready === undefined) ready = c.audioWorklet ? c.audioWorklet.addModule('js/tap-worklet.js').then(() => true, () => false) : false; const modern = await ready;
  const src = c.createMediaStreamSource(stream), tap = modern ? new AudioWorkletNode(c, 'tap', { numberOfOutputs: 1, channelCount: 1 }) : oldTap(c), mute = c.createGain(); mute.gain.value = 0; src.connect(tap).connect(mute).connect(c.destination);
  const ring = new Float32Array(4096), set = stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings() : {}; let chunks = null, first = 0, level = 0, peak = 0;
  tap.port.onmessage = ({ data: { x, end } }) => { ring.copyWithin(0, 1024); ring.set(x, 3072); let e = 0; for (const v of x) { e += v * v; const a = Math.abs(v); if (a > peak) peak = a; } level = Math.sqrt(e / 1024); if (chunks) { if (!chunks.length) first = end - 1024; const y = new Int16Array(1024); for (let i = 0; i < 1024; i++) y[i] = Math.max(-1, Math.min(1, x[i])) * 32767; chunks.push(y); } };
  return {
    ring, sr: c.sampleRate, get level() { return level; }, get peak() { return peak; }, start() { chunks = []; peak = 0; },
    /* cut so that second 0 of the take is `zero` on the audio clock, as the singer heard it */
    stop(zero, heard = true) { const all = chunks || []; chunks = null; const sr = c.sampleRate, x = new Int16Array(all.length * 1024); all.forEach((b, i) => x.set(b, i * 1024)); if (zero === undefined) return { pcm: x, sr }; const late = (heard ? c.outputLatency || c.baseLatency || 0 : 0) + (set.latency || 0.012) + prefs.get('sync', 0) / 1000, cut = Math.round((zero + late) * sr) - first; if (cut >= 0) return { pcm: x.slice(cut), sr }; const y = new Int16Array(x.length - cut); y.set(x, -cut); return { pcm: y, sr }; },
    close() { tap.port.onmessage = null; src.disconnect(); tap.disconnect(); mute.disconnect(); stream.getTracks().forEach(t => t.stop()); wake('playback'); }
  };
}
/* for web views without audio worklets */
function oldTap(c) { const n = c.createScriptProcessor(1024, 1, 1); n.port = { onmessage: null }; n.onaudioprocess = e => { if (n.port.onmessage) n.port.onmessage({ data: { x: e.inputBuffer.getChannelData(0).slice(), end: Math.round(e.playbackTime * c.sampleRate) } }); }; return n; }
/* quick pitch reading for the screen while you sing */
export function pitchNow(x, sr) {
  const step = Math.max(1, Math.round(sr / 11025)), n = Math.floor(x.length / step), y = new Float32Array(n); let e = 0; for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < step; j++) s += x[i * step + j]; y[i] = s / step; e += y[i] * y[i]; } e = Math.sqrt(e / n); if (e < 0.004) return { midi: NaN, level: e };
  const r = sr / step, W = Math.min(420, n >> 1), lo = Math.floor(r / 1050), hi = Math.min(Math.ceil(r / 70), n - W - 1), o = n - W - hi; let cum = 0, best = -1; const d = new Float32Array(hi + 1); d[0] = 1;
  for (let t = 1; t <= hi; t++) { let s = 0; for (let i = 0; i < W; i++) { const v = y[o + i + hi - t] - y[o + i + hi]; s += v * v; } cum += s; d[t] = s * t / (cum + 1e-9); }
  for (let t = Math.max(2, lo); t < hi; t++) if (d[t] < 0.18) { while (t + 1 < hi && d[t + 1] < d[t]) t++; best = t; break; } if (best < 0) return { midi: NaN, level: e };
  const a = d[best - 1], b = d[best], c = d[best + 1], q = a - 2 * b + c, off = q > 1e-9 ? (a - c) / (2 * q) : 0; return { midi: 69 + 12 * Math.log2(r / (best + off) / 440), level: e };
}

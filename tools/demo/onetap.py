"""Renders the website's "sing it, get the song" demo: the demo singer goes in, one tap makes the song, nothing is touched afterwards.
Usage: python3 tools/demo/onetap.py      Needs Python Playwright with Chromium, and ffmpeg."""
import base64, functools, http.server, json, os, subprocess, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public')
STYLES, COLS, TAKE = ['filmsong', 'band', 'future'], 120, os.path.join(ROOT, 'demo/take.mp3')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
SING = """async () => {
  const R = await import('./js/record.js'), a = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch('../demo/take.mp3')).arrayBuffer());
  await hb.place(await R.keep({ pcm: Int16Array.from(a.getChannelData(0), v => v * 32767), sr: 44100 }), 0, false, null, true); hb.stop(); await hb.idle();
}"""
MAKE = """async ([style, cols]) => {
  const A = await import('./js/arrange.js'), P = await import('./js/player.js'), S = await import('./js/song.js'), dB = v => 10 * Math.log10(v + 1e-12);
  await A.wholeSong({ style, lead: 'voice' }); await hb.idle(); const s = hb.song.now, bars = hb.bars(), secs = S.len();
  /* one row for each player: where they play, and how loud */
  const rows = new Map(); for (const t of s.tracks) { const id = t.role === 'backing' ? 'backing' : t.inst; if (!rows.has(id)) rows.set(id, []); rows.get(id).push(t); }
  const map = []; for (const [id, T] of rows) {
    const sr = 11025, c = new OfflineAudioContext(2, Math.ceil(secs * sr), sr), g = P.graph(c); P.setMaster(g, false, true); g.master.disconnect(); g.master.connect(c.destination);
    for (const t of T) { P.setStrip(g, t, false); P.ride(g, t, 0, 0); P.place(g, t, 0, 0, secs, 0.004, await S.stemAt(t, sr)); }
    const b = await c.startRendering(), x = b.getChannelData(0), y = b.getChannelData(1), n = x.length / cols, E = Array.from({ length: cols }, (_, k) => { let e = 0, i = Math.floor(k * n); const z = Math.floor((k + 1) * n); for (; i < z; i++) e += x[i] * x[i] + y[i] * y[i]; return dB(e / n); }), top = Math.max(...E);
    map.push([id, E.map(v => Math.round(Math.max(0, Math.min(1, (v - top + 26) / 26)) * 9)).join('')]);
  }
  const r = await P.bounce(44100), n = r.channels[0].length, x = new Int16Array(n * 2), even = Engine.db2a(-14 - Engine.lufs(r.channels, 44100));
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) x[i * 2 + k] = Math.max(-1, Math.min(1, r.channels[k][i] * even)) * 32767;
  const u = new Uint8Array(x.buffer); let o = ''; for (let i = 0; i < u.length; i += 32768) o += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return [btoa(o), { id: style, name: Catalog.STYLES.find(q => q.id === style).name, secs: +secs.toFixed(2), parts: s.tracks.length, sections: s.sections.map(q => [q.name, +(q.at / bars).toFixed(4), +(q.n / bars).toFixed(4)]), rows: map }];
}"""
with sync_playwright() as p:
    g = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']).new_page(); g.set_default_timeout(180000); g.add_init_script("localStorage.setItem('hb.ideas', 'false')")
    g.goto(f'http://127.0.0.1:{srv.server_address[1]}/studio/'); g.click('text=Empty song'); g.wait_for_timeout(400); g.evaluate(SING); out = []
    for s in STYLES:
        wav, info = g.evaluate(MAKE, [s, COLS]); raw = tempfile.mktemp(suffix='.raw'); open(raw, 'wb').write(base64.b64decode(wav)); f = os.path.join(ROOT, f'demo/one-{s}.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', raw, '-b:a', '96k', '-map_metadata', '-1', f], check=True); os.remove(raw); out.append(info)
        print(s, info['secs'], 's', info['parts'], 'parts', len(info['rows']), 'players', os.path.getsize(f) // 1000, 'KB')
secs = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', TAKE], capture_output=True, text=True).stdout)
open(os.path.join(ROOT, 'demo/onetap.js'), 'w').write('/* Who plays when in the one-tap demo songs, measured by tools/demo/onetap.py. */\nwindow.ONETAP = ' + json.dumps({'sung': round(secs, 2), 'songs': out}, separators=(',', ':'), ensure_ascii=False) + ';\n')

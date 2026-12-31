/* The app on the Home Screen. Shared by the website and the studio: it knows who can still install it, and shows how.
   Android browsers have an install box of their own, but Chrome holds it back until someone has tapped and stayed for half a minute, and iPhones have none.
   So the button is there from the start: it opens the browser's box when there is one, and otherwise shows the steps for the phone in hand. */
const Install = (() => {
  const root = new URL('../', document.currentScript.src).href, ua = navigator.userAgent, mac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; /* an iPad calls itself a Mac */
  const ios = mac || /iPhone|iPad|iPod/.test(ua), hand = ios || /Android/.test(ua) || !!(navigator.userAgentData && navigator.userAgentData.mobile) || (navigator.maxTouchPoints > 0 && matchMedia('(pointer:coarse) and (hover:none)').matches);
  const app = matchMedia('(display-mode:standalone),(display-mode:minimal-ui)').matches || navigator.standalone === true || !!window.Capacitor;
  const boxed = /Instagram|FBAN|FBAV|FB_IAB|Barcelona|Snapchat|LinkedInApp|MicroMessenger|musical_ly|Bytedance|; wv\)/.test(ua) || (ios && !/Safari\//.test(ua)); /* a page opened inside a chat or social app */
  const KEY = 'hb.installed', note = v => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private window */ } }, noted = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  let offer = null, have = app || noted(), ready = false, box = null; const wait = [], shown = () => ready && hand && !have, tell = () => wait.forEach(f => f(shown())); const got = v => { have = v || app; note(have); tell(); };
  if (app) note(true);
  addEventListener('beforeinstallprompt', e => { if (!hand) return; e.preventDefault(); offer = e; if (have) got(false); if (box) box.offer(); }); /* only sent when the app is not there, so an old note is wrong */
  addEventListener('appinstalled', () => { offer = null; got(true); if (box) box.shut(); if ('serviceWorker' in navigator) navigator.serviceWorker.register(root + 'sw.js', { scope: root }).catch(() => {}); });
  /* Android can say whether the app is there already. A second is long enough to wait for the answer */
  Promise.race([Promise.resolve(hand && !have && navigator.getInstalledRelatedApps ? navigator.getInstalledRelatedApps() : []), new Promise(r => { setTimeout(r, 1000, []); })]).catch(() => []).then(l => { if (l && l.length) { have = true; note(true); } ready = true; tell(); });

  const G = { share: '<path d="M12 15V3.500M8 7l4-3.800L16 7M7 10.500H5.500V20.500h13V10.500H17"/>', add: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.500v7M8.500 12h7"/>', ok: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', menu: '<path d="M12 5.500v.01M12 12v.01M12 18.500v.01" stroke-width="3.400"/>', out: '<path d="M13.500 4.500h6v6M19 5l-8 8M10 6H5v13h13v-5"/>', down: '<path d="M12 3.500V15M7.500 11l4.500 4.500 4.500-4.500M4.500 20h15"/>' };
  const glyph = g => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${G[g]}</svg>`;
  const HOW = {
    ios: ['It gets its own icon, opens full screen and keeps working offline.', [['share', 'Tap Share in the browser’s bar. If it isn’t there, open the menu beside the address.'], ['add', 'Scroll down and tap “Add to Home Screen”.'], ['ok', 'Keep “Open as Web App” on if you see it, then tap “Add”.']]],
    menu: ['It gets its own icon, opens full screen and keeps working offline.', [['menu', 'Open your browser’s menu.'], ['add', 'Tap “Install app” or “Add to Home screen”.'], ['ok', 'Tap “Install”.']]],
    boxed: ['This page is open inside another app, and nothing can be installed from there.', [['menu', 'Open the menu at the top of this screen.'], ['out', 'Choose to open the page in your browser.'], ['down', 'Tap “Install app” there.']]],
  };
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; }, key = (x, c, f) => { const b = el('button', c, x); b.type = 'button'; b.onclick = f; return b; };
  async function copy(b) {
    let ok = true; try { await navigator.clipboard.writeText(location.href); } catch { const t = el('textarea'); t.value = location.href; t.readOnly = true; t.className = 'sr'; b.after(t); t.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove(); b.focus(); }
    b.textContent = ok ? 'Link copied' : 'That didn’t copy. Copy the address by hand.';
  }
  function steps(extra) {
    if (box) return; const d = el('dialog', 'getit'), kind = boxed ? 'boxed' : ios ? 'ios' : 'menu', [why, list] = HOW[kind], head = el('header'), img = el('img'), acts = el('div', 'gacts'), ol = el('ol'); img.src = root + 'brand/icon.svg'; img.alt = ''; img.width = img.height = 56; d.setAttribute('aria-labelledby', 'getit');
    const h = el('h2', '', 'Install the app'); h.id = 'getit'; h.tabIndex = -1; h.autofocus = true; const x = key('', 'gx', () => shut()); x.setAttribute('aria-label', 'Close'); x.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; head.append(img, h, x);
    for (const [g, t] of list) { const li = el('li'), i = el('i'); i.innerHTML = glyph(g); li.append(el('span', '', t), i); ol.append(li); }
    if (kind === 'boxed') acts.append(key('Copy the link', 'gbtn', e => copy(e.currentTarget))); else acts.append(key('I already have it', 'gbtn line', () => { got(true); shut(); }));
    d.append(head, el('p', '', why), ol); if (extra && kind === 'ios') d.append(el('p', 'gnote', extra)); d.append(acts);
    const shut = () => { if (!box) return; box = null; d.close(); d.remove(); }; d.addEventListener('cancel', e => { e.preventDefault(); shut(); }); d.addEventListener('click', e => { if (e.target === d) shut(); });
    box = { shut, offer() { if (!acts.querySelector('.now')) { const b = key('Install app', 'gbtn now', () => { shut(); ask(); }); acts.prepend(b); } } }; document.body.append(d); d.showModal(); if (offer) box.offer();
  }
  async function ask(extra) { if (!offer) { steps(extra); return; } const e = offer; offer = null; try { await e.prompt(); const c = await e.userChoice; if (c && c.outcome === 'accepted') got(true); } catch { steps(extra); } }
  return { ask, glyph, possible: hand && !app, get shown() { return shown(); }, on(f) { wait.push(f); f(shown()); } };
})();

/* Starter dashboardet. Lokalt finnes window.GARMIN_DATA allerede (data/dashboard-data.js).
   På GitHub Pages hentes data/dashboard-data.enc.json og dekrypteres med passordet,
   som bare finnes på PC-en og på denne enheten (lagret som avledet nøkkel i localStorage). */
'use strict';
(() => {
  const KEY = 'garmin.key';
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const tob64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

  async function fetchEnc() {
    const r = await fetch('data/dashboard-data.enc.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function deriveKey(pw, enc) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(enc.salt), iterations: enc.iter }, base, 256);
  }
  async function decrypt(rawKey, enc) {
    const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  function askPassword(enc, wrong) {
    return new Promise((resolve) => {
      const bg = document.getElementById('modal');
      document.getElementById('modal-title').textContent = 'Lås opp dashboardet';
      document.getElementById('modal-body').innerHTML =
        `<p>Dataene er kryptert. Skriv inn passordet fra <code>secret.json</code> på PC-en. Det huskes på denne enheten.</p>
         ${wrong ? '<p style="color:var(--red,#eb6263)">Feil passord.</p>' : ''}
         <form id="unlock-form"><input id="unlock-pw" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false"
           style="width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #333;background:#111;color:#efefef;font-size:16px"></form>`;
      const actions = document.getElementById('modal-actions');
      actions.innerHTML = '<button class="btn" type="submit" form="unlock-form">Lås opp</button>';
      bg.classList.add('show');
      const input = document.getElementById('unlock-pw');
      input.focus();
      document.getElementById('unlock-form').onsubmit = async (e) => {
        e.preventDefault();
        actions.querySelector('button').disabled = true;
        actions.querySelector('button').textContent = 'Låser opp …';
        const raw = await deriveKey(input.value.trim(), enc);
        try {
          const data = await decrypt(raw, enc);
          localStorage.setItem(KEY, tob64(raw));
          bg.classList.remove('show');
          resolve(data);
        } catch { resolve(askPassword(enc, true)); }
      };
    });
  }
  async function loadEncrypted() {
    const enc = await fetchEnc();
    const saved = localStorage.getItem(KEY);
    if (saved) { try { return await decrypt(b64(saved), enc); } catch { localStorage.removeItem(KEY); } }
    return askPassword(enc, false);
  }
  function startApp() {
    const s = document.createElement('script');
    s.src = 'assets/app.js';
    document.body.appendChild(s);
  }

  const local = location.protocol === 'file:' || ['127.0.0.1', 'localhost'].includes(location.hostname);
  if (window.GARMIN_DATA || local) { startApp(); return; }
  window.GARMIN_PAGES = true;
  window.GARMIN_RELOAD = async () => { window.GARMIN_DATA = await loadEncrypted(); };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  window.GARMIN_RELOAD().then(startApp, (e) => {
    document.querySelector('main').innerHTML = '<div class="banner"><div><b>Fikk ikke hentet data.</b> <span></span></div></div>';
    document.querySelector('main .banner span').textContent = String(e.message || e);
  });
})();

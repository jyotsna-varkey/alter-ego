(() => {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const stage = $('.stage');
  const screen = $('.screen');
  const boot = $('.boot');
  const desk = $('.desk');
  const foot = $('#foot');

  // ---------- Who is this device? ----------
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  function newToken() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let token = store.get('alterego.token');
  if (!token) { token = newToken(); store.set('alterego.token', token); }

  let party = { count: 0, names: [], closed: false, closesAt: null, me: null };
  let online = true;

  async function rpc(fn, args) {
    const cfg = window.ALTER_EGO;
    const res = await fetch(cfg.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error('server'), { code: 'server' });
    if (data.error) throw Object.assign(new Error(data.error), { code: data.error });
    return data;
  }

  async function refresh() {
    try { party = await rpc('ae_state', { p_token: token }); online = true; } catch (e) { online = false; }
    render();
  }

  // ---------- Scenery ----------
  function scatter() {
    const star = (size, left, top, delay) =>
      `<svg width="${size}" height="${size}" viewBox="0 0 10 10" style="left:${left}%;top:${top}px;animation-delay:-${delay}s"><path d="M5 0v10M0 5h10M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="#EEF1FF" stroke-width="0.9"/></svg>`;
    const stars = [[13, 82, 113, 2.5], [10, 76, 60, .6], [6, 80, 43, .8], [13, 25, 25, 1.3], [8, 57, 116, 2.6], [10, 32, 135, .1], [6, 55, 68, 3.4], [13, 88, 37, 3.9], [8, 39, 48, 3.1], [10, 27, 56, .1], [13, 12, 41, .7], [10, 41, 126, 3.5], [6, 33, 172, .3], [13, 50, 149, 1], [6, 88, 121, .3], [6, 5, 150, .7]];
    $('.stars').innerHTML = stars.map((s) => star(...s)).join('');
    const seed = (size, left, top, delay) =>
      `<svg width="${size}" height="${size}" viewBox="0 0 20 20" style="left:${left}%;top:${top}%;animation-delay:-${delay}s"><path d="M10 19V8M10 8L4 3M10 8l6-5M10 8H2M10 8h8M10 8L6 1M10 8l4-7" stroke="#F6E7C8" stroke-width="0.8" fill="none" opacity="0.85"/></svg>`;
    const seeds = [[18, 86, 30, 3.6], [18, 90, -10, 6.4], [14, 8, 20, 1.4], [22, 9, 45, 7.4], [18, 69, 0, 9.6], [18, 34, 55, 9], [22, 59, 28, 5.8]];
    $('.seeds').innerHTML = seeds.map((s) => seed(...s)).join('');
  }

  // ---------- Switching on ----------
  let noiseTimer = null;
  function startNoise() {
    const canvas = $('.noise');
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(canvas.width, canvas.height);
    noiseTimer = setInterval(() => {
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }, 45);
  }
  function stopNoise() { clearInterval(noiseTimer); }

  let booted = false;
  async function switchOn() {
    if (booted) return;
    booted = true;
    if (!calm) {
      screen.classList.add('tx');
      boot.classList.add('tear');
      startNoise();
      if (navigator.vibrate) { try { navigator.vibrate([18, 40, 18]); } catch (e) { /* ignore */ } }
      await wait(720);
      boot.classList.add('off');
      await wait(240);
      stopNoise();
    }
    boot.hidden = true;
    screen.classList.remove('tx');
    desk.hidden = false;
    desk.classList.add('on');
    stage.dataset.screen = 'desk';
    foot.textContent = '301 MATHURA APARTMENTS, SHANTI NAGAR';
    render();
  }

  // ---------- Windows ----------
  let current = null;
  function openWin(id, opts = {}) {
    $$('.win').forEach((w) => { w.hidden = true; w.classList.remove('jolt'); });
    current = id;
    if (!id) return;
    const win = $('#win-' + id);
    win.hidden = false;
    if (opts.jolt && !calm) win.classList.add('jolt');
    $$('.icons .hint').forEach((b) => b.classList.remove('hint'));
    if (id === 'identity') { $('#icon-identity').classList.remove('fresh'); renderIdentity(opts.reveal); }
    if (id === 'guests' || id === 'identity') refresh();
    if (id === 'rsvp' && !party.me) setTimeout(() => { const nm = $('#nm'); if (nm && !nm.value) nm.focus({ preventScroll: false }); }, 250);
    const body = $('.body', win);
    if (body) body.scrollTop = 0;
  }

  function closesLabel() {
    if (!party.closesAt) return 'when RSVPs close';
    const d = new Date(party.closesAt);
    return d.toLocaleString(undefined, { weekday: 'long' }) + ' at ' + d.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const firstName = (s) => String(s || '').trim().split(' ')[0];

  function fitEgo() {
    const el = $('#identity-body .ego');
    if (!el) return;
    let size = 76;
    el.style.fontSize = size + 'px';
    const room = el.parentElement.clientWidth - 26;
    while (size > 24 && el.scrollWidth > room) { size -= 3; el.style.fontSize = size + 'px'; }
  }

  let scrambleTimer = null;
  function scramble(el, text) {
    clearInterval(scrambleTimer);
    const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?#%&@';
    const started = Date.now();
    const total = 1500;
    const set = (t) => { el.textContent = t; el.dataset.text = t; };
    scrambleTimer = setInterval(() => {
      const done = Math.min(1, (Date.now() - started) / total);
      const fixed = Math.floor(done * text.length);
      let out = text.slice(0, fixed);
      for (let i = fixed; i < text.length; i++) out += text[i] === ' ' ? ' ' : glyphs[Math.floor(Math.random() * glyphs.length)];
      set(out);
      if (done >= 1) { clearInterval(scrambleTimer); set(text); }
    }, 55);
  }

  function renderIdentity(reveal) {
    const body = $('#identity-body');
    const title = $('#identity-title');
    const me = party.me;
    body.classList.toggle('dark', !!me);

    if (!me) {
      title.textContent = 'Alter Ego';
      body.innerHTML = `
        <span class="head-pix">No identity on file.</span>
        <p>You are still yourself. That can be fixed.</p>
        <button type="button" class="btn" data-open="rsvp">Open RSVP</button>`;
      return;
    }

    const who = esc(firstName(me.name).toUpperCase());
    const twist = me.changed ? '<span class="twist">PLOT TWIST: SOMEONE DROPPED OUT</span>' : '';

    if (me.status === 'assigned') {
      const ego = me.alterEgo.toUpperCase();
      title.textContent = 'Identity assigned';
      body.innerHTML = `
        ${twist}
        <span class="kicker">${who}, YOUR ALTER EGO IS</span>
        <span class="ego chrome gl" data-text="${esc(ego)}">${esc(ego)}</span>
        <p>Study them. Dress like them. Arrive in character, Sunday at 7.</p>
        <p class="small">${me.late
          ? 'You got in late, so you might be a double. If someone else shows up as them, out-do them.'
          : 'Keep it secret. Somebody is coming as you.'}</p>
        <button type="button" class="btn" data-close>OK</button>`;
      fitEgo();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitEgo);
      if (reveal && !calm) scramble($('.ego', body), ego);
    } else if (me.status === 'waiting') {
      title.textContent = 'Identity pending';
      body.innerHTML = `
        ${twist}
        <span class="kicker">${who}, YOU'RE IN</span>
        <span class="ego chrome gl" data-text="? ? ?">? ? ?</span>
        <p>${me.changed
          ? 'Your alter ego left the building. The machine will find you a new one'
          : 'You got here early, so the machine is saving you for last. Your alter ego unlocks'} ${esc(closesLabel())}.</p>
        <p class="small">Come back to this page then. Meanwhile, somebody may already be studying you.</p>
        <button type="button" class="btn" data-close>OK</button>`;
    } else {
      title.textContent = 'Identity pending';
      body.innerHTML = `
        <span class="kicker">${who}, AWKWARD</span>
        <p>Nobody else has RSVPed, so there is no one to become. Get the group in here.</p>
        <button type="button" class="btn" data-close>OK</button>`;
    }
  }

  function render() {
    const me = party.me;
    // Guests
    $('#guest-count').textContent = party.count;
    $('#guest-list').innerHTML = party.names.map((n) => `<li${me && me.name === n ? ' class="me"' : ''}>${esc(n)}</li>`).join('');
    $('#guest-note').textContent = !online
      ? 'The machine is offline. Try again in a minute.'
      : party.count ? 'Who became whom stays secret until the party.' : 'Nobody yet. Be the first to lose yourself.';
    // RSVP
    $('#rsvp-form').hidden = !!me;
    $('#rsvp-done').hidden = !me;
    if (me) $('#rsvp-name').textContent = firstName(me.name);
    $('#rsvp-note').textContent = party.closed
      ? 'The chain is locked, but latecomers still get someone to be.'
      : "You'll be one of us. Somebody will be you.";
    // Alter Ego icon
    $('#icon-identity').classList.toggle('locked', !me || me.status !== 'assigned');
    if (current === 'identity') renderIdentity(false);
  }

  const errors = {
    name: 'Type a name. Yours, ideally. 24 letters at most.',
    full: 'The house is full. Message the host.',
    server: 'The machine choked. Try again.',
  };

  async function submitRsvp(e) {
    e.preventDefault();
    const input = $('#nm');
    const err = $('#rsvp-err');
    const name = input.value.replace(/\s+/g, ' ').trim();
    err.hidden = true;
    if (!name) { err.textContent = errors.name; err.hidden = false; input.focus(); return; }
    input.blur();
    openWin('loading');
    const lines = ['Swapping identities…', 'Shredding your old self…', 'Consulting the group chat…', 'Sealing the envelope…'];
    let i = 0;
    const ticker = setInterval(() => { $('#loading-text').textContent = lines[++i % lines.length]; }, 620);
    try {
      const [data] = await Promise.all([rpc('ae_rsvp', { p_name: name, p_token: token }), wait(calm ? 300 : 2300)]);
      party = data; online = true;
      render();
      if (party.me && party.me.status !== 'assigned') $('#icon-identity').classList.add('fresh');
      openWin('identity', { jolt: true, reveal: true });
    } catch (ex) {
      openWin('rsvp');
      err.textContent = ex.code === 'taken'
        ? `There is already a ${name} in here. Add a last initial so the machine can tell you apart.`
        : errors[ex.code] || errors.server;
      err.hidden = false;
    } finally {
      clearInterval(ticker);
      $('#loading-text').textContent = lines[0];
    }
  }

  // ---------- Wiring ----------
  scatter();
  boot.addEventListener('click', switchOn);
  desk.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-open]');
    if (opener) return openWin(opener.dataset.open);
    if (e.target.closest('.close, [data-close]')) return openWin(null);
  });
  $('#rsvp-form').addEventListener('submit', submitRsvp);
  $('#restore').addEventListener('click', () => { $('#restore-msg').hidden = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current && current !== 'loading') openWin(null); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('resize', fitEgo);
  refresh();
})();

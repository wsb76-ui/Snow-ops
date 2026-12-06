var wakeLock = null;

function showView(name) {
  S.view = name;
  ['setup', 'pin', 'driver', 'office'].forEach(function (view) {
    var node = document.getElementById('view-' + view);
    if (node) node.hidden = view !== name;
  });
  if (name === 'office') renderOffice();
  if (name === 'driver') requestWake();
}

async function boot() {
  if ('serviceWorker' in navigator) {
    var scopeUrl = new URL('./', document.baseURI);
    navigator.serviceWorker.register(new URL('sw.js', scopeUrl).href, { scope: scopeUrl.href }).catch(function () {});
  }
  document.getElementById('photo-input').addEventListener('change', onPhoto);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      S.driver.backgroundedAt = Date.now();
    } else {
      requestWake();
      if (S.view === 'driver') pokeGps();
    }
  });
  window.addEventListener('resize', resizeMap);
  window.addEventListener('pageshow', function () { if (S.view === 'driver') pokeGps(); });
  var configured = window.SNOW_OPS_CONFIG && window.SNOW_OPS_CONFIG.apiUrl;
  S.apiUrl = (await kvGet('apiUrl')) || configured || '';
  S.pin = (await kvGet('pin')) || '';
  S.role = (await kvGet('role')) || '';
  await loadLocal();
  startSyncLoop();
  if (!S.apiUrl) return showSetup();
  if (!S.pin) return showPin();
  enterApp();
}

function showSetup() {
  var root = document.getElementById('view-setup');
  clearNode(root);
  root.appendChild(el('div', { class: 'pad' }, [
    el('h1', {}, ['Snow Ops']),
    el('p', {}, ['Paste the Apps Script web app address. It ends in /exec.']),
    el('label', { class: 'field' }, ['Web app address', el('input', { id: 'api-url', value: S.apiUrl || '', autocapitalize: 'off' })]),
    el('button', { class: 'done-btn', type: 'button', onclick: saveApiUrl }, ['Continue'])
  ]));
  showView('setup');
}

async function saveApiUrl() {
  try {
    S.apiUrl = normalizeApiUrl(valueOf('api-url'));
    await kvSet('apiUrl', S.apiUrl);
    showPin();
  } catch (err) { toast(err.message); }
}

function showPin() {
  var root = document.getElementById('view-pin');
  clearNode(root);
  var digits = '';
  var display = el('p', { class: 'big', id: 'pin-display' }, ['Enter PIN']);
  function paint() { display.textContent = digits ? '•'.repeat(digits.length) : 'Enter PIN'; }
  function press(n) {
    if (digits.length >= 8) return;
    digits += n;
    paint();
  }
  var keys = el('div', { class: 'pad-keys' });
  '123456789'.split('').forEach(function (n) {
    keys.appendChild(el('button', { type: 'button', onclick: function () { press(n); } }, [n]));
  });
  keys.appendChild(el('button', { type: 'button', onclick: function () { digits = digits.slice(0, -1); paint(); } }, ['⌫']));
  keys.appendChild(el('button', { type: 'button', onclick: function () { press('0'); } }, ['0']));
  keys.appendChild(el('button', { type: 'button', onclick: function () { submitPin(digits); } }, ['OK']));
  root.appendChild(el('div', { class: 'pad' }, [
    el('h1', {}, ['Snow Ops']),
    display,
    keys,
    el('label', { class: 'field' }, ['Or type a PIN', el('input', { id: 'pin-typed', inputmode: 'numeric' })]),
    el('button', { class: 'btn', type: 'button', onclick: function () { submitPin(valueOf('pin-typed') || digits); } }, ['Continue'])
  ]));
  showView('pin');
}

async function submitPin(pin) {
  S.pin = String(pin || '');
  if (!S.pin) return;
  if (!navigator.onLine) {
    var saved = await kvGet('pin');
    if (saved && saved === S.pin) {
      S.role = (await kvGet('role')) || 'driver';
      enterApp();
      return;
    }
    toast('Connect once to check this PIN.');
    return;
  }
  try {
    var result = await api('auth');
    S.role = result.role;
    await kvSet('pin', S.pin);
    await kvSet('role', S.role);
    await syncNow();
    enterApp();
  } catch (err) { toast(err.message); }
}

function enterApp() {
  if (S.role === 'admin') {
    showView('office');
  } else {
    startDriver();
  }
}

async function signOut() {
  S.pin = '';
  S.role = '';
  await kvDel('pin');
  await kvDel('role');
  showPin();
}

async function requestWake() {
  if (!navigator.wakeLock || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (err) {}
}

document.addEventListener('DOMContentLoaded', boot);

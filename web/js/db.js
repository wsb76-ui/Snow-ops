var S = {
  apiUrl: '',
  pin: '',
  role: '',
  settings: {},
  customers: [],
  properties: [],
  storms: [],
  visits: [],
  navApp: '',
  lastSyncedAt: '',
  pendingVisits: 0,
  pendingCustomers: 0,
  syncing: false,
  syncError: '',
  view: '',
  officeView: 'dash',
  dbp: null,
  driver: {
    geo: null,
    idle: null,
    selectedId: null,
    follow: true,
    watchId: null,
    backgroundedAt: null,
    lastFix: null,
    gpsError: '',
    offer: null,
    overlap: [],
    plow: false,
    salt: false,
    walks: false,
    stone: false
  }
};

function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    var r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

function openDb() {
  if (S.dbp) return S.dbp;
  S.dbp = new Promise(function (resolve, reject) {
    var req = indexedDB.open('snow-ops', 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      ['customers', 'properties', 'storms', 'visits', 'gpsPoints', 'photos'].forEach(function (name) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      });
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
  return S.dbp;
}

function txDone(tx) {
  return new Promise(function (resolve, reject) {
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error('aborted')); };
  });
}

async function kvGet(key) {
  var db = await openDb();
  return new Promise(function (resolve, reject) {
    var req = db.transaction('kv').objectStore('kv').get(key);
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}

async function kvSet(key, value) {
  var db = await openDb();
  var tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(value, key);
  await txDone(tx);
}

async function kvDel(key) {
  var db = await openDb();
  var tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').delete(key);
  await txDone(tx);
}

async function dbAll(store) {
  var db = await openDb();
  return new Promise(function (resolve, reject) {
    var req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = function () { resolve(req.result || []); };
    req.onerror = function () { reject(req.error); };
  });
}

async function dbPut(store, value) {
  var db = await openDb();
  var tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await txDone(tx);
}

async function dbReplace(store, rows) {
  var db = await openDb();
  var tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  rows.forEach(function (row) { tx.objectStore(store).put(row); });
  await txDone(tx);
}

function el(tag, attrs, children) {
  var node = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (key) {
    var value = attrs[key];
    if (key === 'class') node.className = value;
    else if (key.slice(0, 2) === 'on' && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value != null && value !== false) node.setAttribute(key, value);
  });
  (children || []).flat().forEach(function (child) {
    if (child == null || child === false) return;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return node;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function money(value) {
  var n = Number(value);
  if (!isFinite(n)) n = 0;
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}

function when(value) {
  if (!value) return '';
  var d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function toast(message) {
  var node = document.getElementById('toast');
  node.textContent = message;
  node.hidden = !message;
  clearTimeout(toast._t);
  if (message) toast._t = setTimeout(function () { node.hidden = true; }, 4200);
}

function customerById(id) {
  return S.customers.find(function (row) { return String(row.id) === String(id); }) || null;
}

function propertyById(id) {
  return S.properties.find(function (row) { return String(row.id) === String(id); }) || null;
}

function openStorm() {
  var open = S.storms.filter(function (storm) { return storm.status === 'open'; });
  open.sort(function (a, b) { return String(b.startedAt || '').localeCompare(String(a.startedAt || '')); });
  return open[0] || null;
}

function geofenceProperties() {
  var activeCustomers = {};
  S.customers.forEach(function (customer) {
    if (isActive(customer.active)) activeCustomers[String(customer.id)] = customer;
  });
  return S.properties.filter(function (property) {
    return isActive(property.active) && activeCustomers[String(property.customerId)] && hasCoordinate(property.lat) && hasCoordinate(property.lng);
  });
}

function routeProperties() {
  return sortByRoute(S.properties.filter(function (property) {
    return isActive(property.active) && showsOnRoute(customerById(property.customerId));
  }));
}

function stormVisits() {
  var storm = openStorm();
  if (!storm) return S.visits.filter(function (visit) { return !visit.stormId && visit.status !== 'void'; });
  return S.visits.filter(function (visit) {
    return String(visit.stormId) === String(storm.id) && visit.status !== 'void';
  });
}

function openVisitFor(propertyId) {
  return S.visits.find(function (visit) {
    return String(visit.propertyId) === String(propertyId) && visit.status === 'open';
  }) || null;
}

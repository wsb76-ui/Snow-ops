var syncTimer = null;

function startSyncLoop() {
  window.addEventListener('online', function () { syncNow(); });
  window.addEventListener('focus', function () { syncNow(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') syncNow();
  });
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(function () {
    if (navigator.onLine) syncNow();
  }, 45000);
}

async function refreshPending() {
  var visits = await dbAll('visits');
  var points = await dbAll('gpsPoints');
  var photos = await dbAll('photos');
  var customers = await dbAll('customers');
  var ids = {};
  visits.forEach(function (visit) {
    if (visit.syncStatus && visit.syncStatus !== 'synced') ids[visit.id] = true;
  });
  points.forEach(function (point) {
    if (point.syncStatus !== 'synced') ids[point.visitId] = true;
  });
  photos.forEach(function (photo) {
    if (photo.syncStatus !== 'synced') ids[photo.visitId] = true;
  });
  S.pendingVisits = Object.keys(ids).length;
  S.pendingCustomers = customers.filter(function (row) { return row.syncStatus && row.syncStatus !== 'synced'; }).length;
  var pins = (await dbAll('properties')).filter(function (row) { return row.pinSync === 'pending'; }).length;
  if (pins) S.pendingCustomers += pins;
}

async function syncNow() {
  if (S.syncing || !S.pin || !S.apiUrl || !navigator.onLine) {
    await refreshPending();
    if (typeof renderChrome === 'function') renderChrome();
    return;
  }
  S.syncing = true;
  S.syncError = '';
  if (typeof renderChrome === 'function') renderChrome();
  try {
    await flushNewStops();
    await flushPins();
    await flushVisits();
    await flushPoints();
    await flushPhotos();
    await refreshCache();
    S.lastSyncedAt = new Date().toISOString();
    await kvSet('lastSyncedAt', S.lastSyncedAt);
  } catch (err) {
    S.syncError = err.message || 'Sync failed.';
  } finally {
    S.syncing = false;
    await refreshPending();
    if (S.view === 'driver') renderDriver();
    else if (S.view === 'office' && typeof renderOffice === 'function') renderOffice();
    else if (typeof renderChrome === 'function') renderChrome();
  }
}

async function flushNewStops() {
  var customers = (await dbAll('customers')).filter(function (row) { return row.syncStatus === 'pending'; });
  for (var i = 0; i < customers.length; i++) {
    var customer = customers[i];
    var property = S.properties.find(function (row) { return String(row.customerId) === String(customer.id); });
    if (!property) property = (await dbAll('properties')).find(function (row) { return String(row.customerId) === String(customer.id); });
    if (!property) continue;
    var result = await api('upsertDriverStop', { customer: customer, property: property });
    customer.syncStatus = 'synced';
    property.syncStatus = 'synced';
    property.pinSync = 'synced';
    if (result.address) property.address = result.address;
    if (result.geocoded) property.addressNeedsGeocode = false;
    await dbPut('customers', customer);
    await dbPut('properties', property);
    replaceIn(S.customers, customer);
    replaceIn(S.properties, property);
  }
}

async function flushPins() {
  var properties = (await dbAll('properties')).filter(function (row) {
    return row.pinSync === 'pending' && row.syncStatus !== 'pending';
  });
  for (var i = 0; i < properties.length; i++) {
    var property = properties[i];
    var result = await api('setPin', { propertyId: property.id, lat: property.lat, lng: property.lng });
    var saved = result.property || property;
    saved.pinSync = 'synced';
    saved.syncStatus = 'synced';
    await dbPut('properties', saved);
    replaceIn(S.properties, saved);
  }
}

function visitPayload(visit) {
  return {
    id: visit.id,
    stormId: visit.stormId || '',
    propertyId: visit.propertyId,
    customerId: visit.customerId,
    source: visit.source || 'manual',
    arrivedAt: visit.arrivedAt,
    departedAt: visit.departedAt || '',
    timingUncertain: !!visit.timingUncertain,
    timingNote: visit.timingNote || '',
    plow: !!visit.plow,
    salt: !!visit.salt,
    walks: !!visit.walks,
    stone: !!visit.stone,
    saltAmount: visit.saltAmount || '',
    saltUnit: visit.saltUnit || '',
    servicesConfirmed: !!visit.servicesConfirmed,
    notes: visit.notes || '',
    arrivalLat: visit.arrivalLat,
    arrivalLng: visit.arrivalLng,
    arrivalAccuracy: visit.arrivalAccuracy,
    departureLat: visit.departureLat,
    departureLng: visit.departureLng,
    departureAccuracy: visit.departureAccuracy,
    createdAt: visit.createdAt
  };
}

async function flushVisits() {
  var pending = (await dbAll('visits')).filter(function (visit) { return visit.syncStatus !== 'synced'; });
  for (var i = 0; i < pending.length; i += 3) {
    var batch = pending.slice(i, i + 3);
    await api('upsertVisits', { visits: batch.map(visitPayload) });
    for (var j = 0; j < batch.length; j++) {
      batch[j].syncStatus = 'synced';
      await dbPut('visits', batch[j]);
      replaceIn(S.visits, batch[j]);
    }
  }
}

async function flushPoints() {
  var points = (await dbAll('gpsPoints')).filter(function (point) { return point.syncStatus !== 'synced'; });
  var visits = await dbAll('visits');
  var ready = {};
  visits.forEach(function (visit) { if (visit.syncStatus === 'synced') ready[visit.id] = true; });
  var queued = points.filter(function (point) { return ready[point.visitId]; });
  for (var i = 0; i < queued.length; i += 40) {
    var batch = queued.slice(i, i + 40);
    await api('appendGpsPoints', {
      points: batch.map(function (point) {
        return {
          id: point.id, visitId: point.visitId, lat: point.lat, lng: point.lng,
          accuracy: point.accuracy, recordedAt: point.recordedAt, seq: point.seq
        };
      })
    });
    for (var j = 0; j < batch.length; j++) {
      batch[j].syncStatus = 'synced';
      await dbPut('gpsPoints', batch[j]);
    }
  }
}

async function flushPhotos() {
  var photos = (await dbAll('photos')).filter(function (photo) { return photo.syncStatus !== 'synced'; });
  var visits = await dbAll('visits');
  var ready = {};
  visits.forEach(function (visit) { if (visit.syncStatus === 'synced') ready[visit.id] = true; });
  for (var i = 0; i < photos.length; i++) {
    var photo = photos[i];
    if (!ready[photo.visitId]) continue;
    var base64 = await blobToBase64(photo.blob);
    await api('uploadPhoto', {
      visitId: photo.visitId,
      photoClientId: photo.id,
      mimeType: photo.blob.type || 'image/jpeg',
      filename: photo.id + '.jpg',
      base64: base64
    });
    photo.syncStatus = 'synced';
    await dbPut('photos', photo);
  }
}

function blobToBase64(blob) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      var marker = text.indexOf('base64,');
      resolve(marker === -1 ? text : text.slice(marker + 7));
    };
    reader.onerror = function () { reject(reader.error); };
    reader.readAsDataURL(blob);
  });
}

async function refreshCache() {
  var data = await api('bootstrap');
  S.role = data.role || S.role;
  S.settings = data.settings || {};
  await kvSet('settings', S.settings);
  await kvSet('role', S.role);
  await mergeServer('customers', data.customers || []);
  await mergeServer('properties', data.properties || []);
  await mergeServer('storms', data.storms || []);
  var storm = openStorm();
  if (storm) {
    var listed = await api('listVisits', { stormId: storm.id });
    await mergeVisits(listed.visits || []);
  }
  if (S.driver.selectedId && !propertyById(S.driver.selectedId)) S.driver.selectedId = null;
}

async function mergeServer(store, rows) {
  var local = await dbAll(store);
  var pending = local.filter(function (row) {
    return (row.syncStatus && row.syncStatus !== 'synced') || row.pinSync === 'pending';
  });
  var pendingIds = {};
  pending.forEach(function (row) { pendingIds[row.id] = true; });
  var next = rows.filter(function (row) { return !pendingIds[row.id]; }).map(function (row) {
    row.syncStatus = 'synced';
    return row;
  });
  var all = next.concat(pending);
  await dbReplace(store, all);
  S[store] = all;
}

async function mergeVisits(remote) {
  var local = await dbAll('visits');
  var byId = {};
  local.forEach(function (visit) { byId[visit.id] = visit; });
  for (var i = 0; i < remote.length; i++) {
    var serverVisit = remote[i];
    var existing = byId[serverVisit.id];
    if (existing && existing.syncStatus && existing.syncStatus !== 'synced') continue;
    serverVisit.syncStatus = 'synced';
    byId[serverVisit.id] = serverVisit;
    await dbPut('visits', serverVisit);
  }
  S.visits = Object.keys(byId).map(function (id) { return byId[id]; });
}

function replaceIn(list, row) {
  var index = list.findIndex(function (item) { return item.id === row.id; });
  if (index === -1) list.push(row);
  else list[index] = row;
}

async function loadLocal() {
  S.customers = await dbAll('customers');
  S.properties = await dbAll('properties');
  S.storms = await dbAll('storms');
  S.visits = await dbAll('visits');
  S.settings = (await kvGet('settings')) || {};
  S.lastSyncedAt = (await kvGet('lastSyncedAt')) || '';
  S.navApp = (await kvGet('navApp')) || ( /iPad|iPhone|Macintosh/.test(navigator.userAgent) ? 'apple' : 'google');
  await refreshPending();
}

function geoOptions() {
  return {
    dwellMs: (Number(S.settings.exitDwellSeconds) || 45) * 1000,
    bufferM: Number(S.settings.exitBufferM) || 20,
    maxAccuracyM: Number(S.settings.maxAutoAccuracyM) || 65
  };
}

function accuracyChip(fix, error) {
  if (error) return { text: 'No GPS', level: 'bad', hint: error };
  if (!fix || !isFinite(Number(fix.accuracy))) return { text: 'No GPS', level: 'bad', hint: 'Waiting for a fix. Check the GLO 2 is on and paired.' };
  var meters = Math.round(Number(fix.accuracy));
  var maxAuto = Number(S.settings.maxAutoAccuracyM) || 65;
  var level = meters <= 15 ? 'good' : meters <= maxAuto ? 'ok' : 'bad';
  return {
    text: 'GPS ± ' + meters + ' m',
    level: level,
    hint: level === 'bad' ? 'GPS is weak. Check that the GLO 2 is on and paired.' : ''
  };
}

function waitingLabel() {
  var n = S.pendingVisits + S.pendingCustomers;
  if (!n) return 'Uploaded';
  if (S.pendingCustomers) return n + ' waiting to upload';
  return n + (n === 1 ? ' visit waiting to upload' : ' visits waiting to upload');
}

function renderChrome() {
  var bar = document.getElementById('driver-bar');
  var nav = document.getElementById('driver-nav');
  if (!bar || S.view !== 'driver') return;
  var storm = openStorm();
  var chip = accuracyChip(S.driver.lastFix, S.driver.gpsError);
  var stormBits = [];
  if (storm) {
    stormBits.push(storm.name || 'Storm');
    if (storm.snowfall) stormBits.push(storm.snowfall + ' in');
    if (storm.temperature) stormBits.push(storm.temperature + '°');
  }
  clearNode(bar);
  bar.appendChild(el('div', { class: 'grow' }, [
    el('strong', {}, [storm ? stormBits.join(' · ') : 'No storm on this iPad yet']),
    el('div', { class: 'muted' }, [S.lastSyncedAt ? 'Last synced ' + when(S.lastSyncedAt) : 'Not synced yet'])
  ]));
  bar.appendChild(el('span', { class: 'chip ' + chip.level }, [chip.text]));
  bar.appendChild(el('span', { class: 'chip' + (S.pendingVisits + S.pendingCustomers ? ' bad' : ' good') }, [waitingLabel()]));
  bar.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { syncNow(); } }, [S.syncing ? 'Syncing…' : 'Sync now']));
  clearNode(nav);
  nav.className = 'bottombar';
  nav.appendChild(el('button', { class: 'btn', type: 'button', onclick: openStopList }, ['Stops']));
  nav.appendChild(el('button', { class: 'btn', type: 'button', onclick: goNextStop }, ['Next stop']));
  nav.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { openAddCustomer(false); } }, ['Add customer']));
  nav.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: openDevice }, ['More']));
  if (chip.hint) {
    var hint = document.getElementById('gps-hint');
    if (!hint) {
      hint = el('div', { id: 'gps-hint', class: 'muted' });
      bar.appendChild(hint);
    }
    hint.textContent = chip.hint;
  }
}

function renderDriver() {
  renderChrome();
  renderArrival();
  updatePins();
  resizeMap();
}

function renderArrival() {
  var panel = document.getElementById('arrival');
  if (!panel) return;
  clearNode(panel);
  if (S.driver.overlap.length > 1) {
    panel.appendChild(el('p', { class: 'big' }, ['Two stops are here']));
    S.driver.overlap.forEach(function (id) {
      var property = propertyById(id);
      var customer = property && customerById(property.customerId);
      panel.appendChild(el('button', { class: 'stop-row', type: 'button', onclick: function () { chooseStop(id); } }, [
        (customer && customer.name) || (property && property.name) || 'Stop'
      ]));
    });
    return;
  }
  if (S.driver.offer && !S.driver.selectedId) {
    panel.appendChild(offerBlock());
  }
  var property = propertyById(S.driver.selectedId);
  if (!property) {
    panel.appendChild(el('p', { class: 'big' }, ['Waiting for the next stop']));
    panel.appendChild(el('p', { class: 'muted' }, ['When the truck enters a lot, that customer opens here. The route is saved on this iPad.']));
    if (S.driver.offer) panel.appendChild(offerBlock());
    return;
  }
  var customer = customerById(property.customerId);
  var visit = openVisitFor(property.id);
  panel.appendChild(el('p', { class: 'big' }, [(customer && customer.name) || property.name || 'Stop']));
  panel.appendChild(el('p', { class: 'addr' }, [property.address || 'Needs address/pin']));
  if (property.notes) panel.appendChild(el('p', { class: 'warn' }, [property.notes]));
  if (visit) panel.appendChild(el('p', { class: 'muted' }, [(visit.source === 'auto' ? 'Arrived ' : 'Started ') + when(visit.arrivedAt) + (visit.timingUncertain ? ' · time uncertain' : '')]));
  if (!hasCoordinate(property.lat) || isYes(property.needsPin)) {
    panel.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { setPinHere(property); } }, ['Set pin to where I am']));
  }
  var checks = el('div', { class: 'checks' }, [
    serviceButton('plow', 'PLOW', ''),
    serviceButton('salt', 'SALT', 'spread'),
    serviceButton('walks', 'WALKS', ''),
    serviceButton('stone', 'STONE', 'icy')
  ]);
  panel.appendChild(checks);
  panel.appendChild(el('button', { class: 'done-btn', type: 'button', onclick: confirmStop }, ['Done']));
  var tools = el('div', { class: 'row wrap' }, [
    el('button', { class: 'btn-small', type: 'button', onclick: function () { openNav(property); } }, ['Navigate']),
    visit ? el('button', { class: 'btn-small', type: 'button', onclick: function () { endVisit(visit); } }, ['End visit']) : null,
    el('button', { class: 'btn-small', type: 'button', onclick: function () { document.getElementById('photo-input').click(); } }, ['Photo'])
  ]);
  panel.appendChild(tools);
}

function serviceButton(key, label, sub) {
  return el('button', {
    type: 'button',
    class: 'check ' + key + (S.driver[key] ? ' on' : ''),
    role: 'checkbox',
    'aria-checked': S.driver[key] ? 'true' : 'false',
    onclick: function () {
      S.driver[key] = !S.driver[key];
      renderArrival();
    }
  }, [label, sub ? el('small', {}, [sub]) : null]);
}

function offerBlock() {
  return el('div', {}, [
    el('p', { class: 'big' }, ['New stop here?']),
    el('div', { class: 'row' }, [
      el('button', { class: 'btn', type: 'button', onclick: function () { openAddCustomer(true); } }, ['Add customer']),
      el('button', { class: 'btn-small', type: 'button', onclick: function () { S.driver.offer = null; renderArrival(); } }, ['Not now'])
    ])
  ]);
}

function selectStop(id, fromMap) {
  S.driver.selectedId = id;
  var visit = openVisitFor(id);
  S.driver.plow = !!(visit && visit.plow);
  S.driver.salt = !!(visit && visit.salt);
  S.driver.walks = !!(visit && visit.walks);
  S.driver.stone = !!(visit && visit.stone);
  var property = propertyById(id);
  if (fromMap && property) panToProperty(property);
  renderDriver();
}

function chooseStop(id) {
  var other = S.visits.find(function (visit) { return visit.status === 'open' && String(visit.propertyId) !== String(id); });
  if (other) endVisit(other, true);
  S.driver.overlap = [];
  var property = propertyById(id);
  var inside = property && S.driver.lastFix && hasCoordinate(property.lat) &&
    haversineMeters(S.driver.lastFix, property) <= (Number(property.radiusM) || 50);
  S.driver.geo = inside ? {
    phase: 'inside', propertyId: String(id), seenInside: true, leavingSinceMs: null, overlapIds: [], lastFixMs: S.driver.lastFix && S.driver.lastFix.atMs
  } : manualArm(id);
  if (!openVisitFor(id)) createVisit(property, S.driver.lastFix, 'manual', false, '');
  selectStop(id, true);
}

async function createVisit(property, fix, source, uncertain, note) {
  var storm = openStorm();
  var now = new Date().toISOString();
  var visit = {
    id: uuid(),
    stormId: storm ? storm.id : '',
    propertyId: property.id,
    customerId: property.customerId,
    status: 'open',
    source: source,
    arrivedAt: now,
    timingUncertain: !!uncertain,
    timingNote: note || '',
    plow: false,
    salt: false,
    walks: false,
    stone: false,
    servicesConfirmed: false,
    arrivalLat: fix ? fix.lat : '',
    arrivalLng: fix ? fix.lng : '',
    arrivalAccuracy: fix ? fix.accuracy : '',
    syncStatus: 'pending',
    createdAt: now
  };
  S.visits.push(visit);
  await dbPut('visits', visit);
  if (fix) await rememberPoint(visit.id, fix, true);
  await refreshPending();
  return visit;
}

async function confirmStop() {
  var property = propertyById(S.driver.selectedId);
  if (!property) {
    toast('Pick a stop first.');
    return;
  }
  var visit = openVisitFor(property.id);
  if (!visit) visit = await createVisit(property, S.driver.lastFix, 'manual', false, '');
  visit.plow = !!S.driver.plow;
  visit.salt = !!S.driver.salt;
  visit.walks = !!S.driver.walks;
  visit.stone = !!S.driver.stone;
  visit.servicesConfirmed = true;
  visit.syncStatus = 'pending';
  visit.updatedAt = new Date().toISOString();
  await dbPut('visits', visit);
  replaceIn(S.visits, visit);
  await refreshPending();
  renderDriver();
  syncNow();
}

async function endVisit(visit, silent) {
  var fix = S.driver.lastFix;
  visit.status = 'completed';
  visit.departedAt = new Date().toISOString();
  if (fix) {
    visit.departureLat = fix.lat;
    visit.departureLng = fix.lng;
    visit.departureAccuracy = fix.accuracy;
    await rememberPoint(visit.id, fix, true);
  }
  visit.syncStatus = 'pending';
  await dbPut('visits', visit);
  replaceIn(S.visits, visit);
  if (S.driver.geo && String(S.driver.geo.propertyId) === String(visit.propertyId)) S.driver.geo = manualDisarm();
  if (!silent) {
    await refreshPending();
    renderDriver();
    syncNow();
  }
}

async function setPinHere(property) {
  var fix = S.driver.lastFix;
  if (!fix) {
    toast('No GPS fix yet.');
    return;
  }
  property.lat = fix.lat;
  property.lng = fix.lng;
  property.needsPin = false;
  property.locationSource = 'gps';
  property.radiusM = property.radiusM || Number(S.settings.defaultRadiusM) || 50;
  if (!property.address) {
    property.address = gpsPlaceholder(fix.lat, fix.lng);
    property.addressNeedsGeocode = true;
  }
  property.pinSync = property.syncStatus === 'pending' ? 'synced' : 'pending';
  await dbPut('properties', property);
  replaceIn(S.properties, property);
  S.driver.geo = {
    phase: 'inside', propertyId: String(property.id), seenInside: true, leavingSinceMs: null, overlapIds: [], lastFixMs: fix.atMs
  };
  if (!openVisitFor(property.id)) await createVisit(property, fix, 'manual', false, '');
  selectStop(property.id, true);
  syncNow();
}

function openNav(property) {
  if (!property) return;
  if (!hasCoordinate(property.lat) && !property.address) {
    toast('This stop has no pin or address yet.');
    return;
  }
  var url = navUrl(S.navApp || 'apple', property);
  var link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function goNextStop() {
  var storm = openStorm();
  var next = nextUnfinishedProperty(routeProperties(), stormVisits(), storm && storm.id, S.driver.selectedId);
  if (!next) {
    toast('No unfinished stop on the route.');
    return;
  }
  selectStop(next.id, true);
}

function openStopList() {
  var body = el('div', {}, [el('h2', {}, ['Route'])]);
  var lastGroup = null;
  routeProperties().forEach(function (property) {
    var group = property.routeGroup === '' || property.routeGroup == null ? '' : String(property.routeGroup);
    if (group !== lastGroup) {
      lastGroup = group;
      body.appendChild(el('div', { class: 'group-label' }, [group ? 'Run ' + group : 'Unsorted']));
    }
    var customer = customerById(property.customerId);
    var visits = stormVisits().filter(function (visit) { return String(visit.propertyId) === String(property.id); });
    var state = visits.some(function (visit) { return visit.status === 'open'; }) ? 'Here' :
      visits.some(function (visit) { return visit.status === 'completed'; }) ? 'Done' : 'Not done';
    var pin = (!hasCoordinate(property.lat) || isYes(property.needsPin)) ? ' · Needs pin' : '';
    body.appendChild(el('button', { class: 'stop-row', type: 'button', onclick: function () { closeSheet(); selectStop(property.id, true); } }, [
      el('strong', {}, [(customer && customer.name) || property.name]),
      el('div', { class: 'muted' }, [(property.address || 'No address') + ' · ' + state + pin])
    ]));
  });
  if (!routeProperties().length) body.appendChild(el('p', {}, ['No route saved on this iPad yet. Connect to Wi-Fi once so it can download.']));
  openSheet(body);
}

function openAddCustomer(fromOffer) {
  var fix = (fromOffer && S.driver.offer) || S.driver.lastFix;
  if (!fix) {
    toast('Wait for a GPS fix, then add the customer.');
    return;
  }
  var same = true;
  var account = 'per_visit';
  var pay = { cash: false, venmo: false, check: false, card: false };
  var name = el('input', { id: 'add-name', autocomplete: 'organization', placeholder: 'Customer name' });
  var phone = el('input', { id: 'add-phone', inputmode: 'tel', placeholder: 'Phone' });
  var address = el('input', { id: 'add-address', value: gpsPlaceholder(fix.lat, fix.lng) });
  var bill = el('input', { id: 'add-bill', placeholder: 'Billing address' });
  var billWrap = el('label', { class: 'field', id: 'bill-wrap', hidden: true }, ['Billing address', bill]);
  var plow = el('input', { id: 'add-plow', inputmode: 'decimal', placeholder: '0' });
  var salt = el('input', { id: 'add-salt', inputmode: 'decimal', placeholder: '0' });
  var walks = el('input', { id: 'add-walks', inputmode: 'decimal', placeholder: '0' });
  var stone = el('input', { id: 'add-stone', inputmode: 'decimal', placeholder: 'Use the default' });
  var contractAmount = el('input', { id: 'add-contract', inputmode: 'decimal', placeholder: 'Season amount' });
  var log = true;
  var logBtn = el('button', { class: 'check on', type: 'button' }, ['Log this stop now']);
  logBtn.addEventListener('click', function () {
    log = !log;
    logBtn.classList.toggle('on', log);
  });
  function accountButton(value, label) {
    var button = el('button', { type: 'button', class: value === account ? 'on' : '' }, [label]);
    button.addEventListener('click', function () {
      account = value;
      button.parentElement.querySelectorAll('button').forEach(function (node) { node.classList.remove('on'); });
      button.classList.add('on');
    });
    return button;
  }
  var form = el('div', {}, [
    el('h2', {}, ['Add customer']),
    el('label', { class: 'field' }, ['Name', name]),
    el('label', { class: 'field' }, ['Phone', phone]),
    el('label', { class: 'field' }, ['Service address', address]),
    el('label', { class: 'row' }, [
      el('input', { type: 'checkbox', checked: true, onchange: function (event) {
        same = event.target.checked;
        billWrap.hidden = same;
      } }),
      'Billing address same as service'
    ]),
    billWrap,
    el('p', {}, ['Account']),
    el('div', { class: 'seg wrap' }, [
      accountButton('contract', 'Contract'),
      accountButton('per_visit', 'Per visit'),
      accountButton('call_in', 'Call-in')
    ]),
    el('p', {}, ['How they pay']),
    el('div', { class: 'checks' }, ['cash', 'venmo', 'check', 'card'].map(function (key) {
      var labels = { cash: 'Cash', venmo: 'Venmo', check: 'Check', card: 'Card/other' };
      var button = el('button', { type: 'button', class: 'check' }, [labels[key]]);
      button.addEventListener('click', function () {
        pay[key] = !pay[key];
        button.classList.toggle('on', pay[key]);
      });
      return button;
    })),
    el('label', { class: 'field' }, ['Plow price', plow]),
    el('label', { class: 'field' }, ['Salt / spread price', salt]),
    el('label', { class: 'field' }, ['Walks price', walks]),
    el('label', { class: 'field' }, ['Stone price, if not the default', stone]),
    el('label', { class: 'field' }, ['Contract amount, if seasonal', contractAmount]),
    logBtn,
    el('div', { class: 'checks' }, [
      serviceDraft('draft-plow', 'PLOW', ''),
      serviceDraft('draft-salt', 'SALT', 'spread'),
      serviceDraft('draft-walks', 'WALKS', ''),
      serviceDraft('draft-stone', 'STONE', 'icy')
    ]),
    el('button', { class: 'done-btn', type: 'button', onclick: function () { saveNewCustomer({ fix: fix, name: name, phone: phone, address: address, bill: bill, same: function () { return same; }, account: function () { return account; }, pay: pay, plow: plow, salt: salt, walks: walks, stone: stone, contractAmount: contractAmount, log: function () { return log; } }); } }, ['Save']),
    el('button', { class: 'btn-small', type: 'button', onclick: closeSheet }, ['Cancel'])
  ]);
  openSheet(form);
  name.focus();
}

function serviceDraft(id, label, sub) {
  var button = el('button', { type: 'button', class: 'check', id: id }, [label, sub ? el('small', {}, [sub]) : null]);
  button.addEventListener('click', function () {
    button.classList.toggle('on');
    button.setAttribute('aria-checked', button.classList.contains('on') ? 'true' : 'false');
  });
  return button;
}

async function saveNewCustomer(form) {
  var name = form.name.value.trim();
  if (!name) { toast('Enter a customer name.'); return; }
  var customerId = uuid();
  var propertyId = uuid();
  var account = form.account();
  var address = form.address.value.trim();
  var placeholder = gpsPlaceholder(form.fix.lat, form.fix.lng);
  var methods = Object.keys(form.pay).filter(function (key) { return form.pay[key]; }).join(',');
  var customer = {
    id: customerId,
    name: name,
    phone: form.phone.value.trim(),
    paymentMethods: methods,
    accountType: account,
    billingMode: account === 'contract' ? 'seasonal' : 'per_visit',
    contractCovers: account === 'contract' ? 'plow,salt,walks,stone' : 'none',
    seasonalAmount: account === 'contract' ? form.contractAmount.value : '',
    billingSameAsService: form.same(),
    billingAddress: form.same() ? '' : form.bill.value.trim(),
    season: S.settings.seasonLabel || seasonForDate(new Date().toISOString()),
    type: 'unknown',
    active: true,
    needsOfficeReview: true,
    createdBy: 'driver',
    syncStatus: 'pending',
    createdAt: new Date().toISOString()
  };
  var orders = routeProperties().map(function (property) { return Number(property.routeOrder); }).filter(function (n) { return isFinite(n); });
  var property = {
    id: propertyId,
    customerId: customerId,
    name: name,
    address: address,
    addressNeedsGeocode: !address || address === placeholder,
    lat: form.fix.lat,
    lng: form.fix.lng,
    radiusM: Number(S.settings.defaultRadiusM) || 50,
    locationSource: 'gps',
    needsPin: false,
    routeOrder: (orders.length ? Math.max.apply(null, orders) : 0) + 1,
    plowRate: form.plow.value,
    saltRate: form.salt.value,
    walksRate: form.walks.value,
    stoneRate: form.stone.value,
    active: true,
    syncStatus: 'pending',
    createdAt: customer.createdAt
  };
  S.customers.push(customer);
  S.properties.push(property);
  await dbPut('customers', customer);
  await dbPut('properties', property);
  S.driver.offer = null;
  S.driver.geo = { phase: 'inside', propertyId: propertyId, seenInside: true, leavingSinceMs: null, overlapIds: [], lastFixMs: form.fix.atMs };
  S.driver.plow = document.getElementById('draft-plow').classList.contains('on');
  S.driver.salt = document.getElementById('draft-salt').classList.contains('on');
  S.driver.walks = document.getElementById('draft-walks').classList.contains('on');
  S.driver.stone = document.getElementById('draft-stone').classList.contains('on');
  if (form.log()) {
    var visit = await createVisit(property, form.fix, 'manual', false, '');
    visit.plow = S.driver.plow;
    visit.salt = S.driver.salt;
    visit.walks = S.driver.walks;
    visit.stone = S.driver.stone;
    visit.servicesConfirmed = true;
    await dbPut('visits', visit);
    replaceIn(S.visits, visit);
  }
  closeSheet();
  selectStop(propertyId, true);
  syncNow();
}

function openDevice() {
  function navButton(value, label) {
    var button = el('button', { type: 'button', class: S.navApp === value ? 'on' : '' }, [label]);
    button.addEventListener('click', async function () {
      S.navApp = value;
      await kvSet('navApp', value);
      openDevice();
    });
    return button;
  }
  openSheet(el('div', {}, [
    el('h2', {}, ['This iPad']),
    el('p', {}, ['Navigation app']),
    el('div', { class: 'seg' }, [navButton('apple', 'Apple Maps'), navButton('waze', 'Waze'), navButton('google', 'Google Maps')]),
    el('p', { class: 'muted' }, ['Navigate opens that app. Split View keeps this screen awake beside it.']),
    el('button', { class: 'btn', type: 'button', onclick: function () { S.driver.follow = true; if (S.driver.lastFix) updateTruck(S.driver.lastFix); closeSheet(); } }, ['Follow the truck']),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { signOut(); } }, ['Sign out']),
    el('button', { class: 'btn-small', type: 'button', onclick: closeSheet }, ['Close'])
  ]));
}

function openSheet(node) {
  var sheet = document.getElementById('sheet');
  var panel = document.getElementById('sheet-panel');
  clearNode(panel);
  panel.appendChild(node);
  sheet.hidden = false;
}

function closeSheet() {
  document.getElementById('sheet').hidden = true;
}

async function rememberPoint(visitId, fix, force) {
  var all = await dbAll('gpsPoints');
  var mine = all.filter(function (point) { return point.visitId === visitId; });
  if (!force && mine.length >= 150) return;
  var last = mine[mine.length - 1];
  var minMs = (Number(S.settings.gpsMinSampleSeconds) || 15) * 1000;
  if (!force && last) {
    var moved = haversineMeters(last, fix);
    if (fix.atMs - new Date(last.recordedAt).getTime() < minMs && moved < 10) return;
  }
  await dbPut('gpsPoints', {
    id: uuid(),
    visitId: visitId,
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
    recordedAt: new Date(fix.atMs || Date.now()).toISOString(),
    seq: mine.length + 1,
    syncStatus: 'pending'
  });
}

function startDriver() {
  if (!S.driver.geo) {
    var open = S.visits.find(function (visit) { return visit.status === 'open'; });
    S.driver.geo = open ? {
      phase: 'inside', propertyId: String(open.propertyId), seenInside: true, leavingSinceMs: null, overlapIds: [], lastFixMs: null
    } : initialGeoState();
    S.driver.idle = initialIdleState();
    if (open) S.driver.selectedId = open.propertyId;
  }
  showView('driver');
  ensureMap();
  renderDriver();
  startWatch();
  requestWake();
  resizeMap();
}

function startWatch() {
  if (!navigator.geolocation) {
    S.driver.gpsError = 'This browser has no location service.';
    renderChrome();
    return;
  }
  if (S.driver.watchId != null) navigator.geolocation.clearWatch(S.driver.watchId);
  S.driver.watchId = navigator.geolocation.watchPosition(onFix, onGpsError, {
    enableHighAccuracy: true,
    maximumAge: 2000,
    timeout: 25000
  });
}

function pokeGps() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(onFix, onGpsError, {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 12000
  });
  startWatch();
}

function onGpsError(err) {
  S.driver.gpsError = err && err.code === 1 ? 'Location is blocked. Allow Location While Using.' : 'No GPS fix.';
  renderChrome();
}

async function onFix(pos) {
  var fix = {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
    atMs: pos.timestamp || Date.now()
  };
  S.driver.lastFix = fix;
  S.driver.gpsError = '';
  var backgrounded = S.driver.backgroundedAt;
  var step = reduceGps(S.driver.geo || initialGeoState(), fix, geofenceProperties(), geoOptions());
  S.driver.geo = step.state;
  for (var i = 0; i < step.events.length; i++) {
    await applyGeoEvent(step.events[i], fix, backgrounded);
  }
  if (backgrounded) S.driver.backgroundedAt = null;
  var open = S.visits.find(function (visit) { return visit.status === 'open'; });
  if (open) await rememberPoint(open.id, fix, false);
  var inside = S.driver.geo.phase === 'inside' || S.driver.geo.phase === 'leaving';
  var idle = reduceIdle(S.driver.idle || initialIdleState(), fix, inside || S.driver.overlap.length > 0 || !document.getElementById('sheet').hidden, {
    dwellMs: (Number(S.settings.newStopDwellSeconds) || 45) * 1000,
    resetM: 40,
    maxAccuracyM: Number(S.settings.maxAutoAccuracyM) || 65
  });
  S.driver.idle = idle.state;
  if (idle.prompt) S.driver.offer = { lat: fix.lat, lng: fix.lng, atMs: fix.atMs, accuracy: fix.accuracy };
  updateTruck(fix);
  renderDriver();
}

async function applyGeoEvent(event, fix, backgrounded) {
  if (event.type === 'overlap') {
    S.driver.overlap = event.propertyIds || [];
    return;
  }
  if (event.type !== 'enter' && event.type !== 'exit') return;
  var boundary = recoverBoundary(backgrounded, fix.atMs, Date.now());
  var whenIso = new Date(boundary.atMs).toISOString();
  var note = '';
  if (boundary.uncertain) {
    note = event.type === 'enter'
      ? 'Start time is when the screen woke. The stop was reached while this app was in the background.'
      : 'End time is when the screen woke. The truck left while this app was in the background.';
  }
  if (event.type === 'enter') {
    S.driver.overlap = [];
    var property = propertyById(event.propertyId);
    if (!property) return;
    if (!openVisitFor(property.id)) {
      var visit = await createVisit(property, fix, 'auto', boundary.uncertain, note);
      visit.arrivedAt = whenIso;
      await dbPut('visits', visit);
      replaceIn(S.visits, visit);
    }
    S.driver.plow = false;
    S.driver.salt = false;
    S.driver.walks = false;
    S.driver.stone = false;
    S.driver.selectedId = property.id;
  }
  if (event.type === 'exit') {
    var leaving = openVisitFor(event.propertyId);
    if (leaving) {
      leaving.status = 'completed';
      leaving.departedAt = whenIso;
      leaving.timingUncertain = leaving.timingUncertain || boundary.uncertain;
      if (note) leaving.timingNote = (leaving.timingNote ? leaving.timingNote + ' ' : '') + note;
      leaving.departureLat = fix.lat;
      leaving.departureLng = fix.lng;
      leaving.departureAccuracy = fix.accuracy;
      leaving.syncStatus = 'pending';
      await dbPut('visits', leaving);
      replaceIn(S.visits, leaving);
      await rememberPoint(leaving.id, fix, true);
      syncNow();
    }
  }
}

async function onPhoto(event) {
  var file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  var visit = openVisitFor(S.driver.selectedId);
  if (!visit) {
    toast('Open a stop before adding a photo.');
    return;
  }
  var blob = await compressPhoto(file);
  var id = uuid();
  await dbPut('photos', { id: id, visitId: visit.id, blob: blob, syncStatus: 'pending' });
  visit.photoClientId = id;
  visit.syncStatus = visit.syncStatus === 'synced' ? 'synced' : 'pending';
  await dbPut('visits', visit);
  await refreshPending();
  renderChrome();
  toast('Photo saved on this iPad.');
  syncNow();
}

function compressPhoto(file) {
  return new Promise(function (resolve) {
    var image = new Image();
    var url = URL.createObjectURL(file);
    image.onload = function () {
      var max = 1280;
      var scale = Math.min(1, max / Math.max(image.width, image.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        URL.revokeObjectURL(url);
        resolve(blob || file);
      }, 'image/jpeg', 0.72);
    };
    image.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
    image.src = url;
  });
}

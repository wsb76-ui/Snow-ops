/* Generated from src/Logic.gs by scripts/build-logic.js. Do not edit. */
/**
 * Pure pricing, geofence, import, and navigation helpers.
 * No SpreadsheetApp / Maps / DOM calls. The same file runs in Apps Script,
 * in the browser (classic script), and in Node tests.
 *
 * Import columns: extend IMPORT_ALIASES when the old spreadsheet shows up.
 * Match is on the normalized header text, so "Customer Name" and "customer_name"
 * both hit the name field. Unknown columns are kept on the customer notes.
 */

var IMPORT_ALIASES = {
  name: ['name', 'customer', 'customer name', 'account', 'account name', 'client', 'client name'],
  phone: ['phone', 'telephone', 'mobile', 'cell', 'phone number', 'cell phone'],
  email: ['email', 'e-mail', 'email address'],
  address: ['address', 'service address', 'street', 'property address', 'location', 'street address', 'service addr'],
  billingAddress: ['billing address', 'bill to', 'mailing address', 'billing addr', 'invoice address'],
  type: ['type', 'category', 'customer type', 'kind'],
  accountType: ['account type', 'billing type', 'plan', 'contract type'],
  plowRate: ['plow', 'plow price', 'plow rate', 'plow $', 'price', 'push price'],
  saltRate: ['salt', 'salt price', 'salt rate', 'salt $', 'spread price', 'spread rate'],
  seasonalAmount: ['season amount', 'seasonal amount', 'contract amount', 'season price', 'contract price', 'season total'],
  installmentCount: ['installments', 'installment count', 'payments'],
  firstInstallmentDate: ['first installment', 'first due', 'installment start'],
  contractCovers: ['covers', 'contract covers', 'included', 'included services'],
  notes: ['notes', 'note', 'comments', 'comment', 'gate', 'gate code', 'instructions'],
  season: ['season', 'year', 'season year'],
  active: ['active', 'status', 'inactive'],
  radiusM: ['radius', 'geofence', 'radius m', 'radius meters'],
  routeOrder: ['route', 'route order', 'route_order', 'stop order', 'order', 'seq', 'stop'],
  routeGroup: ['route group', 'route_group', 'run'],
  lat: ['lat', 'latitude'],
  lng: ['lng', 'lon', 'long', 'longitude'],
  propertyName: ['property', 'property name', 'site', 'site name', 'lot'],
  walksRate: ['walks price', 'walks rate', 'walks $', 'sidewalk price', 'sidewalk rate'],
  stoneRate: ['stone price', 'stone rate', 'aggregate price', 'aggregate rate'],
  paymentMethods: ['payment', 'payment method', 'payment methods', 'pay method'],
  billingEmails: ['billing email', 'billing emails', 'invoice email', 'invoice emails']
};

function isYes(value) {
  return value === true || value === 'TRUE' || value === 'true' || value === 1 || value === '1' ||
    String(value).toLowerCase() === 'yes';
}

function isActive(value) {
  if (value === '' || value == null) return true;
  if (value === true) return true;
  var s = String(value).trim().toLowerCase();
  if (s === 'true' || s === 'active' || s === 'yes' || s === 'y' || s === '1') return true;
  if (s === 'false' || s === 'inactive' || s === 'hidden' || s === 'no' || s === 'n' || s === '0') return false;
  return true;
}

function coordOrBlank(value) {
  if (value === '' || value == null) return '';
  if (typeof value === 'string' && String(value).trim() === '') return '';
  var n = Number(value);
  return isFinite(n) ? n : '';
}

function hasCoordinate(value) {
  return coordOrBlank(value) !== '';
}

function roundMoney(value) {
  var n = Number(value);
  if (!isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function moneyNumber(value) {
  if (value === '' || value == null) return '';
  var n = Number(String(value).replace(/[$,]/g, '').trim());
  if (!isFinite(n)) return '';
  return roundMoney(n);
}

function splitMoney(total, count) {
  var n = parseInt(count, 10);
  if (!isFinite(n) || n < 1) return [];
  var cents = Math.round((Number(total) || 0) * 100);
  var base = Math.floor(cents / n);
  var rem = cents - base * n;
  var out = [];
  for (var i = 0; i < n; i++) {
    out.push((base + (i === n - 1 ? rem : 0)) / 100);
  }
  return out;
}

function dateKey(value) {
  if (!value) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    var y = value.getFullYear();
    var m = value.getMonth() + 1;
    var d = value.getDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  var s = String(value).trim();
  var iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  return '';
}

function inDateRange(value, start, end) {
  var d = dateKey(value);
  var a = dateKey(start);
  var b = dateKey(end);
  if (!d || !a || !b) return false;
  return d >= a && d <= b;
}

function addMonthsIso(isoDate, months) {
  var key = dateKey(isoDate);
  if (!key) return '';
  var parts = key.split('-');
  var y = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  var d = parseInt(parts[2], 10);
  var target = new Date(Date.UTC(y, m - 1 + months, 1));
  var last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  var day = Math.min(d, last);
  target.setUTCDate(day);
  return target.toISOString().slice(0, 10);
}

function seasonForDate(value) {
  var key = dateKey(value);
  var y;
  var month;
  if (key) {
    y = parseInt(key.slice(0, 4), 10);
    month = parseInt(key.slice(5, 7), 10);
  } else {
    var now = new Date();
    y = now.getFullYear();
    month = now.getMonth() + 1;
  }
  if (month >= 8) return y + '-' + (y + 1);
  return (y - 1) + '-' + y;
}

function haversineMeters(a, b) {
  var R = 6371000;
  var toRad = Math.PI / 180;
  var lat1 = Number(a.lat) * toRad;
  var lat2 = Number(b.lat) * toRad;
  var dLat = (Number(b.lat) - Number(a.lat)) * toRad;
  var dLng = (Number(b.lng) - Number(a.lng)) * toRad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function initialGeoState() {
  return {
    phase: 'outside',
    propertyId: null,
    leavingSinceMs: null,
    seenInside: false,
    overlapIds: [],
    lastFixMs: null
  };
}

function cloneGeo(state) {
  var s = state || initialGeoState();
  return {
    phase: s.phase || 'outside',
    propertyId: s.propertyId == null ? null : String(s.propertyId),
    leavingSinceMs: s.leavingSinceMs == null ? null : s.leavingSinceMs,
    seenInside: !!s.seenInside,
    overlapIds: (s.overlapIds || []).slice(),
    lastFixMs: s.lastFixMs == null ? null : s.lastFixMs
  };
}

function propertyRadius(property) {
  var r = Number(property && property.radiusM);
  if (!isFinite(r) || r <= 0) return 50;
  return r;
}

function activeProperties(properties) {
  var out = [];
  (properties || []).forEach(function (p) {
    if (!p || p.id == null || p.id === '') return;
    if (!isActive(p.active)) return;
    if (!hasCoordinate(p.lat) || !hasCoordinate(p.lng)) return;
    out.push(p);
  });
  return out;
}

/**
 * Geofence step.
 * Enter when a good fix is inside one radius.
 * Leave only after the fix stays beyond radius + buffer for dwellMs.
 * A point back inside the buffer cancels the leave, so GPS jitter does not split a visit.
 * Weak accuracy freezes the leave timer and does not enter or leave.
 * Two fences at once do not auto-enter; the caller shows a chooser.
 * A manually armed stop (seenInside false) does not auto-close until a good fix has been inside it.
 */
function reduceGps(state, fix, properties, options) {
  var opt = options || {};
  var dwellMs = Number(opt.dwellMs);
  if (!isFinite(dwellMs)) dwellMs = 45000;
  var bufferM = Number(opt.bufferM);
  if (!isFinite(bufferM)) bufferM = 20;
  var maxAcc = Number(opt.maxAccuracyM);
  if (!isFinite(maxAcc)) maxAcc = 65;
  var next = cloneGeo(state);
  var events = [];

  if (!fix || !isFinite(Number(fix.lat)) || !isFinite(Number(fix.lng)) || !isFinite(Number(fix.atMs))) {
    events.push({ type: 'weak_gps', reason: 'no_fix' });
    return { state: next, events: events };
  }

  var acc = Number(fix.accuracy);
  var weak = !isFinite(acc) || acc < 0 || acc > maxAcc;
  if (weak) {
    if (next.phase === 'leaving' && next.leavingSinceMs != null && next.lastFixMs != null && fix.atMs > next.lastFixMs) {
      next.leavingSinceMs += fix.atMs - next.lastFixMs;
    }
    next.lastFixMs = fix.atMs;
    events.push({ type: 'weak_gps', accuracy: acc });
    return { state: next, events: events };
  }

  var list = activeProperties(properties);

  function distTo(p) {
    return haversineMeters({ lat: Number(fix.lat), lng: Number(fix.lng) }, { lat: Number(p.lat), lng: Number(p.lng) });
  }

  var hits = list.filter(function (p) {
    return distTo(p) <= propertyRadius(p);
  });

  var tracked = null;
  if (next.propertyId) {
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(next.propertyId)) tracked = list[i];
    }
  }

  next.lastFixMs = fix.atMs;

  if (next.phase === 'inside' || next.phase === 'leaving') {
    if (!tracked) {
      events.push({ type: 'exit', propertyId: next.propertyId, atMs: fix.atMs, reason: 'missing_property' });
      var missingId = next.propertyId;
      next = initialGeoState();
      next.lastFixMs = fix.atMs;
      return finishExit_(next, events, hits, missingId, fix);
    }
    var distance = distTo(tracked);
    var radius = propertyRadius(tracked);
    if (distance <= radius + bufferM) {
      if (distance <= radius) next.seenInside = true;
      next.phase = 'inside';
      next.leavingSinceMs = null;
      next.overlapIds = hits.map(function (p) { return String(p.id); });
      events.push({ type: 'inside', propertyId: next.propertyId });
      return { state: next, events: events };
    }
    if (!next.seenInside) {
      events.push({ type: 'holding', propertyId: next.propertyId, reason: 'not_seen_inside' });
      return { state: next, events: events };
    }
    if (next.phase !== 'leaving') {
      next.phase = 'leaving';
      next.leavingSinceMs = fix.atMs;
      events.push({ type: 'leaving', propertyId: next.propertyId });
      return { state: next, events: events };
    }
    var since = next.leavingSinceMs == null ? fix.atMs : next.leavingSinceMs;
    if (fix.atMs - since >= dwellMs) {
      var leftId = next.propertyId;
      events.push({ type: 'exit', propertyId: leftId, atMs: fix.atMs, reason: 'dwell' });
      next = initialGeoState();
      next.lastFixMs = fix.atMs;
      return finishExit_(next, events, hits, leftId, fix);
    }
    events.push({ type: 'leaving', propertyId: next.propertyId });
    return { state: next, events: events };
  }

  next.overlapIds = hits.map(function (p) { return String(p.id); });
  if (hits.length === 1) {
    next.phase = 'inside';
    next.propertyId = String(hits[0].id);
    next.leavingSinceMs = null;
    next.seenInside = true;
    next.overlapIds = [];
    events.push({ type: 'enter', propertyId: next.propertyId, atMs: fix.atMs });
    return { state: next, events: events };
  }
  if (hits.length > 1) {
    events.push({ type: 'overlap', propertyIds: next.overlapIds.slice() });
    return { state: next, events: events };
  }
  return { state: next, events: events };
}

function finishExit_(next, events, hits, leftId, fix) {
  var others = hits.filter(function (p) { return String(p.id) !== String(leftId); });
  if (others.length === 1) {
    next.phase = 'inside';
    next.propertyId = String(others[0].id);
    next.leavingSinceMs = null;
    next.seenInside = true;
    next.overlapIds = [];
    events.push({ type: 'enter', propertyId: next.propertyId, atMs: fix.atMs });
  } else if (others.length > 1) {
    next.overlapIds = others.map(function (p) { return String(p.id); });
    events.push({ type: 'overlap', propertyIds: next.overlapIds.slice() });
  }
  return { state: next, events: events };
}

function manualArm(propertyId) {
  return {
    phase: 'inside',
    propertyId: String(propertyId),
    leavingSinceMs: null,
    seenInside: false,
    overlapIds: [],
    lastFixMs: null
  };
}

function manualDisarm() {
  return initialGeoState();
}

function initialIdleState() {
  return { anchorLat: null, anchorLng: null, sinceMs: null, prompted: false, lastFixMs: null };
}

/**
 * "New stop here?" after the truck sits outside every fence.
 * suppressed should be true while inside a customer, overlapping, or the form is open.
 * Weak GPS freezes the timer instead of resetting it.
 */
function reduceIdle(state, fix, suppressed, options) {
  var opt = options || {};
  var dwellMs = Number(opt.dwellMs);
  if (!isFinite(dwellMs)) dwellMs = 45000;
  var resetM = Number(opt.resetM);
  if (!isFinite(resetM)) resetM = 40;
  var maxAcc = Number(opt.maxAccuracyM);
  if (!isFinite(maxAcc)) maxAcc = 65;
  if (suppressed || !fix || !isFinite(Number(fix.lat)) || !isFinite(Number(fix.lng)) || !isFinite(Number(fix.atMs))) {
    return { state: initialIdleState(), prompt: false };
  }
  var next = {
    anchorLat: state && state.anchorLat != null ? state.anchorLat : null,
    anchorLng: state && state.anchorLng != null ? state.anchorLng : null,
    sinceMs: state && state.sinceMs != null ? state.sinceMs : null,
    prompted: !!(state && state.prompted),
    lastFixMs: state && state.lastFixMs != null ? state.lastFixMs : null
  };
  var acc = Number(fix.accuracy);
  var weak = !isFinite(acc) || acc < 0 || acc > maxAcc;
  if (weak) {
    if (next.sinceMs != null && next.lastFixMs != null && fix.atMs > next.lastFixMs) {
      next.sinceMs += fix.atMs - next.lastFixMs;
    }
    next.lastFixMs = fix.atMs;
    return { state: next, prompt: false };
  }
  if (next.anchorLat == null) {
    return {
      state: {
        anchorLat: Number(fix.lat),
        anchorLng: Number(fix.lng),
        sinceMs: fix.atMs,
        prompted: false,
        lastFixMs: fix.atMs
      },
      prompt: false
    };
  }
  var moved = haversineMeters(
    { lat: next.anchorLat, lng: next.anchorLng },
    { lat: Number(fix.lat), lng: Number(fix.lng) }
  );
  if (moved > resetM) {
    return {
      state: {
        anchorLat: Number(fix.lat),
        anchorLng: Number(fix.lng),
        sinceMs: fix.atMs,
        prompted: false,
        lastFixMs: fix.atMs
      },
      prompt: false
    };
  }
  next.lastFixMs = fix.atMs;
  if (!next.prompted && fix.atMs - next.sinceMs >= dwellMs) {
    next.prompted = true;
    return { state: next, prompt: true };
  }
  return { state: next, prompt: false };
}

/**
 * When the page was backgrounded, prefer a GPS timestamp that falls in the gap.
 * Otherwise use the moment the screen woke, and mark it uncertain if the gap was long.
 */
function recoverBoundary(backgroundedAtMs, fixAtMs, nowMs) {
  var bg = Number(backgroundedAtMs);
  var fix = Number(fixAtMs);
  var now = Number(nowMs);
  if (!isFinite(now)) now = isFinite(fix) ? fix : 0;
  if (!isFinite(fix)) fix = now;
  var hadGap = isFinite(bg) && now - bg > 15000;
  if (hadGap && fix < now - 8000 && fix >= bg - 5000) {
    return { atMs: fix, uncertain: false, used: 'gps_timestamp' };
  }
  return { atMs: now, uncertain: hadGap, used: hadGap ? 'resumed_at' : 'live' };
}

function routeNumber_(value) {
  if (value === '' || value == null) return null;
  var n = Number(value);
  return isFinite(n) ? n : null;
}

function routeSort(a, b) {
  var ag = routeNumber_(a && a.routeGroup);
  var bg = routeNumber_(b && b.routeGroup);
  if (ag != null || bg != null) {
    if (ag == null) return 1;
    if (bg == null) return -1;
    if (ag !== bg) return ag - bg;
  }
  var ao = routeNumber_(a && a.routeOrder);
  var bo = routeNumber_(b && b.routeOrder);
  if (ao == null && bo == null) return String((a && a.name) || '').localeCompare(String((b && b.name) || ''));
  if (ao == null) return 1;
  if (bo == null) return -1;
  if (ao !== bo) return ao - bo;
  return String((a && a.name) || '').localeCompare(String((b && b.name) || ''));
}

function sortByRoute(properties) {
  return (properties || []).slice().sort(routeSort);
}

function nextUnfinishedProperty(properties, visits, stormId, currentPropertyId) {
  var skip = {};
  if (currentPropertyId) skip[String(currentPropertyId)] = true;
  (visits || []).forEach(function (v) {
    if (!v || String(v.stormId) !== String(stormId)) return;
    if (v.status === 'completed') skip[String(v.propertyId)] = true;
  });
  var list = sortByRoute(properties).filter(function (p) {
    return p && isActive(p.active) && !skip[String(p.id)];
  });
  return list.length ? list[0] : null;
}

function navUrl(app, target) {
  var hasPoint = !!(target && hasCoordinate(target.lat) && hasCoordinate(target.lng));
  var lat = hasPoint ? Number(target.lat) : NaN;
  var lng = hasPoint ? Number(target.lng) : NaN;
  var addr = target && target.address ? String(target.address) : '';
  if (app === 'waze') {
    if (hasPoint) return 'https://waze.com/ul?ll=' + lat + ',' + lng + '&navigate=yes';
    return 'https://waze.com/ul?q=' + encodeURIComponent(addr) + '&navigate=yes';
  }
  if (app === 'google') {
    var dest = hasPoint ? (lat + ',' + lng) : addr;
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(dest) + '&travelmode=driving';
  }
  if (hasPoint) return 'https://maps.apple.com/?daddr=' + lat + ',' + lng + '&dirflg=d';
  return 'https://maps.apple.com/?daddr=' + encodeURIComponent(addr) + '&dirflg=d';
}

function contractCoverage(customer) {
  var empty = { plow: false, salt: false, walks: false, stone: false };
  if (!customer || customer.billingMode !== 'seasonal') return empty;
  var c = String(customer.contractCovers || 'none').toLowerCase();
  if (c === 'all') return { plow: true, salt: true, walks: true, stone: true };
  var both = c === 'both';
  var parts = c.split(/[^a-z]+/).filter(Boolean);
  return {
    plow: both || parts.indexOf('plow') !== -1,
    salt: both || parts.indexOf('salt') !== -1 || parts.indexOf('spread') !== -1,
    walks: parts.indexOf('walks') !== -1 || parts.indexOf('walk') !== -1 || parts.indexOf('sidewalk') !== -1,
    stone: parts.indexOf('stone') !== -1 || parts.indexOf('aggregate') !== -1
  };
}

function showsOnRoute(customer) {
  if (!customer || !isActive(customer.active)) return false;
  var kind = String(customer.accountType || '');
  return kind !== 'call_in' && kind !== 'one_time';
}

function rateForService(property, service, settings) {
  if (service === 'stone') {
    var override = moneyNumber(property && property.stoneRate);
    if (override !== '') return override;
    var fallback = moneyNumber(settings && settings.defaultStoneRate);
    return fallback === '' ? 0 : fallback;
  }
  var amount = moneyNumber(property && property[service + 'Rate']);
  return amount === '' ? 0 : amount;
}

function visitSpan_(visit) {
  function clock(value) {
    var match = String(value || '').match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
    return match ? { date: match[1], time: match[2] } : null;
  }
  var arrived = clock(visit && visit.arrivedAt);
  var departed = clock(visit && visit.departedAt);
  if (arrived && departed) return arrived.date + ' ' + arrived.time + '–' + departed.time;
  if (arrived) return arrived.date + ' ' + arrived.time;
  if (departed) return departed.date + ' ' + departed.time;
  return dateKey(visit && (visit.departedAt || visit.arrivedAt));
}

function visitChargeLines(visit, property, customer, settings) {
  if (!visit || visit.status === 'void' || visit.status === 'open') return [];
  var covered = contractCoverage(customer);
  var propName = property && (property.name || property.address) ? (property.name || property.address) : 'Property';
  var span = visitSpan_(visit);
  var catalog = [
    { key: 'plow', label: 'Plow' },
    { key: 'salt', label: 'Salt (spread)' },
    { key: 'walks', label: 'Walks' },
    { key: 'stone', label: 'Aggregate stone' }
  ];
  var lines = [];
  catalog.forEach(function (service) {
    if (!isYes(visit[service.key])) return;
    var included = !!covered[service.key];
    var rate = included ? 0 : rateForService(property, service.key, settings);
    lines.push({
      lineType: service.key,
      visitId: String(visit.id),
      propertyId: property ? String(property.id) : '',
      description: service.label + ' — ' + propName + (span ? ' — ' + span : '') + (included ? ' (included in season contract)' : ''),
      quantity: 1,
      unitPrice: rate,
      amount: rate,
      includedInContract: included
    });
  });
  return lines;
}

function planInstallments(customer) {
  if (!customer || customer.billingMode !== 'seasonal') return [];
  var count = parseInt(customer.installmentCount, 10);
  var total = moneyNumber(customer.seasonalAmount);
  var first = dateKey(customer.firstInstallmentDate);
  if (!count || count < 1 || total === '' || !first) return [];
  var amounts = splitMoney(total, count);
  var out = [];
  for (var i = 0; i < count; i++) {
    out.push({
      sequence: i + 1,
      dueDate: addMonthsIso(first, i),
      amount: amounts[i],
      description: 'Season installment ' + (i + 1) + ' of ' + count,
      status: 'scheduled'
    });
  }
  return out;
}

function blockedKeysFromInvoices(invoices, lines) {
  var voided = {};
  (invoices || []).forEach(function (inv) {
    if (inv && inv.status === 'void') voided[String(inv.id)] = true;
  });
  var visitKeys = [];
  var installmentIds = [];
  (lines || []).forEach(function (line) {
    if (!line || voided[String(line.invoiceId)]) return;
    if (line.visitId && line.lineType && line.lineType !== 'installment') {
      visitKeys.push(String(line.visitId) + '|' + line.lineType);
    }
    if (line.installmentId) installmentIds.push(String(line.installmentId));
  });
  return { blockedVisitKeys: visitKeys, blockedInstallmentIds: installmentIds };
}

function buildInvoiceDrafts(input) {
  var data = input || {};
  var blockedV = {};
  (data.blockedVisitKeys || []).forEach(function (k) { blockedV[k] = true; });
  var blockedI = {};
  (data.blockedInstallmentIds || []).forEach(function (k) { blockedI[String(k)] = true; });
  var propsById = {};
  (data.properties || []).forEach(function (p) { propsById[String(p.id)] = p; });
  var custById = {};
  (data.customers || []).forEach(function (c) { custById[String(c.id)] = c; });
  var linesByCustomer = {};
  var warnings = [];
  var warned = {};

  function warnOnce(customer, message) {
    var id = customer ? String(customer.id) : '';
    var key = id + '|' + message;
    if (warned[key]) return;
    warned[key] = true;
    var name = customer && customer.name ? customer.name : 'A customer';
    warnings.push(name + ' ' + message);
  }

  (data.visits || []).forEach(function (visit) {
    if (!visit || visit.status === 'void' || visit.status === 'open') return;
    var when = visit.departedAt || visit.arrivedAt;
    if (!inDateRange(when, data.periodStart, data.periodEnd)) return;
    var customer = custById[String(visit.customerId)];
    if (!customer) return;
    if (isYes(customer.needsOfficeReview)) {
      warnOnce(customer, 'needs office review and was left out of this draft.');
      return;
    }
    if (!customer.billingMode) {
      warnOnce(customer, 'has no per-visit or seasonal billing set, so they were left out.');
      return;
    }
    var property = propsById[String(visit.propertyId)];
    visitChargeLines(visit, property, customer, data.settings).forEach(function (line) {
      var key = String(line.visitId) + '|' + line.lineType;
      if (blockedV[key]) return;
      if (!line.includedInContract && !(Number(line.amount) > 0)) {
        warnOnce(customer, 'has a ' + line.lineType + ' visit with no price set.');
      }
      var cid = String(customer.id);
      if (!linesByCustomer[cid]) linesByCustomer[cid] = [];
      linesByCustomer[cid].push(line);
    });
  });

  (data.installments || []).forEach(function (inst) {
    if (!inst) return;
    var status = inst.status || 'scheduled';
    if (status === 'void' || status === 'invoiced') return;
    if (status !== 'scheduled') return;
    if (!inDateRange(inst.dueDate, data.periodStart, data.periodEnd)) return;
    if (blockedI[String(inst.id)]) return;
    var customer = custById[String(inst.customerId)];
    if (!customer || customer.billingMode !== 'seasonal') return;
    if (isYes(customer.needsOfficeReview)) {
      warnOnce(customer, 'needs office review and was left out of this draft.');
      return;
    }
    if (!customer.billingMode) {
      warnOnce(customer, 'has no per-visit or seasonal billing set, so they were left out.');
      return;
    }
    var cid = String(customer.id);
    if (!linesByCustomer[cid]) linesByCustomer[cid] = [];
    linesByCustomer[cid].push({
      lineType: 'installment',
      installmentId: String(inst.id),
      description: inst.description || 'Season installment',
      quantity: 1,
      unitPrice: roundMoney(inst.amount),
      amount: roundMoney(inst.amount),
      includedInContract: false
    });
  });

  var drafts = [];
  Object.keys(linesByCustomer).forEach(function (cid) {
    var lines = linesByCustomer[cid];
    var hasCharge = lines.some(function (line) { return (Number(line.amount) || 0) > 0; });
    if (!hasCharge) return;
    var total = roundMoney(lines.reduce(function (sum, line) { return sum + (Number(line.amount) || 0); }, 0));
    lines.forEach(function (line, index) { line.sortOrder = index + 1; });
    drafts.push({
      customerId: cid,
      customerName: (custById[cid] && custById[cid].name) || '',
      lines: lines,
      subtotal: total,
      total: total
    });
  });
  drafts.sort(function (a, b) {
    return String(a.customerName).localeCompare(String(b.customerName));
  });
  return { drafts: drafts, warnings: warnings };
}

function normHeader(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/[^a-z0-9$ ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapImportHeaders(headers) {
  var fields = {};
  var unknown = [];
  var used = {};
  (headers || []).forEach(function (header, index) {
    var norm = normHeader(header);
    if (!norm) return;
    var match = '';
    Object.keys(IMPORT_ALIASES).forEach(function (field) {
      if (match || used[field]) return;
      var aliases = IMPORT_ALIASES[field];
      for (var i = 0; i < aliases.length; i++) {
        if (aliases[i] === norm) {
          match = field;
          break;
        }
      }
    });
    if (match) {
      fields[match] = index;
      used[match] = true;
    } else {
      unknown.push({ index: index, header: String(header).trim() });
    }
  });
  return { fields: fields, unknown: unknown };
}

function normalizeAccountType(value) {
  var s = String(value || '').toLowerCase();
  if (!s) return '';
  if (/call|one-time|one time|one_time/.test(s)) return 'call_in';
  if (/per[- ]?visit|per push|per_visit/.test(s)) return 'per_visit';
  if (/contract|season/.test(s)) return 'contract';
  if (s === 'regular') return 'contract';
  return '';
}

function normalizePaymentMethods(value) {
  var s = String(value || '').toLowerCase();
  if (!s) return '';
  var found = [];
  if (/cash/.test(s)) found.push('cash');
  if (/venmo/.test(s)) found.push('venmo');
  if (/check|cheque/.test(s)) found.push('check');
  if (/card|credit|other/.test(s)) found.push('card');
  return found.join(',');
}

function smsLink(phone, body) {
  var number = String(phone || '').replace(/[^\d+]/g, '');
  var text = body == null ? '' : String(body);
  if (!text) return 'sms:' + number;
  return 'sms:' + number + '?&body=' + encodeURIComponent(text);
}

function invoiceSmsBody(invoice, businessName) {
  var total = roundMoney(invoice && invoice.total);
  var number = invoice && invoice.number ? invoice.number : 'invoice';
  return (businessName || 'Snow removal') + ' ' + number + ': $' + Math.abs(total).toFixed(2) + '.';
}

function normalizePlaceType(value) {
  var s = String(value || '').toLowerCase();
  if (!s) return 'unknown';
  if (/hoa|association|property manager|manager/.test(s)) return 'hoa';
  if (/resid|home|driveway|house/.test(s)) return 'residential';
  if (/comm|lot|business|plaza|store/.test(s)) return 'commercial';
  return 'unknown';
}

function normalizeCovers(value) {
  var s = String(value || '').toLowerCase().trim();
  if (!s) return '';
  if (s === 'all') return 'plow,salt,walks,stone';
  if (s === 'both') return 'plow,salt';
  if (s === 'none' || s === 'no' || s === 'neither' || s === 'extra' || s === 'extras') return 'none';
  var plow = /plow|push|snow removal/.test(s);
  var salt = /salt|spread|sand|deicer/.test(s);
  var walks = /walk|sidewalk/.test(s);
  var stone = /stone|aggregate/.test(s);
  if (!plow && !salt && !walks && !stone) return '';
  var parts = [];
  if (plow) parts.push('plow');
  if (salt) parts.push('salt');
  if (walks) parts.push('walks');
  if (stone) parts.push('stone');
  return parts.join(',');
}

function interpretImportRow(mapped, extras) {
  var src = mapped || {};
  var name = String(src.name || '').trim();
  var address = String(src.address || '').trim();
  if (!name && !address) return { skip: true };
  if (!name) return { error: 'Missing customer name' };

  var account = normalizeAccountType(src.accountType);
  if (!account) account = normalizeAccountType(src.type);
  var place = normalizePlaceType(src.type);
  var billingMode = '';
  var covers = normalizeCovers(src.contractCovers);
  if (account === 'call_in') {
    billingMode = 'per_visit';
    if (!covers) covers = 'none';
  } else if (account === 'per_visit') {
    billingMode = 'per_visit';
    if (!covers) covers = 'none';
  } else if (account === 'contract') {
    billingMode = 'seasonal';
    if (!covers) covers = 'plow,salt,walks,stone';
  } else {
    account = '';
  }
  var notes = String(src.notes || '').trim();
  if (extras) notes = notes ? (notes + '\n' + extras) : extras;
  var billingAddress = String(src.billingAddress || '').trim();
  var lat = coordOrBlank(src.lat);
  var lng = coordOrBlank(src.lng);
  var hasPin = lat !== '' && lng !== '';
  var radius = moneyNumber(src.radiusM);
  var routeGroup = src.routeGroup === '' || src.routeGroup == null ? '' : Number(src.routeGroup);

  return {
    customer: {
      name: name,
      phone: String(src.phone || '').trim(),
      email: String(src.email || '').trim(),
      billingEmails: String(src.billingEmails || '').trim(),
      paymentMethods: normalizePaymentMethods(src.paymentMethods),
      accountType: account,
      billingMode: billingMode,
      contractCovers: covers,
      billingSameAsService: !billingAddress,
      billingAddress: billingAddress,
      seasonalAmount: moneyNumber(src.seasonalAmount),
      installmentCount: src.installmentCount === '' || src.installmentCount == null ? '' : parseInt(src.installmentCount, 10),
      firstInstallmentDate: dateKey(src.firstInstallmentDate || ''),
      season: String(src.season || '').trim(),
      type: place,
      notes: notes,
      active: src.active === '' || src.active == null ? true : isActive(src.active),
      needsOfficeReview: true
    },
    property: {
      name: String(src.propertyName || '').trim() || name,
      address: address,
      lat: hasPin ? lat : '',
      lng: hasPin ? lng : '',
      radiusM: radius === '' ? '' : Number(radius),
      routeGroup: routeGroup,
      routeOrder: src.routeOrder === '' || src.routeOrder == null ? '' : Number(src.routeOrder),
      plowRate: moneyNumber(src.plowRate),
      saltRate: moneyNumber(src.saltRate),
      walksRate: moneyNumber(src.walksRate),
      stoneRate: moneyNumber(src.stoneRate),
      active: true,
      needsPin: !hasPin,
      addressNeedsGeocode: !hasPin && !!address,
      locationSource: hasPin ? 'manual' : ''
    }
  };
}

function rowFromImport(headers, cells) {
  var info = mapImportHeaders(headers);
  var mapped = {};
  Object.keys(info.fields).forEach(function (field) {
    var value = cells[info.fields[field]];
    mapped[field] = value == null ? '' : value;
  });
  var extraParts = [];
  info.unknown.forEach(function (entry) {
    var value = cells[entry.index];
    if (value == null || String(value).trim() === '') return;
    extraParts.push(entry.header + ': ' + String(value).trim());
  });
  var result = interpretImportRow(mapped, extraParts.join('\n'));
  result.mappedFields = Object.keys(info.fields);
  return result;
}

function gpsPlaceholder(lat, lng) {
  if (!hasCoordinate(lat) || !hasCoordinate(lng)) return '';
  return 'GPS ' + Number(lat).toFixed(5) + ', ' + Number(lng).toFixed(5);
}

function addressNeedsLookup(address, flag) {
  if (isYes(flag)) return true;
  var text = String(address || '').trim();
  if (!text) return true;
  return /^GPS\s+-?\d/.test(text);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    IMPORT_ALIASES: IMPORT_ALIASES,
    isYes: isYes,
    isActive: isActive,
    coordOrBlank: coordOrBlank,
    hasCoordinate: hasCoordinate,
    roundMoney: roundMoney,
    moneyNumber: moneyNumber,
    splitMoney: splitMoney,
    dateKey: dateKey,
    inDateRange: inDateRange,
    addMonthsIso: addMonthsIso,
    seasonForDate: seasonForDate,
    haversineMeters: haversineMeters,
    initialGeoState: initialGeoState,
    reduceGps: reduceGps,
    manualArm: manualArm,
    manualDisarm: manualDisarm,
    initialIdleState: initialIdleState,
    reduceIdle: reduceIdle,
    recoverBoundary: recoverBoundary,
    routeSort: routeSort,
    sortByRoute: sortByRoute,
    nextUnfinishedProperty: nextUnfinishedProperty,
    navUrl: navUrl,
    contractCoverage: contractCoverage,
    showsOnRoute: showsOnRoute,
    rateForService: rateForService,
    visitSpan_: visitSpan_,
    visitChargeLines: visitChargeLines,
    normalizePaymentMethods: normalizePaymentMethods,
    smsLink: smsLink,
    invoiceSmsBody: invoiceSmsBody,
    planInstallments: planInstallments,
    blockedKeysFromInvoices: blockedKeysFromInvoices,
    buildInvoiceDrafts: buildInvoiceDrafts,
    normHeader: normHeader,
    mapImportHeaders: mapImportHeaders,
    normalizeAccountType: normalizeAccountType,
    normalizePlaceType: normalizePlaceType,
    normalizeCovers: normalizeCovers,
    interpretImportRow: interpretImportRow,
    rowFromImport: rowFromImport,
    gpsPlaceholder: gpsPlaceholder,
    addressNeedsLookup: addressNeedsLookup
  };
}

function canonicalAccount_(value) {
  var kind = normalizeAccountType(value);
  if (kind) return kind;
  if (value === 'per_visit' || value === 'call_in' || value === 'contract') return value;
  return '';
}

function nextRouteOrder_() {
  var maxOrder = 0;
  readTable_('properties').forEach(function (row) {
    var value = Number(row.routeOrder);
    if (isFinite(value) && value > maxOrder) maxOrder = value;
  });
  return maxOrder + 1;
}

function replaceInstallments_(customer) {
  var customerId = String(customer.id);
  var existing = readTable_('installments').filter(function (row) {
    return String(row.customerId) === customerId;
  });
  var locked = existing.some(function (row) {
    return row.status === 'invoiced' || !!row.invoiceId;
  });
  if (customer.billingMode !== 'seasonal') {
    if (locked) return { updated: false, reason: 'Installments already billed were left in place.' };
    deleteRows_('installments', function (row) { return String(row.customerId) === customerId; });
    return { updated: true, count: 0 };
  }
  var plan = planInstallments(customer);
  if (!plan.length) {
    return { updated: false, reason: 'Add a season amount, how many installments, and the first due date to build the schedule.' };
  }
  if (locked) {
    return { updated: false, reason: 'An installment is already on an invoice, so the schedule was not changed.' };
  }
  deleteRows_('installments', function (row) { return String(row.customerId) === customerId; });
  var now = nowIso_();
  plan.forEach(function (item) {
    putRecord_('installments', {
      id: Utilities.getUuid(),
      sample: isYes(customer.sample),
      customerId: customerId,
      sequence: item.sequence,
      dueDate: item.dueDate,
      amount: item.amount,
      description: item.description,
      status: 'scheduled',
      createdAt: now,
      updatedAt: now
    });
  });
  return { updated: true, count: plan.length };
}

function apiUpsertDriverStop_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var customerIn = payload.customer || {};
  var propertyIn = payload.property || {};
  if (!customerIn.name || !String(customerIn.name).trim()) throw new Error('Customer name is required.');
  if (!customerIn.id || !propertyIn.id) throw new Error('Missing id.');
  if (!hasCoordinate(propertyIn.lat) || !hasCoordinate(propertyIn.lng)) throw new Error('A map pin is required.');
  return withLock_(function () {
    var settings = readSettings_();
    var existingCustomer = findById_(readTable_('customers'), customerIn.id);
    if (existingCustomer && !isYes(existingCustomer.needsOfficeReview)) {
      return { ok: true, customerId: String(existingCustomer.id), propertyId: String(propertyIn.id), locked: true };
    }
    var now = nowIso_();
    var accountType = canonicalAccount_(customerIn.accountType);
    var address = String(propertyIn.address || '').trim();
    var needsLookup = addressNeedsLookup(address, propertyIn.addressNeedsGeocode);
    var geocoded = false;
    if (needsLookup) {
      var reversed = reverseGeocode_(Number(propertyIn.lat), Number(propertyIn.lng));
      if (reversed) {
        address = reversed.formatted;
        needsLookup = false;
        geocoded = true;
      } else if (!address) {
        address = gpsPlaceholder(propertyIn.lat, propertyIn.lng);
      }
    }
    var customer = existingCustomer || blankRecord_('customers');
    customer.id = String(customerIn.id);
    customer.sample = false;
    customer.needsOfficeReview = true;
    customer.name = String(customerIn.name).trim();
    customer.phone = customerIn.phone || '';
    customer.paymentMethods = normalizePaymentMethods(customerIn.paymentMethods);
    customer.billingEmails = customerIn.billingEmails || customer.billingEmails || '';
    customer.accountType = accountType;
    customer.billingMode = accountType === 'contract' ? 'seasonal' : 'per_visit';
    customer.contractCovers = accountType === 'contract' ? (customer.contractCovers || 'plow,salt,walks,stone') : 'none';
    customer.billingSameAsService = customerIn.billingSameAsService == null ? true : isYes(customerIn.billingSameAsService);
    customer.billingAddress = customer.billingSameAsService ? '' : (customerIn.billingAddress || '');
    customer.season = customer.season || customerIn.season || settings.seasonLabel || seasonForDate(now);
    customer.type = customer.type || 'unknown';
    customer.notes = customer.notes || '';
    customer.active = existingCustomer ? isActive(existingCustomer.active) : true;
    customer.createdBy = customer.createdBy || 'driver';
    customer.createdAt = customer.createdAt || customerIn.createdAt || now;
    customer.updatedAt = now;
    upsertById_('customers', customer);

    var existingProperty = findById_(readTable_('properties'), propertyIn.id);
    var property = existingProperty || blankRecord_('properties');
    property.id = String(propertyIn.id);
    property.sample = false;
    property.customerId = customer.id;
    property.name = propertyIn.name || property.name || 'Main';
    property.address = address;
    property.addressSource = geocoded ? 'geocoded' : (needsLookup ? 'gps' : 'driver');
    property.addressNeedsGeocode = needsLookup;
    property.lat = Number(propertyIn.lat);
    property.lng = Number(propertyIn.lng);
    var radius = Number(propertyIn.radiusM);
    property.radiusM = isFinite(radius) && radius > 0 ? radius : (Number(settings.defaultRadiusM) || 50);
    property.locationSource = 'gps';
    if (property.routeOrder === '' || property.routeOrder == null) property.routeOrder = nextRouteOrder_();
    property.plowRate = moneyNumber(propertyIn.plowRate);
    property.saltRate = moneyNumber(propertyIn.saltRate);
    property.walksRate = moneyNumber(propertyIn.walksRate);
    property.stoneRate = moneyNumber(propertyIn.stoneRate);
    property.needsPin = !(hasCoordinate(property.lat) && hasCoordinate(property.lng));
    property.active = true;
    property.createdAt = property.createdAt || now;
    property.updatedAt = now;
    upsertById_('properties', property);
    return {
      ok: true,
      customerId: customer.id,
      propertyId: property.id,
      address: property.address,
      geocoded: geocoded,
      customer: withIsoDates_('customers', customer),
      property: withIsoDates_('properties', property)
    };
  });
}

function apiSaveCustomer_(pin, payload) {
  requireRole_(pin, ['admin']);
  var incoming = payload.customer || {};
  if (!incoming.name || !String(incoming.name).trim()) throw new Error('Customer name is required.');
  return withLock_(function () {
    var existing = incoming.id ? findById_(readTable_('customers'), incoming.id) : null;
    var now = nowIso_();
    var settings = readSettings_();
    var row = existing || blankRecord_('customers');
    row.id = row.id || (incoming.id ? String(incoming.id) : Utilities.getUuid());
    row.name = String(incoming.name).trim();
    row.phone = incoming.phone || '';
    row.email = incoming.email || '';
    row.billingEmails = incoming.billingEmails == null ? (row.billingEmails || '') : incoming.billingEmails;
    row.paymentMethods = normalizePaymentMethods(incoming.paymentMethods);
    row.accountType = canonicalAccount_(incoming.accountType);
    if (incoming.billingMode === 'per_visit' || incoming.billingMode === 'seasonal') row.billingMode = incoming.billingMode;
    else row.billingMode = row.accountType === 'contract' ? 'seasonal' : (row.accountType ? 'per_visit' : '');
    var covers = normalizeCovers(incoming.contractCovers);
    if (!covers && row.billingMode === 'seasonal') covers = 'plow,salt,walks,stone';
    if (!covers && row.billingMode === 'per_visit') covers = 'none';
    row.contractCovers = covers;
    row.billingSameAsService = incoming.billingSameAsService == null ? !incoming.billingAddress : isYes(incoming.billingSameAsService);
    row.billingAddress = row.billingSameAsService ? '' : (incoming.billingAddress || '');
    row.seasonalAmount = moneyNumber(incoming.seasonalAmount);
    row.installmentCount = incoming.installmentCount === '' || incoming.installmentCount == null ? '' : parseInt(incoming.installmentCount, 10);
    row.firstInstallmentDate = dateKey(incoming.firstInstallmentDate || '');
    row.season = incoming.season || settings.seasonLabel || seasonForDate(now);
    row.type = ['commercial', 'residential', 'hoa', 'unknown'].indexOf(incoming.type) === -1 ? 'unknown' : incoming.type;
    row.notes = incoming.notes == null ? (row.notes || '') : incoming.notes;
    row.active = incoming.active == null ? true : isActive(incoming.active);
    row.needsOfficeReview = isYes(incoming.needsOfficeReview);
    row.sample = existing ? isYes(existing.sample) : false;
    row.importBatch = existing ? existing.importBatch : '';
    row.createdBy = existing && existing.createdBy ? existing.createdBy : 'office';
    row.createdAt = existing && existing.createdAt ? existing.createdAt : now;
    row.updatedAt = now;
    upsertById_('customers', row);
    var installments = replaceInstallments_(row);
    return { ok: true, customer: withIsoDates_('customers', row), installments: installments };
  });
}

function apiSaveProperty_(pin, payload) {
  requireRole_(pin, ['admin']);
  var incoming = payload.property || {};
  if (!incoming.customerId) throw new Error('Choose a customer for this stop.');
  var existingPeek = incoming.id ? true : false;
  if (!existingPeek && !incoming.address && !hasCoordinate(incoming.lat)) throw new Error('Enter an address or a pin.');
  return withLock_(function () {
    var existing = incoming.id ? findById_(readTable_('properties'), incoming.id) : null;
    var row = existing || blankRecord_('properties');
    var now = nowIso_();
    var settings = readSettings_();
    row.id = row.id || (incoming.id ? String(incoming.id) : Utilities.getUuid());
    row.customerId = String(incoming.customerId);
    row.name = incoming.name || 'Main';
    row.address = incoming.address || '';
    row.notes = incoming.notes || '';
    row.routeGroup = incoming.routeGroup === '' || incoming.routeGroup == null ? (row.routeGroup || '') : Number(incoming.routeGroup);
    row.routeOrder = incoming.routeOrder === '' || incoming.routeOrder == null ? (row.routeOrder || '') : Number(incoming.routeOrder);
    row.plowRate = moneyNumber(incoming.plowRate);
    row.saltRate = moneyNumber(incoming.saltRate);
    row.walksRate = moneyNumber(incoming.walksRate);
    row.stoneRate = moneyNumber(incoming.stoneRate);
    row.active = incoming.active == null ? true : isActive(incoming.active);
    row.sample = existing ? isYes(existing.sample) : false;
    var radius = Number(incoming.radiusM);
    row.radiusM = isFinite(radius) && radius > 0 ? radius : (Number(settings.defaultRadiusM) || 50);
    if (isYes(payload.geocode) || isYes(incoming.geocode)) {
      var coded = geocodeAddress_(row.address);
      if (!coded) throw new Error('Could not find that address. You can type the pin instead, or set it from the truck.');
      row.lat = coded.lat;
      row.lng = coded.lng;
      row.locationSource = 'geocoded';
      row.addressNeedsGeocode = false;
      row.addressSource = 'geocoded';
      row.needsPin = false;
    } else if (hasCoordinate(incoming.lat) && hasCoordinate(incoming.lng) && (incoming.locationSource === 'gps' || isYes(payload.useHere))) {
      row.lat = Number(incoming.lat);
      row.lng = Number(incoming.lng);
      row.locationSource = 'gps';
      row.needsPin = false;
      if (!row.address || addressNeedsLookup(row.address, true)) {
        var reversed = reverseGeocode_(row.lat, row.lng);
        if (reversed) {
          row.address = reversed.formatted;
          row.addressSource = 'geocoded';
          row.addressNeedsGeocode = false;
        }
      }
    } else {
      if (incoming.lat != null) row.lat = hasCoordinate(incoming.lat) ? Number(incoming.lat) : '';
      if (incoming.lng != null) row.lng = hasCoordinate(incoming.lng) ? Number(incoming.lng) : '';
      row.needsPin = !(hasCoordinate(row.lat) && hasCoordinate(row.lng));
      row.locationSource = incoming.locationSource || (existing && existing.locationSource) || (row.needsPin ? '' : 'manual');
      row.addressNeedsGeocode = row.address ? !hasCoordinate(row.lat) : false;
      row.addressSource = incoming.addressSource || (existing && existing.addressSource) || (row.address ? 'manual' : '');
    }
    row.createdAt = existing && existing.createdAt ? existing.createdAt : now;
    row.updatedAt = now;
    upsertById_('properties', row);
    return { ok: true, property: withIsoDates_('properties', row) };
  });
}

function apiStartStorm_(pin, payload) {
  requireRole_(pin, ['admin']);
  var name = String((payload && payload.name) || '').trim();
  return withLock_(function () {
    var now = nowIso_();
    var settings = readSettings_();
    readTable_('storms').forEach(function (storm) {
      if (storm.status !== 'open') return;
      storm.status = 'closed';
      storm.endedAt = storm.endedAt || now;
      storm.updatedAt = now;
      upsertById_('storms', storm);
    });
    var storm = putRecord_('storms', {
      id: Utilities.getUuid(),
      sample: false,
      name: name || ('Storm ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, h:mm a')),
      status: 'open',
      stormDate: dateKey((payload && payload.stormDate) || now),
      snowfall: (payload && payload.snowfall) || '',
      temperature: (payload && payload.temperature) || '',
      startedAt: (payload && payload.startedAt) || now,
      seasonLabel: settings.seasonLabel || seasonForDate(now),
      notes: (payload && payload.notes) || '',
      createdAt: now,
      updatedAt: now
    });
    return { ok: true, storm: withIsoDates_('storms', storm) };
  });
}

function apiCloseStorm_(pin, payload) {
  requireRole_(pin, ['admin']);
  var stormId = String((payload && payload.stormId) || '');
  if (!stormId) throw new Error('Choose a storm.');
  return withLock_(function () {
    var storm = findById_(readTable_('storms'), stormId);
    if (!storm) throw new Error('Storm not found.');
    var now = nowIso_();
    storm.status = 'closed';
    storm.endedAt = now;
    storm.updatedAt = now;
    upsertById_('storms', storm);
    return { ok: true, storm: withIsoDates_('storms', storm) };
  });
}

var DRIVER_VISIT_FIELDS = [
  'stormId', 'propertyId', 'customerId', 'source',
  'arrivedAt', 'departedAt', 'timingNote', 'saltAmount', 'saltUnit', 'notes',
  'arrivalLat', 'arrivalLng', 'arrivalAccuracy',
  'departureLat', 'departureLng', 'departureAccuracy'
];

function applyDriverVisit_(target, row) {
  DRIVER_VISIT_FIELDS.forEach(function (field) {
    if (row[field] == null || row[field] === '') return;
    target[field] = row[field];
  });
  ['plow', 'salt', 'walks', 'stone', 'servicesConfirmed', 'timingUncertain'].forEach(function (field) {
    if (row[field] == null || row[field] === '') return;
    target[field] = isYes(row[field]);
  });
  if (row.departedAt) target.status = 'completed';
  else if (target.status !== 'completed') target.status = 'open';
}

function apiUpsertVisits_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var incoming = (payload && payload.visits) || [];
  if (!incoming.length) return { ok: true, results: [] };
  if (incoming.length > 10) throw new Error('Send at most 10 visits at a time.');
  return withLock_(function () {
    var existing = readTable_('visits');
    var results = incoming.map(function (row) {
      if (!row || !row.id) throw new Error('Visit is missing an id.');
      var current = findById_(existing, row.id);
      var now = nowIso_();
      if (!current) {
        current = blankRecord_('visits');
        current.id = String(row.id);
        current.sample = false;
        current.officeEdited = false;
        current.createdAt = row.createdAt || now;
        applyDriverVisit_(current, row);
        current.updatedAt = now;
        current.syncedAt = now;
        upsertById_('visits', current);
        existing.push(current);
        return { id: current.id, created: true };
      }
      if (current.status === 'void' || isYes(current.officeEdited)) {
        current.syncedAt = now;
        upsertById_('visits', current);
        return { id: String(current.id), created: false, locked: true };
      }
      applyDriverVisit_(current, row);
      current.updatedAt = now;
      current.syncedAt = now;
      upsertById_('visits', current);
      return { id: String(current.id), created: false };
    });
    return { ok: true, results: results };
  });
}

function apiAppendGps_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var points = (payload && payload.points) || [];
  if (!points.length) return { ok: true, added: 0 };
  if (points.length > 80) throw new Error('Send at most 80 GPS points at a time.');
  return withLock_(function () {
    var sh = sheet_('gps');
    var headers = ensureHeaders_('gps');
    var idCol = headers.indexOf('id');
    var seen = {};
    var last = sh.getLastRow();
    if (last >= 2 && idCol !== -1) {
      sh.getRange(2, idCol + 1, last - 1, 1).getValues().forEach(function (row) {
        if (row[0] !== '' && row[0] != null) seen[String(row[0])] = true;
      });
    }
    var added = 0;
    points.forEach(function (point) {
      if (!point || !point.id || !point.visitId || seen[String(point.id)]) return;
      if (!isFinite(Number(point.lat)) || !isFinite(Number(point.lng))) return;
      putRecord_('gps', {
        id: String(point.id),
        visitId: String(point.visitId),
        lat: Number(point.lat),
        lng: Number(point.lng),
        accuracy: point.accuracy == null || point.accuracy === '' ? '' : Number(point.accuracy),
        recordedAt: point.recordedAt || nowIso_(),
        seq: point.seq == null || point.seq === '' ? '' : Number(point.seq)
      });
      seen[String(point.id)] = true;
      added++;
    });
    return { ok: true, added: added };
  });
}

function stripDataUrl_(value) {
  var text = String(value || '');
  var marker = text.indexOf('base64,');
  if (marker !== -1) text = text.substring(marker + 7);
  return text.replace(/\s/g, '');
}

function apiUploadPhoto_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var visitId = String((payload && payload.visitId) || '');
  var photoClientId = String((payload && payload.photoClientId) || '');
  if (!visitId || !photoClientId) throw new Error('Missing photo.');
  var encoded = stripDataUrl_(payload.base64);
  if (!encoded) throw new Error('Empty photo.');
  if (encoded.length > 2000000) throw new Error('Photo is too large. Retake it closer, or skip it.');
  return withLock_(function () {
    var visit = findById_(readTable_('visits'), visitId);
    if (!visit) throw new Error('Visit is not on the sheet yet.');
    if (visit.photoClientId && String(visit.photoClientId) === photoClientId && visit.photoFileId) {
      return { ok: true, fileId: visit.photoFileId, url: visit.photoUrl, duplicate: true };
    }
    var blob = Utilities.newBlob(Utilities.base64Decode(encoded), payload.mimeType || 'image/jpeg', payload.filename || (photoClientId + '.jpg'));
    var file = photoFolder_().createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (err) {}
    visit.photoFileId = file.getId();
    visit.photoUrl = file.getUrl();
    visit.photoClientId = photoClientId;
    visit.updatedAt = nowIso_();
    upsertById_('visits', visit);
    return { ok: true, fileId: file.getId(), url: file.getUrl() };
  });
}

function apiListVisits_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var stormId = payload && payload.stormId ? String(payload.stormId) : '';
  var customers = readTable_('customers');
  var properties = readTable_('properties');
  var visits = readTable_('visits').filter(function (visit) {
    return !stormId || String(visit.stormId) === stormId;
  });
  return {
    ok: true,
    visits: visits.map(function (visit) {
      var out = withIsoDates_('visits', visit);
      var customer = findById_(customers, visit.customerId);
      var property = findById_(properties, visit.propertyId);
      out.customerName = customer ? customer.name : '';
      out.propertyName = property ? property.name : '';
      out.address = property ? property.address : '';
      return out;
    })
  };
}

function apiUpdateVisit_(pin, payload) {
  requireRole_(pin, ['admin']);
  var incoming = (payload && payload.visit) || {};
  if (!incoming.id) throw new Error('Missing visit.');
  return withLock_(function () {
    var current = findById_(readTable_('visits'), incoming.id);
    if (!current) throw new Error('Visit not found.');
    ['stormId', 'propertyId', 'customerId', 'arrivedAt', 'departedAt', 'saltAmount', 'saltUnit', 'notes', 'timingNote'].forEach(function (field) {
      if (incoming[field] != null) current[field] = incoming[field];
    });
    ['plow', 'salt', 'walks', 'stone', 'servicesConfirmed', 'timingUncertain'].forEach(function (field) {
      if (incoming[field] != null && incoming[field] !== '') current[field] = isYes(incoming[field]);
    });
    if (incoming.status === 'void' || incoming.status === 'open' || incoming.status === 'completed') {
      current.status = incoming.status;
    }
    current.officeEdited = true;
    current.updatedAt = nowIso_();
    upsertById_('visits', current);
    return { ok: true, visit: withIsoDates_('visits', current) };
  });
}

function apiSetPin_(pin, payload) {
  requireRole_(pin, ['driver', 'admin']);
  var propertyId = String((payload && payload.propertyId) || '');
  if (!propertyId) throw new Error('Choose a stop.');
  if (!hasCoordinate(payload.lat) || !hasCoordinate(payload.lng)) throw new Error('No GPS pin.');
  return withLock_(function () {
    var property = findById_(readTable_('properties'), propertyId);
    if (!property) throw new Error('That stop is not on the sheet yet.');
    property.lat = Number(payload.lat);
    property.lng = Number(payload.lng);
    property.locationSource = 'gps';
    property.needsPin = false;
    if (!property.radiusM) property.radiusM = Number(readSettings_().defaultRadiusM) || 50;
    if (!property.address || addressNeedsLookup(property.address, true)) {
      var reversed = reverseGeocode_(property.lat, property.lng);
      if (reversed) {
        property.address = reversed.formatted;
        property.addressSource = 'geocoded';
        property.addressNeedsGeocode = false;
      } else if (!property.address) {
        property.address = gpsPlaceholder(property.lat, property.lng);
        property.addressSource = 'gps';
        property.addressNeedsGeocode = true;
      }
    }
    property.updatedAt = nowIso_();
    upsertById_('properties', property);
    return { ok: true, property: withIsoDates_('properties', property) };
  });
}

function apiUpdateStorm_(pin, payload) {
  requireRole_(pin, ['admin']);
  var incoming = (payload && payload.storm) || payload || {};
  if (!incoming.id) throw new Error('Choose a storm.');
  return withLock_(function () {
    var storm = findById_(readTable_('storms'), incoming.id);
    if (!storm) throw new Error('Storm not found.');
    if (incoming.name) storm.name = String(incoming.name);
    if (incoming.snowfall != null) storm.snowfall = incoming.snowfall;
    if (incoming.temperature != null) storm.temperature = incoming.temperature;
    if (incoming.stormDate) storm.stormDate = dateKey(incoming.stormDate);
    if (incoming.startedAt) storm.startedAt = incoming.startedAt;
    if (incoming.notes != null) storm.notes = incoming.notes;
    storm.updatedAt = nowIso_();
    upsertById_('storms', storm);
    return { ok: true, storm: withIsoDates_('storms', storm) };
  });
}

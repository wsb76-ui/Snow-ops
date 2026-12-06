function onOpen() {
  SpreadsheetApp.getUi().createMenu('Snow Ops')
    .addItem('Set up sheets', 'setupSheets')
    .addItem('Load sample data', 'seedSampleData')
    .addItem('Remove sample data', 'clearSampleData')
    .addSeparator()
    .addItem('Import pasted customers', 'importCustomers')
    .addItem('Load Armstrong route sheet', 'loadRouteSheet')
    .addItem('Undo last import', 'undoLastImport')
    .addItem('Fill in missing pins', 'geocodeMissingPins')
    .addSeparator()
    .addItem('Turn on invoice reply checking', 'installInvoiceReplyTrigger')
    .addItem('Check invoice replies now', 'checkInvoiceReplies')
    .addToUi();
}

function setupSheets() {
  var ss = ss_();
  Object.keys(SHEET_NAMES).forEach(function (key) {
    if (key === 'importSheet') return;
    var name = SHEET_NAMES[key];
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    ensureHeaders_(key);
    formatDataSheet_(key, sh);
  });
  ensureImportSheet_(ss);
  var have = {};
  readTable_('settings').forEach(function (row) { have[String(row.key)] = true; });
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    if (!have[key]) writeSetting_(key, DEFAULT_SETTINGS[key]);
  });
  var extra = '';
  try {
    photoFolder_();
    invoiceFolder_();
  } catch (err) {
    extra = ' Drive folders were not created yet (' + err.message + '). Run setup again after allowing Drive access.';
  }
  removeEmptyDefaultSheet_(ss);
  return toast_('Snow Ops sheets are ready.' + extra);
}

function formatDataSheet_(key, sh) {
  var headers = HEADERS[key];
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8eef5');
  var bodyRows = Math.min(Math.max(sh.getMaxRows() - 1, 1), 800);
  headers.forEach(function (header, index) {
    var width = 110;
    if (header === 'notes' || header === 'address' || header === 'billingAddress' || header === 'description' || header === 'timingNote') width = 260;
    else if (header === 'name' || header === 'email' || header === 'photoUrl' || header === 'pdfUrl') width = 200;
    else if (header === 'id' || /Id$/.test(header)) width = 180;
    sh.setColumnWidth(index + 1, width);
    var column = sh.getRange(2, index + 1, bodyRows, 1);
    if ((BOOL_FIELDS[key] || []).indexOf(header) !== -1) {
      column.setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
    } else if ((MONEY_FIELDS[key] || []).indexOf(header) !== -1) {
      column.setNumberFormat('$#,##0.00');
    } else if (header === 'lat' || header === 'lng') {
      column.setNumberFormat('0.000000');
    } else if ((DATETIME_FIELDS[key] || []).indexOf(header) !== -1 || (DATE_FIELDS[key] || []).indexOf(header) !== -1 || header === 'id' || /Id$/.test(header) || header === 'number' || header === 'season' || header === 'key') {
      column.setNumberFormat('@');
    }
  });
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(1, 1, Math.min(sh.getMaxRows(), 500), headers.length).createFilter();
}

function ensureImportSheet_(ss) {
  var name = SHEET_NAMES.importSheet;
  var sh = ss.getSheetByName(name);
  var created = !sh;
  if (!sh) sh = ss.insertSheet(name);
  var marker = 'Paste your old customer list below';
  var current = String(sh.getRange('A1').getValue() || '');
  if (created || (sh.getLastRow() === 0) || (current.indexOf(marker) === 0 && sh.getLastRow() <= 1)) {
    sh.getRange('A1').setValue(marker + ', including its header row. A name is enough. Leave the address blank if you do not have one; those rows are marked Needs address/pin. Then choose Snow Ops → Import pasted customers. The real route list is a CSV you keep outside this public repo (data/route-sheet.csv). Paste that file here. Load Armstrong route sheet only adds rows if ROUTE_SHEET was filled in on your computer. Recognized columns include account name, route group, route order, phone, service address, plow price, salt or spread price, walks price, and notes. Anything else is kept in the notes. Add a header to IMPORT_ALIASES in Logic.gs if a column is missed. A radius column is meters.');
    sh.setColumnWidth(1, 640);
    sh.setRowHeight(1, 72);
    sh.getRange('A1').setWrap(true).setBackground('#fff6d8');
  }
  return sh;
}

function removeEmptyDefaultSheet_(ss) {
  var extra = ss.getSheetByName('Sheet1');
  if (!extra) return;
  if (ss.getSheets().length < 2) return;
  if (extra.getLastRow() > 0 || extra.getLastColumn() > 1) return;
  ss.deleteSheet(extra);
}

function putRecord_(key, fields) {
  var row = blankRecord_(key);
  Object.keys(fields).forEach(function (name) { row[name] = fields[name]; });
  upsertById_(key, row);
  return row;
}

function seedSampleData() {
  setupSheets();
  return withLock_(function () {
    var now = '2026-12-06T12:00:00Z';
    putRecord_('customers', {
      id: 'sample-cust-maple', sample: true, needsOfficeReview: false, name: 'SAMPLE Maple Plaza',
      phone: '555-0101', email: 'maple@example.com', billingEmails: 'ap@example.com', paymentMethods: 'check', accountType: 'per_visit', billingMode: 'per_visit',
      contractCovers: 'none', billingSameAsService: true, billingAddress: '', seasonalAmount: '',
      installmentCount: '', firstInstallmentDate: '', season: '2026-2027', type: 'commercial',
      notes: 'SAMPLE commercial lot. Safe to delete.', active: true, createdBy: 'office',
      createdAt: now, updatedAt: now
    });
    putRecord_('customers', {
      id: 'sample-cust-jordan', sample: true, needsOfficeReview: false, name: 'SAMPLE Jordan driveway',
      phone: '555-0102', email: '', paymentMethods: 'cash,venmo', accountType: 'call_in', billingMode: 'per_visit',
      contractCovers: 'none', billingSameAsService: true, type: 'residential', season: '2026-2027',
      notes: 'SAMPLE residential driveway.', active: true, createdBy: 'office',
      createdAt: now, updatedAt: now
    });
    putRecord_('customers', {
      id: 'sample-cust-cedar', sample: true, needsOfficeReview: false, name: 'SAMPLE Cedar HOA',
      phone: '555-0103', email: 'board@example.com', billingEmails: 'board@example.com', paymentMethods: 'check', accountType: 'contract', billingMode: 'seasonal',
      contractCovers: 'plow', billingSameAsService: false, billingAddress: '1 HOA Office, Sample City',
      seasonalAmount: 2400, installmentCount: 4, firstInstallmentDate: '2026-11-15',
      season: '2026-2027', type: 'hoa',
      notes: 'SAMPLE season contract. Plow is included. Salt is extra.',
      active: true, createdBy: 'office', createdAt: now, updatedAt: now
    });
    putRecord_('customers', {
      id: 'sample-cust-hidden', sample: true, needsOfficeReview: false, name: 'SAMPLE Inactive Lane',
      phone: '', accountType: 'call_in', billingMode: 'per_visit', contractCovers: 'none',
      billingSameAsService: true, type: 'residential', season: '2025-2026',
      notes: 'SAMPLE inactive. Hidden from the driver route.', active: false, createdBy: 'office',
      createdAt: now, updatedAt: now
    });
    putRecord_('properties', {
      id: 'sample-prop-maple', sample: true, customerId: 'sample-cust-maple', name: 'Main lot',
      address: '100 Sample Plaza, Sample City', addressSource: 'manual', addressNeedsGeocode: false,
      lat: 44.9537, lng: -93.09, radiusM: 120, locationSource: 'manual', routeOrder: 1,
      notes: 'SAMPLE big lot. Wide geofence.', plowRate: 85, saltRate: 45, active: true,
      createdAt: now, updatedAt: now
    });
    putRecord_('properties', {
      id: 'sample-prop-jordan', sample: true, customerId: 'sample-cust-jordan', name: 'Driveway',
      address: '24 Sample Street, Sample City', addressSource: 'manual', addressNeedsGeocode: false,
      lat: 44.9555, lng: -93.09, radiusM: 40, locationSource: 'manual', routeOrder: 2,
      notes: 'SAMPLE driveway.', plowRate: 40, saltRate: 25, active: true,
      createdAt: now, updatedAt: now
    });
    putRecord_('properties', {
      id: 'sample-prop-cedar', sample: true, customerId: 'sample-cust-cedar', name: 'North lot',
      address: '500 Cedar Court, Sample City', addressSource: 'manual', addressNeedsGeocode: false,
      lat: 44.9572, lng: -93.0885, radiusM: 80, locationSource: 'manual', routeOrder: 3,
      notes: 'SAMPLE HOA lot.', plowRate: 0, saltRate: 35, active: true,
      createdAt: now, updatedAt: now
    });
    putRecord_('properties', {
      id: 'sample-prop-hidden', sample: true, customerId: 'sample-cust-hidden', name: 'House',
      address: '9 Inactive Lane, Sample City', addressSource: 'manual', addressNeedsGeocode: false,
      lat: 44.949, lng: -93.092, radiusM: 50, locationSource: 'manual', routeOrder: 9,
      notes: 'SAMPLE hidden stop.', plowRate: 40, saltRate: 20, active: false,
      createdAt: now, updatedAt: now
    });
    putRecord_('storms', {
      id: 'sample-storm-dec', sample: true, name: 'SAMPLE Dec 6 storm', status: 'open',
      startedAt: now, endedAt: '', seasonLabel: '2026-2027',
      notes: 'SAMPLE open storm.', createdAt: now, updatedAt: now
    });
    putRecord_('visits', {
      id: 'sample-visit-maple', sample: true, stormId: 'sample-storm-dec',
      propertyId: 'sample-prop-maple', customerId: 'sample-cust-maple', status: 'completed',
      source: 'manual', arrivedAt: '2026-12-06T13:10:00Z', departedAt: '2026-12-06T13:40:00Z',
      plow: true, salt: true, saltAmount: 2, saltUnit: 'bags', servicesConfirmed: true,
      notes: 'SAMPLE visit', arrivalLat: 44.9537, arrivalLng: -93.09, arrivalAccuracy: 8,
      departureLat: 44.9537, departureLng: -93.09, departureAccuracy: 8,
      officeEdited: false, createdAt: now, updatedAt: now, syncedAt: now
    });
    putRecord_('visits', {
      id: 'sample-visit-cedar', sample: true, stormId: 'sample-storm-dec',
      propertyId: 'sample-prop-cedar', customerId: 'sample-cust-cedar', status: 'completed',
      source: 'auto', arrivedAt: '2026-12-06T14:00:00Z', departedAt: '2026-12-06T14:25:00Z',
      plow: true, salt: true, saltAmount: 1, saltUnit: 'bags', servicesConfirmed: true,
      notes: 'SAMPLE visit. Plow is on the contract. Salt is extra.',
      arrivalLat: 44.9572, arrivalLng: -93.0885, arrivalAccuracy: 6,
      officeEdited: false, createdAt: now, updatedAt: now, syncedAt: now
    });
    var dues = ['2026-11-15', '2026-12-15', '2027-01-15', '2027-02-15'];
    dues.forEach(function (due, index) {
      putRecord_('installments', {
        id: 'sample-inst-cedar-' + (index + 1), sample: true, customerId: 'sample-cust-cedar',
        sequence: index + 1, dueDate: due, amount: 600,
        description: 'Season installment ' + (index + 1) + ' of 4',
        status: 'scheduled', createdAt: now, updatedAt: now
      });
    });
    return toast_('Sample customers, one open storm, two visits, and Cedar HOA installments are loaded. Remove them with Snow Ops → Remove sample data.');
  });
}

function clearSampleData() {
  return withLock_(function () {
    var customers = readTable_('customers').filter(function (row) { return isYes(row.sample); });
    var customerIds = {};
    customers.forEach(function (row) { customerIds[String(row.id)] = true; });
    var properties = readTable_('properties').filter(function (row) {
      return isYes(row.sample) || customerIds[String(row.customerId)];
    });
    var propertyIds = {};
    properties.forEach(function (row) { propertyIds[String(row.id)] = true; });
    var visits = readTable_('visits').filter(function (row) {
      return isYes(row.sample) || customerIds[String(row.customerId)] || propertyIds[String(row.propertyId)];
    });
    var visitIds = {};
    visits.forEach(function (row) { visitIds[String(row.id)] = true; });
    var invoices = readTable_('invoices').filter(function (row) {
      return isYes(row.sample) || customerIds[String(row.customerId)];
    });
    var invoiceIds = {};
    invoices.forEach(function (row) { invoiceIds[String(row.id)] = true; });
    var gps = deleteRows_('gps', function (row) { return visitIds[String(row.visitId)]; });
    var lines = deleteRows_('lines', function (row) { return invoiceIds[String(row.invoiceId)]; });
    var removedInvoices = deleteRows_('invoices', function (row) { return invoiceIds[String(row.id)]; });
    var removedVisits = deleteRows_('visits', function (row) { return visitIds[String(row.id)]; });
    var removedInstallments = deleteRows_('installments', function (row) {
      return isYes(row.sample) || customerIds[String(row.customerId)];
    });
    var removedProperties = deleteRows_('properties', function (row) { return propertyIds[String(row.id)]; });
    var removedCustomers = deleteRows_('customers', function (row) { return customerIds[String(row.id)]; });
    var removedStorms = deleteRows_('storms', function (row) { return isYes(row.sample); });
    return toast_('Removed sample data: ' + removedCustomers + ' customers, ' + removedProperties + ' properties, ' + removedVisits + ' visits, ' + gps + ' GPS points, ' + removedInstallments + ' installments, ' + removedInvoices + ' invoices, ' + lines + ' invoice lines, ' + removedStorms + ' storms.');
  });
}

function normLoose_(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findImportHeaderRow_(values) {
  var best = null;
  var limit = Math.min(values.length, 25);
  for (var r = 0; r < limit; r++) {
    var info = mapImportHeaders(values[r]);
    var score = Object.keys(info.fields).length;
    if (info.fields.name != null) score += 3;
    if (info.fields.address != null) score += 3;
    if (!best || score > best.score) best = { row: r, score: score, info: info };
  }
  if (!best || best.info.fields.name == null || best.score < 5) return null;
  return best;
}

function importStatusColumn_(headers) {
  for (var i = 0; i < headers.length; i++) {
    if (normHeader(headers[i]) === 'snowopsimport') return i;
  }
  return headers.length;
}

function duplicateImport_(customers, properties, interpreted) {
  var name = normLoose_(interpreted.customer.name);
  var address = normLoose_(interpreted.property.address);
  for (var i = 0; i < customers.length; i++) {
    if (normLoose_(customers[i].name) !== name) continue;
    for (var j = 0; j < properties.length; j++) {
      if (String(properties[j].customerId) !== String(customers[i].id)) continue;
      if (normLoose_(properties[j].address) === address) return true;
    }
  }
  return false;
}

function importCustomers() {
  return toast_(importCustomersCore_());
}

function importCustomersCore_() {
  return withLock_(function () {
    setupSheets();
    var sh = sheet_('importSheet');
    var values = sh.getDataRange().getValues();
    var header = findImportHeaderRow_(values);
    if (!header) return 'Could not find a header row with a customer or account name.';
    var headers = values[header.row];
    var statusCol = importStatusColumn_(headers);
    sh.getRange(header.row + 1, statusCol + 1).setValue('SnowOpsImport');
    var batch = 'imp-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    var settings = readSettings_();
    var customers = readTable_('customers');
    var properties = readTable_('properties');
    var summary = { imported: 0, skipped: 0, errors: 0, ungeocoded: 0 };
    for (var r = header.row + 1; r < values.length; r++) {
      var cells = values[r];
      var blank = cells.every(function (cell) { return cell === '' || cell == null; });
      if (blank) continue;
      if (/^imported\b/i.test(String(cells[statusCol] || ''))) {
        summary.skipped++;
        continue;
      }
      var interpreted = rowFromImport(headers, cells);
      if (interpreted.skip) continue;
      if (interpreted.error) {
        sh.getRange(r + 1, statusCol + 1).setValue(interpreted.error);
        summary.errors++;
        continue;
      }
      if (duplicateImport_(customers, properties, interpreted)) {
        sh.getRange(r + 1, statusCol + 1).setValue('already imported');
        summary.skipped++;
        continue;
      }
      var customerId = Utilities.getUuid();
      var propertyId = Utilities.getUuid();
      var prop = interpreted.property;
      var located = false;
      if (!String(prop.address || '').trim() && !hasCoordinate(prop.lat)) {
        prop.needsPin = true;
        prop.addressNeedsGeocode = false;
        prop.locationSource = '';
        summary.ungeocoded++;
      } else if (hasCoordinate(prop.lat) && hasCoordinate(prop.lng)) {
        located = true;
        prop.needsPin = false;
        if (addressNeedsLookup(prop.address, prop.addressNeedsGeocode)) {
          var reversed = reverseGeocode_(Number(prop.lat), Number(prop.lng));
          if (reversed) {
            prop.address = reversed.formatted;
            prop.addressSource = 'geocoded';
            prop.addressNeedsGeocode = false;
          }
        }
      } else if (String(prop.address || '').trim()) {
        var coded = geocodeAddress_(prop.address);
        if (coded) {
          prop.lat = coded.lat;
          prop.lng = coded.lng;
          prop.locationSource = 'geocoded';
          prop.addressSource = 'geocoded';
          prop.addressNeedsGeocode = false;
          prop.needsPin = false;
          located = true;
        } else {
          prop.addressSource = 'import';
          prop.addressNeedsGeocode = true;
          prop.needsPin = true;
          prop.locationSource = '';
          summary.ungeocoded++;
        }
      }
      if (!prop.radiusM) prop.radiusM = Number(settings.defaultRadiusM) || 50;
      var now = nowIso_();
      var customer = putRecord_('customers', Object.assign(interpreted.customer, {
        id: customerId,
        sample: false,
        needsOfficeReview: true,
        importBatch: batch,
        createdBy: 'import',
        season: interpreted.customer.season || settings.seasonLabel || seasonForDate(now),
        createdAt: now,
        updatedAt: now
      }));
      var property = putRecord_('properties', Object.assign(prop, {
        id: propertyId,
        sample: false,
        customerId: customerId,
        active: true,
        createdAt: now,
        updatedAt: now
      }));
      if (customer.billingMode === 'seasonal') replaceInstallments_(customer);
      customers.push(customer);
      properties.push(property);
      sh.getRange(r + 1, statusCol + 1).setValue('imported ' + customerId + (located ? '' : ' (no pin)'));
      summary.imported++;
      if (summary.imported % 8 === 0) SpreadsheetApp.flush();
    }
    writeSetting_('lastImportBatch', batch);
    return 'Import ' + batch + ': ' + summary.imported + ' added, ' + summary.skipped + ' skipped, ' + summary.errors + ' need a fix, ' + summary.ungeocoded + ' without a pin. New rows are marked Needs office review.';
  });
}

function undoLastImport() {
  return toast_(undoLastImportCore_());
}

function undoLastImportCore_() {
  return withLock_(function () {
    var batch = String(readSettings_().lastImportBatch || '');
    if (!batch) return 'There is no import to undo.';
    var customers = readTable_('customers').filter(function (row) { return String(row.importBatch) === batch; });
    var removed = 0;
    var kept = 0;
    customers.forEach(function (customer) {
      var visitCount = readTable_('visits').some(function (row) { return String(row.customerId) === String(customer.id); });
      var invoiceCount = readTable_('invoices').some(function (row) {
        return String(row.customerId) === String(customer.id) && row.status !== 'void';
      });
      if (visitCount || invoiceCount || !isYes(customer.needsOfficeReview)) {
        kept++;
        return;
      }
      deleteRows_('installments', function (row) { return String(row.customerId) === String(customer.id); });
      deleteRows_('properties', function (row) { return String(row.customerId) === String(customer.id); });
      deleteRows_('customers', function (row) { return String(row.id) === String(customer.id); });
      removed++;
    });
    return 'Undo ' + batch + ': removed ' + removed + ' customers. Kept ' + kept + ' that were reviewed or already have a visit or invoice.';
  });
}

function geocodeMissingPins() {
  return withLock_(function () {
    var updated = 0;
    var failed = 0;
    readTable_('properties').forEach(function (property) {
      var hasPin = hasCoordinate(property.lat) && hasCoordinate(property.lng);
      var lookupAddress = addressNeedsLookup(property.address, property.addressNeedsGeocode);
      if (hasPin && !lookupAddress) return;
      var now = nowIso_();
      if (hasPin && lookupAddress) {
        var reversed = reverseGeocode_(Number(property.lat), Number(property.lng));
        if (!reversed) {
          failed++;
          return;
        }
        property.address = reversed.formatted;
        property.addressSource = 'geocoded';
        property.addressNeedsGeocode = false;
        property.updatedAt = now;
        upsertById_('properties', property);
        updated++;
        return;
      }
      if (!property.address || lookupAddress) {
        failed++;
        return;
      }
      var coded = geocodeAddress_(property.address);
      if (!coded) {
        failed++;
        return;
      }
      property.lat = coded.lat;
      property.lng = coded.lng;
      property.locationSource = 'geocoded';
      property.addressNeedsGeocode = false;
      property.needsPin = false;
      property.addressSource = property.addressSource || 'geocoded';
      property.updatedAt = now;
      upsertById_('properties', property);
      updated++;
    });
    return toast_('Updated ' + updated + ' pins or addresses. Could not locate ' + failed + '. Names with no address stay marked Needs address/pin until someone sets a pin.');
  });
}

function loadRouteSheet() {
  return toast_(loadRouteSheetCore_());
}

function loadRouteSheetCore_() {
  return withLock_(function () {
    setupSheets();
    if (typeof ROUTE_SHEET === 'undefined' || !ROUTE_SHEET.length) {
      return 'No account list is built into this public copy of the script. Paste data/route-sheet.csv onto the Import tab, header row included, then run Import pasted customers. That CSV stays on your computer.';
    }
    var settings = readSettings_();
    var known = {};
    readTable_('customers').forEach(function (customer) {
      known[normLoose_(customer.name)] = true;
    });
    var added = 0;
    var skipped = 0;
    var now = nowIso_();
    var season = settings.seasonLabel || seasonForDate(now);
    var radius = Number(settings.defaultRadiusM) || 50;
    ROUTE_SHEET.forEach(function (row) {
      var key = normLoose_(row.name);
      if (!key || known[key]) {
        skipped++;
        return;
      }
      var customerId = Utilities.getUuid();
      var note = row.note || '';
      putRecord_('customers', {
        id: customerId,
        sample: false,
        needsOfficeReview: true,
        importBatch: 'route-sheet',
        name: row.name,
        accountType: '',
        billingMode: '',
        contractCovers: '',
        billingSameAsService: true,
        season: season,
        type: 'unknown',
        notes: note,
        active: true,
        createdBy: 'route-sheet',
        createdAt: now,
        updatedAt: now
      });
      putRecord_('properties', {
        id: Utilities.getUuid(),
        sample: false,
        customerId: customerId,
        name: row.name,
        address: '',
        addressSource: '',
        addressNeedsGeocode: false,
        needsPin: true,
        lat: '',
        lng: '',
        radiusM: radius,
        locationSource: '',
        routeGroup: row.routeGroup,
        routeOrder: row.routeOrder,
        notes: note,
        active: true,
        createdAt: now,
        updatedAt: now
      });
      known[key] = true;
      added++;
    });
    return 'Armstrong route sheet: added ' + added + ' accounts and skipped ' + skipped + ' that were already there. These are real accounts. Each one needs a pin or address, prices, and office review before it can be billed.';
  });
}

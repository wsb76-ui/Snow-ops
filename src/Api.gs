/**
 * JSON API for the driver app.
 * Browsers POST text/plain (not application/json) so the request stays a simple
 * CORS request. Apps Script web apps do not answer a CORS preflight.
 * Deploy as the owner, access "Anyone", and call the /exec URL.
 */

function doGet() {
  return ContentService
    .createTextOutput('Snow Ops API is running. Open the driver app and paste this page’s address into it. This link is the data connection, not the screen the driver uses.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    var body = raw ? JSON.parse(raw) : {};
    var result = dispatch_(body.action, body.pin, body.payload || {});
    return jsonOut_(result);
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function dispatch_(action, pin, payload) {
  var routes = {
    auth: apiAuth_,
    bootstrap: apiBootstrap_,
    saveSettings: apiSaveSettings_,
    upsertDriverStop: apiUpsertDriverStop_,
    saveCustomer: apiSaveCustomer_,
    saveProperty: apiSaveProperty_,
    setPin: apiSetPin_,
    startStorm: apiStartStorm_,
    updateStorm: apiUpdateStorm_,
    closeStorm: apiCloseStorm_,
    upsertVisits: apiUpsertVisits_,
    appendGpsPoints: apiAppendGps_,
    uploadPhoto: apiUploadPhoto_,
    listVisits: apiListVisits_,
    updateVisit: apiUpdateVisit_,
    previewInvoices: apiPreviewInvoices_,
    createDraftInvoices: apiCreateDraftInvoices_,
    listInvoices: apiListInvoices_,
    getInvoice: apiGetInvoice_,
    setInvoiceStatus: apiSetInvoiceStatus_,
    generateInvoicePdf: apiGenerateInvoicePdf_,
    emailInvoice: apiEmailInvoice_,
    recordPayment: apiRecordPayment_,
    customerHistory: apiCustomerHistory_,
    dashboard: apiDashboard_,
    runImport: apiRunImport_,
    undoImport: apiUndoImport_,
    loadRouteSheet: apiLoadRouteSheet_
  };
  if (!routes[action]) throw new Error('Unknown action.');
  return routes[action](pin, payload || {});
}

function roleForPin_(pin) {
  var props = PropertiesService.getScriptProperties();
  var driver = props.getProperty('DRIVER_PIN');
  var admin = props.getProperty('ADMIN_PIN');
  if (!driver || !admin) {
    throw new Error('Set DRIVER_PIN and ADMIN_PIN in Script properties. Use two different PINs.');
  }
  var value = pin == null ? '' : String(pin);
  if (!value) return '';
  if (value === String(admin)) return 'admin';
  if (value === String(driver)) return 'driver';
  return '';
}

function requireRole_(pin, roles) {
  var role = roleForPin_(pin);
  if (!role) throw new Error('Wrong PIN.');
  if (roles.indexOf(role) === -1) throw new Error('That PIN cannot do this.');
  return role;
}

function apiAuth_(pin) {
  var role = requireRole_(pin, ['driver', 'admin']);
  return { ok: true, role: role };
}

function apiBootstrap_(pin) {
  var role = requireRole_(pin, ['driver', 'admin']);
  var settings = readSettings_();
  var customers = readTable_('customers').filter(function (customer) {
    return role === 'admin' || isActive(customer.active);
  });
  var allowed = {};
  customers.forEach(function (customer) { allowed[String(customer.id)] = true; });
  var properties = readTable_('properties').filter(function (property) {
    if (role === 'admin') return true;
    return isActive(property.active) && allowed[String(property.customerId)];
  });
  return {
    ok: true,
    role: role,
    serverTime: nowIso_(),
    settings: clientSettings_(settings),
    customers: customers.map(function (row) { return withIsoDates_('customers', row); }),
    properties: properties.map(function (row) { return withIsoDates_('properties', row); }),
    storms: readTable_('storms').map(function (row) { return withIsoDates_('storms', row); })
  };
}

function apiSaveSettings_(pin, payload) {
  requireRole_(pin, ['admin']);
  var incoming = (payload && payload.settings) || {};
  var numeric = {
    defaultRadiusM: [10, 500],
    largeLotRadiusM: [20, 1000],
    exitDwellSeconds: [15, 180],
    exitBufferM: [5, 150],
    maxAutoAccuracyM: [15, 300],
    newStopDwellSeconds: [30, 90],
    gpsMinSampleSeconds: [5, 120],
    defaultStoneRate: [0, 500],
    geocodeSouth: [24, 50],
    geocodeNorth: [24, 50],
    geocodeWest: [-130, -60],
    geocodeEast: [-130, -60]
  };
  return withLock_(function () {
    EDITABLE_SETTINGS.forEach(function (key) {
      if (incoming[key] == null) return;
      var value = incoming[key];
      if (numeric[key]) {
        var number = Number(value);
        if (!isFinite(number) || number < numeric[key][0] || number > numeric[key][1]) {
          throw new Error(key + ' must be between ' + numeric[key][0] + ' and ' + numeric[key][1] + '.');
        }
        value = String(number);
      }
      writeSetting_(key, value);
    });
    return { ok: true, settings: clientSettings_(readSettings_()) };
  });
}

function apiRunImport_(pin) {
  requireRole_(pin, ['admin']);
  return { ok: true, message: importCustomersCore_() };
}

function apiUndoImport_(pin) {
  requireRole_(pin, ['admin']);
  return { ok: true, message: undoLastImportCore_() };
}

function apiLoadRouteSheet_(pin) {
  requireRole_(pin, ['admin']);
  return { ok: true, message: loadRouteSheetCore_() };
}

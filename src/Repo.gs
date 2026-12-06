function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActive();
  if (!active) {
    throw new Error('Bind this script to the Snow Ops spreadsheet, or set SPREADSHEET_ID in Script Properties.');
  }
  return active;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function sheet_(key) {
  var name = SHEET_NAMES[key];
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Missing the ' + name + ' tab. Run setupSheets from the Snow Ops menu.');
  return sh;
}

function nowIso_() {
  return new Date().toISOString();
}

function toSheetDateTime_(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  }
  var s = String(value).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + ' 00:00:00';
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) && s.indexOf('T') === -1 && !/[zZ]|[+-]\d{2}/.test(s)) {
    return s.replace('T', ' ').slice(0, 19);
  }
  var d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function toSheetDateOnly_(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return dateKey(value);
}

function sheetDateTimeToIso_(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : value.toISOString();
  var s = String(value).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    var zoned = new Date(s);
    return isNaN(zoned.getTime()) ? s : zoned.toISOString();
  }
  try {
    var parsed = Utilities.parseDate(s.replace('T', ' ').slice(0, 19), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    return parsed.toISOString();
  } catch (err) {
    var fallback = new Date(s);
    return isNaN(fallback.getTime()) ? s : fallback.toISOString();
  }
}

function coerceIn_(key, field, value) {
  if ((BOOL_FIELDS[key] || []).indexOf(field) !== -1) {
    if (value === '' || value == null) return '';
    return isYes(value);
  }
  if ((DATETIME_FIELDS[key] || []).indexOf(field) !== -1) return toSheetDateTime_(value);
  if ((DATE_FIELDS[key] || []).indexOf(field) !== -1) return toSheetDateOnly_(value);
  if (field === 'id' || /Id$/.test(field)) return value == null || value === '' ? '' : String(value);
  return value == null ? '' : value;
}

function coerceOut_(key, field, value) {
  if ((BOOL_FIELDS[key] || []).indexOf(field) !== -1) {
    if (value === '' || value == null) return false;
    return isYes(value);
  }
  if ((DATETIME_FIELDS[key] || []).indexOf(field) !== -1) return toSheetDateTime_(value);
  if ((DATE_FIELDS[key] || []).indexOf(field) !== -1) return toSheetDateOnly_(value);
  if (value == null) return '';
  return value;
}

function headerRow_(sh) {
  var last = Math.max(sh.getLastColumn(), 1);
  var row = sh.getRange(1, 1, 1, last).getValues()[0].map(function (h) { return String(h || ''); });
  if (row.every(function (h) { return !h; })) return [];
  return row;
}

function ensureHeaders_(key) {
  var sh = sheet_(key);
  var want = HEADERS[key];
  var current = headerRow_(sh);
  var changed = current.length === 0;
  want.forEach(function (h) {
    if (current.indexOf(h) === -1) {
      current.push(h);
      changed = true;
    }
  });
  if (changed) {
    sh.getRange(1, 1, 1, current.length).setValues([current]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, current.length).setFontWeight('bold');
  }
  return current;
}

function readTable_(key) {
  var sh = sheet_(key);
  var headers = ensureHeaders_(key);
  var values = sh.getDataRange().getValues();
  var out = [];
  var idField = key === 'settings' ? 'key' : 'id';
  for (var r = 1; r < values.length; r++) {
    var obj = { _row: r + 1 };
    var any = false;
    headers.forEach(function (h, i) {
      if (!h) return;
      var value = i < values[r].length ? values[r][i] : '';
      obj[h] = coerceIn_(key, h, value);
      if (obj[h] !== '' && obj[h] !== false) any = true;
    });
    if (!any) continue;
    if (idField === 'id' && !obj.id) continue;
    if (idField === 'key' && !obj.key) continue;
    out.push(obj);
  }
  return out;
}

function findById_(rows, id) {
  var want = String(id);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === want) return rows[i];
  }
  return null;
}

function writeObjectAt_(key, rowNumber, obj) {
  var sh = sheet_(key);
  var headers = ensureHeaders_(key);
  var line = headers.map(function (h) {
    return h ? coerceOut_(key, h, obj[h]) : '';
  });
  sh.getRange(rowNumber, 1, 1, headers.length).setValues([line]);
}

function upsertById_(key, obj) {
  if (!obj || !obj.id) throw new Error('Missing id.');
  var sh = sheet_(key);
  var headers = ensureHeaders_(key);
  var idCol = headers.indexOf('id');
  var last = sh.getLastRow();
  if (last >= 2 && idCol !== -1) {
    var ids = sh.getRange(2, idCol + 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(obj.id)) {
        writeObjectAt_(key, i + 2, obj);
        return { created: false, row: i + 2 };
      }
    }
  }
  var dest = Math.max(last, 1) + 1;
  writeObjectAt_(key, dest, obj);
  return { created: true, row: dest };
}

function deleteRows_(key, predicate) {
  var rows = readTable_(key).filter(predicate);
  rows.sort(function (a, b) { return b._row - a._row; });
  var sh = sheet_(key);
  rows.forEach(function (row) { sh.deleteRow(row._row); });
  return rows.length;
}

function readSettings_() {
  var out = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) { out[key] = DEFAULT_SETTINGS[key]; });
  readTable_('settings').forEach(function (row) {
    if (row.key) out[String(row.key)] = row.value == null ? '' : String(row.value);
  });
  return out;
}

function writeSetting_(key, value) {
  var sh = sheet_('settings');
  var headers = ensureHeaders_('settings');
  var keyCol = headers.indexOf('key');
  var last = sh.getLastRow();
  var stored = value == null ? '' : String(value);
  if (last >= 2 && keyCol !== -1) {
    var keys = sh.getRange(2, keyCol + 1, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(key)) {
        writeObjectAt_('settings', i + 2, { key: key, value: stored });
        return;
      }
    }
  }
  writeObjectAt_('settings', Math.max(last, 1) + 1, { key: key, value: stored });
}

function clientSettings_(settings) {
  var out = {};
  CLIENT_SETTING_KEYS.forEach(function (key) { out[key] = settings[key]; });
  return out;
}

function blankRecord_(key) {
  var obj = {};
  HEADERS[key].forEach(function (h) { obj[h] = ''; });
  return obj;
}

function publicRecord_(obj) {
  var out = {};
  Object.keys(obj).forEach(function (key) {
    if (key === '_row') return;
    var value = obj[key];
    out[key] = value instanceof Date ? value.toISOString() : value;
  });
  return out;
}

function withIsoDates_(key, obj) {
  var out = publicRecord_(obj);
  (DATETIME_FIELDS[key] || []).forEach(function (field) {
    out[field] = sheetDateTimeToIso_(obj[field]);
  });
  (DATE_FIELDS[key] || []).forEach(function (field) {
    out[field] = toSheetDateOnly_(obj[field]);
  });
  return out;
}

function folderBySetting_(settingKey, propKey, title) {
  var settings = readSettings_();
  var props = PropertiesService.getScriptProperties();
  var id = settings[settingKey] || props.getProperty(propKey) || '';
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (err) {
      id = '';
    }
  }
  var created = DriveApp.createFolder(title);
  props.setProperty(propKey, created.getId());
  writeSetting_(settingKey, created.getId());
  try {
    created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err2) {}
  return created;
}

function photoFolder_() {
  return folderBySetting_('photoFolderId', 'PHOTO_FOLDER_ID', 'Snow Ops Photos');
}

function invoiceFolder_() {
  return folderBySetting_('invoiceFolderId', 'INVOICE_FOLDER_ID', 'Snow Ops Invoices');
}

function toast_(message) {
  try {
    ss_().toast(String(message), 'Snow Ops', 8);
  } catch (err) {}
  return String(message);
}

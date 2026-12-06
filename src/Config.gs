var SHEET_NAMES = {
  customers: 'Customers',
  properties: 'Properties',
  storms: 'Storms',
  visits: 'Visits',
  gps: 'GpsPoints',
  invoices: 'Invoices',
  lines: 'InvoiceLines',
  installments: 'Installments',
  settings: 'Settings',
  importSheet: 'Import',
  replies: 'InvoiceReplies'
};

var HEADERS = {
  customers: [
    'id', 'sample', 'needsOfficeReview', 'importBatch', 'name', 'phone', 'email', 'billingEmails', 'paymentMethods',
    'accountType', 'billingMode', 'contractCovers', 'billingSameAsService', 'billingAddress',
    'seasonalAmount', 'installmentCount', 'firstInstallmentDate', 'season', 'type',
    'notes', 'active', 'createdBy', 'createdAt', 'updatedAt'
  ],
  properties: [
    'id', 'sample', 'customerId', 'name', 'address', 'addressSource', 'addressNeedsGeocode',
    'lat', 'lng', 'radiusM', 'locationSource', 'routeGroup', 'routeOrder', 'notes',
    'plowRate', 'saltRate', 'walksRate', 'stoneRate', 'needsPin', 'active', 'createdAt', 'updatedAt'
  ],
  storms: [
    'id', 'sample', 'name', 'status', 'stormDate', 'snowfall', 'temperature',
    'startedAt', 'endedAt', 'seasonLabel', 'notes', 'createdAt', 'updatedAt'
  ],
  visits: [
    'id', 'sample', 'stormId', 'propertyId', 'customerId', 'status', 'source',
    'arrivedAt', 'departedAt', 'timingUncertain', 'timingNote',
    'plow', 'salt', 'walks', 'stone', 'saltAmount', 'saltUnit', 'servicesConfirmed', 'notes',
    'photoFileId', 'photoUrl', 'photoClientId',
    'arrivalLat', 'arrivalLng', 'arrivalAccuracy',
    'departureLat', 'departureLng', 'departureAccuracy',
    'officeEdited', 'createdAt', 'updatedAt', 'syncedAt'
  ],
  gps: ['id', 'visitId', 'lat', 'lng', 'accuracy', 'recordedAt', 'seq'],
  invoices: [
    'id', 'sample', 'number', 'customerId', 'status', 'periodStart', 'periodEnd',
    'subtotal', 'total', 'notes', 'pdfFileId', 'pdfUrl', 'sentAt', 'sentVia', 'paidAt', 'paymentMethod',
    'gmailThreadId', 'needsAttention', 'createdAt', 'updatedAt'
  ],
  replies: ['id', 'invoiceId', 'messageId', 'from', 'receivedAt', 'snippet'],
  lines: [
    'id', 'invoiceId', 'sortOrder', 'lineType', 'description', 'quantity', 'unitPrice', 'amount',
    'includedInContract', 'propertyId', 'visitId', 'installmentId'
  ],
  installments: [
    'id', 'sample', 'customerId', 'sequence', 'dueDate', 'amount', 'description',
    'status', 'invoiceId', 'createdAt', 'updatedAt'
  ],
  settings: ['key', 'value'],
  importSheet: []
};

var BOOL_FIELDS = {
  customers: ['sample', 'needsOfficeReview', 'billingSameAsService', 'active'],
  properties: ['sample', 'addressNeedsGeocode', 'needsPin', 'active'],
  storms: ['sample'],
  visits: ['sample', 'timingUncertain', 'plow', 'salt', 'walks', 'stone', 'servicesConfirmed', 'officeEdited'],
  gps: [],
  invoices: ['sample', 'needsAttention'],
  replies: [],
  lines: ['includedInContract'],
  installments: ['sample'],
  settings: []
};

var DATETIME_FIELDS = {
  customers: ['createdAt', 'updatedAt'],
  properties: ['createdAt', 'updatedAt'],
  storms: ['startedAt', 'endedAt', 'createdAt', 'updatedAt'],
  visits: ['arrivedAt', 'departedAt', 'createdAt', 'updatedAt', 'syncedAt'],
  gps: ['recordedAt'],
  invoices: ['sentAt', 'paidAt', 'createdAt', 'updatedAt'],
  replies: ['receivedAt'],
  lines: [],
  installments: ['createdAt', 'updatedAt'],
  settings: []
};

var DATE_FIELDS = {
  customers: ['firstInstallmentDate'],
  properties: [],
  storms: ['stormDate'],
  visits: [],
  gps: [],
  invoices: ['periodStart', 'periodEnd'],
  lines: [],
  installments: ['dueDate'],
  settings: []
};

var MONEY_FIELDS = {
  customers: ['seasonalAmount'],
  properties: ['plowRate', 'saltRate', 'walksRate', 'stoneRate'],
  storms: [],
  visits: [],
  gps: [],
  invoices: ['subtotal', 'total'],
  lines: ['unitPrice', 'amount'],
  installments: ['amount'],
  settings: []
};

var DEFAULT_SETTINGS = {
  businessName: 'Snow Ops',
  businessAddress: '',
  businessPhone: '',
  businessEmail: '',
  seasonLabel: '2026-2027',
  seasonStart: '2026-11-01',
  seasonEnd: '2027-04-15',
  defaultRadiusM: '50',
  largeLotRadiusM: '120',
  exitDwellSeconds: '45',
  exitBufferM: '20',
  maxAutoAccuracyM: '65',
  newStopDwellSeconds: '45',
  gpsMinSampleSeconds: '15',
  saltUnit: 'bags',
  defaultStoneRate: '',
  geocodeBias: 'Armstrong County, PA',
  geocodeSouth: '40.62',
  geocodeWest: '-79.72',
  geocodeNorth: '41.17',
  geocodeEast: '-79.26',
  invoicePrefix: 'INV',
  nextInvoiceNumber: '1001',
  photoFolderId: '',
  invoiceFolderId: ''
};

var CLIENT_SETTING_KEYS = [
  'businessName', 'businessAddress', 'businessPhone', 'businessEmail',
  'seasonLabel', 'seasonStart', 'seasonEnd',
  'defaultRadiusM', 'largeLotRadiusM', 'exitDwellSeconds', 'exitBufferM',
  'maxAutoAccuracyM', 'newStopDwellSeconds', 'gpsMinSampleSeconds', 'saltUnit', 'defaultStoneRate',
  'geocodeBias', 'geocodeSouth', 'geocodeWest', 'geocodeNorth', 'geocodeEast',
  'invoicePrefix'
];

var EDITABLE_SETTINGS = CLIENT_SETTING_KEYS.slice();

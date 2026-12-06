const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const logic = require('../web/js/logic.js');

const {
  haversineMeters, reduceGps, initialGeoState, manualArm, reduceIdle, initialIdleState,
  recoverBoundary, splitMoney, addMonthsIso, planInstallments, buildInvoiceDrafts,
  blockedKeysFromInvoices, rowFromImport, navUrl, nextUnfinishedProperty, seasonForDate,
  visitChargeLines, isActive, showsOnRoute, normalizePaymentMethods, smsLink, invoiceSmsBody
} = logic;

function move(lat, lng, northM, eastM) {
  return {
    lat: lat + northM / 111320,
    lng: lng + eastM / (111320 * Math.cos(lat * Math.PI / 180))
  };
}

function fixAt(lat, lng, northM, atMs, accuracy) {
  const point = move(lat, lng, northM, 0);
  return { lat: point.lat, lng: point.lng, accuracy: accuracy == null ? 5 : accuracy, atMs: atMs };
}

const yard = { id: 'yard', lat: 45, lng: -93, radiusM: 50, active: true };
const geoOpt = { dwellMs: 45000, bufferM: 20, maxAccuracyM: 65 };

test('haversine is about 111.3 m per 0.001 degree of latitude', () => {
  const meters = haversineMeters({ lat: 45, lng: -93 }, { lat: 45.001, lng: -93 });
  assert.ok(meters > 110 && meters < 112);
});

test('entering a fence starts a visit and jitter inside the buffer does not end it', () => {
  let state = initialGeoState();
  let step = reduceGps(state, fixAt(45, -93, 0, 0), [yard], geoOpt);
  assert.equal(step.events[0].type, 'enter');
  state = step.state;

  step = reduceGps(state, fixAt(45, -93, 60, 5000), [yard], geoOpt);
  assert.equal(step.state.phase, 'inside');
  assert.ok(!step.events.some((event) => event.type === 'exit'));

  step = reduceGps(step.state, fixAt(45, -93, 80, 10000), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
  const leavingAt = step.state.leavingSinceMs;

  step = reduceGps(step.state, fixAt(45, -93, 60, 20000), [yard], geoOpt);
  assert.equal(step.state.phase, 'inside');
  assert.equal(step.state.leavingSinceMs, null);

  step = reduceGps(step.state, fixAt(45, -93, 90, 30000), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
  step = reduceGps(step.state, fixAt(45, -93, 90, 30000 + 44999), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
  step = reduceGps(step.state, fixAt(45, -93, 90, step.state.leavingSinceMs + 45000), [yard], geoOpt);
  assert.ok(step.events.some((event) => event.type === 'exit'));
  assert.equal(step.state.phase, 'outside');
  assert.ok(leavingAt);
});

test('weak GPS does not enter, and it freezes the leave timer', () => {
  let step = reduceGps(initialGeoState(), fixAt(45, -93, 0, 0, 200), [yard], geoOpt);
  assert.equal(step.events[0].type, 'weak_gps');
  assert.equal(step.state.phase, 'outside');

  step = reduceGps(initialGeoState(), fixAt(45, -93, 0, 0), [yard], geoOpt);
  step = reduceGps(step.state, fixAt(45, -93, 90, 1000), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
  step = reduceGps(step.state, fixAt(45, -93, 90, 31000, 400), [yard], geoOpt);
  const frozen = step.state.leavingSinceMs;
  step = reduceGps(step.state, fixAt(45, -93, 90, 50000, 5), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
  assert.ok(50000 - frozen < 45000);
  step = reduceGps(step.state, fixAt(45, -93, 90, frozen + 45000, 5), [yard], geoOpt);
  assert.ok(step.events.some((event) => event.type === 'exit'));
});

test('overlapping fences ask for a choice instead of auto-entering', () => {
  const other = { id: 'other', lat: 45, lng: -93, radiusM: 50, active: true };
  const step = reduceGps(initialGeoState(), fixAt(45, -93, 0, 0), [yard, other], geoOpt);
  assert.equal(step.events[0].type, 'overlap');
  assert.equal(step.state.phase, 'outside');
  assert.deepEqual(step.events[0].propertyIds.sort(), ['other', 'yard']);
});

test('a manual stop is not auto-closed until the truck has been seen inside it', () => {
  let state = manualArm('yard');
  let step = reduceGps(state, fixAt(45, -93, 400, 0), [yard], geoOpt);
  assert.equal(step.events[0].type, 'holding');
  assert.equal(step.state.phase, 'inside');
  step = reduceGps(step.state, fixAt(45, -93, 0, 1000), [yard], geoOpt);
  assert.equal(step.state.seenInside, true);
  step = reduceGps(step.state, fixAt(45, -93, 100, 2000), [yard], geoOpt);
  assert.equal(step.state.phase, 'leaving');
});

test('inactive properties do not trigger a fence', () => {
  const hidden = Object.assign({}, yard, { active: false });
  const step = reduceGps(initialGeoState(), fixAt(45, -93, 0, 0), [hidden], geoOpt);
  assert.equal(step.state.phase, 'outside');
  assert.equal(isActive(false), false);
  assert.equal(isActive(''), true);
  assert.equal(isActive('hidden'), false);
});

test('a stopped truck outside every fence is offered as a new customer', () => {
  let state = initialIdleState();
  let prompted = false;
  for (let t = 0; t <= 45000; t += 15000) {
    const step = reduceIdle(state, fixAt(45, -93, 0, t), false, { dwellMs: 45000, resetM: 40, maxAccuracyM: 65 });
    state = step.state;
    prompted = prompted || step.prompt;
    if (t < 45000) assert.equal(step.prompt, false);
  }
  assert.equal(prompted, true);

  state = initialIdleState();
  let step = reduceIdle(state, fixAt(45, -93, 0, 0), false, { dwellMs: 45000 });
  step = reduceIdle(step.state, fixAt(45, -93, 0, 20000), true, { dwellMs: 45000 });
  assert.equal(step.state.anchorLat, null);

  step = reduceIdle(initialIdleState(), fixAt(45, -93, 0, 0), false, { dwellMs: 45000, resetM: 40 });
  step = reduceIdle(step.state, fixAt(45, -93, 80, 30000), false, { dwellMs: 45000, resetM: 40 });
  assert.equal(step.prompt, false);
  assert.equal(step.state.sinceMs, 30000);
});

test('resume uses a GPS timestamp from the gap when the device has one', () => {
  const dated = recoverBoundary(1_000_000, 1_060_000, 1_120_000);
  assert.equal(dated.used, 'gps_timestamp');
  assert.equal(dated.uncertain, false);
  assert.equal(dated.atMs, 1_060_000);

  const woke = recoverBoundary(1_000_000, 1_120_000, 1_120_000);
  assert.equal(woke.used, 'resumed_at');
  assert.equal(woke.uncertain, true);

  const live = recoverBoundary(null, 5_000, 5_000);
  assert.equal(live.used, 'live');
  assert.equal(live.uncertain, false);
});

test('money splits keep whole cents and the last installment absorbs the remainder', () => {
  assert.deepEqual(splitMoney(2400, 4), [600, 600, 600, 600]);
  assert.deepEqual(splitMoney(1000, 3), [333.33, 333.33, 333.34]);
  assert.equal(addMonthsIso('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsIso('2026-11-15', 1), '2026-12-15');
  assert.equal(seasonForDate('2026-12-06'), '2026-2027');
  assert.equal(seasonForDate('2026-03-02'), '2025-2026');
  const plan = planInstallments({
    billingMode: 'seasonal',
    seasonalAmount: '$2,400',
    installmentCount: 4,
    firstInstallmentDate: '2026-11-15'
  });
  assert.equal(plan.length, 4);
  assert.equal(plan[1].dueDate, '2026-12-15');
  assert.equal(plan[3].amount, 600);
});

function customer(extra) {
  return Object.assign({
    id: 'c1', name: 'Maple', billingMode: 'per_visit', contractCovers: 'none', needsOfficeReview: false
  }, extra);
}

function property(extra) {
  return Object.assign({ id: 'p1', customerId: 'c1', name: 'Main lot', plowRate: 85, saltRate: 45 }, extra);
}

function visit(extra) {
  return Object.assign({
    id: 'v1', customerId: 'c1', propertyId: 'p1', status: 'completed',
    departedAt: '2026-12-06 13:40:00', plow: true, salt: true
  }, extra);
}

test('per-visit plow and salt are separate lines', () => {
  const lines = visitChargeLines(visit(), property(), customer());
  assert.deepEqual(lines.map((line) => line.amount), [85, 45]);
  const draft = buildInvoiceDrafts({
    customers: [customer()],
    properties: [property()],
    visits: [visit()],
    installments: [],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 1);
  assert.equal(draft.drafts[0].total, 130);
});

test('a season contract includes plow, bills salt, and adds the installment that is due', () => {
  const hoa = customer({
    billingMode: 'seasonal', contractCovers: 'plow', seasonalAmount: 2400
  });
  const lot = property({ plowRate: 0, saltRate: 35 });
  const draft = buildInvoiceDrafts({
    customers: [hoa],
    properties: [lot],
    visits: [visit()],
    installments: [{
      id: 'i2', customerId: 'c1', dueDate: '2026-12-15', amount: 600, status: 'scheduled',
      description: 'Season installment 2 of 4'
    }, {
      id: 'i3', customerId: 'c1', dueDate: '2027-01-15', amount: 600, status: 'scheduled'
    }],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 1);
  const kinds = draft.drafts[0].lines.map((line) => [line.lineType, line.amount, line.includedInContract]);
  assert.deepEqual(kinds, [
    ['plow', 0, true],
    ['salt', 35, false],
    ['installment', 600, false]
  ]);
  assert.equal(draft.drafts[0].total, 635);
});

test('fully covered work with no installment due does not create a zero invoice', () => {
  const draft = buildInvoiceDrafts({
    customers: [customer({ billingMode: 'seasonal', contractCovers: 'both' })],
    properties: [property()],
    visits: [visit()],
    installments: [],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 0);
});

test('open visits, already billed lines, and void invoices', () => {
  const open = buildInvoiceDrafts({
    customers: [customer()],
    properties: [property()],
    visits: [visit({ status: 'open', departedAt: '' })],
    installments: [],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(open.drafts.length, 0);

  const blocked = blockedKeysFromInvoices(
    [{ id: 'inv1', status: 'sent' }, { id: 'inv2', status: 'void' }],
    [
      { invoiceId: 'inv1', visitId: 'v1', lineType: 'plow' },
      { invoiceId: 'inv2', visitId: 'v1', lineType: 'salt' },
      { invoiceId: 'inv2', installmentId: 'i9' }
    ]
  );
  assert.deepEqual(blocked.blockedVisitKeys, ['v1|plow']);
  assert.deepEqual(blocked.blockedInstallmentIds, []);
  const again = buildInvoiceDrafts({
    customers: [customer()],
    properties: [property()],
    visits: [visit()],
    installments: [],
    blockedVisitKeys: blocked.blockedVisitKeys,
    blockedInstallmentIds: blocked.blockedInstallmentIds,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.deepEqual(again.drafts[0].lines.map((line) => line.lineType), ['salt']);
});

test('driver-added customers are held out of drafts until the office reviews them', () => {
  const draft = buildInvoiceDrafts({
    customers: [customer({ needsOfficeReview: true, name: 'New lot' })],
    properties: [property()],
    visits: [visit()],
    installments: [{ id: 'i1', customerId: 'c1', dueDate: '2026-12-15', amount: 100, status: 'scheduled' }],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 0);
  assert.match(draft.warnings[0], /New lot/);
});

test('a visit with no price warns and is not silently invoiced at zero', () => {
  const draft = buildInvoiceDrafts({
    customers: [customer({ name: 'Jordan' })],
    properties: [property({ plowRate: 0, saltRate: 0 })],
    visits: [visit({ salt: false })],
    installments: [],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 0);
  assert.match(draft.warnings.join(' '), /no price/);
});

test('import maps messy headers and keeps unknown columns', () => {
  const result = rowFromImport(
    ['Customer Name', 'Cell', 'Service Address', 'Plow Price', 'Salt $', 'Type', 'Dog name'],
    ['Cedar HOA', '555-0100', '500 Cedar Court', '$85.00', '35', 'HOA', 'Buddy']
  );
  assert.equal(result.customer.name, 'Cedar HOA');
  assert.equal(result.customer.phone, '555-0100');
  assert.equal(result.customer.type, 'hoa');
  assert.equal(result.customer.accountType, '');
  assert.equal(result.customer.billingMode, '');
  assert.equal(result.customer.contractCovers, '');
  assert.equal(result.customer.needsOfficeReview, true);
  assert.equal(result.property.address, '500 Cedar Court');
  assert.equal(result.property.plowRate, 85);
  assert.equal(result.property.saltRate, 35);
  assert.match(result.customer.notes, /Buddy/);
});

test('import understands a one-time row and an explicit radius', () => {
  const result = rowFromImport(
    ['Name', 'Address', 'Account Type', 'Radius'],
    ['Jordan', '24 Sample Street', 'One-time', '40']
  );
  assert.equal(result.customer.accountType, 'call_in');
  assert.equal(result.customer.billingMode, 'per_visit');
  assert.equal(result.property.radiusM, 40);
  assert.equal(result.property.lat, '');
  assert.equal(result.property.needsPin, true);
  assert.equal(result.property.addressNeedsGeocode, true);
});

test('a name-only route row is kept and marked as needing a pin', () => {
  const result = rowFromImport(
    ['route_group', 'route_order', 'account_name', 'note'],
    ['6', '25', 'Example Chapel', 'side gate']
  );
  assert.equal(result.customer.name, 'Example Chapel');
  assert.equal(result.property.address, '');
  assert.equal(result.property.needsPin, true);
  assert.equal(result.property.routeGroup, 6);
  assert.equal(result.property.routeOrder, 25);
  assert.match(result.customer.notes, /side gate/);
  assert.equal(result.customer.billingMode, '');
});

test('walks is its own invoice line, and a blank pin is not the Gulf of Guinea', () => {
  const lines = visitChargeLines(
    visit({ plow: false, salt: false, walks: true }),
    property({ walksRate: 30 }),
    customer()
  );
  assert.deepEqual(lines.map((line) => [line.lineType, line.amount]), [['walks', 30]]);
  const covered = visitChargeLines(
    visit({ walks: true }),
    property({ walksRate: 30 }),
    customer({ billingMode: 'seasonal', contractCovers: 'plow,salt,walks' })
  );
  assert.equal(covered.find((line) => line.lineType === 'walks').amount, 0);
  const step = reduceGps(initialGeoState(), fixAt(45, -93, 0, 0), [{ id: 'blank', lat: '', lng: '', radiusM: 50, active: true }], geoOpt);
  assert.equal(step.state.phase, 'outside');
  assert.match(navUrl('apple', { lat: '', lng: '', address: 'Kittanning PA' }), /Kittanning/);
});

test('route groups stay in sheet order', () => {
  const stops = [
    { id: 'late', name: 'Late', routeGroup: 2, routeOrder: 1, active: true },
    { id: 'early', name: 'Early', routeGroup: 1, routeOrder: 9, active: true }
  ];
  const next = nextUnfinishedProperty(stops, [], 's', null);
  assert.equal(next.id, 'early');
});

test('navigation links prefer the pin', () => {
  const target = { lat: 44.95, lng: -93.09, address: '100 Sample Plaza' };
  assert.equal(navUrl('apple', target), 'https://maps.apple.com/?daddr=44.95,-93.09&dirflg=d');
  assert.equal(navUrl('waze', target), 'https://waze.com/ul?ll=44.95,-93.09&navigate=yes');
  assert.match(navUrl('google', target), /destination=44\.95%2C-93\.09/);
  assert.match(navUrl('apple', { address: '100 Sample Plaza' }), /daddr=100%20Sample%20Plaza/);
});

test('next stop skips the current stop and finished ones, in route order', () => {
  const stops = [
    { id: 'a', name: 'A', routeOrder: 2, active: true },
    { id: 'b', name: 'B', routeOrder: 1, active: true },
    { id: 'c', name: 'C', routeOrder: 3, active: true },
    { id: 'd', name: 'D', routeOrder: 4, active: false }
  ];
  const visits = [
    { stormId: 's', propertyId: 'b', status: 'completed' },
    { stormId: 's', propertyId: 'a', status: 'open' }
  ];
  const next = nextUnfinishedProperty(stops, visits, 's', 'a');
  assert.equal(next.id, 'c');
});

test('stone uses the stop price, then the global default', () => {
  const icy = visit({ plow: false, salt: false, walks: false, stone: true });
  const override = visitChargeLines(icy, property({ stoneRate: 55 }), customer(), { defaultStoneRate: 20 });
  assert.deepEqual(override.map((line) => [line.lineType, line.amount]), [['stone', 55]]);
  const fallback = visitChargeLines(icy, property({ stoneRate: '' }), customer(), { defaultStoneRate: 20 });
  assert.equal(fallback[0].amount, 20);
  assert.match(fallback[0].description, /Aggregate stone/);
  assert.match(fallback[0].description, /2026-12-06 13:40/);
});

test('a contract bills the season amount and lists the visits as included', () => {
  const draft = buildInvoiceDrafts({
    customers: [customer({ accountType: 'contract', billingMode: 'seasonal', contractCovers: 'plow,salt,walks,stone' })],
    properties: [property({ stoneRate: 40 })],
    visits: [visit({ stone: true, walks: true })],
    installments: [{ id: 'i2', customerId: 'c1', dueDate: '2026-12-15', amount: 600, status: 'scheduled' }],
    settings: { defaultStoneRate: 20 },
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts.length, 1);
  assert.equal(draft.drafts[0].total, 600);
  assert.ok(draft.drafts[0].lines.every((line) => line.lineType === 'installment' || line.amount === 0));
});

test('call-in customers are billed for logged visits but are not route stops', () => {
  const callIn = customer({ accountType: 'call_in', name: 'Driveway' });
  assert.equal(showsOnRoute(callIn), false);
  assert.equal(showsOnRoute(customer({ accountType: 'one_time' })), false);
  assert.equal(showsOnRoute(customer({ accountType: 'per_visit' })), true);
  assert.equal(showsOnRoute(customer({ accountType: 'contract', billingMode: 'seasonal' })), true);
  const draft = buildInvoiceDrafts({
    customers: [callIn],
    properties: [property()],
    visits: [visit({ salt: false })],
    installments: [],
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31'
  });
  assert.equal(draft.drafts[0].total, 85);
  assert.equal(normalizePaymentMethods('Cash, Venmo and a check'), 'cash,venmo,check');
  assert.equal(smsLink('(724) 555-0102', 'Snow Ops INV-1001: $40.00.'), 'sms:7245550102?&body=Snow%20Ops%20INV-1001%3A%20%2440.00.');
  assert.equal(invoiceSmsBody({ number: 'INV-1001', total: 40 }, 'Snow Ops'), 'Snow Ops INV-1001: $40.00.');
});

test('the customer route sheet is loaded separately and is not in the public tree', () => {
  const root = path.join(__dirname, '..');
  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(gitignore, /^data\/route-sheet\.csv$/m);
  assert.equal(fs.existsSync(path.join(root, 'data', 'route-sheet.csv')), false);
  const routeData = fs.readFileSync(path.join(root, 'src', 'RouteData.gs'), 'utf8');
  assert.match(routeData, /var ROUTE_SHEET = \[\]/);
  assert.equal((routeData.match(/routeGroup:/g) || []).length, 0);
  const setup = fs.readFileSync(path.join(root, 'src', 'Setup.gs'), 'utf8');
  assert.match(setup, /function loadRouteSheet\(/);
  assert.match(setup, /function importCustomersCore_\(/);
});

test('the browser copy of the logic matches the Apps Script source', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'Logic.gs'), 'utf8');
  const built = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'logic.js'), 'utf8');
  assert.equal(built, '/* Generated from src/Logic.gs by scripts/build-logic.js. Do not edit. */\n' + source);
});

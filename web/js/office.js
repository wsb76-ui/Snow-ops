function renderOffice() {
  var root = document.getElementById('office-root');
  if (!root) return;
  clearNode(root);
  root.appendChild(officeBar());
  var main = el('div', { class: 'office-main' });
  var view = S.officeView || 'dash';
  if (view === 'dash') main.appendChild(dashView());
  else if (view === 'customers') main.appendChild(customersView());
  else if (view === 'customer') main.appendChild(customerView());
  else if (view === 'storms') main.appendChild(stormsView());
  else if (view === 'visits') main.appendChild(visitsView());
  else if (view === 'billing' || view === 'invoices') main.appendChild(billingView());
  else if (view === 'invoice') main.appendChild(invoiceView());
  else if (view === 'history') main.appendChild(historyView());
  else if (view === 'settings') main.appendChild(settingsView());
  root.appendChild(main);
}

function officeBar() {
  function tab(id, label) {
    return el('button', {
      class: 'btn-small' + (S.officeView === id ? ' on' : ''),
      type: 'button',
      onclick: function () { S.officeView = id; renderOffice(); }
    }, [label]);
  }
  return el('div', { class: 'topbar office-bar wrap' }, [
    tab('dash', 'Dashboard'),
    tab('customers', 'Customers'),
    tab('storms', 'Storms'),
    tab('visits', 'Visits'),
    tab('billing', 'Billing'),
    tab('settings', 'Settings'),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { startDriver(); } }, ['Driver screen']),
    el('button', { class: 'btn-small', type: 'button', onclick: signOut }, ['Sign out'])
  ]);
}

function dashView() {
  var box = el('div', {}, [el('h1', {}, ['Today'])]);
  if (!S.dash) {
    box.appendChild(el('p', {}, ['Loading…']));
    api('dashboard').then(function (data) { S.dash = data; renderOffice(); }).catch(function (err) { toast(err.message); });
    return box;
  }
  var storm = S.dash.storm;
  box.appendChild(el('div', { class: 'cards stats' }, [
    stat('Outstanding', money(S.dash.outstanding.total), S.dash.outstanding.count + ' unpaid'),
    stat('This storm', storm ? storm.done + ' / ' + storm.stops : 'None open', storm ? storm.name : 'Start a storm'),
    stat('Season ' + (S.dash.season.label || ''), money(S.dash.season.invoiced), S.dash.season.visits + ' visits · paid ' + money(S.dash.season.paid))
  ]));
  if (S.dash.needsReview) box.appendChild(el('p', { class: 'warn' }, [S.dash.needsReview + ' customers need office review.']));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { S.dash = null; renderOffice(); } }, ['Refresh']));
  return box;
}

function stat(label, value, detail) {
  return el('div', { class: 'stat' }, [label, el('b', {}, [String(value)]), el('div', { class: 'muted' }, [detail])]);
}

function customersView() {
  var filter = S.customerFilter || 'active';
  var box = el('div', {}, [
    el('h1', {}, ['Customers']),
    el('div', { class: 'seg' }, ['active', 'review', 'inactive'].map(function (key) {
      var labels = { active: 'Active', review: 'Needs review', inactive: 'Inactive' };
      return el('button', { type: 'button', class: filter === key ? 'on' : '', onclick: function () { S.customerFilter = key; renderOffice(); } }, [labels[key]]);
    })),
    el('button', { class: 'btn', type: 'button', onclick: function () { S.editing = { customer: { active: true, billingMode: 'per_visit', accountType: 'one_time', contractCovers: 'none', needsOfficeReview: false, type: 'unknown' }, properties: [] }; S.officeView = 'customer'; renderOffice(); } }, ['New customer'])
  ]);
  S.customers.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).forEach(function (customer) {
    var review = isYes(customer.needsOfficeReview);
    var active = isActive(customer.active);
    if (filter === 'active' && (!active || review)) return;
    if (filter === 'review' && !review) return;
    if (filter === 'inactive' && active) return;
    var props = S.properties.filter(function (property) { return String(property.customerId) === String(customer.id); });
    var needsPin = props.some(function (property) { return isYes(property.needsPin) || !hasCoordinate(property.lat); });
    box.appendChild(el('button', { class: 'stop-row', type: 'button', onclick: function () { S.editing = { customer: Object.assign({}, customer), properties: props.map(function (p) { return Object.assign({}, p); }) }; S.officeView = 'customer'; renderOffice(); } }, [
      el('strong', {}, [customer.name || 'Untitled']),
      el('div', { class: 'muted' }, [
        accountLabel(customer.accountType) + ' · ' +
        (customer.billingMode === 'seasonal' ? 'Contract' : customer.billingMode === 'per_visit' ? 'Per visit' : 'Billing not set') +
        (review ? ' · Needs review' : '') + (needsPin ? ' · Needs address/pin' : '') + (active ? '' : ' · Inactive')
      ])
    ]));
  });
  return box;
}

function customerView() {
  var draft = S.editing;
  if (!draft) { S.officeView = 'customers'; return customersView(); }
  var customer = draft.customer;
  var box = el('div', {}, [el('h1', {}, [customer.id ? 'Edit customer' : 'New customer'])]);
  box.appendChild(field('Name', input('name', customer.name)));
  box.appendChild(field('Phone', input('phone', customer.phone)));
  box.appendChild(field('Email', input('email', customer.email)));
  box.appendChild(field('Billing address', input('billingAddress', customer.billingAddress)));
  box.appendChild(choice('Account', 'accountType', [['', 'Not set'], ['contract', 'Contract'], ['per_visit', 'Per visit'], ['call_in', 'Call-in / one-time']], customer.accountType));
  box.appendChild(choice('Billing', 'billingMode', [['', 'Not set'], ['per_visit', 'Per visit'], ['seasonal', 'Contract amount']], customer.billingMode));
  box.appendChild(field('Billing emails', input('billingEmails', customer.billingEmails || customer.email)));
  box.appendChild(field('Payment methods', input('paymentMethods', customer.paymentMethods || '')));
  var covers = String(customer.contractCovers || '');
  box.appendChild(el('p', {}, ['Included in a season contract']));
  box.appendChild(el('div', { class: 'seg' }, [
    coverToggle('plow', 'Plow', covers),
    coverToggle('salt', 'Salt / spread', covers),
    coverToggle('walks', 'Walks', covers),
    coverToggle('stone', 'Stone', covers)
  ]));
  box.appendChild(field('Season amount', input('seasonalAmount', customer.seasonalAmount)));
  box.appendChild(field('Installments', input('installmentCount', customer.installmentCount)));
  box.appendChild(field('First due date', input('firstInstallmentDate', customer.firstInstallmentDate, 'date')));
  box.appendChild(field('Season', input('season', customer.season || S.settings.seasonLabel)));
  box.appendChild(choice('Type', 'type', [['unknown', 'Unknown'], ['commercial', 'Commercial'], ['residential', 'Residential'], ['hoa', 'HOA']], customer.type || 'unknown'));
  box.appendChild(field('Notes', area('notes', customer.notes)));
  box.appendChild(toggleLine('Active', 'active', isActive(customer.active)));
  box.appendChild(toggleLine('Needs office review', 'needsOfficeReview', isYes(customer.needsOfficeReview)));
  (draft.properties || []).forEach(function (property, index) {
    box.appendChild(propertyEditor(property, index));
  });
    box.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { readCustomerForm(); draft.properties.push({ name: 'Stop', active: true, radiusM: S.settings.defaultRadiusM || 50, needsPin: true }); renderOffice(); } }, ['Add a stop']));
  box.appendChild(el('button', { class: 'done-btn', type: 'button', onclick: saveOfficeCustomer }, ['Save']));
  box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { S.officeView = 'customers'; renderOffice(); } }, ['Back']));
  return box;
}

function coverToggle(key, label, covers) {
  var on = covers.split(',').indexOf(key) !== -1 || (key !== 'walks' && covers === 'both');
  return el('button', { type: 'button', class: on ? 'on' : '', 'data-cover': key, onclick: function (event) { event.target.classList.toggle('on'); } }, [label]);
}

function propertyEditor(property, index) {
  return el('div', { class: 'stat' }, [
    el('strong', {}, ['Stop ' + (index + 1)]),
    field('Name', input('prop-name-' + index, property.name)),
    field('Address', input('prop-address-' + index, property.address)),
    field('Route run', input('prop-group-' + index, property.routeGroup)),
    field('Route order', input('prop-order-' + index, property.routeOrder)),
    field('Plow price', input('prop-plow-' + index, property.plowRate)),
    field('Salt / spread price', input('prop-salt-' + index, property.saltRate)),
    field('Walks price', input('prop-walks-' + index, property.walksRate)),
    field('Stone price, blank uses the default', input('prop-stone-' + index, property.stoneRate)),
    field('Radius meters', input('prop-radius-' + index, property.radiusM)),
    field('Latitude', input('prop-lat-' + index, property.lat)),
    field('Longitude', input('prop-lng-' + index, property.lng)),
    field('Notes', area('prop-notes-' + index, property.notes)),
    el('div', { class: 'row wrap' }, [
      el('button', { class: 'btn-small', type: 'button', onclick: function () { readCustomerForm(); S.editing.properties[index].radiusM = S.settings.largeLotRadiusM || 120; renderOffice(); } }, ['Big lot']),
      el('button', { class: 'btn-small', type: 'button', onclick: function () { property.geocode = true; toast('The pin will be looked up when you save.'); } }, ['Look up pin from address']),
      el('button', { class: 'btn-small', type: 'button', onclick: function () { pinFromHere(index); } }, ['Set pin to where I am'])
    ])
  ]);
}

function pinFromHere(index) {
  if (!navigator.geolocation) { toast('No location service.'); return; }
  navigator.geolocation.getCurrentPosition(function (pos) {
    readCustomerForm();
    var property = S.editing.properties[index];
    property.lat = pos.coords.latitude;
    property.lng = pos.coords.longitude;
    property.locationSource = 'gps';
    property.needsPin = false;
    renderOffice();
    toast('Pin set. Save the customer to keep it.');
  }, function () { toast('Could not read this device’s location.'); }, { enableHighAccuracy: true, timeout: 12000 });
}

function readCustomerForm() {
  var customer = S.editing.customer;
  customer.name = valueOf('name');
  customer.phone = valueOf('phone');
  customer.email = valueOf('email');
  customer.billingEmails = valueOf('billingEmails');
  customer.paymentMethods = valueOf('paymentMethods');
  customer.billingAddress = valueOf('billingAddress');
  customer.billingSameAsService = !customer.billingAddress;
  customer.accountType = valueOf('accountType');
  customer.billingMode = valueOf('billingMode');
  customer.seasonalAmount = valueOf('seasonalAmount');
  customer.installmentCount = valueOf('installmentCount');
  customer.firstInstallmentDate = valueOf('firstInstallmentDate');
  customer.season = valueOf('season');
  customer.type = valueOf('type');
  customer.notes = valueOf('notes');
  customer.active = document.getElementById('flag-active').checked;
  customer.needsOfficeReview = document.getElementById('flag-needsOfficeReview').checked;
  var covers = [];
  document.querySelectorAll('[data-cover].on').forEach(function (node) { covers.push(node.getAttribute('data-cover')); });
  customer.contractCovers = covers.length ? covers.join(',') : 'none';
  S.editing.properties.forEach(function (property, index) {
    property.name = valueOf('prop-name-' + index);
    property.address = valueOf('prop-address-' + index);
    property.routeGroup = valueOf('prop-group-' + index);
    property.routeOrder = valueOf('prop-order-' + index);
    property.plowRate = valueOf('prop-plow-' + index);
    property.saltRate = valueOf('prop-salt-' + index);
    property.walksRate = valueOf('prop-walks-' + index);
    property.stoneRate = valueOf('prop-stone-' + index);
    property.radiusM = valueOf('prop-radius-' + index);
    property.lat = valueOf('prop-lat-' + index);
    property.lng = valueOf('prop-lng-' + index);
    property.notes = valueOf('prop-notes-' + index);
    property.customerId = customer.id;
  });
}

async function saveOfficeCustomer() {
  readCustomerForm();
  var customer = S.editing.customer;
  if (!customer.name) { toast('Name is required.'); return; }
  try {
    var saved = await api('saveCustomer', { customer: customer });
    customer.id = saved.customer.id;
    for (var i = 0; i < S.editing.properties.length; i++) {
      var property = S.editing.properties[i];
      property.customerId = customer.id;
      var useHere = property.locationSource === 'gps';
      var result = await api('saveProperty', { property: property, geocode: property.geocode && property.address, useHere: useHere });
      S.editing.properties[i] = result.property;
    }
    toast(saved.installments && saved.installments.reason ? saved.installments.reason : 'Saved.');
    await refreshCache();
    S.officeView = 'customers';
    renderOffice();
  } catch (err) {
    toast(err.message);
  }
}

function stormsView() {
  var box = el('div', {}, [el('h1', {}, ['Storms'])]);
  box.appendChild(field('Name', input('storm-name', '')));
  box.appendChild(field('Date', input('storm-date', new Date().toISOString().slice(0, 10), 'date')));
  box.appendChild(field('Start time', input('storm-time', '', 'time')));
  box.appendChild(field('Snowfall inches', input('storm-snow', '')));
  box.appendChild(field('Temperature', input('storm-temp', '')));
  box.appendChild(field('Notes', area('storm-notes', '')));
  box.appendChild(el('button', { class: 'done-btn', type: 'button', onclick: startStormFromForm }, ['Start storm']));
  box.appendChild(el('p', { class: 'muted' }, ['Starting a storm closes the one that is open now. The iPad sees it the next time it syncs.']));
  S.storms.slice().sort(function (a, b) { return String(b.startedAt || '').localeCompare(String(a.startedAt || '')); }).forEach(function (storm) {
    var bits = [storm.status, storm.stormDate || '', storm.snowfall ? storm.snowfall + ' in' : '', storm.temperature ? storm.temperature + '°' : ''].filter(Boolean).join(' · ');
    var row = el('div', { class: 'stop-row' }, [
      el('strong', {}, [storm.name || 'Storm']),
      el('div', { class: 'muted' }, [bits])
    ]);
    if (storm.status === 'open') {
      row.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { closeStorm(storm.id); } }, ['Close storm']));
    }
    box.appendChild(row);
  });
  return box;
}

async function startStormFromForm() {
  try {
    var date = valueOf('storm-date');
    var time = valueOf('storm-time');
    await api('startStorm', {
      name: valueOf('storm-name'),
      stormDate: date,
      startedAt: time ? new Date(date + 'T' + time).toISOString() : new Date().toISOString(),
      snowfall: valueOf('storm-snow'),
      temperature: valueOf('storm-temp'),
      notes: valueOf('storm-notes')
    });
    await refreshCache();
    S.dash = null;
    renderOffice();
  } catch (err) { toast(err.message); }
}

async function closeStorm(id) {
  try {
    await api('closeStorm', { stormId: id });
    await refreshCache();
    renderOffice();
  } catch (err) { toast(err.message); }
}

function visitsView() {
  var box = el('div', {}, [el('h1', {}, ['Visits'])]);
  var storm = openStorm();
  if (!S.officeVisits) {
    var stormId = storm ? storm.id : '';
    api('listVisits', { stormId: stormId }).then(function (data) {
      S.officeVisits = data.visits || [];
      renderOffice();
    }).catch(function (err) { toast(err.message); });
    box.appendChild(el('p', {}, ['Loading…']));
    return box;
  }
  var done = {};
  S.officeVisits.forEach(function (visit) { if (visit.status === 'completed') done[visit.propertyId] = true; });
  box.appendChild(el('p', {}, [(storm ? storm.name + ': ' : '') + Object.keys(done).length + ' stops finished']));
  S.officeVisits.forEach(function (visit) {
    box.appendChild(el('button', { class: 'stop-row', type: 'button', onclick: function () { S.visitEdit = Object.assign({}, visit); renderOffice(); } }, [
      el('strong', {}, [(visit.customerName || 'Stop') + ' · ' + visit.status]),
      el('div', { class: 'muted' }, [
        [visit.plow ? 'Plow' : '', visit.salt ? 'Salt' : '', visit.walks ? 'Walks' : '', visit.stone ? 'Stone' : ''].filter(Boolean).join(', ') +
        ' · ' + when(visit.arrivedAt) + (visit.departedAt ? ' – ' + when(visit.departedAt) : '')
      ])
    ]));
  });
  if (S.visitEdit) box.appendChild(visitEditor(S.visitEdit));
  return box;
}

function visitEditor(visit) {
  return el('div', { class: 'stat' }, [
    el('h2', {}, ['Correct visit']),
    field('Arrived', input('visit-arrived', visit.arrivedAt ? visit.arrivedAt.slice(0, 16) : '')),
    field('Left', input('visit-left', visit.departedAt ? visit.departedAt.slice(0, 16) : '')),
    field('Notes', area('visit-notes', visit.notes)),
    el('div', { class: 'row' }, [
      checkFlag('visit-plow', 'Plow', visit.plow),
      checkFlag('visit-salt', 'Salt', visit.salt),
      checkFlag('visit-walks', 'Walks', visit.walks),
      checkFlag('visit-stone', 'Stone', visit.stone)
    ]),
    el('button', { class: 'btn', type: 'button', onclick: function () { saveVisitEdit('completed'); } }, ['Save correction']),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { saveVisitEdit('void'); } }, ['Void visit'])
  ]);
}

async function saveVisitEdit(status) {
  var visit = S.visitEdit;
  visit.arrivedAt = valueOf('visit-arrived') ? new Date(valueOf('visit-arrived')).toISOString() : visit.arrivedAt;
  visit.departedAt = valueOf('visit-left') ? new Date(valueOf('visit-left')).toISOString() : '';
  visit.notes = valueOf('visit-notes');
  visit.plow = document.getElementById('visit-plow').checked;
  visit.salt = document.getElementById('visit-salt').checked;
  visit.walks = document.getElementById('visit-walks').checked;
  visit.stone = document.getElementById('visit-stone').checked;
  visit.servicesConfirmed = true;
  visit.status = status;
  try {
    await api('updateVisit', { visit: visit });
    S.officeVisits = null;
    S.visitEdit = null;
    toast('Visit updated. The iPad will not overwrite this correction.');
    renderOffice();
  } catch (err) { toast(err.message); }
}

function accountLabel(kind) {
  if (kind === 'contract' || kind === 'regular') return 'Contract';
  if (kind === 'call_in' || kind === 'one_time') return 'Call-in';
  if (kind === 'per_visit') return 'Per visit';
  return 'Account not set';
}

function billingView() {
  var box = el('div', {}, [el('h1', {}, ['Billing'])]);
  box.appendChild(el('p', { class: 'muted' }, ['This page is only on the admin PIN. The driver screen cannot open it.']));
  var start = S.billStart || new Date().toISOString().slice(0, 8) + '01';
  var end = S.billEnd || new Date().toISOString().slice(0, 10);
  box.appendChild(field('From', input('bill-start', start, 'date')));
  box.appendChild(field('To', input('bill-end', end, 'date')));
  box.appendChild(el('button', { class: 'done-btn', type: 'button', onclick: createDrafts }, ['Create draft invoices']));
  box.appendChild(el('h2', {}, ['Customer history']));
  var select = el('select', { id: 'history-customer' }, [el('option', { value: '' }, ['Choose a customer'])].concat(S.customers.slice().sort(function (a, b) {
    return String(a.name).localeCompare(String(b.name));
  }).map(function (customer) {
    return el('option', { value: customer.id }, [customer.name]);
  })));
  box.appendChild(field('Customer', select));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: openHistory }, ['Open history']));
  if (!S.invoices) {
    api('listInvoices').then(function (data) { S.invoices = data.invoices || []; renderOffice(); }).catch(function (err) { toast(err.message); });
    return box;
  }
  if (S.dash && S.dash.needsAttention) box.appendChild(el('p', { class: 'warn' }, [S.dash.needsAttention + ' invoices have a new email reply.']));
  S.invoices.forEach(function (invoice) {
    box.appendChild(el('button', { class: 'stop-row', type: 'button', onclick: function () { openInvoice(invoice.id); } }, [
      el('strong', {}, [invoice.number + ' · ' + (invoice.customerName || '')]),
      el('div', { class: invoice.needsAttention ? 'warn' : 'muted' }, [
        invoice.status + (invoice.paymentMethod ? ' · ' + invoice.paymentMethod : '') + ' · ' + money(invoice.total) + (invoice.needsAttention ? ' · Reply needs attention' : '')
      ])
    ]));
  });
  return box;
}

function openHistory() {
  var id = valueOf('history-customer');
  if (!id) { toast('Choose a customer.'); return; }
  api('customerHistory', { customerId: id }).then(function (data) {
    S.history = data;
    S.officeView = 'history';
    renderOffice();
  }).catch(function (err) { toast(err.message); });
}

function historyView() {
  var data = S.history;
  if (!data) { S.officeView = 'billing'; return billingView(); }
  var customer = data.customer;
  var box = el('div', {}, [
    el('h1', {}, [customer.name]),
    el('p', { class: 'muted' }, [accountLabel(customer.accountType) + (customer.paymentMethods ? ' · Pays by ' + customer.paymentMethods : '')]),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { S.officeView = 'billing'; renderOffice(); } }, ['Back to billing'])
  ]);
  box.appendChild(el('h2', {}, ['Visits']));
  (data.visits || []).forEach(function (visit) {
    box.appendChild(el('div', { class: 'stop-row' }, [
      el('strong', {}, [when(visit.arrivedAt) + (visit.departedAt ? ' – ' + when(visit.departedAt) : '')]),
      el('div', {}, [[visit.plow ? 'Plow' : '', visit.salt ? 'Salt' : '', visit.walks ? 'Walks' : '', visit.stone ? 'Stone' : ''].filter(Boolean).join(', ') || 'No services marked'])
    ]));
  });
  if (!(data.visits || []).length) box.appendChild(el('p', {}, ['No visits yet.']));
  box.appendChild(el('h2', {}, ['Invoices']));
  (data.invoices || []).forEach(function (invoice) {
    box.appendChild(el('div', { class: 'stop-row' }, [
      el('strong', {}, [invoice.number + ' · ' + invoice.status + ' · ' + money(invoice.total)]),
      el('div', { class: 'row wrap' }, paymentButtons(invoice))
    ]));
  });
  return box;
}

function paymentButtons(invoice) {
  if (invoice.status === 'paid' || invoice.status === 'void') return [el('span', { class: 'muted' }, [invoice.paymentMethod ? 'Paid by ' + invoice.paymentMethod + ' ' + when(invoice.paidAt) : invoice.status])];
  return [
    el('button', { class: 'btn-small', type: 'button', onclick: function () { recordPayment(invoice.id, 'cash'); } }, ['Paid now · cash']),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { recordPayment(invoice.id, 'venmo'); } }, ['Paid now · Venmo']),
    el('button', { class: 'btn-small', type: 'button', onclick: function () { recordPayment(invoice.id, 'check'); } }, ['Check received'])
  ];
}

async function recordPayment(id, method) {
  try {
    await api('recordPayment', { invoiceId: id, method: method });
    S.invoices = null;
    S.dash = null;
    if (S.history && S.history.customer) {
      S.history = await api('customerHistory', { customerId: S.history.customer.id });
    }
    if (S.invoiceDetail && S.invoiceDetail.invoice.id === id) {
      S.invoiceDetail = await api('getInvoice', { invoiceId: id });
    }
    toast(method === 'check' ? 'Marked paid. Check received.' : 'Marked paid.');
    renderOffice();
  } catch (err) { toast(err.message); }
}

function invoicesView() {
  S.officeView = 'billing';
  return billingView();
}

async function createDrafts() {
  try {
    var result = await api('createDraftInvoices', { periodStart: valueOf('bill-start'), periodEnd: valueOf('bill-end') });
    S.invoices = null;
    S.dash = null;
    toast('Created ' + result.created.length + ' drafts.' + (result.warnings && result.warnings.length ? ' ' + result.warnings[0] : ''));
    renderOffice();
  } catch (err) { toast(err.message); }
}

async function openInvoice(id) {
  try {
    S.invoiceDetail = await api('getInvoice', { invoiceId: id });
    S.officeView = 'invoice';
    renderOffice();
  } catch (err) { toast(err.message); }
}

function invoiceView() {
  var detail = S.invoiceDetail;
  if (!detail) { S.officeView = 'billing'; return billingView(); }
  var invoice = detail.invoice;
  var box = el('div', {}, [
    el('h1', {}, [invoice.number]),
    el('p', {}, [invoice.customerName + ' · ' + invoice.status + ' · ' + money(invoice.total)]),
    el('p', { class: 'muted' }, [invoice.periodStart + ' to ' + invoice.periodEnd])
  ]);
  (detail.lines || []).forEach(function (line) {
    box.appendChild(el('div', { class: 'row' }, [
      el('span', { class: 'grow' }, [line.description]),
      el('span', {}, [money(line.amount)])
    ]));
  });
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { invoiceAction('generateInvoicePdf'); } }, ['Make PDF']));
  if (invoice.pdfUrl) box.appendChild(el('a', { class: 'btn', href: invoice.pdfUrl, target: '_blank' }, ['Open PDF']));
  box.appendChild(el('div', { class: 'row wrap' }, paymentButtons(invoice)));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { invoiceAction('emailInvoice'); } }, ['Email invoice']));
  if (invoice.phone) {
    var link = smsLink(invoice.phone, invoiceSmsBody(invoice, S.settings.businessName));
    box.appendChild(el('a', { class: 'btn', href: link }, ['Text invoice']));
    box.appendChild(el('p', { class: 'muted' }, ['Text opens the Messages app with the amount filled in. It does not send by itself.']));
  }
  box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { setInvoice('sent', 'mail'); } }, ['Mark sent by mail']));
  box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { setInvoice('void'); } }, ['Void']));
  if (invoice.needsAttention) box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: clearAttention }, ['Clear reply flag']));
  (detail.replies || []).forEach(function (reply) {
    box.appendChild(el('div', { class: 'stop-row' }, [
      el('strong', {}, [reply.from || 'Reply']),
      el('div', { class: 'muted' }, [when(reply.receivedAt)]),
      el('div', {}, [reply.snippet || ''])
    ]));
  });
  box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { S.officeView = 'billing'; S.invoices = null; renderOffice(); } }, ['Back']));
  return box;
}

async function invoiceAction(action) {
  try {
    var result = await api(action, { invoiceId: S.invoiceDetail.invoice.id });
    if (result.url) S.invoiceDetail.invoice.pdfUrl = result.url;
    if (result.invoice) S.invoiceDetail.invoice = Object.assign(S.invoiceDetail.invoice, result.invoice);
    toast(action === 'emailInvoice' ? 'Email sent.' : 'PDF ready.');
    renderOffice();
  } catch (err) { toast(err.message); }
}

async function clearAttention() {
  try {
    var result = await api('setInvoiceStatus', { invoiceId: S.invoiceDetail.invoice.id, status: S.invoiceDetail.invoice.status, clearAttention: true });
    S.invoiceDetail.invoice = Object.assign(S.invoiceDetail.invoice, result.invoice);
    renderOffice();
  } catch (err) { toast(err.message); }
}

async function setInvoice(status, sentVia) {
  try {
    var result = await api('setInvoiceStatus', { invoiceId: S.invoiceDetail.invoice.id, status: status, sentVia: sentVia || '' });
    S.invoiceDetail.invoice = Object.assign(S.invoiceDetail.invoice, result.invoice);
    S.dash = null;
    renderOffice();
  } catch (err) { toast(err.message); }
}

function settingsView() {
  var box = el('div', {}, [el('h1', {}, ['Settings'])]);
  box.appendChild(el('h2', {}, ['Connection']));
  box.appendChild(el('p', {}, ['Apps Script web app address. It ends in /exec. Saved on this device only. The PINs still guard the API.']));
  box.appendChild(field('Web app address', input('set-api-url', S.apiUrl || '')));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: saveApiUrlFromOffice }, ['Save web app address']));
  ['businessName', 'businessAddress', 'businessPhone', 'businessEmail', 'seasonLabel', 'seasonStart', 'seasonEnd', 'defaultRadiusM', 'largeLotRadiusM', 'defaultStoneRate', 'exitDwellSeconds', 'newStopDwellSeconds', 'geocodeBias'].forEach(function (key) {
    box.appendChild(field(key, input('set-' + key, S.settings[key] || '')));
  });
  box.appendChild(el('button', { class: 'done-btn', type: 'button', onclick: saveSettingsForm }, ['Save settings']));
  box.appendChild(el('h2', {}, ['Old customer list']));
  box.appendChild(el('p', {}, ['Paste a spreadsheet on the Import tab, then run import. The real route list is a CSV you keep outside the public repo. Load Armstrong route sheet only adds rows if that list was filled into the script on your computer. New rows are not sample data. They need a pin and a review before billing.']));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: function () { runOfficeImport('runImport'); } }, ['Run pasted import']));
  box.appendChild(el('button', { class: 'btn', type: 'button', onclick: loadRouteFromOffice }, ['Load Armstrong route sheet']));
  box.appendChild(el('button', { class: 'btn-small', type: 'button', onclick: function () { runOfficeImport('undoImport'); } }, ['Undo last pasted import']));
  return box;
}

async function saveApiUrlFromOffice() {
  try {
    S.apiUrl = normalizeApiUrl(valueOf('set-api-url'));
    await kvSet('apiUrl', S.apiUrl);
    toast('Web app address saved on this device.');
  } catch (err) { toast(err.message); }
}

async function saveSettingsForm() {
  var settings = {};
  ['businessName', 'businessAddress', 'businessPhone', 'businessEmail', 'seasonLabel', 'seasonStart', 'seasonEnd', 'defaultRadiusM', 'largeLotRadiusM', 'defaultStoneRate', 'exitDwellSeconds', 'newStopDwellSeconds', 'geocodeBias'].forEach(function (key) {
    settings[key] = valueOf('set-' + key);
  });
  try {
    var result = await api('saveSettings', { settings: settings });
    S.settings = result.settings;
    await kvSet('settings', S.settings);
    toast('Settings saved.');
  } catch (err) { toast(err.message); }
}

async function runOfficeImport(action) {
  try {
    var result = await api(action);
    toast(result.message || 'Done.');
    await refreshCache();
    renderOffice();
  } catch (err) { toast(err.message); }
}

async function loadRouteFromOffice() {
  try {
    var result = await api('loadRouteSheet');
    toast(result.message || 'Route sheet loaded.');
    await refreshCache();
    renderOffice();
  } catch (err) { toast(err.message); }
}

function field(label, control) {
  return el('label', { class: 'field' }, [label, control]);
}
function input(id, value, type) {
  return el('input', { id: id, type: type || 'text', value: value == null ? '' : String(value) });
}
function area(id, value) {
  return el('textarea', { id: id, rows: 3 }, [value == null ? '' : String(value)]);
}
function choice(label, id, options, current) {
  var select = el('select', { id: id }, options.map(function (pair) {
    var option = el('option', { value: pair[0] }, [pair[1]]);
    if (String(current || '') === pair[0]) option.selected = true;
    return option;
  }));
  return field(label, select);
}
function toggleLine(label, id, checked) {
  return el('label', { class: 'row' }, [el('input', { id: 'flag-' + id, type: 'checkbox' }), label]);
}
function checkFlag(id, label, checked) {
  var box = el('input', { id: id, type: 'checkbox' });
  if (checked) box.checked = true;
  return el('label', { class: 'row' }, [box, label]);
}
function valueOf(id) {
  var node = document.getElementById(id);
  return node ? node.value : '';
}

// Checkboxes need the checked property after they are built. Set it on the next frame via a patch in render.
var _renderOffice = renderOffice;
renderOffice = function () {
  _renderOffice();
  if (S.officeView === 'customer' && S.editing) {
    var active = document.getElementById('flag-active');
    var review = document.getElementById('flag-needsOfficeReview');
    if (active) active.checked = isActive(S.editing.customer.active);
    if (review) review.checked = isYes(S.editing.customer.needsOfficeReview);
  }
};

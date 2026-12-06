function formatMoney_(value) {
  var amount = roundMoney(value);
  var sign = amount < 0 ? '-' : '';
  return sign + '$' + Math.abs(amount).toFixed(2);
}

function gatherBilling_(payload) {
  var start = dateKey(payload && payload.periodStart);
  var end = dateKey(payload && payload.periodEnd);
  if (!start || !end) throw new Error('Choose a start and end date.');
  if (start > end) throw new Error('The start date is after the end date.');
  var blocked = blockedKeysFromInvoices(readTable_('invoices'), readTable_('lines'));
  var result = buildInvoiceDrafts({
    customers: readTable_('customers'),
    properties: readTable_('properties'),
    visits: readTable_('visits'),
    installments: readTable_('installments'),
    blockedVisitKeys: blocked.blockedVisitKeys,
    blockedInstallmentIds: blocked.blockedInstallmentIds,
    periodStart: start,
    periodEnd: end,
    settings: readSettings_()
  });
  return { start: start, end: end, result: result };
}

function apiPreviewInvoices_(pin, payload) {
  requireRole_(pin, ['admin']);
  var gathered = gatherBilling_(payload);
  return { ok: true, periodStart: gathered.start, periodEnd: gathered.end, drafts: gathered.result.drafts, warnings: gathered.result.warnings };
}

function apiCreateDraftInvoices_(pin, payload) {
  requireRole_(pin, ['admin']);
  return withLock_(function () {
    var gathered = gatherBilling_(payload);
    var settings = readSettings_();
    var number = parseInt(settings.nextInvoiceNumber, 10);
    if (!isFinite(number) || number < 1) number = 1001;
    var prefix = settings.invoicePrefix || 'INV';
    var now = nowIso_();
    var created = [];
    gathered.result.drafts.forEach(function (draft) {
      var invoiceId = Utilities.getUuid();
      var invoiceNumber = prefix + '-' + number;
      number++;
      putRecord_('invoices', {
        id: invoiceId,
        sample: false,
        number: invoiceNumber,
        customerId: draft.customerId,
        status: 'draft',
        periodStart: gathered.start,
        periodEnd: gathered.end,
        subtotal: draft.subtotal,
        total: draft.total,
        notes: '',
        createdAt: now,
        updatedAt: now
      });
      draft.lines.forEach(function (line) {
        var lineId = Utilities.getUuid();
        putRecord_('lines', {
          id: lineId,
          invoiceId: invoiceId,
          sortOrder: line.sortOrder,
          lineType: line.lineType,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          amount: line.amount,
          includedInContract: !!line.includedInContract,
          propertyId: line.propertyId || '',
          visitId: line.visitId || '',
          installmentId: line.installmentId || ''
        });
        if (line.installmentId) {
          var installment = findById_(readTable_('installments'), line.installmentId);
          if (installment) {
            installment.status = 'invoiced';
            installment.invoiceId = invoiceId;
            installment.updatedAt = now;
            upsertById_('installments', installment);
          }
        }
      });
      created.push({ id: invoiceId, number: invoiceNumber, customerId: draft.customerId, customerName: draft.customerName, total: draft.total });
    });
    writeSetting_('nextInvoiceNumber', String(number));
    return {
      ok: true,
      created: created,
      warnings: gathered.result.warnings,
      periodStart: gathered.start,
      periodEnd: gathered.end
    };
  });
}

function apiListInvoices_(pin) {
  requireRole_(pin, ['admin']);
  var customers = readTable_('customers');
  var invoices = readTable_('invoices').map(function (invoice) {
    var out = withIsoDates_('invoices', invoice);
    var customer = findById_(customers, invoice.customerId);
    out.customerName = customer ? customer.name : '';
    return out;
  });
  invoices.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
  return { ok: true, invoices: invoices };
}

function apiGetInvoice_(pin, payload) {
  requireRole_(pin, ['admin']);
  var invoice = findById_(readTable_('invoices'), payload && payload.invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  var customer = findById_(readTable_('customers'), invoice.customerId);
  var lines = readTable_('lines').filter(function (line) {
    return String(line.invoiceId) === String(invoice.id);
  });
  lines.sort(function (a, b) { return Number(a.sortOrder) - Number(b.sortOrder); });
  var out = withIsoDates_('invoices', invoice);
  out.customerName = customer ? customer.name : '';
  out.email = customer ? billingRecipients_(customer).join(', ') : '';
  out.phone = customer ? customer.phone : '';
  var replies = readTable_('replies').filter(function (row) { return String(row.invoiceId) === String(invoice.id); });
  return {
    ok: true,
    invoice: out,
    lines: lines.map(function (line) { return publicRecord_(line); }),
    replies: replies.map(function (row) { return withIsoDates_('replies', row); })
  };
}

function releaseInvoiceInstallments_(invoiceId) {
  readTable_('installments').forEach(function (installment) {
    if (String(installment.invoiceId) !== String(invoiceId)) return;
    installment.status = 'scheduled';
    installment.invoiceId = '';
    installment.updatedAt = nowIso_();
    upsertById_('installments', installment);
  });
}

function apiSetInvoiceStatus_(pin, payload) {
  requireRole_(pin, ['admin']);
  var status = payload && payload.status;
  if (['draft', 'sent', 'paid', 'void'].indexOf(status) === -1) throw new Error('Unknown invoice status.');
  return withLock_(function () {
    var invoice = findById_(readTable_('invoices'), payload.invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    var now = nowIso_();
    if (status === 'void' && invoice.status !== 'void') releaseInvoiceInstallments_(invoice.id);
    invoice.status = status;
    if (status === 'sent' && !invoice.sentAt) invoice.sentAt = now;
    if (payload.sentVia) invoice.sentVia = String(payload.sentVia);
    if (payload.clearAttention) invoice.needsAttention = false;
    if (status === 'paid' && !invoice.paidAt) {
      invoice.paidAt = now;
      if (!invoice.sentAt) invoice.sentAt = now;
    }
    invoice.updatedAt = now;
    upsertById_('invoices', invoice);
    return { ok: true, invoice: withIsoDates_('invoices', invoice) };
  });
}

function billToAddress_(customer) {
  if (!customer) return '';
  if (!isYes(customer.billingSameAsService) && customer.billingAddress) return customer.billingAddress;
  var match = null;
  readTable_('properties').forEach(function (property) {
    if (!match && String(property.customerId) === String(customer.id)) match = property.address;
  });
  return match || '';
}

function buildInvoicePdf_(invoiceId) {
  var invoice = findById_(readTable_('invoices'), invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  var customer = findById_(readTable_('customers'), invoice.customerId);
  var lines = readTable_('lines').filter(function (line) { return String(line.invoiceId) === String(invoice.id); });
  lines.sort(function (a, b) { return Number(a.sortOrder) - Number(b.sortOrder); });
  var settings = readSettings_();
  var title = 'Invoice ' + invoice.number;
  var doc = DocumentApp.create(title);
  var body = doc.getBody();
  body.clear();
  body.appendParagraph(settings.businessName || 'Snow Ops').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  [settings.businessAddress, [settings.businessPhone, settings.businessEmail].filter(function (part) { return part; }).join(' · ')].forEach(function (line) {
    if (line) body.appendParagraph(line);
  });
  body.appendParagraph(title).setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Bill to: ' + (customer ? customer.name : 'Customer'));
  var address = billToAddress_(customer);
  if (address) body.appendParagraph(address);
  if (customer && customer.email) body.appendParagraph(customer.email);
  body.appendParagraph('Service period: ' + invoice.periodStart + ' to ' + invoice.periodEnd);
  var table = [['Description', 'Amount']];
  lines.forEach(function (line) {
    table.push([String(line.description || ''), formatMoney_(line.amount)]);
  });
  table.push(['Total', formatMoney_(invoice.total)]);
  body.appendTable(table);
  body.appendParagraph('Season-contract work is marked “included” and is not added to the total.');
  doc.saveAndClose();
  var pdf = DriveApp.getFileById(doc.getId()).getAs(MimeType.PDF).setName(title + '.pdf');
  var file = invoiceFolder_().createFile(pdf);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {}
  try {
    DriveApp.getFileById(doc.getId()).setTrashed(true);
  } catch (err2) {}
  invoice.pdfFileId = file.getId();
  invoice.pdfUrl = file.getUrl();
  invoice.updatedAt = nowIso_();
  upsertById_('invoices', invoice);
  return { invoice: invoice, url: file.getUrl(), fileId: file.getId(), blob: pdf };
}

function apiGenerateInvoicePdf_(pin, payload) {
  requireRole_(pin, ['admin']);
  return withLock_(function () {
    var built = buildInvoicePdf_(payload && payload.invoiceId);
    return { ok: true, url: built.url, fileId: built.fileId };
  });
}

function billingRecipients_(customer) {
  var raw = '';
  if (customer) raw = customer.billingEmails || customer.email || '';
  var seen = {};
  return String(raw).split(/[,;]/).map(function (part) { return part.trim(); }).filter(function (part) {
    if (!part || seen[part.toLowerCase()]) return false;
    seen[part.toLowerCase()] = true;
    return true;
  });
}

function invoiceLetter_(invoice, lines, settings) {
  var business = settings.businessName || 'Snow Ops';
  var text = [
    'Invoice ' + invoice.number + ' from ' + business,
    'Period: ' + invoice.periodStart + ' to ' + invoice.periodEnd,
    ''
  ];
  (lines || []).forEach(function (line) {
    text.push(line.description + '  ' + formatMoney_(line.amount));
  });
  text.push('');
  text.push('Total: ' + formatMoney_(invoice.total));
  text.push('');
  text.push('Contract services are listed with the date and time and are included in the season amount.');
  return text.join('\n');
}

function apiEmailInvoice_(pin, payload) {
  requireRole_(pin, ['admin']);
  return withLock_(function () {
    var invoice = findById_(readTable_('invoices'), payload && payload.invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    var customer = findById_(readTable_('customers'), invoice.customerId);
    var recipients = billingRecipients_(customer);
    if (!recipients.length) throw new Error('Add a billing email, or use Mark sent by mail.');
    var built = invoice.pdfFileId ? null : buildInvoicePdf_(invoice.id);
    if (!built) {
      invoice = findById_(readTable_('invoices'), invoice.id);
      built = { blob: DriveApp.getFileById(invoice.pdfFileId).getBlob().setName('Invoice ' + invoice.number + '.pdf') };
    }
    var settings = readSettings_();
    var business = settings.businessName || 'Snow Ops';
    var lines = readTable_('lines').filter(function (line) { return String(line.invoiceId) === String(invoice.id); });
    lines.sort(function (a, b) { return Number(a.sortOrder) - Number(b.sortOrder); });
    var subject = 'Invoice ' + invoice.number + ' from ' + business;
    var draft = GmailApp.createDraft(recipients.join(','), subject, invoiceLetter_(invoice, lines, settings), {
      attachments: [built.blob],
      name: business
    });
    var message = draft.send();
    var threadId = message.getThread().getId();
    var now = nowIso_();
    invoice = findById_(readTable_('invoices'), invoice.id);
    if (invoice.status === 'draft') invoice.status = 'sent';
    if (!invoice.sentAt) invoice.sentAt = now;
    invoice.sentVia = 'email';
    invoice.gmailThreadId = threadId;
    invoice.updatedAt = now;
    upsertById_('invoices', invoice);
    return { ok: true, invoice: withIsoDates_('invoices', invoice) };
  });
}

function apiRecordPayment_(pin, payload) {
  requireRole_(pin, ['admin']);
  var method = String((payload && payload.method) || '');
  if (['cash', 'venmo', 'check', 'card'].indexOf(method) === -1) throw new Error('Choose cash, Venmo, check, or card.');
  return withLock_(function () {
    var invoice = findById_(readTable_('invoices'), payload.invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    if (invoice.status === 'void') throw new Error('That invoice was voided.');
    var now = payload.paidAt || nowIso_();
    invoice.status = 'paid';
    invoice.paymentMethod = method;
    invoice.paidAt = now;
    if (!invoice.sentAt) invoice.sentAt = now;
    invoice.needsAttention = false;
    invoice.updatedAt = nowIso_();
    upsertById_('invoices', invoice);
    return { ok: true, invoice: withIsoDates_('invoices', invoice) };
  });
}

function apiCustomerHistory_(pin, payload) {
  requireRole_(pin, ['admin']);
  var customerId = String((payload && payload.customerId) || '');
  var customer = findById_(readTable_('customers'), customerId);
  if (!customer) throw new Error('Customer not found.');
  var properties = readTable_('properties').filter(function (row) { return String(row.customerId) === customerId; });
  var visits = readTable_('visits').filter(function (row) {
    return String(row.customerId) === customerId && row.status !== 'void';
  }).map(function (row) { return withIsoDates_('visits', row); });
  visits.sort(function (a, b) { return String(b.arrivedAt || '').localeCompare(String(a.arrivedAt || '')); });
  var invoices = readTable_('invoices').filter(function (row) { return String(row.customerId) === customerId; });
  var invoiceIds = {};
  invoices.forEach(function (row) { invoiceIds[String(row.id)] = true; });
  var replies = readTable_('replies').filter(function (row) { return invoiceIds[String(row.invoiceId)]; });
  return {
    ok: true,
    customer: withIsoDates_('customers', customer),
    properties: properties.map(function (row) { return publicRecord_(row); }),
    visits: visits,
    invoices: invoices.map(function (row) { return withIsoDates_('invoices', row); }),
    replies: replies.map(function (row) { return withIsoDates_('replies', row); })
  };
}

function scanInvoiceReplies() {
  var invoices = readTable_('invoices').filter(function (invoice) {
    return invoice.gmailThreadId && invoice.status !== 'void';
  });
  var known = {};
  readTable_('replies').forEach(function (row) { if (row.messageId) known[String(row.messageId)] = true; });
  var flagged = 0;
  invoices.forEach(function (invoice) {
    var thread;
    try {
      thread = GmailApp.getThreadById(String(invoice.gmailThreadId));
    } catch (err) {
      return;
    }
    if (!thread) return;
    var messages = thread.getMessages();
    var added = false;
    messages.forEach(function (message, index) {
      if (index === 0) return;
      var messageId = message.getId();
      if (known[messageId]) return;
      var body = '';
      try { body = String(message.getPlainBody() || ''); } catch (err2) { body = ''; }
      putRecord_('replies', {
        id: Utilities.getUuid(),
        invoiceId: invoice.id,
        messageId: messageId,
        from: message.getFrom(),
        receivedAt: message.getDate(),
        snippet: body.replace(/\s+/g, ' ').slice(0, 500)
      });
      known[messageId] = true;
      added = true;
    });
    if (added) {
      invoice.needsAttention = true;
      invoice.updatedAt = nowIso_();
      upsertById_('invoices', invoice);
      flagged++;
    }
  });
  return flagged;
}

function installInvoiceReplyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'scanInvoiceReplies') {
      return toast_('Invoice reply checking is already on.');
    }
  }
  ScriptApp.newTrigger('scanInvoiceReplies').timeBased().everyHours(1).create();
  return toast_('Invoice replies will be checked about once an hour.');
}

function checkInvoiceReplies() {
  var count = scanInvoiceReplies();
  return toast_('Logged new replies on ' + count + ' invoice' + (count === 1 ? '' : 's') + '.');
}

function sumField_(rows, field) {
  return roundMoney(rows.reduce(function (sum, row) { return sum + (Number(row[field]) || 0); }, 0));
}

function apiDashboard_(pin) {
  requireRole_(pin, ['admin']);
  var settings = readSettings_();
  var invoices = readTable_('invoices');
  var outstanding = invoices.filter(function (invoice) {
    return invoice.status === 'draft' || invoice.status === 'sent';
  });
  var storms = readTable_('storms');
  var openStorm = null;
  storms.forEach(function (storm) {
    if (storm.status === 'open') openStorm = storm;
  });
  var customers = readTable_('customers');
  var activeCustomers = {};
  customers.forEach(function (customer) {
    if (isActive(customer.active)) activeCustomers[String(customer.id)] = true;
  });
  var routeCount = readTable_('properties').filter(function (property) {
    return isActive(property.active) && showsOnRoute(customers.filter(function (customer) {
      return String(customer.id) === String(property.customerId);
    })[0]);
  }).length;
  var attention = invoices.filter(function (invoice) { return isYes(invoice.needsAttention); }).length;
  var visits = readTable_('visits');
  var stormVisits = openStorm ? visits.filter(function (visit) {
    return String(visit.stormId) === String(openStorm.id) && visit.status !== 'void';
  }) : [];
  var done = {};
  var openVisits = 0;
  stormVisits.forEach(function (visit) {
    if (visit.status === 'completed') done[String(visit.propertyId)] = true;
    if (visit.status === 'open') openVisits++;
  });
  var seasonStart = settings.seasonStart;
  var seasonEnd = settings.seasonEnd;
  var seasonVisits = visits.filter(function (visit) {
    return visit.status === 'completed' && inDateRange(visit.departedAt || visit.arrivedAt, seasonStart, seasonEnd);
  });
  var seasonInvoices = invoices.filter(function (invoice) {
    return invoice.status !== 'void' && inDateRange(invoice.periodEnd || invoice.createdAt, seasonStart, seasonEnd);
  });
  var paid = seasonInvoices.filter(function (invoice) { return invoice.status === 'paid'; });
  var needsReview = customers.filter(function (customer) { return isYes(customer.needsOfficeReview); }).length;
  return {
    ok: true,
    outstanding: { count: outstanding.length, total: sumField_(outstanding, 'total') },
    needsReview: needsReview,
    needsAttention: attention,
    storm: openStorm ? {
      id: openStorm.id,
      name: openStorm.name,
      done: Object.keys(done).length,
      stops: routeCount,
      openVisits: openVisits
    } : null,
    season: {
      label: settings.seasonLabel,
      start: seasonStart,
      end: seasonEnd,
      visits: seasonVisits.length,
      invoiced: sumField_(seasonInvoices, 'total'),
      paid: sumField_(paid, 'total')
    }
  };
}

'use strict';

const http = require('../lib/http');
const PDF = require('pdfkit');
const writeExcel = require('write-excel-file/node').default;
const headers = ['Service Date', 'Product/service', 'Description', 'Qty', 'Rate', 'Amount'];
const money = cents => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const date = day => day ? day.split('-').slice(1).concat(day.slice(0, 4)).join('/') : '';

function validate(data) {
  const validDate = day => typeof day === "string" && http.validDay(day);
  const invalid = () => { throw http.fail(400, 'Check invoice details, quantities and rates.'); };
  if (!['pdf', 'xlsx'].includes(data?.format) || !Array.isArray(data.lines) ||
      !data.lines.length || data.lines.length > 100) invalid();
  function field(value, max, optional = false) {
    if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())) invalid();
  }
  if (data.format === 'pdf') {
    for (const key of ['issuer', 'customer', 'terms', 'number']) field(data[key], 80);
    for (const key of ['address', 'contact', 'payment']) field(data[key], 120, true);
    field(data.note, 600, true);
    if (!validDate(data.issued) || !validDate(data.due)) invalid();
  }
  for (const line of data.lines) {
    field(line?.product, 100);
    field(line.description, 300);
    if (line.service !== '' && !validDate(line.service)) invalid();
    if (typeof line.qty !== "string" || typeof line.rate !== "string") invalid();
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(line.qty) || !+line.qty ||
        !/^-?\d{1,8}(\.\d{1,2})?$/.test(line.rate)) invalid();
    line.cents = Math.round(line.rate * 100);
    const units = Math.round(line.qty * 100);
    line.amount = Math.sign(line.cents) * Math.round(Math.abs(line.cents) * units / 100);
    if (Math.abs(line.amount) > 99999999999) invalid();
  }
}

function workbook(lines) {
  const data = [headers.map(value => ({ value, fontWeight: 'bold' }))];
  for (const line of lines) {
    data.push([
      line.service ? { value: new Date(line.service), type: Date, format: 'mm/dd/yyyy' } : null,
      { value: line.product }, { value: line.description, wrap: true },
      { value: +line.qty, type: Number },
      { value: line.cents / 100, type: Number, format: '#,##0.00' },
      { value: line.amount / 100, type: Number, format: '$#,##0.00' }
    ]);
  }
  return writeExcel(data, { columns: [16, 34, 52, 12, 18, 20].map(width => ({ width })) }).toBuffer();
}

function pdf(d, res) {
  const doc = new PDF({ size: 'LETTER', margin: 0 });
  doc.pipe(res);
  const blue = '#007acf';
  const font = bold => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica');
  function label(text, x, y, width, size = 9, bold = false, align = 'left', color = '#303438') {
    font(bold).fontSize(size).fillColor(color).text(text, x, y, { width, align });
    return doc.y;
  }
  function rule(y) {
    doc.moveTo(27, y).lineTo(568, y).lineWidth(0.6).strokeColor('#ccd6dd').stroke();
  }
  label('INVOICE', 32, 30, 200, 13, true, 'left', blue);
  const bottom = label(d.issuer, 32, 47, 205, 9, true);
  let y = Math.max(120, label(d.address, 32, bottom + 3, 205, 8) + 20,
    label(d.contact, 250, 47, 280, 8) + 20);
  const band = y;
  const height = 164 + font(false).fontSize(10).heightOfString(d.customer, { width: 540 });
  doc.rect(0, y, 612, height).fill('#eaf4fa');
  label('Bill to', 32, y + 14, 100, 8, true);
  label(d.customer, 32, y + 27, 540, 10);
  y = band + height - 107;
  rule(y);
  label('Invoice details', 32, y + 22, 200, 9, true);
  label(['Invoice no.: ' + d.number, 'Terms: ' + d.terms, 'Invoice date: ' + date(d.issued),
    'Due date: ' + date(d.due)].join('\n'), 32, y + 37, 540, 9);
  y += 130;

  const edges = [27, 46, 105, 241, 391, 428, 495, 571];
  function row(values, heading = false) {
    const cells = values.map((value, i) => {
      const width = edges[i + 1] - edges[i] - 4;
      const bold = !heading && i === 2;
      const size = heading ? 9 : 8;
      const h = font(bold).fontSize(size).heightOfString(value, { width });
      return { value, width, bold, size, h };
    });
    const height = Math.max(...cells.map(cell => cell.h)) + 17;
    if (y + height > 755) {
      doc.addPage();
      y = 32;
      tableHeader();
    }
    cells.forEach((c, i) => label(c.value, edges[i], y, c.width, c.size, c.bold, i >= 4 ? 'right' : 'left'));
    y += height;
    rule(y - 9);
  }
  function tableHeader() {
    row(['#', 'Date', 'Product or service', 'Description', 'Qty', 'Rate', 'Amount'], true);
  }
  tableHeader();
  let total = 0;
  d.lines.forEach((line, i) => {
    row([String(i + 1) + '.', date(line.service), line.product, line.description,
      line.qty, money(line.cents), money(line.amount)]);
    total += line.amount;
  });
  if (y > 715) { doc.addPage(); y = 32; }
  label('Total', 370, y + 2, 50, 9, true);
  label(money(total), 420, y, 147, 13, true, 'right');
  y += 18;
  for (const [title, value, color] of [['Ways to pay', d.payment, blue], ['Note to customer', d.note, '#303438']]) {
    if (!value) continue;
    if (y + 40 + font(false).fontSize(8).heightOfString(value, { width: 300 }) > 765) {
      doc.addPage();
      y = 32;
    }
    label(title, 45, y, 250, 12, title === 'Ways to pay', 'left', color);
    y = label(value, 45, y + 18, 300, 8) + 18;
  }
  doc.end();
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Use POST.' });
  try {
    if (!http.guard(req, res)) return;
    const data = req.body ?? await http.readJson(req, 500000);
    validate(data);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="Invoice.' + data.format + '"');
    if (data.format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      return pdf(data, res);
    }
    const file = await workbook(data.lines);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.end(file);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    http.send(res, error.status || 500, { error: error.status ? error.message : 'Could not create invoice.' });
  }
};

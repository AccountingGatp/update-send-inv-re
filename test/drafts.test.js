'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extract } = require('../lib/drafts');

test('isolates customers and rejects unsupported billing details and later charges', () => {
  const issued = 'January 1, 2027';
  const rent = { label: 'Base Rent', source: 'Base Rent: $2,000.00', rate: '$2,000.00' };
  const water = { label: 'Water', source: 'Water: $45.00', rate: '$45.00' };
  const future = { label: 'Base Rent', source: '2028 Base Rent: $2,500.00', rate: '$2,500.00' };
  const body = [issued, 'First: $2,000.00', rent.source, 'Second: $45.00', water.source, future.source].join('\n');
  const [first, second] = extract(body, { drafts: [
    { issued, customer: 'First', header: 'First: $2,000.00', lines: [rent, water, rent] },
    { issued, customer: 'Second', header: 'Second: $45.00', total: '$45.00', lines: [rent, water, future],
      number: '9876', due: 'January 30, 2027', terms: 'Net 30' }
  ] });
  assert.equal(first.lines.length, 1);
  assert.equal(first.lines[0].description, 'Minimum Rent');
  assert.equal(second.lines.length, 1);
  assert.equal(second.lines[0].product, 'Utility-Water Income');
  assert.equal(second.lines[0].rate, '45.00');
  assert.equal(second.issued, '2027-01-01');
  assert.equal(second.total, '45.00');
  assert.deepEqual([second.due, second.terms, second.number], ['', '', '']);
});

test('does not fill amounts from old rates, changes, or unverified figures', () => {
  const lines = [
    { label: 'Rent', source: 'Rent was $120', rate: '$120' },
    { label: 'Water', source: 'Water increase by $15', rate: '$15' },
    { label: 'Other', source: 'Other TBD', rate: '45.00' }
  ];
  const [draft] = extract(lines.map(line => line.source).join('\n'), { drafts: [{ lines }] });
  assert.deepEqual(draft.lines.map(line => line.rate), ['', '', '']);
  assert.equal(draft.lines.find(line => line.description === 'Other').product, '');
});

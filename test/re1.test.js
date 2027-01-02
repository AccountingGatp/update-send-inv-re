'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const google = require('../lib/google');
const http = require('../lib/http');
const {validate} = require('../api/compare');

test('RE1 scope requires a current reference and rejects mixed projects', () => {
  for (const subject of ['RE1 rent', 'Real Estate 1', 're-1']) {
    assert.ok(google.isRE1({subject, body:''}));
  }
  assert.ok(google.isRE1({subject:'Rent', body:'Update Real Estate 1'}));
  for (const body of ['RE10', 'RE2', 'Other project', 'Revised\n> RE1', 'RE1 and Real Estate 2']) {
    assert.equal(google.isRE1({subject:'Rent', body}), false);
  }
});

test('mail listing and direct reads both enforce scope', async t => {
  t.mock.method(http, 'requestJson', async url => {
    const data = url.pathname.endsWith('/messages') ?
      {messages:[{id:'aaaaaaaa'},{id:'bbbbbbbb'}],nextPageToken:'next'} :
      {id:url.pathname.split('/').pop(), payload:{headers:[
        {name:'Subject',value:url.pathname.endsWith('aaaaaaaa') ? 'RE1' : 'RE2'}
      ]}};
    return {response:{ok:true},data};
  });
  const page = await google.listMessages('token','in:inbox');
  assert.deepEqual(page.messages.map(m=>m.id),['aaaaaaaa']);
  assert.equal(page.nextPageToken,'next');
  await assert.rejects(google.readMessage('token','bbbbbbbb'),{status:404});
});

test('sender match uses the address rather than display name', () => {
  assert.ok(google.fromJohn({from:'John <john.sonmez@gmail.com>'}));
  assert.ok(!google.fromJohn({from:'john.sonmez@gmail.com <other@example.com>'}));
});

test('comparison binds each finding to its source and a valid row or missing marker', () => {
  const messages = [{id:'aaaaaaaa',subject:'RE1',body:'Raise rent to 500'}];
  const change = {status:'present',entry:'Rent',quote:'Raise rent to 500',row:1,emailAmount:'500',invoiceAmount:'450'};
  const check = overrides => validate([{id:'aaaaaaaa', changes:[{...change,...overrides}]}],messages,['Rent 450']);
  assert.equal(check({})[0].id,'aaaaaaaa');
  assert.equal(check({status:'missing',row:0,invoiceAmount:''})[0].status,'missing');
  assert.equal(check({})[0].status,'different');
  assert.throws(()=>check({quote:'Raise rent to 600'}));
  assert.throws(()=>check({row:2}));
  assert.throws(()=>validate([],messages,[]));
});

test('checks each charge including matches and keeps unsupported amounts unverified', () => {
  const messages = [{id:'mail', subject:'RE1', body:'Rent $1,250.00, parking $65, water $50 and credit ($25)'}];
  const rows = ['Page 1 | Rent 1250', 'Page 1 | Parking $65.01', 'Page 1 | Credit -25.00'];
  const changes = [
    ['Rent','$1,250.00',1,'1250'],
    ['parking','$65',2,'$65.01'],
    ['water','$50',0,''],
    ['credit','($25)',3,'-25.00']
  ].map(([entry,emailAmount,row,invoiceAmount]) => ({
    entry, quote:entry+' '+emailAmount, emailAmount, row, invoiceAmount, status:row?'present':'missing'
  }));
  const compare = () => validate([{id:'mail',changes}],messages,rows).map(c=>c.status);
  assert.deepEqual(compare(),['applied','different','missing','applied']);
  changes[0].invoiceAmount = '250';
  changes[1].invoiceAmount = '$65';
  changes[2].row = 1;
  changes[3].emailAmount = '25';
  assert.deepEqual(compare(),Array(4).fill('uncertain'));
});

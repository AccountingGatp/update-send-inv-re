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
  const change = {status:'different',entry:'Rent',quote:'Raise rent',row:1};
  const check = overrides => validate([{id:'aaaaaaaa', changes:[{...change,...overrides}]}],messages,['Rent 450']);
  assert.equal(check({})[0].id,'aaaaaaaa');
  assert.equal(check({status:'missing',row:0})[0].row,0);
  assert.throws(()=>check({quote:'Raise rent to 600'}));
  assert.throws(()=>check({row:2}));
  assert.throws(()=>validate([],messages,[]));
});

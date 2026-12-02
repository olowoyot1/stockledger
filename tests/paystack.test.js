'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const webhook = require('../api/paystack-webhook');

const reference = 'SL-12345678-1234-1234-1234-123456789012';
const workspaceId = '12345678-1234-1234-1234-123456789012';
function response() {
  return { code: 200, body: null, headers: {}, setHeader(k,v){this.headers[k]=v;}, status(n){this.code=n;return this;}, json(b){this.body=b;return this;} };
}
function request(raw, signature) {
  const req = Readable.from([Buffer.from(raw)]);
  req.method = 'POST'; req.headers = { 'x-paystack-signature': signature };
  return req;
}
test('Paystack webhook disables body parsing so signature uses raw bytes', () => {
  assert.equal(webhook.config.api.bodyParser, false);
});
test('Paystack webhook rejects an invalid signature before calling external services', async () => {
  const old = global.fetch, oldEnv = { ...process.env }; let called = false;
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_example_secret';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'service-role-test-key';
  global.fetch = async () => { called = true; throw new Error('should not fetch'); };
  const raw = JSON.stringify({ event: 'charge.success', data: { reference } });
  try {
    const res = response(); await webhook(request(raw, 'bad'), res);
    assert.equal(res.code, 401); assert.equal(called, false);
  } finally {
    global.fetch = old;
    for (const k of Object.keys(process.env)) if (!(k in oldEnv)) delete process.env[k];
    Object.assign(process.env, oldEnv);
  }
});
test('Paystack webhook verifies charge and calls idempotent Supabase activation RPC', async () => {
  const oldFetch = global.fetch, oldEnv = { ...process.env };
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_example_secret';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'service-role-test-key';
  const raw = JSON.stringify({ event: 'charge.success', data: { reference } });
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(Buffer.from(raw)).digest('hex');
  const urls = [];
  global.fetch = async (url, options) => {
    urls.push(String(url));
    if (String(url).includes('/transaction/verify/')) return { ok: true, json: async () => ({ status: true, data: {
      status: 'success', currency: 'NGN', metadata: { workspaceId }, id: 12345, reference, amount: 150000, paid_at: '2026-12-02T08:00:00.000Z'
    } }) };
    if (String(url).includes('/rpc/dc_activate_subscription')) return { ok: true, json: async () => ({ ok: true, alreadyPaid: false }) };
    throw new Error('Unexpected URL');
  };
  try {
    const res = response(); await webhook(request(raw, signature), res);
    assert.equal(res.code, 200);
    assert.equal(res.body.activated, true);
    assert.ok(urls.some(x => x.includes('/transaction/verify/')));
    assert.ok(urls.some(x => x.includes('/rpc/dc_activate_subscription')));
  } finally {
    global.fetch = oldFetch;
    for (const k of Object.keys(process.env)) if (!(k in oldEnv)) delete process.env[k];
    Object.assign(process.env, oldEnv);
  }
});
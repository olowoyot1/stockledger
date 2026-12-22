'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.SUPABASE_URL = 'http://fake.supabase.local';
process.env.SUPABASE_SECRET_KEY = 'test-secret-key-test-secret-key-0001';

const handler = require('../api/cloud');
const I = handler._internals;

const { makeFakeDb } = require('./helpers/fakeSupabase');

let db, realFetch = globalThis.fetch;
test.beforeEach(() => { db = makeFakeDb(); globalThis.fetch = db.fakeFetch; I._resetRateLimits(); });
test.after(() => { globalThis.fetch = realFetch; });

let ipCounter = 0;
async function call(body, token) {
  const req = { method: 'POST', body, headers: { 'x-forwarded-for': '10.0.0.' + (++ipCounter), ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  const out = { status: 200, body: null, headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, status(s) { out.status = s; return this; }, json(b) { out.body = b; return this; } };
  await handler(req, res);
  return out;
}
const signup = (u = 'owner@shop.ng', p = 'correct-horse', b = 'Mama Put', businessType = 'general-retail') => call({ action: 'signup', username: u, password: p, businessName: b, businessType });
const day = (date, rows = [], updatedAt = '2026-10-01T10:00:00Z') => ({ date, savedAt: updatedAt, updatedAt, rows });

/* ---------------- passwords ---------------- */
test('salted password hashes verify and differ per call', async () => {
  const a = await I.hashPin('4821-secret'), b = await I.hashPin('4821-secret');
  assert.notEqual(a, b);
  assert.equal(await I.verifyPin('4821-secret', a), true);
  assert.equal(await I.verifyPin('wrong', a), false);
  assert.equal(await I.verifyPin('x', 'garbage'), false);
});

test('legacy sha256 hashes still verify', async () => {
  const legacy = crypto.createHash('sha256').update('1234').digest('hex');
  assert.equal(await I.verifyPin('1234', legacy), true);
  assert.equal(await I.verifyPin('wrong', legacy), false);
});

/* ---------------- tokens ---------------- */
test('tokens verify, reject tampering and expire', () => {
  const t = I.signToken({ w: 'abc', m: null, f: 'x', e: Date.now() + 1000 });
  assert.equal(I.readToken(t).w, 'abc');
  const [v, body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ w: 'evil', e: Date.now() + 1e9 })).toString('base64url');
  assert.equal(I.readToken([v, forged, sig].join('.')), null);
  assert.equal(I.readToken(t.slice(0, -2) + 'AA'), null);
  assert.equal(I.readToken(I.signToken({ w: 'abc', e: Date.now() - 1 })), null);
  assert.equal(I.readToken('nonsense'), null);
  assert.equal(I.readToken(undefined), null);
});

/* ---------------- validation ---------------- */
test('username and password validation', () => {
  assert.equal(I.validUsername('a@b.co'), true);
  assert.equal(I.validUsername('has space'), false);
  assert.equal(I.validUsername('ab'), false);
  assert.equal(I.validUsername('bad\u0001name'), false);
  assert.equal(I.validUsername('ok_name'), true); // repeated calls must stay stable (no stateful regex)
  assert.equal(I.validUsername('ok_name'), true);
  assert.equal(I.validPassword('1234567'), false);
  assert.equal(I.validPassword('12345678'), true);
});

/* ---------------- sanitising & merging ---------------- */
test('cleanState drops malformed data and hostile keys', () => {
  const s = I.cleanState({
    days: { '<img src=x onerror=alert(1)>': day('x'), '__proto__': day('x'), '2026-10-01': { date: '"><script>', rows: [{ id: 'p1', name: 'A\u0000B', price: '-5', opening: 'abc', added: 3 }] } },
    products: [{ id: 'p1', name: 'Pie', price: '500', costPrice: '300', reorderLevel: '12' }, { name: 'no id' }, null, 'str'],
    payments: [{ id: 'x', debtorId: 'd', amount: 'NaN' }]
  });
  assert.deepEqual(Object.keys(s.days), ['2026-10-01']);
  assert.equal(s.days['2026-10-01'].date, '2026-10-01');
  assert.equal(s.days['2026-10-01'].rows[0].name, 'AB');
  assert.equal(s.days['2026-10-01'].rows[0].price, 0);
  assert.equal(s.products.length, 1);
  assert.equal(s.products[0].price, 500);
  assert.equal(s.products[0].costPrice, 300);
  assert.equal(s.products[0].reorderLevel, 12);
  assert.equal(s.payments[0].amount, 0);
});

test('cleanState sanitises purchasing, supplier, expense and cashbook ledgers', () => {
  const s = I.cleanState({
    suppliers: [{ id: 'SUP-1', name: 'Main Supplier', phone: '+2348000000000', address: 'Lagos', createdAt: '2026-11-01T00:00:00Z' }],
    purchases: [{ id: 'PUR-1', date: '2026-11-30', supplierId: 'SUP-1', productId: 'P-1', name: 'Rice', qty: '2', unit: 'Bag', baseQty: '100', unitCost: '40000', amount: '80000', status: 'unpaid', lines: [{ productId: 'P-1', description: 'Rice', qty: 2, unit: 'Bag', unitCost: 40000, total: 80000 }] }],
    expenses: [{ id: 'EXP-1', date: '2026-11-30', category: 'Fuel', name: 'Generator fuel', amount: '5000', currency: 'USD', status: 'paid' }],
    supplierPayments: [{ id: 'SP-USD-1', date: '2026-11-30', supplierId: 'SUP-1', name: 'Main Supplier', amount: '125.50', currency: 'USD', status: 'paid' }],
    cashEntries: [{ id: 'CASH-1', date: '2026-11-30', name: 'Expense', amount: '5000', direction: 'out', paymentMethod: 'Cash', currency: 'GBP' }]
  });
  assert.equal(s.suppliers[0].name, 'Main Supplier');
  assert.equal(s.suppliers[0].phone, '+2348000000000');
  assert.equal(s.purchases[0].amount, 80000);
  assert.equal(s.purchases[0].lines[0].total, 80000);
  assert.equal(s.expenses[0].category, 'Fuel');
  assert.equal(s.expenses[0].currency, 'USD');
  assert.equal(s.supplierPayments[0].currency, 'USD');
  assert.equal(s.supplierPayments[0].amount, 125.5);
  assert.equal(s.cashEntries[0].direction, 'out');
  assert.equal(s.cashEntries[0].currency, 'GBP');
});

test('branch-specific stock histories stay isolated and merge across devices', () => {
  const older = '2026-12-01T10:00:00.000Z', newer = '2026-12-01T11:00:00.000Z';
  const dayA = { date: '2026-12-01', updatedAt: older, rows: [{ id: 'P1', name: 'Main stock', opening: 10, closing: 8 }] };
  const dayB = { date: '2026-12-01', updatedAt: newer, rows: [{ id: 'P1', name: 'Ikeja stock', opening: 20, closing: 17 }] };
  const remote = I.cleanState({ days: { '2026-12-01': dayA }, branchDays: { MAIN: { '2026-12-01': dayA }, IKEJA: { '2026-12-01': dayB } } });
  assert.equal(remote.branchDays.MAIN['2026-12-01'].rows[0].opening, 10);
  assert.equal(remote.branchDays.IKEJA['2026-12-01'].rows[0].opening, 20);
  const merged = I.mergeState(remote, { branchDays: { IKEJA: { '2026-12-02': { date: '2026-12-02', updatedAt: newer, rows: [] } }, ABUJA: {} } });
  assert.ok(merged.branchDays.MAIN['2026-12-01']);
  assert.ok(merged.branchDays.IKEJA['2026-12-01']);
  assert.ok(merged.branchDays.IKEJA['2026-12-02']);
  assert.ok(merged.branchDays.ABUJA);
});

test('cleanState retains branch stock transfers, stock counts and expiry batches', () => {
  const s = I.cleanState({
    stockTransfers: [{ id: 'TR-1', date: '2026-12-01', productId: 'P1', name: 'Rice', fromBranchId: 'MAIN', toBranchId: 'IKEJA', qty: 2, unit: 'Bag', baseQty: 100, reason: 'Replenishment' }],
    stockAdjustments: [{ id: 'AD-1', date: '2026-12-01', branchId: 'MAIN', productId: 'P1', name: 'Rice', qty: 80, unit: 'kg', baseQty: 80, reason: 'Physical count' }],
    batches: [{ id: 'BAT-1', date: '2026-12-01', branchId: 'MAIN', productId: 'P1', name: 'Rice', batchNumber: 'LOT-7', expiryDate: '2027-06-01', qty: 10, unit: 'Bag', baseQty: 500 }]
  });
  assert.equal(s.stockTransfers[0].fromBranchId, 'MAIN');
  assert.equal(s.stockTransfers[0].toBranchId, 'IKEJA');
  assert.equal(s.stockTransfers[0].baseQty, 100);
  assert.equal(s.stockAdjustments[0].reason, 'Physical count');
  assert.equal(s.batches[0].batchNumber, 'LOT-7');
  assert.equal(s.batches[0].expiryDate, '2027-06-01');
});

test('double-entry journals require balanced debit and credit lines', () => {
  const s = I.cleanState({
    accounts: [{ id: 'A1000', code: '1000', name: 'Cash', type: 'asset', normalBalance: 'debit' }],
    journalEntries: [
      { id: 'J-OK', date: '2026-12-01', description: 'Balanced', branchId: 'MAIN', lines: [
        { accountId: 'A1000', accountCode: '1000', accountName: 'Cash', debit: 500, credit: 0, currency: 'NGN' },
        { accountId: 'A4000', accountCode: '4000', accountName: 'Sales', debit: 0, credit: 500, currency: 'NGN' }
      ] },
      { id: 'J-BAD', date: '2026-12-01', description: 'Unbalanced', lines: [
        { accountId: 'A1000', accountCode: '1000', accountName: 'Cash', debit: 500, credit: 0, currency: 'NGN' },
        { accountId: 'A4000', accountCode: '4000', accountName: 'Sales', debit: 0, credit: 400, currency: 'NGN' }
      ] }
    ]
  });
  assert.equal(s.accounts.length, 1);
  assert.equal(s.journalEntries.length, 1);
  assert.equal(s.journalEntries[0].id, 'J-OK');
});

test('credit sales and customer payments retain branch and currency attribution', () => {
  const s=I.cleanState({
    debtors:[{id:'D1',name:'Customer',openingBalance:100,branchId:'IKEJA'}],
    creditSales:[{id:'S1',date:'2026-12-01',debtorId:'D1',branchId:'IKEJA',currency:'USD',total:50,paid:10,items:[{productId:'P1',name:'Rice',qty:2,unitPrice:25,total:50}]}],
    payments:[{id:'PAY1',date:'2026-12-01',debtorId:'D1',branchId:'IKEJA',currency:'USD',amount:10,method:'Bank transfer'}]
  });
  assert.equal(s.debtors[0].branchId,'IKEJA');
  assert.equal(s.creditSales[0].branchId,'IKEJA');
  assert.equal(s.creditSales[0].currency,'USD');
  assert.equal(s.payments[0].currency,'USD');
});

test('POS receipts retain receipt numbers and converted line quantities', () => {
  const s=I.cleanState({posSales:[{id:'POS-1',kind:'posSale',date:'2026-12-01',branchId:'MAIN',name:'POS Sale',receiptNumber:'SL-ABC123',amount:1800,currency:'NGN',paymentMethod:'Cash',status:'paid',lines:[{productId:'P1',description:'Rice',qty:2,baseQty:100,unit:'Bag',unitPrice:900,total:1800}]}]});
  assert.equal(s.posSales.length,1);
  assert.equal(s.posSales[0].receiptNumber,'SL-ABC123');
  assert.equal(s.posSales[0].lines[0].baseQty,100);
  assert.equal(s.posSales[0].lines[0].unitPrice,900);
});

test('bank reconciliation records preserve match status and cashbook links', () => {
  const s=I.cleanState({bankReconciliations:[{id:'BANK-1',kind:'bankReconciliation',date:'2026-12-01',branchId:'MAIN',statementName:'dec.csv',name:'Transfer from customer',reference:'REF-22',amount:500,currency:'NGN',direction:'in',status:'matched',matchedCashEntryId:'CASH-1'}]});
  assert.equal(s.bankReconciliations.length,1);
  assert.equal(s.bankReconciliations[0].status,'matched');
  assert.equal(s.bankReconciliations[0].matchedCashEntryId,'CASH-1');
});

test('product VAT treatment and transaction tax amounts survive cloud sanitisation', () => {
  const s=I.cleanState({
    products:[{id:'P1',name:'Taxable item',taxCode:'standard',taxRate:7.5},{id:'P2',name:'Exempt item',taxCode:'exempt',taxRate:0}],
    purchases:[{id:'PUR1',date:'2026-12-01',branchId:'MAIN',amount:107.5,inventoryAmount:100,taxAmount:7.5,currency:'NGN'}],
    posSales:[{id:'POS1',date:'2026-12-01',branchId:'MAIN',amount:107.5,subtotal:100,taxAmount:7.5,currency:'NGN',status:'paid',lines:[{productId:'P1',description:'Taxable item',qty:1,baseQty:1,unit:'Piece',unitPrice:100,taxRate:7.5,taxAmount:7.5,total:100}]}],
    creditSales:[{id:'CR1',date:'2026-12-01',branchId:'MAIN',debtorId:'D1',currency:'NGN',netAmount:100,taxAmount:7.5,total:107.5,paid:0,items:[]}]
  });
  assert.equal(s.products[0].taxRate,7.5);
  assert.equal(s.products[1].taxCode,'exempt');
  assert.equal(s.purchases[0].taxAmount,7.5);
  assert.equal(s.posSales[0].taxAmount,7.5);
  assert.equal(s.creditSales[0].netAmount,100);
});

test('batch stock and FEFO allocations persist through cloud sanitisation', () => {
  const s=I.cleanState({
    batches:[{id:'B1',kind:'batch',branchId:'MAIN',productId:'P1',name:'Rice',batchNumber:'LOT-A',expiryDate:'2027-01-01',baseQty:100,remainingBaseQty:65}],
    posSales:[{id:'POS1',kind:'posSale',date:'2026-12-01',branchId:'MAIN',receiptNumber:'SL-1',amount:35,currency:'NGN',status:'paid',lines:[{productId:'P1',description:'Rice',qty:35,baseQty:35,unit:'kg',unitPrice:1,total:35,batchAllocations:[{batchId:'B1',qty:35}]}]}],
    creditSales:[{id:'CR1',date:'2026-12-01',branchId:'MAIN',debtorId:'D1',currency:'NGN',netAmount:20,total:20,paid:0,batchAllocations:[{batchId:'B1',qty:20}],items:[]}]
  });
  assert.equal(s.batches[0].remainingBaseQty,65);
  assert.equal(s.posSales[0].lines[0].batchAllocations[0].batchId,'B1');
  assert.equal(s.creditSales[0].batchAllocations[0].qty,20);
});

test('credit record merge prefers the newest timestamp on either device', () => {
  const old = '2026-11-30T10:00:00.000Z', fresh = '2026-11-30T11:00:00.000Z';
  const remote = {
    debtors: [{ id: 'D1', name: 'Remote newer', createdAt: old, updatedAt: fresh }],
    creditSales: [{ id: 'S1', debtorId: 'D1', total: 200, createdAt: fresh }],
    payments: [{ id: 'P1', debtorId: 'D1', amount: 50, createdAt: fresh }]
  };
  const staleLocal = {
    debtors: [{ id: 'D1', name: 'Local stale', createdAt: old, updatedAt: old }],
    creditSales: [{ id: 'S1', debtorId: 'D1', total: 100, createdAt: old }],
    payments: [{ id: 'P1', debtorId: 'D1', amount: 25, createdAt: old }]
  };
  let merged = I.mergeState(remote, staleLocal);
  assert.equal(merged.debtors[0].name, 'Remote newer');
  assert.equal(merged.creditSales[0].total, 200);
  assert.equal(merged.payments[0].amount, 50);

  const newerLocal = {
    debtors: [{ id: 'D1', name: 'Local newest', createdAt: old, updatedAt: '2026-11-30T12:00:00.000Z' }],
    creditSales: [{ id: 'S1', debtorId: 'D1', total: 300, createdAt: '2026-11-30T12:00:00.000Z' }],
    payments: [{ id: 'P1', debtorId: 'D1', amount: 75, createdAt: '2026-11-30T12:00:00.000Z' }]
  };
  merged = I.mergeState(remote, newerLocal);
  assert.equal(merged.debtors[0].name, 'Local newest');
  assert.equal(merged.creditSales[0].total, 300);
  assert.equal(merged.payments[0].amount, 75);
});

test('merge retains remote-only records and prefers incoming matching IDs', () => {
  assert.deepEqual(I.mergeById([{ id: 'a', v: 1 }, { id: 'b', v: 1 }], [{ id: 'b', v: 2 }, { id: 'c', v: 3 }]), [{ id: 'a', v: 1 }, { id: 'b', v: 2 }, { id: 'c', v: 3 }]);
});

test('merge keeps remote-only days and chooses the newer snapshot', () => {
  const r = I.mergeState(
    { days: { '2026-10-01': day('2026-10-01', [], '2026-10-01T10:00:00Z'), '2026-10-02': day('2026-10-02', [], '2026-10-02T10:00:00Z') } },
    { days: { '2026-10-01': day('2026-10-01', [{ id: 'p', name: 'x' }], '2026-10-01T11:00:00Z') } });
  assert.equal(r.days['2026-10-01'].rows.length, 1);
  assert.ok(r.days['2026-10-02']);
});

test('a deleted day stays deleted, but a newer re-creation wins', () => {
  const remote = { days: { '2026-10-01': day('2026-10-01', [], '2026-10-01T10:00:00Z') } };
  const gone = I.mergeState(remote, { deletedDays: { '2026-10-01': '2026-10-01T12:00:00Z' } });
  assert.equal(gone.days['2026-10-01'], undefined);
  const back = I.mergeState(gone, { days: { '2026-10-01': day('2026-10-01', [], '2026-10-01T13:00:00Z') } });
  assert.ok(back.days['2026-10-01']);
  assert.equal(back.deletedDays['2026-10-01'], undefined);
});

test('a removed product cannot be resurrected by a stale device', () => {
  const r = I.mergeState({ deletedProductIds: ['P-1'], products: [] }, { products: [{ id: 'P-1', name: 'Old' }, { id: 'P-2', name: 'New' }] });
  assert.deepEqual(r.products.map(p => p.id), ['P-2']);
});

/* ---------------- billing ---------------- */
test('access: trial, active, expired, suspended and superadmin', () => {
  const day = 86400000, now = Date.now(), iso = ms => new Date(now + ms).toISOString();
  assert.equal(I.access({ plan: 'trial', trial_ends_at: iso(5 * day) }, now).canWrite, true);
  assert.equal(I.access({ plan: 'trial', trial_ends_at: iso(-day) }, now).canWrite, false);
  assert.equal(I.access({ plan: 'active', paid_until: iso(day) }, now).canWrite, true);
  assert.equal(I.access({ plan: 'active', paid_until: iso(-day) }, now).canWrite, false);
  assert.equal(I.access({ plan: 'suspended', trial_ends_at: iso(5 * day) }, now).canWrite, false);
  assert.equal(I.access({ plan: 'trial', trial_ends_at: iso(-day) }, now, { role: 'superadmin' }).canWrite, true);
});

test('voucher subscription access expires after its paid-through date', () => {
  const ws = { plan: 'active', paid_until: new Date(Date.now() + 36 * 30 * 86400000).toISOString() };
  const account = I.access(ws, Date.now(), { users: 2 });
  assert.equal(account.canWrite, true);
  assert.equal(account.monthlyAmount, 3000);
  assert.ok(account.endsAt);
});

test('pricing is 1,500 NGN per user per month', () => {
  const ws = { plan: 'active', paid_until: new Date(Date.now() + 86400000).toISOString() };
  assert.equal(I.PRICE_PER_USER, 1500);
  assert.equal(I.access(ws, Date.now(), { users: 4 }).monthlyAmount, 6000);
  assert.equal(I.access(ws).monthlyAmount, 1500);
});

/* ---------------- HTTP flows ---------------- */
test('method and body validation', async () => {
  const out = { status: 200, body: null };
  await handler({ method: 'GET', headers: {} }, { setHeader() {}, status(s) { out.status = s; return this; }, json(b) { out.body = b; return this; } });
  assert.equal(out.status, 405);
  assert.equal((await call([1, 2])).status, 400);
  assert.equal((await call({ action: 'nope' })).status, 401); // unauthenticated unknown action
});

test('signup returns a token, never stores a plaintext password, rejects bad input', async () => {
  const r = await signup();
  assert.equal(r.status, 200);
  assert.ok(r.body.token && r.body.workspaceId);
  assert.equal(r.body.account.plan, 'trial');
  assert.equal(r.body.account.launchFree, undefined);
  assert.equal(r.body.account.monthlyAmount, 1500);
  assert.equal(r.body.account.businessType, 'general-retail');
  assert.equal(r.body.account.brandColor, '#005841');
  assert.equal(r.body.account.brandLogoDataUrl, '');
  assert.equal(db.tables.dc_workspaces[0].business_type, 'general-retail');
  assert.ok(db.tables.dc_workspaces[0].pin_hash.startsWith('scrypt:'));
  assert.ok(!JSON.stringify(db.tables).includes('correct-horse'));
  assert.equal((await signup('owner@shop.ng', 'another-pass')).body.code, 'USERNAME_TAKEN');
  assert.equal((await signup('x y', 'correct-horse')).body.code, 'USERNAME_INVALID');
  assert.equal((await signup('new@shop.ng', 'short')).body.code, 'PASSWORD_INVALID');
  assert.equal((await signup('new@shop.ng', 'correct-horse', 'A')).body.code, 'BUSINESS_NAME');
  assert.equal((await signup('salon@shop.ng', 'correct-horse', 'Salon', 'not-a-business')).body.code, 'BUSINESS_TYPE');
  const salon = await signup('salon@shop.ng', 'correct-horse', 'Salon', 'salon-barbing');
  assert.equal(salon.body.account.businessType, 'salon-barbing');
  assert.equal(db.tables.dc_workspaces[1].business_type, 'salon-barbing');
  const hairTrading = await signup('hair@shop.ng', 'correct-horse', 'Hair Trading', 'hair-trading');
  assert.equal(hairTrading.body.account.businessType, 'hair-trading');
  assert.equal(db.tables.dc_workspaces[2].business_type, 'hair-trading');
  const transport = await signup('transport@shop.ng', 'correct-horse', 'Local Transport', 'transport-logistics');
  assert.equal(transport.body.account.businessType, 'transport-logistics');
  assert.equal(db.tables.dc_workspaces[3].business_type, 'transport-logistics');
});

test('launch voucher grants 36 months once per workspace and rejects repeat redemption', async () => {
  const owner = (await signup()).body;
  const first = await call({ action: 'redeemVoucher', code: 'stockledger-36m-100' }, owner.token);
  assert.equal(first.status, 200);
  assert.equal(first.body.months, 36);
  assert.equal(first.body.account.plan, 'active');
  assert.ok(Date.parse(first.body.account.endsAt) > Date.now() + 35 * 28 * 86400000);
  const again = await call({ action: 'redeemVoucher', code: 'STOCKLEDGER-36M-100' }, owner.token);
  assert.equal(again.status, 400);
  assert.equal(again.body.code, 'VOUCHER_ALREADY_REDEEMED');
  const invalid = await call({ action: 'redeemVoucher', code: 'NOT-A-REAL-CODE' }, owner.token);
  assert.equal(invalid.body.code, 'VOUCHER_INVALID');
});

test('workspace branding updates are validated and scoped to the signed-in owner', async () => {
  const owner = await signup();
  const saved = await call({ action: 'updateBranding', brandColor: '#A12b3C', brandLogoDataUrl: 'data:image/webp;base64,YWJj' }, owner.body.token);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.account.brandColor, '#A12b3C');
  assert.equal(saved.body.account.brandLogoDataUrl, 'data:image/webp;base64,YWJj');
  assert.equal(db.tables.dc_workspaces[0].brand_color, '#A12b3C');
  assert.equal((await call({ action: 'updateBranding', brandColor: 'red', brandLogoDataUrl: '' }, owner.body.token)).body.code, 'BAD_REQUEST');
  assert.equal((await call({ action: 'updateBranding', brandColor: '#112233', brandLogoDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }, owner.body.token)).body.code, 'BAD_REQUEST');
  await call({ action: 'addUser', newUsername: 'branding-staff', newPassword: 'staff-pass-1' }, owner.body.token);
  const staff = await call({ action: 'login', username: 'branding-staff', password: 'staff-pass-1' });
  assert.equal((await call({ action: 'updateBranding', brandColor: '#123456', brandLogoDataUrl: '' }, staff.body.token)).status, 403);
});

test('login: success, failure, lockout, and no user enumeration', async () => {
  await signup();
  const ok = await call({ action: 'login', username: 'OWNER@shop.ng', password: 'correct-horse' });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  const wrong = await call({ action: 'login', username: 'owner@shop.ng', password: 'nope-nope' });
  const ghost = await call({ action: 'login', username: 'ghost@shop.ng', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, ghost.body);
  for (let i = 0; i < 5; i++) await call({ action: 'login', username: 'lock@shop.ng', password: 'bad-bad-bad' });
  assert.equal((await call({ action: 'login', username: 'lock@shop.ng', password: 'bad-bad-bad' })).status, 429);
});

test('legacy sha256 accounts can sign in and are upgraded to scrypt', async () => {
  const ws = (await signup()).body;
  db.tables.dc_workspaces[0].pin_hash = crypto.createHash('sha256').update('correct-horse').digest('hex');
  const r = await call({ action: 'login', username: 'owner@shop.ng', password: 'correct-horse' });
  assert.equal(r.status, 200);
  assert.ok(db.tables.dc_workspaces[0].pin_hash.startsWith('scrypt:'));
  assert.equal((await call({ action: 'pull' }, r.body.token)).status, 200); // token matches upgraded hash
  assert.ok(ws.workspaceId);
});

test('protected actions need a valid token', async () => {
  await signup();
  assert.equal((await call({ action: 'pull' })).body.code, 'AUTH_REQUIRED');
  assert.equal((await call({ action: 'pull' }, 'v1.fake.fake')).status, 401);
});

test('push/pull round trip with sanitising and tombstones', async () => {
  const { token } = (await signup()).body;
  const push = (extra) => call({ action: 'push', products: [], days: {}, ...extra }, token);
  assert.equal((await push({ products: [{ id: 'P-1', name: 'Pie', category: 'Snacks', price: 500 }], days: { '2026-10-01': day('2026-10-01', [{ id: 'P-1', name: 'Pie', price: 500, opening: 5, added: 0, closing: 2 }]) } })).status, 200);
  const pulled = await call({ action: 'pull' }, token);
  assert.equal(pulled.body.exists, true);
  assert.equal(pulled.body.data.products[0].name, 'Pie');
  assert.ok(pulled.body.data.days['2026-10-01']);
  await push({ deletedDays: { '2026-10-01': new Date(Date.now() + 1000).toISOString() } });
  assert.equal((await call({ action: 'pull' }, token)).body.data.days['2026-10-01'], undefined);
});

test('a stale client revision is rejected instead of overwriting newer cloud data', async () => {
  const { token } = (await signup()).body;
  const first = await call({ action: 'push', products: [{ id: 'A', name: 'A' }] }, token);
  const staleRevision = first.body.updatedAt;
  const second = await call({ action: 'push', products: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], baseUpdatedAt: staleRevision }, token);
  assert.equal(second.status, 200);
  const stale = await call({ action: 'push', products: [{ id: 'A', name: 'Old A' }], baseUpdatedAt: staleRevision }, token);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'STALE_SYNC');
  const current = await call({ action: 'pull' }, token);
  assert.deepEqual(current.body.data.products.map(p => p.id).sort(), ['A', 'B']);
  assert.equal(current.body.data.products.find(p => p.id === 'A').name, 'A');
});

test('a concurrent write is detected and re-merged instead of lost', async () => {
  const { token } = (await signup()).body;
  await call({ action: 'push', products: [{ id: 'A', name: 'A' }] }, token);
  let injected = false;
  db.setHook((method, table, url) => {
    // Simulate another device saving between our read and our conditional PATCH.
    if (method === 'PATCH' && table === 'delite_cravings_state' && !injected) {
      injected = true;
      const row = db.tables.delite_cravings_state[0];
      row.data = { ...row.data, products: [...row.data.products, { id: 'FROM-OTHER-DEVICE', name: 'Other', category: 'x', price: 1, opening: 0 }] };
      row.updated_at = new Date(Date.now() + 5).toISOString();
    }
    return null;
  });
  const r = await call({ action: 'push', products: [{ id: 'B', name: 'B' }] }, token);
  assert.equal(r.status, 200);
  const ids = db.tables.delite_cravings_state[0].data.products.map(p => p.id).sort();
  assert.deepEqual(ids, ['A', 'B', 'FROM-OTHER-DEVICE']);
});

test('expired trial: read allowed, writes refused with 402', async () => {
  const { token } = (await signup()).body;
  db.tables.dc_workspaces[0].trial_ends_at = new Date(Date.now() - 86400000).toISOString();
  assert.equal((await call({ action: 'pull' }, token)).status, 200);
  const r = await call({ action: 'push', products: [] }, token);
  assert.equal(r.status, 402);
  assert.equal(r.body.code, 'SUBSCRIPTION_ENDED');
});

test('staff: owner adds, staff signs in, staff is restricted, owner removes', async () => {
  const owner = (await signup()).body;
  const added = await call({ action: 'addUser', newUsername: 'Staff1', newPassword: 'staff-pass-1' }, owner.token);
  assert.equal(added.status, 200);
  assert.equal(added.body.account.monthlyAmount, 3000);
  assert.equal((await call({ action: 'addUser', newUsername: 'staff1', newPassword: 'staff-pass-2' }, owner.token)).body.code, 'USERNAME_TAKEN');
  assert.equal((await call({ action: 'addUser', newUsername: 'owner@shop.ng', newPassword: 'staff-pass-2' }, owner.token)).body.code, 'USERNAME_TAKEN');
  const staff = await call({ action: 'login', username: 'staff1', password: 'staff-pass-1' });
  assert.equal(staff.body.account.role, 'staff');
  assert.equal(staff.body.workspaceId, owner.workspaceId);
  assert.equal((await call({ action: 'listUsers' }, staff.body.token)).status, 403);
  assert.equal((await call({ action: 'resetData' }, staff.body.token)).status, 403);
  // Staff cannot modify protected shared records through a forged full-state push.
  const blocked = await call({ action: 'push', products: [{ id: 'S', name: 'S' }] }, staff.body.token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'FORBIDDEN');
  const financeBlocked = await call({ action: 'push', expenses: [{ id: 'E1', name: 'Rent', amount: 100 }] }, staff.body.token);
  assert.equal(financeBlocked.status, 403);
  const journalBlocked = await call({ action: 'push', journalEntries: [{ id: 'J1', date: '2026-12-01', lines: [
    { accountId: 'A1000', accountCode: '1000', accountName: 'Cash', debit: 100, credit: 0, currency: 'NGN' },
    { accountId: 'A4000', accountCode: '4000', accountName: 'Sales', debit: 0, credit: 100, currency: 'NGN' }
  ] }] }, staff.body.token);
  assert.equal(journalBlocked.status, 403);
  const posSale = { id: 'POS-1', date: '2026-12-01', branchId: 'MAIN', name: 'POS Sale', receiptNumber: 'SL-ABC123', amount: 100, currency: 'NGN', paymentMethod: 'Cash', status: 'paid', lines: [{ productId: 'P1', description: 'Item', qty: 1, baseQty: 1, unitPrice: 100, total: 100 }] };
  const posCash = { id: 'CASH-POS-1', kind: 'cash', date: '2026-12-01', branchId: 'MAIN', name: 'POS sale SL-ABC123', amount: 100, currency: 'NGN', direction: 'in', paymentMethod: 'Cash', reference: 'SL-ABC123', sourceId: 'POS-1', status: 'paid' };
  const posAllowed = await call({ action: 'push', posSales: [posSale], cashEntries: [posCash] }, staff.body.token);
  assert.equal(posAllowed.status, 200);
  const posEdited = await call({ action: 'push', posSales: [{ ...posSale, amount: 150 }], cashEntries: [posCash] }, staff.body.token);
  assert.equal(posEdited.status, 403);
  // Staff can still submit daily operational records while preserving existing POS history.
  const daily = await call({ action: 'push', days: { '2026-11-30': day('2026-11-30', []) }, posSales: [posSale], cashEntries: [posCash] }, staff.body.token);
  assert.equal(daily.status, 200);
  assert.ok(db.tables.delite_cravings_state[0].data.days['2026-11-30']);
  assert.equal((await call({ action: 'removeUser', userId: 'not-a-uuid' }, owner.token)).status, 400);
  const id = added.body.users[0].id;
  assert.equal((await call({ action: 'removeUser', userId: id }, owner.token)).body.users.length, 0);
  assert.equal((await call({ action: 'pull' }, staff.body.token)).status, 401); // removed staff token is dead
});

test('changeAuth needs the current password, rotates the token and kills the old one', async () => {
  const { token } = (await signup()).body;
  assert.equal((await call({ action: 'changeAuth', newUsername: 'owner@shop.ng', newPassword: 'brand-new-pass', currentPassword: 'wrong-pass' }, token)).status, 401);
  const r = await call({ action: 'changeAuth', newUsername: 'owner2@shop.ng', newPassword: 'brand-new-pass', currentPassword: 'correct-horse' }, token);
  assert.equal(r.status, 200);
  assert.equal((await call({ action: 'pull' }, token)).status, 401);
  assert.equal((await call({ action: 'pull' }, r.body.token)).status, 200);
  assert.equal((await call({ action: 'login', username: 'owner2@shop.ng', password: 'brand-new-pass' })).status, 200);
});

test('superadmin can change login (previously crashed) and list companies; owners cannot', async () => {
  const owner = (await signup()).body;
  await signup('boss@stockledger.ng', 'super-secret-1', 'HQ');
  db.tables.dc_workspaces[1].role = 'superadmin';
  const boss = await call({ action: 'login', username: 'boss@stockledger.ng', password: 'super-secret-1' });
  assert.equal(boss.body.account.role, 'superadmin');
  const list = await call({ action: 'listCompanies' }, boss.body.token);
  assert.equal(list.body.companies.length, 2);
  assert.equal(list.body.summary.companyCount, 2);
  assert.equal((await call({ action: 'listCompanies' }, owner.token)).status, 403);
  assert.equal((await call({ action: 'listAuditLogs' }, owner.token)).status, 403);
  const audit = await call({ action: 'listAuditLogs' }, boss.body.token);
  assert.equal(audit.status, 200);
  assert.ok(Array.isArray(audit.body.logs));
  const ch = await call({ action: 'changeAuth', newUsername: 'boss2@stockledger.ng', newPassword: 'super-secret-2', currentPassword: 'super-secret-1' }, boss.body.token);
  assert.equal(ch.status, 200);
});

test('resetData wipes cloud data and forces stale devices to reload', async () => {
  const { token } = (await signup()).body;
  await call({ action: 'push', products: [{ id: 'P', name: 'P' }] }, token);
  const reset = await call({ action: 'resetData' }, token);
  assert.equal(reset.status, 200);
  assert.equal((await call({ action: 'pull' }, token)).body.data.products.length, 0);
  const stale = await call({ action: 'push', products: [{ id: 'P', name: 'P' }], resetAt: '' }, token);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'RESET');
  const fresh = await call({ action: 'push', products: [{ id: 'Q', name: 'Q' }], resetAt: reset.body.resetAt }, token);
  assert.equal(fresh.status, 200);
});

test('oversized payloads are rejected', async () => {
  const { token } = (await signup()).body;
  const r = await call({ action: 'push', products: [{ id: 'x', name: 'y'.repeat(3_600_000) }] }, token);
  assert.equal(r.status, 413);
});

test('superadmin company actions are written to the audit log; failures to log never block them', async () => {
  const owner = (await signup()).body;
  await signup('boss@stockledger.ng', 'super-secret-1', 'HQ');
  db.tables.dc_workspaces[1].role = 'superadmin';
  const boss = (await call({ action: 'login', username: 'boss@stockledger.ng', password: 'super-secret-1' })).body;
  const targetId = db.tables.dc_workspaces[0].id;

  assert.equal((await call({ action: 'createCompany', businessName: 'New Co', username: 'newco@shop.ng', password: 'long-password-1' }, boss.token)).status, 200);
  assert.equal((await call({ action: 'extendCompany', companyId: targetId, months: 2 }, boss.token)).status, 200);
  assert.equal((await call({ action: 'deleteCompany', companyId: targetId }, boss.token)).status, 200);
  assert.deepEqual(db.tables.dc_audit_logs.map(r => r.action), ['company.create', 'company.extend', 'company.delete']);
  assert.equal(db.tables.dc_audit_logs[2].workspace_id, targetId);
  assert.equal(db.tables.dc_audit_logs[0].actor, 'boss@stockledger.ng');

  // owners cannot do these and leave no entry
  const before = db.tables.dc_audit_logs.length;
  assert.equal((await call({ action: 'deleteCompany', companyId: targetId }, owner.token)).status, 401); // owner's workspace is gone, token no longer valid
  assert.equal(db.tables.dc_audit_logs.length, before);

  // audit failure must not break the action
  db.setHook((m, table) => (table === 'dc_audit_logs' ? { ok: false, status: 500, text: async () => '{}' } : null));
  const ok = await call({ action: 'createCompany', businessName: 'Second Co', username: 'second@shop.ng', password: 'long-password-1' }, boss.token);
  db.setHook(null);
  assert.equal(ok.status, 200);
});

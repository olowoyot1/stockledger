/* StockLedger — main application.
 * Offline-first: everything is stored in localStorage and synced to /api/cloud. */
(() => {
  'use strict';
  const t = (k, v) => window.I18N.t(k, v);
  const $ = id => document.getElementById(id);
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const th = (k, v) => esc(t(k, v)); // translated text for use inside HTML templates

  // Storage keys keep their legacy names so existing installs keep their data.
  const KEYS = { products: 'dc_products_v3', days: 'dc_days_v3', deleted: 'dc_deleted_products_v1', deletedDays: 'dc_deleted_days_v1', epoch: 'dc_reset_epoch_v1',
    debtors: 'dc_debtors_v1', credit: 'dc_credit_sales_v1', payments: 'dc_debtor_payments_v1',
    suppliers: 'sl_suppliers_v1', purchases: 'sl_purchases_v1', expenses: 'sl_expenses_v1', cash: 'sl_cash_entries_v1', branches: 'sl_branches_v1',
    branchDays: 'sl_branch_days_v1', branchDeletedDays: 'sl_branch_deleted_days_v1', activeBranch: 'dc_active_branch_v1', account: 'dc_account' };
  const UI_KEY = 'dc_ui_state_v1';
  const CATS = (() => {
    try {
      const account = JSON.parse(localStorage.getItem('dc_account') || '{}');
      return window.StockLedgerBusinessTypes.categoriesFor(account.businessType);
    } catch { return window.StockLedgerBusinessTypes.categoriesFor('general-retail'); }
  })();
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024, MAX_IMPORT_ROWS = 5000, MAX_RANGE_DAYS = 1830;

  /* ---------------- helpers ---------------- */
  const num = x => Math.min(1e9, Math.max(0, Number(x) || 0));
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const isYmd = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const fd = d => isYmd(d) ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : String(d || '');
  const money = (x, currency = 'NGN') => { try { return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(x || 0)); } catch { return currency + ' ' + Number(x || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); } };
  const productUnits = p => Array.isArray(p?.units) && p.units.length ? p.units : [{ name: p?.baseUnit || 'Piece', factor: 1 }];
  const NIGERIAN_UNIT_NAMES = ['Paint bucket', 'Derica', 'Half derica', 'Full bottle', 'Half bottle', 'Bag', 'Half bag', 'Quarter bag', 'Half ike', 'Ike', 'Drum', 'Congo'];
  const unitFactor = (p, name) => Number(productUnits(p).find(u => u.name === name)?.factor || 0);
  const uid = p => p + '-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const dayTime = d => Date.parse(d?.updatedAt || d?.savedAt || '') || 0;
  const normalize = x => {
    x = String(x || '').trim().toLowerCase();
    if (x === 'drink' || x === 'drinks') return 'Drinks';
    if (x === 'snack' || x === 'snacks') return 'Snacks';
    if (x === 'bread') return 'Bread';
    if (x === 'akara' || x === 'akaras' || x === "akara's") return 'Akara';
    return x ? x.replace(/\b\w/g, c => c.toUpperCase()).slice(0, 40) : 'Other';
  };

  let pulling = false;
  const read = (k, f) => { try { const x = localStorage.getItem(k); return x === null ? f : JSON.parse(x); } catch { return f; } };
  const write = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); if (!pulling) queueSync(); return true; }
    catch (e) { console.error('Save failed', e); return false; }
  };

  /* ---------------- state ---------------- */
  let products = read(KEYS.products, null);
  if (!Array.isArray(products)) products = read('dc_products_v2', null);
  if (!Array.isArray(products)) products = [];
  let deletedProductIds = read(KEYS.deleted, []); if (!Array.isArray(deletedProductIds)) deletedProductIds = [];
  let days = read(KEYS.days, {}); if (!days || typeof days !== 'object' || Array.isArray(days)) days = {};
  let deletedDays = read(KEYS.deletedDays, {}); if (!deletedDays || typeof deletedDays !== 'object' || Array.isArray(deletedDays)) deletedDays = {};
  let activeBranchId = localStorage.getItem(KEYS.activeBranch) || 'MAIN';
  let branchDays = read(KEYS.branchDays, {}); if (!branchDays || typeof branchDays !== 'object' || Array.isArray(branchDays)) branchDays = {};
  let branchDeletedDays = read(KEYS.branchDeletedDays, {}); if (!branchDeletedDays || typeof branchDeletedDays !== 'object' || Array.isArray(branchDeletedDays)) branchDeletedDays = {};
  if (!branchDays[activeBranchId]) branchDays[activeBranchId] = days; else days = branchDays[activeBranchId];
  if (!branchDeletedDays[activeBranchId]) branchDeletedDays[activeBranchId] = deletedDays; else deletedDays = branchDeletedDays[activeBranchId];
  let rows = [];
  let ui = (() => { try { return JSON.parse(sessionStorage.getItem(UI_KEY)) || {}; } catch { return {}; } })();
  const saveUI = () => { try { sessionStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* ignore */ } };
  const dirty = { d: false, p: false };
  let saveTimer = null, statusState = { key: 'status.saved', state: 'saved' };

  const account = () => read(KEYS.account, {}) || {};
  const canEdit = () => account().canWrite !== false;
  const guard = () => { if (canEdit()) return true; toast(t('acct.readOnlyToast')); return false; };
  const curDate = () => $('businessDate').value || today();

  function ensureSkus() { // SKUs are stable identifiers: assigned once, never renumbered
    let max = 0;
    products.forEach(p => { const m = /(\d+)$/.exec(p.sku || ''); if (m) max = Math.max(max, +m[1]); });
    products.forEach(p => { if (!p.sku) p.sku = 'SL-' + String(++max).padStart(3, '0'); });
  }
  ensureSkus();

  /* ---------------- stock maths ---------------- */
  const calc = r => {
    const available = num(r.opening) + num(r.added) + num(r.transferIn) + num(r.adjustmentIn);
    const closing = Math.min(num(r.closing), available);
    const sold = Math.max(0, available - closing - num(r.transferOut) - num(r.adjustmentOut));
    return { available, closing, sold, sales: Number.isFinite(Number(r.salesTotal)) ? num(r.salesTotal) + Math.max(0, sold - (r.transactions || []).reduce((n, tx) => n + num(tx.baseQty), 0)) * num(r.price) : sold * num(r.price), cogs: sold * num(r.costPrice) };
  };
  const latestDay = () => Object.keys(days).filter(k => days[k]?.rows?.length).sort().pop() || '';
  const isCurrent = d => d >= today() || d >= latestDay();
  function openStock(p, d) {
    const own = days[d]?.rows?.find(x => x.id === p.id);
    if (own) return num(own.opening);
    const prior = Object.keys(days).filter(k => k < d && Array.isArray(days[k]?.rows) && days[k].rows.some(x => x.id === p.id)).sort().pop();
    const pr = prior ? days[prior].rows.find(x => x.id === p.id) : null;
    return pr ? calc(pr).closing : num(p.opening);
  }
  function setPrice(p, price, src, d) {
    price = num(price);
    if (!p || num(p.price) === price) return false;
    (p.priceLog || (p.priceLog = [])).push({ at: new Date().toISOString(), date: d || '', from: num(p.price), to: price, src });
    p.price = price; dirty.p = true; return true;
  }
  function totals(rs) {
    const out = { sales: 0, salesByCurrency: {}, units: 0, added: 0, closing: 0, p: {}, c: {} };
    rs.forEach(r => { const z = calc(r); out.sales += z.sales; const cur = r.currency || 'NGN'; out.salesByCurrency[cur] = (out.salesByCurrency[cur] || 0) + z.sales; out.units += z.sold; out.added += num(r.added) + num(r.transferIn) + num(r.adjustmentIn); out.closing += z.closing; out.p[r.name] = (out.p[r.name] || 0) + z.sales; out.c[r.category] = (out.c[r.category] || 0) + z.sales; });
    return out;
  }
  function dateList(a, b) {
    const out = [];
    if (!isYmd(a) || !isYmd(b) || a > b) return out;
    const d = new Date(a + 'T12:00:00'), e = new Date(b + 'T12:00:00');
    while (d <= e && out.length <= MAX_RANGE_DAYS) { out.push(ymd(d)); d.setDate(d.getDate() + 1); }
    return out;
  }

  /* ---------------- status, toast, account ---------------- */
  function status(key, state) { statusState = { key, state }; const s = $('saveStatus'); if (s) { s.textContent = t(key); s.dataset.state = state; } }
  let toastTimer;
  function toast(m) { const x = $('toast'); x.textContent = m; x.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => x.classList.remove('show'), 2600); }

  function showAccount() {
    const c = account(), name = c.businessName || SLAuth.username();
    $('userDisplay').textContent = name + (c.role === 'superadmin' ? ' · ' + t('acct.superadmin') : c.launchFree ? ' · Free launch account' : c.plan === 'trial' && c.canWrite ? ' · ' + t('acct.trialLeft', { n: c.daysLeft }) : c.canWrite === false ? ' · ' + t('acct.ended') : '');
    $('brandName').textContent = c.businessName || t('app.brand');
    const logo = document.querySelector('.brand-logo');
    if (logo) logo.src = c.brandLogoDataUrl || '/logo.png';
    applyBrandColor(c.brandColor || '#005841');
    $('companiesNavBtn').classList.toggle('hidden', c.role !== 'superadmin');
    $('businessBrandingPanel').classList.toggle('hidden', c.role === 'staff' || c.role === 'superadmin');
    $('brandColorInput').value = c.brandColor || '#005841';
    $('brandLogoPreview').src = c.brandLogoDataUrl || '/logo.png';
    $('clearBrandLogoBtn').disabled = !c.brandLogoDataUrl;
    $('readOnlyBanner').classList.toggle('hidden', c.canWrite !== false);
    document.body.classList.toggle('is-readonly', c.canWrite === false);
    const isStaff = c.role === 'staff';
    $('resetDataBtn').closest('.danger-panel').classList.toggle('hidden', isStaff);
    $('exportBackupBtn').closest('.btn-group').classList.toggle('hidden', isStaff);
    if (c.canWrite === false) status('status.readOnly', 'error');
  }
  function storeAccount(a) { if (!a) return; try { localStorage.setItem(KEYS.account, JSON.stringify(a)); } catch { /* ignore */ } showAccount(); document.dispatchEvent(new CustomEvent('sl:account')); }

  /* ---------------- persistence ---------------- */
  function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!dirty.d && !dirty.p) return true;
    let ok = true;
    if (dirty.d) { if (write(KEYS.days, days)) dirty.d = false; else ok = false; }
    if (dirty.p) { if (write(KEYS.products, products)) dirty.p = false; else ok = false; }
    status(ok ? 'status.saved' : 'status.storageFull', ok ? 'saved' : 'error');
    if (!ok) toast(t('toast.storageFull'));
    return ok;
  }
  function schedule() { status('status.saving', 'saving'); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 300); }
  function persistDay() { const d = curDate(); days[d] = { ...(days[d] || {}), date: d, updatedAt: new Date().toISOString(), rows: rows.map(r => ({ ...r })) }; dirty.d = true; schedule(); document.dispatchEvent(new CustomEvent('sl:dayPersisted', { detail: { date: d, branchId: activeBranchId } })); }
  function persistProducts() { dirty.p = true; schedule(); }
  function tombstone(d) { deletedDays[d] = new Date().toISOString(); write(KEYS.deletedDays, deletedDays); }

  /* ---------------- cloud sync ---------------- */
  const cloud = { busy: false, queued: false, pulling: false, promise: null, timer: null, lastPull: 0, baseUpdatedAt: null };

  async function api(action, extra = {}) {
    let res;
    try {
      res = await fetch('/api/cloud', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SLAuth.token() }, body: JSON.stringify({ action, ...extra }), cache: 'no-store' });
    } catch { const e = new Error('network'); e.network = true; throw e; }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(out.error || 'Request failed'); e.status = res.status; e.code = out.code; e.data = out;
      if (res.status === 401 && out.code === 'AUTH_REQUIRED') SLAuth.expire();
      throw e;
    }
    return out;
  }

  function queueSync() { if (pulling || !SLAuth.loggedIn()) return; clearTimeout(cloud.timer); cloud.timer = setTimeout(cloudPush, 800); }

  async function cloudPush() {
    clearTimeout(cloud.timer);
    if (!SLAuth.loggedIn() || !canEdit()) return false;
    if (cloud.pulling) { cloud.queued = true; return false; }
    if (cloud.busy) { cloud.queued = true; return cloud.promise || false; }
    cloud.busy = true;
    cloud.promise = (async () => {
      let ok = true, passes = 0;
      do {
        cloud.queued = false; passes++;
        try {
          branchDays[activeBranchId] = days; branchDeletedDays[activeBranchId] = deletedDays;
          const saved = await api('push', { products, days: branchDays.MAIN || {}, deletedProductIds, deletedDays: branchDeletedDays.MAIN || {}, branchDays, branchDeletedDays, resetAt: read(KEYS.epoch, ''),
            debtors: read(KEYS.debtors, []), creditSales: read(KEYS.credit, []), payments: read(KEYS.payments, []),
            suppliers: read(KEYS.suppliers, []), purchases: read(KEYS.purchases, []), expenses: read(KEYS.expenses, []),
            cashEntries: read(KEYS.cash, []), branches: read(KEYS.branches, []),
            stockTransfers: read(KEYS.transfers, []), stockAdjustments: read(KEYS.adjustments, []), batches: read(KEYS.batches, []),
            accounts: read(KEYS.accounts, []), journalEntries: read(KEYS.journals, []), supplierPayments: read(KEYS.supplierPayments, []), posSales: read(KEYS.posSales, []), bankReconciliations: read(KEYS.bankReconciliations, []),
            baseUpdatedAt: cloud.baseUpdatedAt });
          cloud.baseUpdatedAt = saved.updatedAt || cloud.baseUpdatedAt;
          status('status.cloudSaved', 'saved');
        } catch (e) {
          ok = false;
          if (e.code === 'SUBSCRIPTION_ENDED') { storeAccount(e.data?.account); }
          else if (e.code === 'RESET') { toast(t('err.RESET')); cloud.busy = false; await cloudPull(); }
          else if (e.code === 'STALE_SYNC') {
            status('status.cloudLoaded', 'saved');
            // Pull after the current push releases its lock; cloudPull merges local
            // unsynced records with the newer server snapshot and queues a fresh push.
            setTimeout(() => cloudPull(), 0);
          }
          else { console.warn('Cloud sync unavailable:', e); status('status.cloudFailed', 'error'); }
          break;
        }
      } while (cloud.queued && passes < 5);
      return ok;
    })();
    try { return await cloud.promise; } finally { cloud.busy = false; cloud.promise = null; }
  }

  const mergeRecords = (preferred, other) => { // records in `preferred` win for matching IDs
    const byId = new Map();
    (Array.isArray(other) ? other : []).forEach(x => { if (x && x.id != null) byId.set(String(x.id), x); });
    (Array.isArray(preferred) ? preferred : []).forEach(x => { if (x && x.id != null) byId.set(String(x.id), x); });
    return [...byId.values()];
  };
  const mergeCreditRecords = (local, remote) => {
    const byId = new Map();
    (Array.isArray(remote) ? remote : []).forEach(x => { if (x && x.id != null) byId.set(String(x.id), x); });
    (Array.isArray(local) ? local : []).forEach(x => {
      if (!x || x.id == null) return;
      const key = String(x.id), prior = byId.get(key);
      const localTime = Date.parse(x.updatedAt || x.createdAt || '') || 0;
      const remoteTime = Date.parse(prior?.updatedAt || prior?.createdAt || '') || 0;
      // Legacy records without timestamps retain local-first behaviour for compatibility.
      if (!prior || !localTime || !remoteTime || localTime >= remoteTime) byId.set(key, x);
    });
    return [...byId.values()];
  };
  function mergeDays(local, remote) {
    const merged = { ...remote };
    Object.entries(local || {}).forEach(([date, ld]) => {
      const cd = remote?.[date];
      if (!cd) { merged[date] = ld; return; }
      const active = d => (d?.rows || []).some(r => num(r.opening) || num(r.added) || num(r.closing) || num(r.price));
      if ((active(ld) && !active(cd)) || dayTime(ld) > dayTime(cd)) merged[date] = ld;
    });
    return merged;
  }
  function applyTombstones(d, tombs) { Object.entries(tombs).forEach(([date, at]) => { if (d[date] && Date.parse(at) >= dayTime(d[date])) delete d[date]; }); return d; }

  function wipeLocal() {
    products = []; days = {}; deletedProductIds = []; deletedDays = {}; branchDays = { MAIN: {} }; branchDeletedDays = { MAIN: {} }; activeBranchId = 'MAIN'; dirty.d = dirty.p = false; ui.edit = null; saveUI();
    localStorage.setItem(KEYS.activeBranch, activeBranchId);
    [KEYS.products, KEYS.days, KEYS.deleted, KEYS.deletedDays, KEYS.debtors, KEYS.credit, KEYS.payments, KEYS.suppliers, KEYS.purchases, KEYS.expenses, KEYS.cash, KEYS.branches, KEYS.transfers, KEYS.adjustments, KEYS.batches, KEYS.accounts, KEYS.journals, KEYS.supplierPayments, KEYS.posSales, KEYS.bankReconciliations, KEYS.branchDays, KEYS.branchDeletedDays].forEach(k => localStorage.setItem(k, k === KEYS.days || k === KEYS.deletedDays || k === KEYS.branchDays || k === KEYS.branchDeletedDays ? '{}' : '[]'));
  }

  async function cloudPull() {
    if (cloud.pulling || !SLAuth.loggedIn()) return;
    cloud.pulling = true; pulling = true;
    let needsPush = false;
    try {
      const out = await api('pull');
      cloud.lastPull = Date.now();
      cloud.baseUpdatedAt = out.exists ? (out.updatedAt || null) : null;
      storeAccount(out.account);
      if (out.exists && out.data) {
        const remote = out.data;
        if (remote.resetAt && remote.resetAt !== read(KEYS.epoch, '')) {
          wipeLocal(); localStorage.setItem(KEYS.epoch, JSON.stringify(remote.resetAt));
        }
        const localDebtors = read(KEYS.debtors, []), localSales = read(KEYS.credit, []), localPayments = read(KEYS.payments, []);
        const ledgerKeys = [[KEYS.suppliers, 'suppliers'], [KEYS.purchases, 'purchases'], [KEYS.expenses, 'expenses'], [KEYS.cash, 'cashEntries'], [KEYS.branches, 'branches'], [KEYS.transfers, 'stockTransfers'], [KEYS.adjustments, 'stockAdjustments'], [KEYS.batches, 'batches'],
          [KEYS.accounts, 'accounts'], [KEYS.journals, 'journalEntries'], [KEYS.supplierPayments, 'supplierPayments'], [KEYS.posSales, 'posSales'], [KEYS.bankReconciliations, 'bankReconciliations']];
        const localLedger = Object.fromEntries(ledgerKeys.map(([key, field]) => [field, read(key, [])]));
        deletedProductIds = [...new Set([...deletedProductIds, ...(remote.deletedProductIds || [])].map(String))];
        const gone = new Set(deletedProductIds);
        products = (dirty.p ? mergeRecords(products, remote.products) : mergeRecords(remote.products, products)).filter(p => !gone.has(String(p.id)));
        ensureSkus();

        branchDays[activeBranchId] = days;
        branchDeletedDays[activeBranchId] = deletedDays;
        const remoteBranchDays = remote.branchDays && typeof remote.branchDays === 'object' ? remote.branchDays : {};
        const remoteBranchDeleted = remote.branchDeletedDays && typeof remote.branchDeletedDays === 'object' ? remote.branchDeletedDays : {};
        remoteBranchDays.MAIN = mergeDays(remote.days || {}, remoteBranchDays.MAIN || {});
        remoteBranchDeleted.MAIN = { ...(remote.deletedDays || {}), ...(remoteBranchDeleted.MAIN || {}) };
        const allBranches = new Set([...Object.keys(branchDays), ...Object.keys(remoteBranchDays), ...Object.keys(branchDeletedDays), ...Object.keys(remoteBranchDeleted), 'MAIN']);
        const mergedDays = {}, mergedDeleted = {};
        allBranches.forEach(id => {
          const tombs = { ...(branchDeletedDays[id] || {}), ...(remoteBranchDeleted[id] || {}) };
          const merged = applyTombstones(mergeDays(branchDays[id] || {}, remoteBranchDays[id] || {}), tombs);
          mergedDays[id] = merged; mergedDeleted[id] = tombs;
        });
        branchDays = mergedDays; branchDeletedDays = mergedDeleted;
        days = branchDays[activeBranchId] || {}; deletedDays = branchDeletedDays[activeBranchId] || {};
        const debtors = mergeCreditRecords(localDebtors, remote.debtors), creditSales = mergeCreditRecords(localSales, remote.creditSales), payments = mergeCreditRecords(localPayments, remote.payments);
        const mergedLedger = Object.fromEntries(ledgerKeys.map(([key, field]) => [field, mergeCreditRecords(localLedger[field], remote[field] || [])]));
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        needsPush = !same(products, remote.products) || !same(deletedProductIds, remote.deletedProductIds || [])
          || !same(branchDays, { ...(remote.branchDays || {}), MAIN: mergeDays(remote.days || {}, remote.branchDays?.MAIN || {}) })
          || !same(branchDeletedDays, remote.branchDeletedDays || {})
          || !same(debtors, remote.debtors || []) || !same(creditSales, remote.creditSales || []) || !same(payments, remote.payments || [])
          || ledgerKeys.some(([key, field]) => !same(mergedLedger[field], remote[field] || []));
        write(KEYS.debtors, debtors); write(KEYS.credit, creditSales); write(KEYS.payments, payments);
        ledgerKeys.forEach(([key, field]) => write(key, mergedLedger[field]));
        write(KEYS.products, products); write(KEYS.deleted, deletedProductIds);
        write(KEYS.branchDays, branchDays); write(KEYS.branchDeletedDays, branchDeletedDays);
        write(KEYS.days, days); write(KEYS.deletedDays, deletedDays);
        renderAll();
        document.dispatchEvent(new CustomEvent('sl:data'));
        document.dispatchEvent(new CustomEvent('sl:branches'));
        status('status.cloudLoaded', 'saved');
      } else {
        needsPush = true;
      }
    } catch (e) {
      console.warn('Cloud load unavailable:', e);
      status('status.cloudOffline', 'error');
    } finally { cloud.pulling = false; pulling = false; }
    if (needsPush || cloud.queued) await cloudPush();
  }
  /* ---------------- rendering: sales ---------------- */
  function locked() { const d = curDate(); return !canEdit() || (!!days[d]?.savedAt && ui.edit !== d); }

  function sales() {
    const d = curDate(), saved = days[d]?.rows || [];
    rows = products.map(p => {
      const o = saved.find(x => x.id === p.id), opening = o ? num(o.opening) : openStock(p, d);
      return { id: p.id, category: p.category, name: p.name, price: num(o?.price ?? p.price), costPrice: num(o?.costPrice ?? p.costPrice), opening, added: num(o?.added), closing: o ? num(o.closing) : opening, baseUnit: o?.baseUnit || p.baseUnit || 'Piece', units: Array.isArray(o?.units) && o.units.length ? o.units : productUnits(p), currency: o?.currency || p.currency || 'NGN', salesTotal: o?.salesTotal, transferIn: num(o?.transferIn), transferOut: num(o?.transferOut), adjustmentIn: num(o?.adjustmentIn), adjustmentOut: num(o?.adjustmentOut), transactions: Array.isArray(o?.transactions) ? o.transactions : [] };
    });
    const skuOf = new Map(products.map(p => [p.id, p.sku])), barcodeOf = new Map(products.map(p => [p.id, p.barcode]));
    const q = ($('salesSearch').value || '').toLowerCase();
    const visible = rows.filter(r => (r.name + ' ' + r.category + ' ' + (skuOf.get(r.id) || '') + ' ' + (barcodeOf.get(r.id) || '')).toLowerCase().includes(q));
    $('salesBody').innerHTML = visible.map(r => {
      const z = calc(r), nm = esc(r.name);
      const cell = (f, v, label, extra = '') => '<td><input data-f="' + f + '" type="number" min="0" step="any" inputmode="decimal" value="' + v + '" ' + extra + ' aria-label="' + th(label) + ': ' + nm + '"></td>';
      return '<tr data-id="' + esc(r.id) + '"><td>' + esc(r.category) + '</td><td><b>' + nm + '</b><small class="muted"> ' + esc(skuOf.get(r.id) || '') + '</small></td>'
        + cell('opening', r.opening, 'col.opening') + cell('added', r.added, 'col.additions') + '<td class="av">' + z.available + '</td>'
        + cell('closing', z.closing, 'col.closing', 'max="' + z.available + '"')
        + '<td class="sold"><input data-f="sold" type="number" min="0" step="any" inputmode="decimal" max="' + z.available + '" value="' + z.sold + '" aria-label="' + th('sales.ariaSold', { name: r.name }) + '"></td>'
        + '<td><div class="add-sale market-sale"><input class="add-qty" type="number" min="0.001" step="any" inputmode="decimal" placeholder="' + th('sales.qty') + '" aria-label="' + th('sales.ariaAdd', { name: r.name }) + '"><select class="sale-unit" aria-label="Selling unit">' + r.units.map(u => '<option value="' + esc(u.name) + '">' + esc(u.name) + '</option>').join('') + '</select><input class="sale-price" type="number" min="0" step="any" inputmode="decimal" value="' + (r.price * (r.units[0]?.factor || 1)) + '" aria-label="Price per selling unit"><button class="btn add-sale-btn" type="button">' + th('sales.add') + '</button></div></td>'
        + '<td><input data-f="price" type="number" min="0" step="any" inputmode="decimal" value="' + r.price + '" aria-label="' + th('col.unitPrice') + ': ' + nm + '"></td><td class="rev"><b>' + money(z.sales, r.currency || 'NGN') + '</b></td></tr>';
    }).join('') || '<tr><td colspan="10" class="muted">' + th(products.length ? 'sales.empty' : 'products.empty') + '</td></tr>';
    summary(); saveLabel();
  }
  function saveLabel() {
    const d = curDate(), saved = !!days[d]?.savedAt, lk = locked(), has = !!days[d], ro = !canEdit();
    $('saveDayBtn').textContent = t(saved ? 'sales.updateDay' : 'sales.saveDay');
    $('saveDayBtn').classList.toggle('hidden', lk && !ro); $('saveDayBtn').disabled = ro;
    $('editDayBtn').classList.toggle('hidden', !lk || ro); $('lockNotice').classList.toggle('hidden', !lk || ro);
    $('cloneDayBtn').disabled = !has || ro; $('changeDateBtn').disabled = !has || ro; $('clearDayBtn').disabled = !has || ro;
    $('salesBody').querySelectorAll('input,button').forEach(x => { x.disabled = lk; });
  }
  function salesMoney(rs) { const tt = totals(rs); return Object.entries(tt.salesByCurrency).map(([c, v]) => money(v, c)).join(' · ') || money(0, 'NGN'); }
  function summary() {
    const tt = totals(rows);
    $('mSales').textContent = salesMoney(rows); $('mUnits').textContent = tt.units; $('mAdded').textContent = tt.added; $('mClosing').textContent = tt.closing;
    $('categorySummary').innerHTML = Object.entries(tt.c).map(([k, v]) => '<div class="category-card"><span class="muted">' + esc(k) + '</span><strong>' + salesMoney(rows.filter(r => r.category === k)) + '</strong><small>' + th('sales.unitsSold', { n: rows.filter(r => r.category === k).reduce((n, r) => n + calc(r).sold, 0) }) + '</small></div>').join('');
  }
  function refreshRow(tr, r, active) {
    const z = calc(r); r.closing = z.closing;
    tr.querySelector('.av').textContent = z.available; tr.querySelector('.rev b').textContent = money(z.sales, r.currency || 'NGN');
    const c = tr.querySelector('[data-f="closing"]'), s = tr.querySelector('[data-f="sold"]');
    c.max = z.available; s.max = z.available;
    if (c !== active || num(c.value) > z.available) c.value = z.closing;
    if (s !== active || num(s.value) > z.available) s.value = z.sold;
  }

  function editDay() { if (!guard()) return; ui.edit = curDate(); saveUI(); sales(); $('salesBody').querySelector('input')?.focus(); toast(t('sales.editing', { date: fd(ui.edit) })); }
  function save() {
    if (!guard()) return;
    const d = curDate(); rows = rows.map(r => ({ ...r, closing: calc(r).closing }));
    const was = !!days[d]?.savedAt, now = new Date().toISOString();
    days[d] = { date: d, savedAt: days[d]?.savedAt || now, updatedAt: now, rows: rows.map(r => ({ ...r })) };
    if (isCurrent(d)) rows.forEach(r => setPrice(products.find(p => p.id === r.id), r.price, 'Daily Sales', d));
    dirty.d = true; if (!flush()) return;
    ui.edit = null; saveUI(); toast(t(was ? 'sales.updated' : 'sales.saved')); sales(); reports(); analytics();
  }
  function addSale(tr) {
    if (locked()) { toast(t(canEdit() ? 'sales.clickEdit' : 'acct.readOnlyToast')); return; }
    const q = tr.querySelector('.add-qty'), n = num(q.value), r = rows.find(x => x.id === tr.dataset.id), p = products.find(x => x.id === tr.dataset.id), unitName = tr.querySelector('.sale-unit')?.value || p?.baseUnit || 'Piece', factor = r ? Number(r.units?.find(u => u.name === unitName)?.factor || 0) : 0, unitPrice = num(tr.querySelector('.sale-price')?.value);
    if (!r || !p || !n || !factor) { q.focus(); return; }
    const consumed = n * factor, z = calc(r);
    if (consumed > z.closing + 1e-9) { toast(t('sales.onlyLeft', { n: z.closing, name: r.name })); return; }
    r.closing = Math.max(0, z.closing - consumed);
    r.transactions = [...(r.transactions || []), { id: uid('TX'), qty: n, unit: unitName, factor, baseQty: consumed, unitPrice, currency: r.currency || p.currency || 'NGN', total: n * unitPrice, at: new Date().toISOString() }];
    r.salesTotal = (Number(r.salesTotal) || 0) + n * unitPrice; q.value = '';
    refreshRow(tr, r); summary(); persistDay(); toast(t('sales.addedSold', { n, name: r.name }));
  }
  function cloneDay(from, to) {
    if (!guard() || !from || !to) return false;
    if (from === to) { toast(t('sales.pickDifferent')); return false; }
    flush(); const src = days[from];
    if (!src) { toast(t('sales.nothing', { date: fd(from) })); return false; }
    if (days[to] && !confirm(t('sales.replaceClone', { to: fd(to), from: fd(from) }))) return false;
    const now = new Date().toISOString();
    days[to] = { date: to, savedAt: now, updatedAt: now, clonedFrom: from, rows: (src.rows || []).map(r => ({ ...r })) };
    dirty.d = true; if (!flush()) return false;
    $('businessDate').value = to; ui.date = to; ui.edit = null; saveUI(); tab('sales'); reports(); analytics(); toast(t('sales.cloned', { date: fd(to) })); return true;
  }
  function moveDay(from, to) {
    if (!guard() || !from || !to || from === to) return false;
    flush(); const src = days[from];
    if (!src) { toast(t('sales.nothing', { date: fd(from) })); return false; }
    if (days[to] && !confirm(t('sales.replaceMove', { to: fd(to) }))) return false;
    days[to] = { ...src, date: to, updatedAt: new Date().toISOString() }; delete days[from]; tombstone(from);
    dirty.d = true; if (!flush()) return false;
    $('businessDate').value = to; if (ui.edit === from) ui.edit = to; ui.date = to; saveUI(); sales(); reports(); analytics(); toast(t('sales.moved', { date: fd(to) })); return true;
  }
  function clearDay() {
    if (!guard()) return;
    const d = curDate();
    if (!days[d]) { toast(t('sales.nothingClear', { date: fd(d) })); return; }
    if (!confirm(t('sales.clearConfirm', { date: fd(d) }))) return;
    flush(); delete days[d]; tombstone(d); if (ui.edit === d) ui.edit = null; saveUI();
    dirty.d = true; if (!flush()) return;
    sales(); reports(); analytics(); toast(t('sales.cleared', { date: fd(d) }));
  }
  function openMove(from, mode = 'move') {
    if (!days[from]) { toast(t('sales.nothing', { date: fd(from) })); return; }
    const clone = mode === 'clone', dlg = $('moveDialog');
    dlg.dataset.from = from; dlg.dataset.mode = mode;
    $('moveTitle').textContent = t(clone ? 'dlg.cloneTitle' : 'dlg.moveTitle'); $('moveSubmit').textContent = t(clone ? 'dlg.clone' : 'dlg.move');
    $('moveFrom').textContent = clone ? t('dlg.cloneHelp', { date: fd(from) }) : t('dlg.current', { date: fd(from) });
    $('moveTo').value = clone ? '' : from; dlg.showModal(); $('moveTo').focus();
  }

  /* ---------------- rendering: products ---------------- */
  function currentStock(p) {
    const dates = Object.keys(days).filter(d => (days[d]?.rows || []).some(r => String(r.id) === String(p.id))).sort().reverse();
    if (!dates.length) return num(p.opening);
    const row = days[dates[0]].rows.find(r => String(r.id) === String(p.id));
    return calc(row).closing;
  }
  function prod() {
    const ro = !canEdit();
    const cats = allCategories();
    const low = products.map(p => ({ p, stock: currentStock(p) })).filter(x => num(x.p.reorderLevel) > 0 && x.stock <= num(x.p.reorderLevel));
    $('stockAlerts').innerHTML = low.length
      ? '<div class="list-row"><b>' + low.length + ' product(s) need restocking</b></div>' + low.map(x => '<div class="list-row"><span>' + esc(x.p.name) + ' <small class="muted">(' + esc(x.p.baseUnit || 'Piece') + ')</small></span><b>' + x.stock + ' / ' + num(x.p.reorderLevel) + '</b></div>').join('')
      : '<p class="muted">All products are above their reorder levels.</p>';
    $('productsBody').innerHTML = products.map(x => '<tr data-pid="' + esc(x.id) + '"><td><select data-f="category" aria-label="' + th('products.ariaCategory', { name: x.name }) + '"' + (ro ? ' disabled' : '') + '>'
      + categoryOptionsHtml(cats, x.category) + '</select></td>'
      + '<td><input data-f="name" maxlength="120" value="' + esc(x.name) + '"' + (ro ? ' disabled' : '') + '></td><td>' + esc(x.sku || '') + '</td>'
      + '<td><div class="input-with-btn"><input data-f="barcode" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(x.barcode || '') + '" aria-label="' + th('products.ariaBarcode', { name: x.name }) + '"' + (ro ? ' disabled' : '') + '>'
      + '<button class="btn btn-light scan-row" type="button" aria-label="' + th('products.ariaScan', { name: x.name }) + '"' + (ro ? ' disabled' : '') + '>' + th('scan.button') + '</button></div></td>'
      + '<td><input data-f="price" type="number" min="0" step="any" value="' + num(x.price) + '"' + (ro ? ' disabled' : '') + '></td>'
      + '<td><input data-f="costPrice" type="number" min="0" step="any" value="' + num(x.costPrice) + '"' + (ro ? ' disabled' : '') + '></td>'
      + '<td><input data-f="reorderLevel" type="number" min="0" step="any" value="' + num(x.reorderLevel) + '"' + (ro ? ' disabled' : '') + '></td>'
      + '<td><select data-f="taxCode" aria-label="VAT treatment for ' + esc(x.name) + '"' + (ro ? ' disabled' : '') + '><option value="standard"' + ((x.taxCode||'standard')==='standard'?' selected':'') + '>7.5%</option><option value="zero"' + (x.taxCode==='zero'?' selected':'') + '>Zero</option><option value="exempt"' + (x.taxCode==='exempt'?' selected':'') + '>Exempt</option></select></td>'
      + '<td><input data-f="opening" type="number" min="0" step="any" value="' + num(x.opening) + '"' + (ro ? ' disabled' : '') + '></td>'
      + '<td><small class="muted">' + esc(x.baseUnit || 'Piece') + ' · ' + esc(x.currency || 'NGN') + '</small><button class="btn units-btn" type="button"' + (ro ? ' disabled' : '') + '>Units / Currency</button><button class="btn btn-danger rm" type="button"' + (ro ? ' disabled' : '') + '>' + th('common.remove') + '</button></td></tr>').join('')
      || '<tr><td colspan="10" class="muted">' + th('products.empty') + '</td></tr>';
    $('addProductBtn').disabled = ro;
    $('addStarterItemsBtn').disabled = ro;
  }
  const nameTaken = (name, exceptId) => products.some(p => p.id !== exceptId && String(p.name).trim().toLowerCase() === name.trim().toLowerCase());

  /* ---------------- categories & barcodes ---------------- */
  const NEW_CAT = '__new__';
  const allCategories = () => [...new Set([...CATS, ...products.map(p => p.category).filter(Boolean)])];
  const categoryOptionsHtml = (cats, selected) => cats.map(c => '<option value="' + esc(c) + '"' + (c === selected ? ' selected' : '') + '>' + esc(c) + '</option>').join('')
    + '<option value="' + NEW_CAT + '">' + th('products.newCategory') + '</option>';
  const cleanCode = x => String(x ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 64);
  const findByCode = code => {
    code = cleanCode(code).toLowerCase();
    if (!code) return null;
    return products.find(p => p.barcode && p.barcode.toLowerCase() === code) || products.find(p => p.sku && p.sku.toLowerCase() === code) || null;
  };
  const barcodeOwner = (code, exceptId) => { code = cleanCode(code).toLowerCase(); return code ? products.find(p => p.id !== exceptId && p.barcode && p.barcode.toLowerCase() === code) : null; };
  const scanCode = () => window.SLScanner ? window.SLScanner.scan() : Promise.resolve(null);

  function toggleNewCategory() {
    const isNew = $('pCategory').value === NEW_CAT;
    $('pNewCategoryRow').classList.toggle('hidden', !isNew);
    if (isNew) $('pNewCategory').focus();
  }
  function openProductDialog(barcode = '') {
    if (!guard()) return;
    $('productForm').reset();
    $('pCategory').innerHTML = categoryOptionsHtml(allCategories(), CATS[0]);
    $('pNewCategory').value = ''; $('pNewCategoryRow').classList.add('hidden');
    if ($('pBaseUnit')) $('pBaseUnit').value = 'Piece';
    if ($('pUnits')) $('pUnits').value = '';
    if ($('pCurrency')) $('pCurrency').value = 'NGN';
    if ($('pCostPrice')) $('pCostPrice').value = '0';
    if ($('pReorderLevel')) $('pReorderLevel').value = '0';
    if ($('pTaxCode')) $('pTaxCode').value = 'standard';
    $('pBarcode').value = cleanCode(barcode);
    $('productDialog').showModal(); $('pName').focus();
  }
  function insertLocalUnitNames() {
    const base = ($('pBaseUnit').value || '').trim() || 'kg';
    $('pUnits').value = [base + '=1', ...NIGERIAN_UNIT_NAMES.filter(n => n.toLowerCase() !== base.toLowerCase()).map(n => n + '=')].join('\n');
    $('pUnits').focus();
    toast('Enter how many ' + base + ' each local measure contains. Leave unused measures blank.');
  }
  function submitProduct(e) {
    e.preventDefault();
    const name = $('pName').value.trim();
    if (!name) { toast(t('products.nameRequired')); return; }
    if (nameTaken(name)) { toast(t('products.duplicate', { name })); return; }
    let category = $('pCategory').value;
    if (category === NEW_CAT) {
      if (!$('pNewCategory').value.trim()) { toast(t('products.newCategoryRequired')); $('pNewCategory').focus(); return; }
      category = normalize($('pNewCategory').value);
    }
    const barcode = cleanCode($('pBarcode').value), owner = barcodeOwner(barcode);
    if (owner) { toast(t('products.barcodeTaken', { code: barcode, name: owner.name })); $('pBarcode').focus(); return; }
    const baseUnit = ($('pBaseUnit')?.value || 'Piece').trim() || 'Piece';
    const units = String($('pUnits')?.value || baseUnit + '=1').split(/\r?\n/).map(line => { const at = line.lastIndexOf('='); return at < 0 ? null : { name: line.slice(0, at).trim().slice(0, 40), factor: Number(line.slice(at + 1).trim()) }; }).filter(u => u && u.name && Number.isFinite(u.factor) && u.factor > 0 && u.factor <= 1e9);
    if (!units.some(u => u.name === baseUnit && u.factor === 1)) units.unshift({ name: baseUnit, factor: 1 });
    if (!units.length) { toast('Add at least one valid selling unit as Unit=quantity.'); return; }
    const taxCode=$('pTaxCode')?.value||'standard', taxRate=taxCode==='standard'?7.5:0;
    const p = { id: uid('P'), sku: '', category: normalize(category), name, price: num($('pPrice').value), costPrice: num($('pCostPrice')?.value), reorderLevel: num($('pReorderLevel')?.value), taxCode, taxRate, opening: num($('pOpening').value), baseUnit, units, currency: $('pCurrency')?.value || 'NGN' };
    if (barcode) p.barcode = barcode;
    products.push(p);
    ensureSkus(); if (!write(KEYS.products, products)) { toast(t('toast.storageFull')); return; }
    $('productDialog').close(); prod(); sales(); toast(t('products.added'));
  }

  function addIndustryStarterItems() {
    if (!guard()) return;
    const suggestions = window.StockLedgerBusinessTypes.starterItemsFor(account().businessType);
    const additions = suggestions.filter(item => !nameTaken(item.name));
    if (!additions.length) { toast(t('products.startersExist')); return; }

    const previousProducts = products;
    products = [...products, ...additions.map(item => ({
      id: uid('P'), sku: '', category: item.category, name: item.name, barcode: '',
      price: 0, costPrice: 0, reorderLevel: 0, taxCode: 'standard', taxRate: 7.5,
      opening: 0, baseUnit: item.baseUnit || 'Piece', units: [{ name: item.baseUnit || 'Piece', factor: 1 }], currency: 'NGN'
    }))];
    ensureSkus();
    if (!write(KEYS.products, products)) {
      products = previousProducts;
      toast(t('toast.storageFull'));
      return;
    }
    prod(); sales(); toast(t('products.startersAdded', { count: additions.length }));
  }

  function editProductUnits(p) {
    if (!guard() || !p) return;
    const base = prompt('Base stock unit for ' + p.name + ' (e.g. kg, litre, bag):', p.baseUnit || 'Piece');
    if (base === null || !base.trim()) return;
    const hasHistory = Object.values(days).some(d => (d?.rows || []).some(r => r.id === p.id));
    if (hasHistory && base.trim().toLowerCase() !== String(p.baseUnit || 'Piece').toLowerCase()) { toast('Base stock unit cannot be changed after sales history exists. Add a new product if you need a different base unit.'); return; }
    const current = productUnits(p).map(u => u.name + '=' + u.factor).join('\n');
    const raw = prompt('Enter each selling unit on a new line as Unit=quantity in ' + base + '. Blank lines are ignored. Example: Half bag=0.5', current);
    if (raw === null) return;
    const units = raw.split(/\r?\n/).map(line => {
      const at = line.lastIndexOf('='), name = at < 0 ? '' : line.slice(0, at).trim(), factor = at < 0 ? NaN : Number(line.slice(at + 1).trim());
      return name && Number.isFinite(factor) && factor > 0 && factor <= 1e9 ? { name: name.slice(0, 40), factor } : null;
    }).filter(Boolean);
    if (!units.some(u => u.name.toLowerCase() === base.trim().toLowerCase() && u.factor === 1)) units.unshift({ name: base.trim().slice(0, 40), factor: 1 });
    if (units.length > 40) { toast('Maximum 40 selling units per product.'); return; }
    const currency = prompt('Currency code for this product (NGN, USD, GBP, EUR, GHS, XAF, KES, ZAR):', p.currency || 'NGN');
    if (currency === null) return;
    const code = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) { toast('Enter a valid three-letter currency code.'); return; }
    p.baseUnit = base.trim().slice(0, 40); p.units = units; p.currency = code;
    dirty.p = true; flush(); prod(); sales(); reports(); analytics(); toast('Product units and currency updated. Past sales keep their saved conversion details.');
  }

  function flashRow(tr) { tr.classList.remove('flash'); void tr.offsetWidth; tr.classList.add('flash'); tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  function goToSale(p) {
    if ($('salesSearch').value) { $('salesSearch').value = ''; ui.search = ''; saveUI(); }
    sales();
    const tr = $('salesBody').querySelector('tr[data-id="' + CSS.escape(p.id) + '"]'); if (!tr) return;
    flashRow(tr);
    if (locked()) { toast(t(canEdit() ? 'sales.clickEdit' : 'acct.readOnlyToast')); return; }
    const q = tr.querySelector('.add-qty'); q.value = '1'; q.focus({ preventScroll: true }); q.select();
    toast(t('scan.found', { name: p.name }));
  }
  function unknownCode(code) {
    if (canEdit() && confirm(t('scan.addNew', { code }))) openProductDialog(code);
    else toast(t('scan.notFound', { code }));
  }
  async function scanForSale() {
    const code = await scanCode(); if (!code) return;
    const p = findByCode(code);
    if (p) goToSale(p); else unknownCode(code);
  }
  async function scanForProducts() {
    const code = await scanCode(); if (!code) return;
    const p = findByCode(code);
    if (!p) { if (guard()) openProductDialog(code); return; }
    const tr = $('productsBody').querySelector('tr[data-pid="' + CSS.escape(p.id) + '"]');
    if (tr) { flashRow(tr); tr.querySelector('input[data-f="name"]')?.focus({ preventScroll: true }); }
    toast(t('scan.located', { name: p.name }));
  }
  function setBarcode(p, input) {
    const v = cleanCode(input.value), owner = barcodeOwner(v, p.id);
    if (owner) { input.value = p.barcode || ''; toast(t('products.barcodeTaken', { code: v, name: owner.name })); return false; }
    input.value = v;
    if ((p.barcode || '') === v) return false;
    if (v) p.barcode = v; else delete p.barcode;
    return true;
  }

  /* ---------------- rendering: reports & analytics ---------------- */
  const SRC = { 'Daily Sales': 'src.daily', 'Products page': 'src.products', 'Excel import': 'src.import' };
  const rowCells = (...c) => '<tr>' + c.map(x => '<td>' + x + '</td>').join('') + '</tr>';

  function reports() {
    const ds = Object.values(days).filter(d => d && isYmd(d.date)).sort((a, b) => b.date.localeCompare(a.date));
    $('reportsBody').innerHTML = ds.map(d => {
      const tt = totals(d.rows || []), dt = esc(d.date);
      return '<tr><td>' + fd(d.date) + (d.savedAt ? '' : ' <span class="badge">' + th('reports.draft') + '</span>') + '</td><td>' + salesMoney(d.rows || []) + '</td><td>' + tt.units + '</td><td>' + tt.added + '</td><td>' + tt.closing + '</td>'
        + '<td><div class="reports-actions"><button class="btn open" data-date="' + dt + '" type="button">' + th('common.edit') + '</button><button class="btn move" data-date="' + dt + '" type="button">' + th('sales.changeDate') + '</button><button class="btn clone" data-date="' + dt + '" type="button">' + th('sales.clone') + '</button></div></td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">' + th('reports.none') + '</td></tr>';
    custom(); history();
  }
  function historyRows(id) {
    const out = []; let last = null;
    Object.keys(days).sort().forEach(d => {
      const r = days[d]?.rows?.find(x => x.id === id); if (!r) return;
      const z = calc(r), changed = last !== null && num(r.price) !== last;
      if (num(r.opening) || num(r.added) || z.sold || changed || last === null) out.push({ d, r, z, was: changed ? last : null });
      last = num(r.price);
    });
    return out;
  }
  function history() {
    const sel = $('historyProduct'); if (!sel) return;
    const cur = ui.hp && products.some(p => p.id === ui.hp) ? ui.hp : products[0]?.id;
    sel.innerHTML = [...new Set([...CATS, ...products.map(p => p.category)])].map(c => {
      const ps = products.filter(p => p.category === c);
      return ps.length ? '<optgroup label="' + esc(c) + '">' + ps.map(p => '<option value="' + esc(p.id) + '"' + (p.id === cur ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</optgroup>' : '';
    }).join('');
    const p = products.find(x => x.id === cur);
    if (!p) { $('productHistory').innerHTML = '<p class="muted pad">' + th('reports.noProducts') + '</p>'; return; }
    const h = historyRows(p.id), units = h.reduce((s, x) => s + x.z.sold, 0), sl = h.reduce((s, x) => s + x.z.sales, 0), added = h.reduce((s, x) => s + num(x.r.added), 0), log = (p.priceLog || []).slice().reverse();
    const box = (k, v) => '<div class="summary-box"><span>' + th(k) + '</span><strong>' + v + '</strong></div>';
    $('productHistory').innerHTML = '<div class="report-summary pad">' + box('reports.currentPrice', money(p.price, p.currency || 'NGN')) + box('reports.totalUnits', units) + box('reports.totalSales', money(sl, p.currency || 'NGN')) + box('m.added', added) + '</div>'
      + '<div class="table-wrap"><table><thead><tr>' + ['col.date', 'col.opening', 'col.additions', 'col.available', 'col.closing', 'col.sold', 'col.unitPrice', 'col.sales'].map(k => '<th scope="col">' + th(k) + '</th>').join('') + '</tr></thead><tbody>'
      + (h.slice().reverse().map(x => rowCells(fd(x.d), num(x.r.opening), num(x.r.added), x.z.available, x.z.closing, '<b>' + x.z.sold + '</b>',
        money(x.r.price, p.currency || 'NGN') + (x.was !== null ? '<small class="price-change">' + th('reports.was', { price: money(x.was, p.currency || 'NGN') }) + '</small>' : ''), '<b>' + money(x.z.sales) + '</b>')).join('')
        || '<tr><td colspan="8" class="muted">' + th('reports.noActivity') + '</td></tr>') + '</tbody></table></div>'
      + '<div class="pad"><h3>' + th('reports.priceChanges') + '</h3>' + (log.map(l => '<div class="list-row"><span>' + fd(ymd(new Date(l.at))) + ' ' + pad(new Date(l.at).getHours()) + ':' + pad(new Date(l.at).getMinutes())
        + ' <small class="muted">' + th('reports.via', { src: t(SRC[l.src] || '') === (SRC[l.src] || '') ? l.src : t(SRC[l.src]) }) + '</small></span><b>' + money(l.from) + ' → ' + money(l.to) + '</b></div>').join('') || '<p class="muted">' + th('reports.noPriceChanges') + '</p>') + '</div>';
  }
  function custom() {
    const a = $('reportFrom').value, b = $('reportTo').value;
    if (!a || !b) { $('customReport').innerHTML = ''; return; }
    const list = dateList(a, b);
    if (list.length > MAX_RANGE_DAYS) { $('customReport').innerHTML = '<p class="muted">' + th('reports.rangeTooLong') + '</p>'; return; }
    const rs = []; list.forEach(d => (days[d]?.rows || []).forEach(r => rs.push(r)));
    const tt = totals(rs), saved = list.filter(d => days[d]).length, top = Object.entries(tt.p).sort((x, y) => y[1] - x[1]).slice(0, 8);
    const box = (k, v) => '<div class="summary-box"><span>' + th(k) + '</span><strong>' + v + '</strong></div>';
    $('customReport').innerHTML = '<div class="report-summary">' + box('reports.totalSales', salesMoney(rs)) + box('m.units', tt.units) + box('m.added', tt.added) + box('reports.savedDays', saved + '/' + list.length) + '</div>'
      + '<div class="two-col"><div class="panel"><h3>' + th('reports.topProducts') + '</h3>' + (top.map(x => '<div class="list-row"><span>' + esc(x[0]) + '</span><b>' + salesMoney(rs.filter(r => r.name === x[0])) + '</b></div>').join('') || '<p class="muted">' + th('reports.noData') + '</p>')
      + '</div><div class="panel"><h3>' + th('reports.categorySales') + '</h3>' + Object.entries(tt.c).sort((x, y) => y[1] - x[1]).map(x => '<div class="list-row"><span>' + esc(x[0]) + '</span><b>' + salesMoney(rs.filter(r => r.category === x[0])) + '</b></div>').join('') + '</div></div>';
  }
  function analytics() {
    const n = Number($('analyticsRange').value || 7), ds = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); ds.push(ymd(d)); }
    const v = ds.map(d => ({ d, t: totals(days[d]?.rows || []) })), total = v.reduce((s, x) => s + x.t.sales, 0), units = v.reduce((s, x) => s + x.t.units, 0);
    const active = v.filter(x => x.t.sales || x.t.units || x.t.added || x.t.closing).length;
    const periodRows = ds.flatMap(d => days[d]?.rows || []); $('aSales').textContent = salesMoney(periodRows); $('aAvg').textContent = salesMoney(periodRows.map(r => ({ ...r, salesTotal: calc(r).sales / Math.max(1, active), transactions: [], price: 0 }))); $('aUnits').textContent = units;
    const currencies = new Set(periodRows.map(r => r.currency || 'NGN')); $('aBest').textContent = currencies.size === 1 ? (v.filter(x => x.t.sales).sort((a, b) => b.t.sales - a.t.sales)[0]?.d || '—') : 'See currency totals';
    const currencyTotals = {}; periodRows.forEach(r => { const c = r.currency || 'NGN'; currencyTotals[c] = (currencyTotals[c] || 0) + calc(r).sales; }); $('chart').innerHTML = '<div class="list-row"><span>Sales by currency</span><b>' + Object.entries(currencyTotals).map(([c, n]) => money(n, c)).join(' · ') + '</b></div>';
    const p = {}, c = {};
    v.forEach(x => (days[x.d]?.rows || []).forEach(r => { const z = calc(r); (p[r.name] = p[r.name] || { sales: 0, units: 0 }); p[r.name].sales += z.sales; p[r.name].units += z.sold; c[r.category] = (c[r.category] || 0) + z.sales; }));
    $('topProducts').innerHTML = Object.entries(p).sort((a, b) => b[1].sales - a[1].sales).slice(0, 10).map(x => '<div class="list-row"><span>' + esc(x[0]) + '<small class="muted"> ' + th('an.qty', { n: x[1].units }) + '</small></span><b>' + money(x[1].sales, products.find(p => p.name === x[0])?.currency || 'NGN') + '</b></div>').join('') || '<p class="muted">' + th('an.none') + '</p>';
    $('catAnalytics').innerHTML = Object.entries(c).sort((a, b) => b[1] - a[1]).map(x => '<div class="list-row"><span>' + esc(x[0]) + '</span><b>' + salesMoney(periodRows.filter(r => r.category === x[0])) + '</b></div>').join('') || '<p class="muted">' + th('an.none') + '</p>';
  }
  function rangeLabels() { [...$('analyticsRange').options].forEach(o => { o.textContent = t('an.lastN', { n: o.value }); }); }

  async function loadCompanies() {
    const msg = $('companiesMessage'), body = $('companiesBody'), btn = $('refreshCompaniesBtn');
    btn.disabled = true; msg.textContent = t('co.loading');
    try {
      const out = await api('listCompanies'), list = out.companies || [], summary=out.summary || {};
      $('companySummary').innerHTML = [
        ['Companies',summary.companyCount||0],['Active subscriptions',summary.activeCount||0],['Trials',summary.trialCount||0],
        ['Expired',summary.expiredCount||0],['Verified subscription revenue',money(Number(summary.paidRevenueKobo||0)/100,'NGN')]
      ].map(([label,value])=>'<div class="metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>').join('');
      body.innerHTML = list.map(c => { const expiry = c.plan === 'active' ? c.paid_until : c.trial_ends_at; const expiryLabel = expiry ? fd(String(expiry).slice(0, 10)) : 'No expiry'; return '<tr><td><b>' + esc(c.business_name) + '</b></td><td>' + esc(c.username) + '</td><td>' + esc(c.plan) + '<small class="muted">Expires: ' + esc(expiryLabel) + '</small></td><td>' + Number(c.staffCount || 0) + '</td><td>' + esc(fd(String(c.created_at || '').slice(0, 10))) + '</td><td><button class="btn btn-light co-payments" type="button" data-id="' + esc(c.id) + '" data-name="' + esc(c.business_name) + '">' + Number(c.paymentCount||0) + ' payments · ' + money(Number(c.paidTotalKobo||0)/100,'NGN') + '</button></td><td><div class="btn-group"><button class="btn btn-light co-extend" type="button" data-id="' + esc(c.id) + '" data-name="' + esc(c.business_name) + '">Extend</button><button class="btn btn-danger co-delete" type="button" data-id="' + esc(c.id) + '" data-name="' + esc(c.business_name) + '">Delete</button></div></td></tr>'; }).join('')
        || '<tr><td colspan="7" class="muted">' + th('co.none') + '</td></tr>';
      msg.textContent = list.length === 1 ? t('co.one') : t('co.many', { n: list.length });
    } catch (e) { body.innerHTML = ''; msg.textContent = SLAuth.errorText(e); } finally { btn.disabled = false; }
  }

  async function loadCompanyPayments(companyId,name) {
    const msg=$('companyPaymentsMessage'), table=$('companyPaymentsTable');
    $('companyPaymentsTitle').textContent=name; msg.textContent='Loading payment history…';
    try {
      const out=await api('companyPayments',{companyId}), rows=out.payments||[];
      table.innerHTML='<div class="table-wrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Amount</th><th>Months</th><th>Status</th><th>Transaction ID</th></tr></thead><tbody>'+
        (rows.map(p=>'<tr><td>'+esc(fd(String(p.paid_at||p.created_at||'').slice(0,10)))+'</td><td>'+esc(p.reference)+'</td><td>'+money(Number(p.amount_kobo||0)/100,'NGN')+'</td><td>'+Number(p.months||0)+'</td><td>'+esc(p.status)+'</td><td>'+esc(p.transaction_id||'—')+'</td></tr>').join('')||'<tr><td colspan="6" class="muted">No payment records found.</td></tr>')+'</tbody></table></div>';
      msg.textContent=rows.length+' payment record(s).';
    } catch(e) { table.innerHTML=''; msg.textContent=SLAuth.errorText(e); }
  }

  async function loadAuditLogs() {
    const msg=$('auditMessage'), table=$('auditTable');
    if(!msg||!table) return;
    msg.textContent='Loading activity…';
    try {
      const out=await api('listAuditLogs'), logs=out.logs||[];
      table.innerHTML='<div class="table-wrap"><table><thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Business ID</th><th>Details</th></tr></thead><tbody>'+
        (logs.map(x=>'<tr><td>'+esc(fd(String(x.created_at||'').slice(0,10)))+'</td><td>'+esc(x.actor||'')+'</td><td>'+esc(x.action||'')+'</td><td>'+esc(x.workspace_id||x.actor_workspace_id||'')+'</td><td><code>'+esc(JSON.stringify(x.details||{}))+'</code></td></tr>').join('')||'<tr><td colspan="5" class="muted">No activity logs found.</td></tr>')+'</tbody></table></div>';
      msg.textContent=logs.length+' recent event(s).';
    } catch(e) { table.innerHTML=''; msg.textContent=SLAuth.errorText(e); }
  }

  async function createCompany(e) {
    e.preventDefault();
    const form = $('companyCreateForm'), msg = $('companyCreateMessage'), btn = $('createCompanyBtn');
    const businessName = $('coBusinessName').value.trim(), username = $('coUsername').value.trim(), password = $('coPassword').value;
    btn.disabled = true; msg.textContent = 'Creating company…';
    try {
      await api('createCompany', { businessName, username, password });
      form.reset(); msg.textContent = 'Company account created successfully.'; toast('Company created.'); await loadCompanies();
    } catch (err) { msg.textContent = SLAuth.errorText(err); } finally { btn.disabled = false; }
  }

  async function companyAction(e) {
    const extend = e.target.closest('.co-extend'), remove = e.target.closest('.co-delete'), payments = e.target.closest('.co-payments');
    if (!extend && !remove && !payments) return;
    const id = (extend || remove || payments).dataset.id, name = (extend || remove || payments).dataset.name;
    if (payments) { await loadCompanyPayments(id,name); return; }
    if (extend) {
      const raw = prompt('How many months should ' + name + ' be extended? Enter 1–60.', '1');
      if (raw === null) return;
      const months = Number(raw);
      if (!Number.isInteger(months) || months < 1 || months > 60) { toast('Enter a whole number from 1 to 60.'); return; }
      try { await api('extendCompany', { companyId: id, months }); toast('Subscription extended for ' + name + '.'); await loadCompanies(); }
      catch (err) { toast(SLAuth.errorText(err)); }
    } else {
      if (!confirm('Permanently delete ' + name + '? This removes its workspace, staff accounts and cloud records. This cannot be undone.')) return;
      try { await api('deleteCompany', { companyId: id }); toast(name + ' deleted.'); await loadCompanies(); }
      catch (err) { toast(SLAuth.errorText(err)); }
    }
  }

  function renderAll() { showAccount(); sales(); prod(); reports(); analytics(); }

  function applyBrandColor(value) {
    if (!/^#[0-9a-f]{6}$/i.test(String(value || ''))) return;
    document.documentElement.style.setProperty('--brand', value);
    document.documentElement.style.setProperty('--brand-dark', `color-mix(in srgb, ${value} 82%, #000)`);
    document.documentElement.style.setProperty('--brand-ink', `color-mix(in srgb, ${value} 62%, #000)`);
    document.documentElement.style.setProperty('--brand-soft', `color-mix(in srgb, ${value} 12%, var(--card))`);
  }

  const THEME_KEY = 'sl_theme_preference_v1';
  function applyTheme() {
    const preference = localStorage.getItem(THEME_KEY) || 'system';
    const dark = preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (preference === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if ($('themePreference')) $('themePreference').value = preference;
  }

  let menuMode = localStorage.getItem('sl_menu_mode_v1') === 'grid' ? 'grid' : 'list', menuOpen = false;
  function syncMenuView() {
    const launcherOpen = menuMode === 'grid' && menuOpen;
    const workspace = $('workspace');
    workspace.classList.toggle('grid-mode', menuMode === 'grid');
    workspace.classList.toggle('list-mode', menuMode === 'list');
    workspace.classList.toggle('menu-open', launcherOpen);
    document.querySelectorAll('.menu-mode-btn').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.menuMode === menuMode)));
    $('menuOpenBtn').setAttribute('aria-expanded', String(launcherOpen));
    $('topbar').inert = launcherOpen;
    $('readOnlyBanner').inert = launcherOpen;
    $('main').inert = launcherOpen;
  }
  function setMenuMode(mode) {
    menuMode = mode === 'grid' ? 'grid' : 'list';
    localStorage.setItem('sl_menu_mode_v1', menuMode);
    menuOpen = menuMode === 'grid';
    syncMenuView();
    if (menuOpen) $('mainNav').querySelector('.nav-btn:not(.hidden)')?.focus({ preventScroll: true });
  }
  function openMainMenu() {
    menuMode = 'grid'; menuOpen = true; syncMenuView();
    $('mainNav').querySelector('.nav-btn:not(.hidden)')?.focus({ preventScroll: true });
  }

  function tab(n) {
    if (!$(n)) n = 'sales';
    const returnFocus = menuMode === 'grid' && menuOpen;
    flush(); ui.tab = n; saveUI(); menuOpen = false; syncMenuView();
    document.querySelectorAll('.nav-btn').forEach(x => { const on = x.dataset.tab === n; x.classList.toggle('active', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    document.querySelectorAll('.tab-section').forEach(x => x.classList.toggle('active', x.id === n));
    if (n === 'sales') sales(); if (n === 'products') prod(); if (n === 'reports') reports(); if (n === 'analytics') analytics(); if (n === 'companies') { loadCompanies(); loadAuditLogs(); }
    if (returnFocus) $('main').focus({ preventScroll: true });
    document.dispatchEvent(new CustomEvent('sl:tab', { detail: n }));
  }

  /* ---------------- CSV & import ---------------- */
  const csvCell = x => { let s = String(x ?? ''); if (typeof x === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }; // neutralise spreadsheet formulas
  const csv = rs => rs.map(r => r.map(csvCell).join(',')).join('\r\n');
  function download(name, text) {
    const a = document.createElement('a'), u = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 500);
  }
  function parseCsv(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/, 1)[0] || '', delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const out = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); out.push(row); }
    return out.filter(r => r.some(x => String(x).trim()));
  }
  let xlsxPromise = null;
  const loadXlsx = () => window.XLSX ? Promise.resolve(window.XLSX) : (xlsxPromise = xlsxPromise || new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = '/vendor/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = () => { xlsxPromise = null; rej(new Error(t('imp.reader'))); }; document.head.appendChild(s);
  }));
  const looseNum = x => num(String(x ?? '').replace(/[₦,\s]/g, ''));

  async function importFile() {
    const msg = $('importMessage'), f = $('excelFile').files[0];
    if (!guard()) return;
    if (!f) { toast(t('imp.select')); return; }
    if (f.size > MAX_IMPORT_BYTES) { msg.textContent = t('imp.tooBig'); return; }
    try {
      const buf = await f.arrayBuffer(); let data;
      if (/\.csv$/i.test(f.name)) data = parseCsv(new TextDecoder('utf-8').decode(buf));
      else { const X = await loadXlsx(); const wb = X.read(buf, { type: 'array' }); data = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); }
      if (data.length < 2) throw new Error(t('imp.noRows'));
      if (data.length > MAX_IMPORT_ROWS + 1) throw new Error(t('imp.tooMany'));
      const h = data[0].map(x => String(x).trim().toLowerCase().replace(/[_-]+/g, ' ')), ix = (...ks) => { for (const k of ks) { const i = h.indexOf(k); if (i >= 0) return i; } return -1; };
      const ci = ix('category'), pi = ix('product', 'product name', 'item'), si = ix('sku', 'code', 'product code'), bi = ix('barcode', 'bar code', 'ean', 'upc', 'gtin'), pr = ix('unit price', 'price', 'selling price'), oi = ix('opening stock', 'opening', 'stock'), bu = ix('base unit', 'stock unit'), us = ix('selling units', 'unit conversions', 'units'), cu = ix('currency', 'currency code');
      if ([ci, pi, pr, oi].some(x => x < 0)) throw new Error(t('imp.cols'));
      let count = 0;
      data.slice(1).forEach(r => {
        const name = String(r[pi] ?? '').trim().slice(0, 120); if (!name) return;
        const sku = String(si >= 0 ? r[si] : '').trim().slice(0, 32), barcode = bi >= 0 ? cleanCode(r[bi]) : '';
        let p = (barcode && products.find(x => x.barcode === barcode)) || (sku && products.find(x => x.sku === sku)) || products.find(x => x.name.toLowerCase() === name.toLowerCase());
        const baseUnit = bu >= 0 && String(r[bu] || '').trim() ? String(r[bu]).trim().slice(0, 40) : (p?.baseUnit || 'Piece');
        const importedUnits = us >= 0 ? String(r[us] || '').split(/[;\\n]/).map(line => { const at = line.lastIndexOf('='); const unit = at < 0 ? '' : line.slice(0, at).trim(); const factor = at < 0 ? NaN : Number(line.slice(at + 1).trim()); return unit && Number.isFinite(factor) && factor > 0 ? { name: unit.slice(0, 40), factor } : null; }).filter(Boolean) : [];
        const currency = cu >= 0 && /^[A-Z]{3}$/i.test(String(r[cu] || '').trim()) ? String(r[cu]).trim().toUpperCase() : (p?.currency || 'NGN');
        if (p) { p.category = normalize(r[ci]); p.name = name; setPrice(p, looseNum(r[pr]), 'Excel import', today()); p.opening = looseNum(r[oi]); }
        else { p = { id: uid('P'), sku, category: normalize(r[ci]), name, price: looseNum(r[pr]), opening: looseNum(r[oi]), baseUnit, units: [{ name: baseUnit, factor: 1 }], currency }; products.push(p); } // fresh ID: never collides with a removed product's tombstone
        if (bu >= 0 && String(r[bu] || '').trim()) p.baseUnit = baseUnit;
        if (importedUnits.length) p.units = importedUnits;
        if (!Array.isArray(p.units) || !p.units.some(u => u.name.toLowerCase() === p.baseUnit.toLowerCase() && u.factor === 1)) p.units = [{ name: p.baseUnit, factor: 1 }, ...(p.units || [])];
        p.currency = currency;
        if (barcode && !barcodeOwner(barcode, p.id)) p.barcode = barcode;
        count++;
      });
      ensureSkus(); write(KEYS.products, products); prod(); sales();
      msg.textContent = t('imp.done', { n: count }); $('excelFile').value = ''; toast(t('imp.complete'));
    } catch (err) { msg.textContent = t('imp.failed', { msg: err.message }); }
  }

  /* ---------------- date inputs: always show dd/mm/yyyy ---------------- */
  function enhanceDates(root = document) {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    root.querySelectorAll('input[type="date"]').forEach(i => {
      if (i.dataset.dmy) return; i.dataset.dmy = '1';
      const w = document.createElement('span'), tx = document.createElement('span'); w.className = 'dmy'; tx.className = 'dmy-text'; tx.setAttribute('aria-hidden', 'true');
      i.before(w); w.append(i, tx);
      const up = () => { const v = desc.get.call(i); tx.textContent = v ? fd(v) : 'dd/mm/yyyy'; tx.classList.toggle('empty', !v); };
      Object.defineProperty(i, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); up(); } });
      i.addEventListener('input', up); i.addEventListener('change', up); up();
    });
  }

  /* ---------------- events ---------------- */
  async function logout() {
    const btn = $('logoutBtn'); btn.disabled = true; btn.textContent = t('common.wait');
    try {
      flush();
      if (canEdit() && !(await cloudPush())) { if (!confirm(t('set.logoutFail'))) throw new Error('cancelled'); }
      SLAuth.purgeLocal(); location.reload();
    } catch { btn.disabled = false; btn.textContent = t('common.logout'); }
  }
  async function saveSettings() {
    const u = $('newUser').value.trim(), cur = $('currentPin').value, p = $('newPin').value, confirmPin = $('confirmPin').value, msg = $('settingsMessage'), btn = $('saveSettingsBtn');
    if (!u || !cur) { msg.textContent = t('set.required'); return; }
    if (p.length < 8 || p.length > 128) { msg.textContent = t('set.pwLength'); return; }
    if (p !== confirmPin) { msg.textContent = t('set.mismatch'); return; }
    btn.disabled = true; msg.textContent = t('set.updating');
    try {
      const out = await api('changeAuth', { newUsername: u, newPassword: p, currentPassword: cur });
      SLAuth.save({ token: out.token, username: out.username });
      const a = account(); a.username = out.username; localStorage.setItem(KEYS.account, JSON.stringify(a));
      ['currentPin', 'newPin', 'confirmPin'].forEach(id => { $(id).value = ''; }); $('newUser').value = out.username; showAccount();
      msg.textContent = t('set.updated'); toast(t('set.updated'));
    } catch (e) { msg.textContent = SLAuth.errorText(e); } finally { btn.disabled = false; }
  }
  function exportFullBackup() {
    flush();
    const payload = {
      app: 'StockLedger', version: 1, exportedAt: new Date().toISOString(),
      resetAt: read(KEYS.epoch, ''),
      products, days, deletedProductIds, deletedDays,
      debtors: read(KEYS.debtors, []), creditSales: read(KEYS.credit, []), payments: read(KEYS.payments, []),
      suppliers: read(KEYS.suppliers, []), purchases: read(KEYS.purchases, []), expenses: read(KEYS.expenses, []),
      cashEntries: read(KEYS.cash, []), branches: read(KEYS.branches, []), stockTransfers: read(KEYS.transfers, []),
      stockAdjustments: read(KEYS.adjustments, []), batches: read(KEYS.batches, []), accounts: read(KEYS.accounts, []),
      journalEntries: read(KEYS.journals, []), supplierPayments: read(KEYS.supplierPayments, []), posSales: read(KEYS.posSales, []), bankReconciliations: read(KEYS.bankReconciliations, []), branchDays, branchDeletedDays
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'stockledger-backup-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Full business backup downloaded.');
  }
  async function importFullBackup(file) {
    if (!guard() || !file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('Backup file exceeds the 3 MB cloud-sync limit.');
      const data = JSON.parse(await file.text());
      if (!data || data.app !== 'StockLedger' || data.version !== 1 ||
          !Array.isArray(data.products) || !data.days || typeof data.days !== 'object' || Array.isArray(data.days) ||
          !Array.isArray(data.debtors) || !Array.isArray(data.creditSales) || !Array.isArray(data.payments) ||
          !Array.isArray(data.suppliers || []) || !Array.isArray(data.purchases || []) || !Array.isArray(data.expenses || []) ||
          !Array.isArray(data.cashEntries || []) || !Array.isArray(data.branches || []) ||
          !Array.isArray(data.stockTransfers || []) || !Array.isArray(data.stockAdjustments || []) || !Array.isArray(data.batches || []) ||
          !Array.isArray(data.accounts || []) || !Array.isArray(data.journalEntries || []) || !Array.isArray(data.supplierPayments || []) || !Array.isArray(data.posSales || []) || !Array.isArray(data.bankReconciliations || []) ||
          (data.branchDays !== undefined && (!data.branchDays || typeof data.branchDays !== 'object' || Array.isArray(data.branchDays))) ||
          (data.branchDeletedDays !== undefined && (!data.branchDeletedDays || typeof data.branchDeletedDays !== 'object' || Array.isArray(data.branchDeletedDays)))) {
        throw new Error('This is not a supported StockLedger backup.');
      }
      const currentEpoch = read(KEYS.epoch, '');
      if (String(data.resetAt || '') !== String(currentEpoch || '')) {
        throw new Error('This backup belongs to a different reset generation. It cannot safely be merged with this workspace.');
      }
      if (!confirm('Merge this backup into the current workspace? Existing records are kept; matching records use the current local copy.')) return;
      flush();
      products = mergeRecords(products, data.products).filter(p => !new Set([...deletedProductIds, ...(data.deletedProductIds || [])].map(String)).has(String(p.id)));
      deletedProductIds = [...new Set([...deletedProductIds, ...(Array.isArray(data.deletedProductIds) ? data.deletedProductIds : [])].map(String))];
      deletedDays = { ...deletedDays, ...(data.deletedDays && typeof data.deletedDays === 'object' ? data.deletedDays : {}) };
      days = applyTombstones(mergeDays(days, data.days), deletedDays);
      localStorage.setItem(KEYS.products, JSON.stringify(products));
      localStorage.setItem(KEYS.days, JSON.stringify(days));
      localStorage.setItem(KEYS.deleted, JSON.stringify(deletedProductIds));
      localStorage.setItem(KEYS.deletedDays, JSON.stringify(deletedDays));
      localStorage.setItem(KEYS.debtors, JSON.stringify(mergeCreditRecords(read(KEYS.debtors, []), data.debtors)));
      localStorage.setItem(KEYS.credit, JSON.stringify(mergeCreditRecords(read(KEYS.credit, []), data.creditSales)));
      localStorage.setItem(KEYS.payments, JSON.stringify(mergeCreditRecords(read(KEYS.payments, []), data.payments)));
      [[KEYS.suppliers,'suppliers'],[KEYS.purchases,'purchases'],[KEYS.expenses,'expenses'],[KEYS.cash,'cashEntries'],[KEYS.branches,'branches'],[KEYS.transfers,'stockTransfers'],[KEYS.adjustments,'stockAdjustments'],[KEYS.batches,'batches'],[KEYS.accounts,'accounts'],[KEYS.journals,'journalEntries'],[KEYS.supplierPayments,'supplierPayments'],[KEYS.posSales,'posSales'],[KEYS.bankReconciliations,'bankReconciliations']].forEach(([key,field]) =>
        localStorage.setItem(key, JSON.stringify(mergeCreditRecords(read(key, []), data[field] || []))));
      if (data.branchDays) branchDays = { ...branchDays, ...data.branchDays };
      if (data.branchDeletedDays) branchDeletedDays = { ...branchDeletedDays, ...data.branchDeletedDays };
      branchDays[activeBranchId] = mergeDays(branchDays[activeBranchId] || {}, data.branchDays?.[activeBranchId] || days);
      days = branchDays[activeBranchId]; deletedDays = branchDeletedDays[activeBranchId] || deletedDays;
      localStorage.setItem(KEYS.branchDays, JSON.stringify(branchDays));
      localStorage.setItem(KEYS.branchDeletedDays, JSON.stringify(branchDeletedDays));
      localStorage.setItem(KEYS.days, JSON.stringify(days));
      localStorage.setItem(KEYS.deletedDays, JSON.stringify(deletedDays));
      queueSync(); renderAll(); document.dispatchEvent(new CustomEvent('sl:data'));
      toast('Backup merged. Keep this device online until cloud sync completes.');
    } catch (e) { toast(e.message || 'Could not restore this backup.'); }
  }

  async function resetData() {
    if (!guard() || !confirm(t('set.resetConfirm'))) return;
    try {
      clearTimeout(saveTimer); clearTimeout(cloud.timer);
      const out = await api('resetData');
      pulling = true; wipeLocal(); localStorage.setItem(KEYS.epoch, JSON.stringify(out.resetAt)); pulling = false;
      status('status.saved', 'saved'); renderAll(); document.dispatchEvent(new CustomEvent('sl:data')); toast(t('set.resetDone'));
    } catch (e) { toast(SLAuth.errorText(e)); }
  }

  let pendingBrandLogo = undefined;
  async function prepareBrandLogo(file) {
    if (!file) return '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PNG, JPEG or WebP image under 5 MB.');
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
    const result = canvas.toDataURL('image/webp', 0.82);
    if (result.length > 350000) throw new Error('This logo is still too large after resizing. Choose a simpler image.');
    return result;
  }
  async function saveBranding() {
    const msg = $('brandingMessage'), btn = $('saveBrandingBtn');
    btn.disabled = true; msg.textContent = 'Saving business branding…';
    try {
      const out = await api('updateBranding', { brandColor: $('brandColorInput').value, brandLogoDataUrl: pendingBrandLogo === undefined ? (account().brandLogoDataUrl || '') : pendingBrandLogo });
      storeAccount(out.account); pendingBrandLogo = undefined; $('brandLogoInput').value = ''; msg.textContent = 'Business branding saved.';
    } catch (e) { msg.textContent = SLAuth.errorText(e); } finally { btn.disabled = false; }
  }

  function bind() {
    applyTheme();
    $('themePreference').addEventListener('change', () => { localStorage.setItem(THEME_KEY, $('themePreference').value); applyTheme(); });
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if ((localStorage.getItem(THEME_KEY) || 'system') === 'system') applyTheme(); });
    $('brandLogoInput').addEventListener('change', async () => {
      const file = $('brandLogoInput').files[0]; if (!file) return;
      try { pendingBrandLogo = await prepareBrandLogo(file); $('brandLogoPreview').src = pendingBrandLogo; $('clearBrandLogoBtn').disabled = false; $('brandingMessage').textContent = 'Logo ready to save.'; }
      catch (e) { $('brandingMessage').textContent = e.message; $('brandLogoInput').value = ''; }
    });
    $('clearBrandLogoBtn').addEventListener('click', () => { pendingBrandLogo = ''; $('brandLogoPreview').src = '/logo.png'; $('clearBrandLogoBtn').disabled = true; });
    $('saveBrandingBtn').addEventListener('click', saveBranding);
    $('businessDate').value = ui.date || today(); $('reportFrom').value = ui.from || today(); $('reportTo').value = ui.to || today(); $('salesSearch').value = ui.search || '';
    navigator.storage?.persist?.().catch(() => {});
    const leave = () => flush();
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
      else if (Date.now() - cloud.lastPull > 60000 && !dirty.d && !dirty.p) cloudPull(); // pick up other devices' changes
    });
    window.addEventListener('storage', e => {
      if (e.key !== KEYS.days && e.key !== KEYS.products) return;
      if (e.key === KEYS.days) { const v = read(KEYS.days, {}); if (v && typeof v === 'object' && !Array.isArray(v)) days = v; } else { const v = read(KEYS.products, null); if (Array.isArray(v)) products = v; }
      if (document.activeElement?.matches?.('input,select')) return;
      renderAll();
    });
    document.addEventListener('click', e => {
      const mode = e.target.closest?.('.menu-mode-btn'); if (mode) { setMenuMode(mode.dataset.menuMode); return; }
      if (e.target.closest?.('#menuOpenBtn')) { openMainMenu(); return; }
      const b = e.target.closest?.('.nav-btn'); if (b) { e.preventDefault(); tab(b.dataset.tab); return; }
      const o = e.target.closest?.('.open'); if (o) { e.preventDefault(); flush(); $('businessDate').value = o.dataset.date; ui.date = o.dataset.date; ui.edit = o.dataset.date; saveUI(); tab('sales'); return; }
      const m = e.target.closest?.('.move'); if (m) { e.preventDefault(); openMove(m.dataset.date); return; }
      const c = e.target.closest?.('.clone'); if (c) { e.preventDefault(); openMove(c.dataset.date, 'clone'); }
    });
    $('salesBody').addEventListener('input', e => {
      if (locked()) return;
      const i = e.target.closest('input[data-f]'), tr = i?.closest('tr'); if (!i || !tr) return;
      const r = rows.find(x => x.id === tr.dataset.id); if (!r) return;
      const f = i.dataset.f, v = num(i.value);
      if (f === 'sold') { const av = calc(r).available; r.closing = av - Math.min(v, av); } else r[f] = v;
      refreshRow(tr, r, i); summary(); persistDay();
    });
    $('salesBody').addEventListener('change', e => {
      const i = e.target.closest('input[data-f="price"]'), tr = i?.closest('tr'); if (!i || !tr || locked()) return;
      const d = curDate(); if (!isCurrent(d)) return;
      const r = rows.find(x => x.id === tr.dataset.id);
      if (setPrice(products.find(p => p.id === tr.dataset.id), r?.price, 'Daily Sales', d)) { flush(); prod(); toast(t('products.priceSynced')); }
    });
    $('salesBody').addEventListener('change', e => {
      const sel = e.target.closest('.sale-unit'), tr = sel?.closest('tr');
      if (!sel || !tr) return;
      const r = rows.find(x => x.id === tr.dataset.id), p = products.find(x => x.id === tr.dataset.id);
      if (r && p) tr.querySelector('.sale-price').value = (num(r.price) * Number(r.units?.find(u => u.name === sel.value)?.factor || 0)).toFixed(2);
    });
    $('salesBody').addEventListener('click', e => { const b = e.target.closest('.add-sale-btn'); if (b) addSale(b.closest('tr')); });
    $('salesBody').addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !e.target.classList.contains('add-qty')) return; e.preventDefault(); addSale(e.target.closest('tr')); });
    $('changeDateBtn').addEventListener('click', () => openMove(curDate()));
    $('cloneDayBtn').addEventListener('click', () => openMove(curDate(), 'clone'));
    $('clearDayBtn').addEventListener('click', clearDay);
    $('editDayBtn').addEventListener('click', editDay);
    $('saveDayBtn').addEventListener('click', save);
    $('moveCancel').addEventListener('click', () => $('moveDialog').close());
    $('moveForm').addEventListener('submit', e => { e.preventDefault(); const dlg = $('moveDialog'); if ((dlg.dataset.mode === 'clone' ? cloneDay : moveDay)(dlg.dataset.from, $('moveTo').value)) dlg.close(); });
    $('salesSearch').addEventListener('input', () => { ui.search = $('salesSearch').value; saveUI(); sales(); });
    $('salesSearch').addEventListener('keydown', e => { // handheld scanners type the code and press Enter
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      const p = findByCode($('salesSearch').value); if (!p) return;
      e.preventDefault(); goToSale(p);
    });
    $('salesScanBtn').addEventListener('click', scanForSale);
    $('businessDate').addEventListener('change', () => { flush(); ui.date = $('businessDate').value; ui.edit = null; saveUI(); sales(); });
    $('reportFrom').addEventListener('change', () => { ui.from = $('reportFrom').value; saveUI(); custom(); });
    $('reportTo').addEventListener('change', () => { ui.to = $('reportTo').value; saveUI(); custom(); });

    $('productsBody').addEventListener('change', e => {
      const tr = e.target.closest('tr[data-pid]'), p = tr && products.find(x => String(x.id) === String(tr.dataset.pid)), f = e.target.dataset.f;
      if (!p || !f || !guard()) return;
      if (f === 'category' && e.target.value === NEW_CAT) {
        const name = prompt(t('products.newCategoryName'));
        if (!name || !name.trim()) { e.target.value = p.category; return; }
        p.category = normalize(name); dirty.p = true; flush(); prod(); sales(); reports(); analytics(); toast(t('products.updated')); return;
      }
      if (f === 'barcode') { if (setBarcode(p, e.target)) { dirty.p = true; flush(); toast(t('products.updated')); } return; }
      if (f === 'taxCode') { p.taxCode=e.target.value; p.taxRate=p.taxCode==='standard'?7.5:0; dirty.p=true; flush(); toast('VAT treatment updated.'); return; }
      if (f === 'name') {
        const v = e.target.value.trim();
        if (!v) { e.target.value = p.name; toast(t('products.nameRequired')); return; }
        if (nameTaken(v, p.id)) { e.target.value = p.name; toast(t('products.duplicate', { name: v })); return; }
        p.name = v;
      } else if (f === 'price') {
        const v = num(e.target.value); if (!setPrice(p, v, 'Products page', today())) return;
        const d = curDate(), r = days[d]?.rows?.find(x => x.id === p.id);
        if (r && !locked() && isCurrent(d)) { r.price = v; dirty.d = true; }
        flush(); sales(); reports(); toast(t('products.priceUpdated')); return;
      } else if (f === 'opening') {
        const previousOpening = num(p.opening), nextOpening = num(e.target.value);
        const hasStockHistory = Object.values(branchDays[activeBranchId] || {}).some(day => (day?.rows || []).some(row => String(row.id) === String(p.id)));
        p.opening = nextOpening;
        if (hasStockHistory && previousOpening !== nextOpening) {
          try {
            applyBranchMovement(activeBranchId, p, 'stockCount', window.StockLedgerStockMath.openingStockAfterEdit(currentStock(p), previousOpening, nextOpening));
            days = branchDays[activeBranchId] || {};
            branchDays[activeBranchId] = days;
            write(KEYS.branchDays, branchDays);
            dirty.d = true;
          } catch (error) {
            p.opening = previousOpening;
            e.target.value = String(previousOpening);
            toast(error.message || 'Could not update opening stock.');
            return;
          }
        }
      } else p[f] = f === 'category' ? e.target.value : num(e.target.value);
      dirty.p = true; flush(); sales(); reports(); analytics(); if (f === 'reorderLevel' || f === 'opening') prod();
      if (f === 'opening') document.dispatchEvent(new CustomEvent('sl:data'));
      toast(t('products.updated'));
    });
    $('productsBody').addEventListener('click', async e => {
      const ub = e.target.closest('.units-btn');
      if (ub) { const tr = ub.closest('tr'), p = products.find(x => String(x.id) === String(tr?.dataset.pid)); editProductUnits(p); return; }
      const sb = e.target.closest('.scan-row');
      if (sb) {
        if (!guard()) return;
        const tr = sb.closest('tr'), code = await scanCode(); if (!code) return;
        const p = products.find(x => String(x.id) === String(tr.dataset.pid)), input = tr.querySelector('input[data-f="barcode"]');
        if (!p || !input) return;
        input.value = code;
        if (setBarcode(p, input)) { dirty.p = true; flush(); toast(t('products.updated')); }
        return;
      }
      if (!e.target.closest('.rm') || !guard()) return;
      const id = e.target.closest('tr').dataset.pid;
      if (!confirm(t('products.confirmRemove'))) return;
      deletedProductIds = [...new Set([...deletedProductIds, String(id)])]; products = products.filter(x => String(x.id) !== String(id));
      write(KEYS.deleted, deletedProductIds); write(KEYS.products, products); prod(); sales(); reports(); analytics(); toast(t('products.removed'));
    });
    $('addProductBtn').addEventListener('click', () => openProductDialog());
    $('addStarterItemsBtn').addEventListener('click', addIndustryStarterItems);
    $('productsScanBtn').addEventListener('click', scanForProducts);
    $('pCategory').addEventListener('change', toggleNewCategory);
    $('presetUnitsBtn')?.addEventListener('click', insertLocalUnitNames);
    $('pScanBtn').addEventListener('click', async () => { const code = await scanCode(); if (code) $('pBarcode').value = code; });
    $('pBarcode').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.preventDefault(); }); // a handheld scanner's Enter must not submit the form early
    $('productForm').addEventListener('submit', submitProduct);
    $('productCancel').addEventListener('click', () => $('productDialog').close());
    $('historyProduct').addEventListener('change', () => { ui.hp = $('historyProduct').value; saveUI(); history(); });
    $('generateReportBtn').addEventListener('click', custom);
    $('analyticsRange').addEventListener('change', analytics);
    $('refreshCompaniesBtn').addEventListener('click', loadCompanies);
    $('refreshAuditBtn').addEventListener('click', loadAuditLogs);
    $('companyCreateForm').addEventListener('submit', createCompany);
    $('companiesBody').addEventListener('click', companyAction);

    const header = ['Date', 'Category', 'Product', 'Base Unit', 'Currency', 'Opening', 'Additions', 'Available', 'Closing', 'Sold', 'Unit Price', 'Sales', 'Sale Details']; // exports stay in English so they open the same everywhere
    const line = (d, r) => { const z = calc(r); return [fd(d), r.category, r.name, r.baseUnit || 'Piece', r.currency || 'NGN', r.opening, r.added, z.available, z.closing, z.sold, r.price, z.sales, (r.transactions || []).map(tx => tx.qty + ' ' + tx.unit + ' @ ' + tx.unitPrice + ' ' + (tx.currency || r.currency || 'NGN')).join('; ')]; };
    $('exportHistoryBtn').addEventListener('click', () => {
      const p = products.find(x => x.id === $('historyProduct').value); if (!p) return;
      const out = [['Date', 'Product', 'Base Unit', 'Currency', 'Opening', 'Additions', 'Available', 'Closing', 'Sold', 'Unit Price', 'Sales', 'Sale Details']];
      historyRows(p.id).forEach(x => out.push([fd(x.d), p.name, x.r.baseUnit || p.baseUnit || 'Piece', x.r.currency || p.currency || 'NGN', x.r.opening, x.r.added, x.z.available, x.z.closing, x.z.sold, x.r.price, x.z.sales, (x.r.transactions || []).map(tx => tx.qty + ' ' + tx.unit + ' @ ' + tx.unitPrice + ' ' + (tx.currency || 'NGN')).join('; ')]));
      download('stockledger-history-' + p.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.csv', csv(out));
    });
    $('exportCustomBtn').addEventListener('click', () => { const out = [header]; dateList($('reportFrom').value, $('reportTo').value).forEach(d => (days[d]?.rows || []).forEach(r => out.push(line(d, r)))); download('stockledger-report.csv', csv(out)); });
    $('exportAllBtn').addEventListener('click', () => { const out = [header]; Object.values(days).filter(d => d && isYmd(d.date)).sort((a, b) => a.date.localeCompare(b.date)).forEach(d => (d.rows || []).forEach(r => out.push(line(d.date, r)))); download('stockledger-all-reports.csv', csv(out)); });
    $('importBtn').addEventListener('click', importFile);
    $('downloadTemplateBtn').addEventListener('click', () => download('stockledger-stock-template.csv', csv([['Category', 'Product', 'SKU', 'Barcode', 'Unit Price', 'Opening Stock', 'Base Unit', 'Selling Units', 'Currency'], ['Oil', 'Palm Oil', 'OIL-001', '', 1200, 100, 'Litre', 'Litre=1; Full bottle=; Half bottle=; Paint bucket=; Drum=; Congo=', 'NGN'], ['Grains', 'Rice', 'GR-001', '', 900, 50, 'kg', 'kg=1; Bag=; Half bag=; Quarter bag=; Derica=; Half derica=; Ike=; Half ike=; Congo=', 'NGN'], ['Snacks', 'Meat Pie', 'SN-001', '', 700, 20, 'Piece', 'Piece=1', 'NGN']])))
    $('logoutBtn').addEventListener('click', logout);
    $('saveSettingsBtn').addEventListener('click', saveSettings);
    $('resetDataBtn').addEventListener('click', resetData);
    $('exportBackupBtn').addEventListener('click', exportFullBackup);
    $('importBackupBtn').addEventListener('click', () => $('backupFile').click());
    $('backupFile').addEventListener('change', async e => {
      const file = e.target.files?.[0]; e.target.value = '';
      await importFullBackup(file);
    });

    document.addEventListener('sl:lang', () => { rangeLabels(); renderAll(); status(statusState.key, statusState.state); });
    $('newUser').value = SLAuth.username();
    rangeLabels(); showAccount(); renderAll(); status('status.saved', 'saved');
    if (ui.tab && ui.tab !== 'sales') tab(ui.tab);
    setTimeout(cloudPull, 250);
  }

  function consumeBatchStock(productId, qty, branchId, date, currentStock) {
    const all=read(KEYS.batches,[]), relevant=all.filter(b=>String(b.productId)===String(productId)&&(b.branchId||'MAIN')===branchId);
    if(!relevant.length) return [];
    const batchQty=relevant.reduce((n,b)=>n+Math.max(0,num(b.remainingBaseQty ?? b.baseQty)),0);
    const untracked=Math.max(0,currentStock-batchQty);
    const usable=relevant.filter(b=>!b.expiryDate||b.expiryDate>=date).sort((a,b)=>{
      const ea=a.expiryDate||'9999-12-31', eb=b.expiryDate||'9999-12-31';
      return ea.localeCompare(eb)||String(a.date||'').localeCompare(String(b.date||''));
    });
    const usableQty=usable.reduce((n,b)=>n+Math.max(0,num(b.remainingBaseQty ?? b.baseQty)),0);
    if(qty>untracked+usableQty+0.000001) throw new Error('Not enough unexpired batch stock. Check the expiry register before selling.');
    let remaining=qty; const allocations=[];
    for(const b of usable){
      if(remaining<=0) break;
      const available=Math.max(0,num(b.remainingBaseQty ?? b.baseQty)), take=Math.min(available,remaining);
      if(take>0){b.remainingBaseQty=available-take;allocations.push({batchId:b.id,qty:take});remaining-=take;}
    }
    if(remaining>untracked+0.000001) throw new Error('Not enough unexpired batch stock. Check the expiry register before selling.');
    if(allocations.length&&!write(KEYS.batches,all)) throw new Error('Could not update batch quantities. Check device storage.');
    return allocations;
  }
  function restoreBatchStock(allocations) {
    if(!Array.isArray(allocations)||!allocations.length) return;
    const all=read(KEYS.batches,[]);
    allocations.forEach(a=>{const b=all.find(x=>String(x.id)===String(a.batchId));if(b)b.remainingBaseQty=Math.min(num(b.baseQty),num(b.remainingBaseQty ?? b.baseQty)+num(a.qty));});
    write(KEYS.batches,all);
  }

  function recordCreditSale(productId, baseQty, total, saleId) {
    if (!guard()) return false;
    const p=products.find(x=>String(x.id)===String(productId)), qty=num(baseQty), amount=num(total);
    if(!p || !(qty>0) || !(amount>0)) throw new Error('Invalid credit sale details.');
    const date=today(), current=days[date] || {date,rows:[]}, nextRows=Array.isArray(current.rows)?[...current.rows]:[];
    let row=nextRows.find(x=>String(x.id)===String(productId));
    if(!row) {
      const opening=openStock(p,date);
      row={id:p.id,category:p.category,name:p.name,price:num(p.price),costPrice:num(p.costPrice),opening,added:0,closing:opening,
        baseUnit:p.baseUnit||'Piece',units:productUnits(p),currency:p.currency||'NGN',transferIn:0,transferOut:0,adjustmentIn:0,adjustmentOut:0,transactions:[]};
      nextRows.push(row);
    }
    const available=calc(row).closing;
    if(available<qty) throw new Error('Not enough closing stock for this sale.');
    const transactionId=String(saleId||uid('CR')), batchAllocations=consumeBatchStock(productId,qty,activeBranchId,date,available);
    row.closing=available-qty;
    row.salesTotal=num(row.salesTotal)+amount;
    row.transactions=[...(Array.isArray(row.transactions)?row.transactions:[]),{id:transactionId,baseQty:qty,batchAllocations}];
    days={...days,[date]:{...current,date,updatedAt:new Date().toISOString(),rows:nextRows}};
    dirty.d=true; schedule();
    document.dispatchEvent(new CustomEvent('sl:dayPersisted',{detail:{date,branchId:activeBranchId}}));
    if(curDate()===date) sales();
    return batchAllocations;
  }

  function reverseCreditSale(productId, saleId, baseQty, total) {
    const date=today(), day=days[date];
    const row=day?.rows?.find(x=>String(x.id)===String(productId));
    if(!row) return false;
    const transaction=(row.transactions||[]).find(x=>String(x.id)===String(saleId));
    if(transaction?.batchAllocations) restoreBatchStock(transaction.batchAllocations);
    row.transactions=(row.transactions||[]).filter(x=>String(x.id)!==String(saleId));
    row.salesTotal=Math.max(0,num(row.salesTotal)-num(total));
    row.closing=Math.min(num(row.opening)+num(row.added)+num(row.transferIn)+num(row.adjustmentIn),num(row.closing)+num(baseQty));
    days={...days,[date]:{...day,updatedAt:new Date().toISOString()}};
    dirty.d=true; schedule(); document.dispatchEvent(new CustomEvent('sl:dayPersisted',{detail:{date,branchId:activeBranchId}}));
    return true;
  }

  function recordCashSale(productId, baseQty, total, saleId) {
    return recordCreditSale(productId, baseQty, total, saleId);
  }
  function reverseCashSale(productId, saleId, baseQty, total) {
    return reverseCreditSale(productId, saleId, baseQty, total);
  }

  function updateProductCost(productId, costPrice) {
    if (!guard()) return false;
    const p=products.find(x=>String(x.id)===String(productId));
    if(!p) throw new Error('Product not found.');
    p.costPrice=num(costPrice);
    const date=today(), row=curDate()===date ? rows.find(x=>String(x.id)===String(productId)) : null;
    if(row) row.costPrice=p.costPrice;
    const saved=days[date];
    if(saved && Array.isArray(saved.rows)) {
      const savedRow=saved.rows.find(x=>String(x.id)===String(productId));
      if(savedRow) savedRow.costPrice=p.costPrice;
      days[date]={...saved,updatedAt:new Date().toISOString()};
      dirty.d=true; schedule();
    }
    dirty.p=true; write(KEYS.products,products); renderAll();
    return true;
  }

  function receiveStock(productId, baseQty) {
    if (!guard()) return false;
    const p = products.find(x => String(x.id) === String(productId)), qty = num(baseQty);
    if (!p || !qty) throw new Error('Select a product and enter a valid quantity.');
    const date = today(), current = days[date] || { date, rows: [] };
    const nextRows = Array.isArray(current.rows) ? [...current.rows] : [];
    let row = nextRows.find(x => String(x.id) === String(productId));
    if (!row) {
      const opening = openStock(p, date);
      row = { id: p.id, category: p.category, name: p.name, price: num(p.price), opening, added: 0,
        closing: opening, baseUnit: p.baseUnit || 'Piece', units: productUnits(p), currency: p.currency || 'NGN', transferIn: 0, transferOut: 0, adjustmentIn: 0, adjustmentOut: 0, transactions: [] };
      nextRows.push(row);
    }
    row.added = num(row.added) + qty;
    row.closing = num(row.closing) + qty;
    const next = { ...current, date, updatedAt: new Date().toISOString(), rows: nextRows };
    days = { ...days, [date]: next };
    write(KEYS.days, days);
    renderAll();
    return true;
  }

  function branchStockRow(branchId, product, date = today()) {
    const savedDays = days, savedDeleted = deletedDays;
    days = branchDays[branchId] || {};
    deletedDays = branchDeletedDays[branchId] || {};
    const day = days[date] || { date, rows: [] };
    const nextRows = Array.isArray(day.rows) ? [...day.rows] : [];
    let row = nextRows.find(x => String(x.id) === String(product.id));
    if (!row) {
      const opening = openStock(product, date);
      row = { id: product.id, category: product.category, name: product.name, price: num(product.price), opening, added: 0,
        closing: opening, baseUnit: product.baseUnit || 'Piece', units: productUnits(product), currency: product.currency || 'NGN',
        transferIn: 0, transferOut: 0, adjustmentIn: 0, adjustmentOut: 0, transactions: [] };
      nextRows.push(row);
    }
    const result = { day, rows: nextRows, row };
    days = savedDays; deletedDays = savedDeleted;
    return result;
  }
  function applyBranchMovement(branchId, product, type, qty) {
    const savedDays = days, savedDeleted = deletedDays;
    try {
      days = branchDays[branchId] || {};
      deletedDays = branchDeletedDays[branchId] || {};
      const date = today(), state = branchStockRow(branchId, product, date);
      days = branchDays[branchId] || {};
      const row = state.row;
      const closing = calc(row).closing;
      if (type === 'transferOut') {
        if (closing < qty) throw new Error('The source branch does not have enough closing stock.');
        row.transferOut = num(row.transferOut) + qty;
        row.closing = closing - qty;
      } else if (type === 'transferIn') {
        row.transferIn = num(row.transferIn) + qty;
        row.closing = closing + qty;
      } else if (type === 'stockCount') {
        row.adjustmentIn = num(row.adjustmentIn) + Math.max(0, qty - closing);
        row.adjustmentOut = num(row.adjustmentOut) + Math.max(0, closing - qty);
        row.closing = qty;
      }
      const next = { ...state.day, date, updatedAt: new Date().toISOString(), rows: state.rows };
      days = { ...days, [date]: next };
      branchDays[branchId] = days;
      branchDeletedDays[branchId] = deletedDays;
    } finally {
      days = savedDays; deletedDays = savedDeleted;
    }
  }
  function transferStock(productId, baseQty, fromBranchId, toBranchId) {
    if (!guard()) return false;
    if (!['owner','superadmin'].includes(account().role)) throw new Error('Only the business owner can transfer stock between branches.');
    const product = products.find(p => String(p.id) === String(productId)), qty = num(baseQty);
    if (!product || !qty || !fromBranchId || !toBranchId || fromBranchId === toBranchId) throw new Error('Choose a product, quantity and two different branches.');
    const fromBefore = JSON.parse(JSON.stringify(branchDays[fromBranchId] || {}));
    const toBefore = JSON.parse(JSON.stringify(branchDays[toBranchId] || {}));
    try {
      applyBranchMovement(fromBranchId, product, 'transferOut', qty);
      applyBranchMovement(toBranchId, product, 'transferIn', qty);
      if (activeBranchId === fromBranchId) days = branchDays[fromBranchId];
      if (activeBranchId === toBranchId) days = branchDays[toBranchId];
      write(KEYS.days, days); write(KEYS.branchDays, branchDays); write(KEYS.branchDeletedDays, branchDeletedDays);
      renderAll(); document.dispatchEvent(new CustomEvent('sl:data')); queueSync();
      return true;
    } catch (e) {
      branchDays[fromBranchId] = fromBefore; branchDays[toBranchId] = toBefore;
      days = branchDays[activeBranchId] || days;
      throw e;
    }
  }
  function setBranchStock(productId, countedQty, branchId = activeBranchId) {
    if (!guard()) return false;
    if (!['owner','superadmin'].includes(account().role)) throw new Error('Only the business owner can approve physical stock counts.');
    const product = products.find(p => String(p.id) === String(productId)), qty = Number(countedQty);
    if (!product || !Number.isFinite(qty) || qty < 0) throw new Error('Choose a product and enter a valid counted stock quantity.');
    applyBranchMovement(branchId, product, 'stockCount', qty);
    if (activeBranchId === branchId) days = branchDays[branchId];
    write(KEYS.days, days); write(KEYS.branchDays, branchDays); write(KEYS.branchDeletedDays, branchDeletedDays);
    renderAll(); document.dispatchEvent(new CustomEvent('sl:data')); queueSync();
    return true;
  }

  function setActiveBranch(branchId) {
    const next = String(branchId || '');
    if (!next || next === activeBranchId) return true;
    if (!guard()) return false;
    flush();
    branchDays[activeBranchId] = days; branchDeletedDays[activeBranchId] = deletedDays;
    pulling = true;
    activeBranchId = next;
    days = branchDays[next] || {}; deletedDays = branchDeletedDays[next] || {};
    branchDays[next] = days; branchDeletedDays[next] = deletedDays;
    localStorage.setItem(KEYS.activeBranch, activeBranchId);
    write(KEYS.days, days); write(KEYS.deletedDays, deletedDays);
    write(KEYS.branchDays, branchDays); write(KEYS.branchDeletedDays, branchDeletedDays);
    pulling = false;
    ui.edit = null; saveUI(); renderAll();
    document.dispatchEvent(new CustomEvent('sl:branch', { detail: activeBranchId }));
    queueSync();
    return true;
  }

  /* ---------------- public API for the other modules ---------------- */
  window.StockLedger = { KEYS, read, write, api, toast, guard, canEdit, money, esc, th, today, uid, num, fd, enhanceDates, queueSync, sync: cloudPush, account, findByCode, scan: scanCode, receiveStock, updateProductCost, recordCreditSale, reverseCreditSale, recordCashSale, reverseCashSale, transferStock, setBranchStock, getProductStock: productId => { const p = products.find(x => String(x.id) === String(productId)); return p ? currentStock(p) : 0; }, getBranchDays: branchId => String(branchId) === activeBranchId ? days : (branchDays[String(branchId)] || {}), activeBranchId: () => activeBranchId, setActiveBranch };

  async function handlePaymentReturn() {
    const params = new URLSearchParams(location.search);
    if (!params.has('payment')) return;
    const reference = params.get('reference') || params.get('trxref') || '';
    if (!reference) { toast('Payment reference was not returned. If you were charged, contact support with your receipt.'); return; }
    try {
      await api('verifyPayment', { reference });
      const latest = await api('pull');
      if (latest.account) storeAccount(latest.account);
      history.replaceState({}, document.title, location.pathname);
      toast('Payment verified. Your StockLedger subscription is active.');
    } catch (e) {
      toast(e.message || 'Payment verification is pending. Keep your receipt and try again from Settings.');
    }
  }

  function boot() {
    enhanceDates();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (!SLAuth.loggedIn()) return;
    $('loginScreen').classList.add('hidden'); $('app').classList.remove('hidden');
    const businessType = account().businessType || 'general-retail';
    $('industrySetupHint').textContent = t('products.industryHint', { business: window.StockLedgerBusinessTypes.labelFor(businessType) });
    bind();
    menuMode = localStorage.getItem('sl_menu_mode_v1') === 'grid' ? 'grid' : 'list'; menuOpen = menuMode === 'grid'; applyTheme(); syncMenuView();
    document.dispatchEvent(new CustomEvent('sl:ready'));
    handlePaymentReturn();
  }
  applyTheme();
  const start = () => SLAuth.ready.then(boot);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

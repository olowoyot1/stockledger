'use strict';
const crypto = require('node:crypto');

// In-memory stand-in for Supabase's PostgREST API (unique constraints, filters, upserts).
function makeFakeDb() {
  const tables = { dc_workspaces: [], dc_members: [], delite_cravings_state: [], dc_audit_logs: [], dc_rate_limits: [] };
  const unique = { dc_workspaces: ['username'], dc_members: ['username'], delite_cravings_state: ['id'], dc_audit_logs: [], dc_rate_limits: ['rate_key'] };
  let hook = null;
  let launchVoucherCount = 0;
  const voucherRedemptions = [];
  const fakeFetch = async (url, opts = {}) => {
    const u = new URL(url);
    const table = u.pathname.split('/').pop();
    const method = opts.method || 'GET';
    if (u.pathname.endsWith('/rpc/dc_create_workspace') && method === 'POST') {
      const args = JSON.parse(opts.body);
      if (launchClaimedCount === null) launchClaimedCount = tables.dc_workspaces.length;
      if (tables.dc_workspaces.some(r => r.username === args.p_username)) return respond(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
      const launchFree = launchClaimedCount < 100;
      if (launchFree) launchClaimedCount++;
      const row = { id: crypto.randomUUID(), username: args.p_username, business_name: args.p_business_name,
        business_type: args.p_business_type, pin_hash: args.p_pin_hash, plan: launchFree ? 'active' : 'trial',
        launch_free: launchFree, role: 'owner', created_at: new Date().toISOString(),
        trial_ends_at: new Date(Date.now() + 14 * 86400000).toISOString(), paid_until: null };
      tables.dc_workspaces.push(row);
      return respond(200, { workspace: structuredClone(row), launch_free: launchFree, remaining: Math.max(0, 100 - launchClaimedCount) });
    }
    if (u.pathname.endsWith('/rpc/dc_rate_limit') && method === 'POST') {
      const args = JSON.parse(opts.body), now = Date.now();
      let row = tables.dc_rate_limits.find(x => x.rate_key === args.p_key);
      if (args.p_reset) {
        tables.dc_rate_limits = tables.dc_rate_limits.filter(x => x.rate_key !== args.p_key);
        return { ok: true, status: 200, text: async () => '0' };
      }
      if (args.p_increment) {
        if (!row) { row = { rate_key: args.p_key, hits: 0, window_started_at: now }; tables.dc_rate_limits.push(row); }
        if (now - row.window_started_at >= args.p_window_seconds * 1000) { row.hits = 1; row.window_started_at = now; }
        else row.hits++;
        return { ok: true, status: 200, text: async () => String(row.hits) };
      }
      const count = row && now - row.window_started_at < args.p_window_seconds * 1000 ? row.hits : 0;
      return { ok: true, status: 200, text: async () => String(count) };
    }
    if (u.pathname.endsWith('/rpc/dc_redeem_subscription_voucher') && method === 'POST') {
      const args = JSON.parse(opts.body);
      const response = (body, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
      if (args.p_code !== 'STOCKLEDGER-36M-100') return response({ ok: false, reason: 'invalid' });
      if (voucherRedemptions.includes(args.p_workspace_id)) return response({ ok: false, reason: 'already_redeemed' });
      if (launchVoucherCount >= 100) return response({ ok: false, reason: 'exhausted' });
      const ws = tables.dc_workspaces.find(x => x.id === args.p_workspace_id);
      if (!ws) return response({ ok: false, reason: 'invalid' });
      const base = Math.max(Date.now(), Date.parse(ws.paid_until || '') || 0);
      const until = new Date(base); until.setUTCMonth(until.getUTCMonth() + 36);
      ws.plan = 'active'; ws.paid_until = until.toISOString(); ws.launch_free = false;
      voucherRedemptions.push(ws.id); launchVoucherCount++;
      return response({ ok: true, workspace: structuredClone(ws), months: 36, redeemed_count: launchVoucherCount });
    }
    const rows = tables[table];
    const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order'].includes(k));
    const match = r => filters.every(([k, v]) => String(r[k]) === v.replace(/^eq\./, ''));
    const respond = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
    const dup = () => respond(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
    if (hook) { const r = hook(method, table, u); if (r) return r; }
    if (method === 'GET') return respond(200, rows.filter(match).map(r => structuredClone(r)));
    if (method === 'DELETE') { tables[table] = rows.filter(r => !match(r)); return respond(204); }
    const body = JSON.parse(opts.body);
    const prefer = (opts.headers || {}).Prefer || '';
    if (method === 'PATCH') {
      const hit = rows.filter(match);
      for (const r of hit) {
        for (const k of unique[table]) if (k in body && rows.some(o => o !== r && o[k] === body[k])) return dup();
        Object.assign(r, body);
      }
      return prefer.includes('representation') ? respond(200, hit.map(r => structuredClone(r))) : respond(204);
    }
    if (method === 'POST') {
      const existing = rows.find(r => unique[table].every(k => r[k] === body[k]));
      if (existing && prefer.includes('merge-duplicates')) { Object.assign(existing, body); return respond(201, [structuredClone(existing)]); }
      if (unique[table].some(k => rows.some(r => r[k] === body[k]))) return dup();
      const row = { id: crypto.randomUUID(), plan: 'trial', role: 'owner', created_at: new Date().toISOString(),
        trial_ends_at: new Date(Date.now() + 14 * 86400000).toISOString(), paid_until: null, ...body };
      rows.push(row);
      return prefer.includes('representation') ? respond(201, [structuredClone(row)]) : respond(201);
    }
    return respond(405, {});
  };
  return { tables, fakeFetch, setHook: h => { hook = h; } };
}

module.exports = { makeFakeDb };

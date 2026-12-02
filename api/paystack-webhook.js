'use strict';
const crypto = require('node:crypto');

// Vercel must not parse the body: Paystack signs the exact raw request bytes.

function rawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(Buffer.from(chunk)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
module.exports = async function paystackWebhook(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'POST only' }); }
  try {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    const base = String(process.env.SUPABASE_URL || '').replace(new RegExp('/;
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret || !base || !key) return res.status(503).json({ error: 'Billing service is not configured.' });
    const raw = await rawBody(req);
    const signature = String(req.headers['x-paystack-signature'] || '');
    const expected = crypto.createHmac('sha512', secret).update(raw).digest('hex');
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Invalid webhook signature.' });
    const event = JSON.parse(raw.toString('utf8'));
    if (event.event !== 'charge.success') return res.status(200).json({ received: true, ignored: true });
    const reference = String(event.data?.reference || '');
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(reference)) return res.status(400).json({ error: 'Invalid reference.' });
    const verifiedResponse = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
      headers: { Authorization: 'Bearer ' + secret }, signal: AbortSignal.timeout(12000)
    });
    const verifiedPayload = await verifiedResponse.json().catch(() => ({}));
    const tx = verifiedPayload?.data;
    if (!verifiedResponse.ok || !verifiedPayload.status || tx?.status !== 'success' || tx.currency !== 'NGN') {
      return res.status(400).json({ error: 'Transaction verification failed.' });
    }
    const workspaceId = String(tx.metadata?.workspaceId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)) {
      return res.status(400).json({ error: 'Missing workspace metadata.' });
    }
    const rpc = await fetch(base + '/rest/v1/rpc/dc_activate_subscription', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_reference: reference, p_transaction_id: String(tx.id), p_workspace_id: workspaceId,
        p_amount_kobo: Number(tx.amount), p_paid_at: tx.paid_at || tx.transaction_date || new Date().toISOString() }),
      signal: AbortSignal.timeout(12000)
    });
    const result = await rpc.json().catch(() => ({}));
    if (!rpc.ok) {
      // A replay of an already applied reference is acknowledged only if the RPC
      // explicitly reports an already-paid transaction; all other errors retry.
      return res.status(409).json({ error: result.message || 'Subscription activation failed.' });
    }
    return res.status(200).json({ received: true, activated: true, result });
  } catch (e) {
    console.error('[paystack-webhook]', e?.message || e);
    return res.status(500).json({ error: 'Webhook processing failed.' });
  }
};
module.exports.config = { api: { bodyParser: false } };
), '');
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret || !base || !key) return res.status(503).json({ error: 'Billing service is not configured.' });
    const raw = await rawBody(req);
    const signature = String(req.headers['x-paystack-signature'] || '');
    const expected = crypto.createHmac('sha512', secret).update(raw).digest('hex');
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Invalid webhook signature.' });
    const event = JSON.parse(raw.toString('utf8'));
    if (event.event !== 'charge.success') return res.status(200).json({ received: true, ignored: true });
    const reference = String(event.data?.reference || '');
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(reference)) return res.status(400).json({ error: 'Invalid reference.' });
    const verifiedResponse = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
      headers: { Authorization: 'Bearer ' + secret }, signal: AbortSignal.timeout(12000)
    });
    const verifiedPayload = await verifiedResponse.json().catch(() => ({}));
    const tx = verifiedPayload?.data;
    if (!verifiedResponse.ok || !verifiedPayload.status || tx?.status !== 'success' || tx.currency !== 'NGN') {
      return res.status(400).json({ error: 'Transaction verification failed.' });
    }
    const workspaceId = String(tx.metadata?.workspaceId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)) {
      return res.status(400).json({ error: 'Missing workspace metadata.' });
    }
    const rpc = await fetch(base + '/rest/v1/rpc/dc_activate_subscription', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_reference: reference, p_transaction_id: String(tx.id), p_workspace_id: workspaceId,
        p_amount_kobo: Number(tx.amount), p_paid_at: tx.paid_at || tx.transaction_date || new Date().toISOString() }),
      signal: AbortSignal.timeout(12000)
    });
    const result = await rpc.json().catch(() => ({}));
    if (!rpc.ok) {
      // A replay of an already applied reference is acknowledged only if the RPC
      // explicitly reports an already-paid transaction; all other errors retry.
      return res.status(409).json({ error: result.message || 'Subscription activation failed.' });
    }
    return res.status(200).json({ received: true, activated: true, result });
  } catch (e) {
    console.error('[paystack-webhook]', e?.message || e);
    return res.status(500).json({ error: 'Webhook processing failed.' });
  }
};
module.exports.config = { api: { bodyParser: false } };

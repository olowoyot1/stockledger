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
    const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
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
      return res.status(409).json({ error: result.message || 'Subscription activation failed.' });
    }
    if ((tx.metadata?.autoRenew===true || tx.metadata?.autoRenew==='true') && tx.authorization?.reusable===true && tx.authorization?.authorization_code) {
      const workspace=await fetch(base+'/rest/v1/dc_workspaces?select=paid_until&id=eq.'+encodeURIComponent(workspaceId),{headers:{apikey:key,Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000)});
      const workspaceRows=await workspace.json().catch(()=>[]);
      const nextPaymentAt=workspaceRows?.[0]?.paid_until || new Date(Date.now()+30*86400000).toISOString();
      const saved=await fetch(base+'/rest/v1/dc_subscriptions?on_conflict=workspace_id',{
        method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
        body:JSON.stringify({workspace_id:workspaceId,customer_email:String(tx.customer?.email||''),authorization_code:String(tx.authorization.authorization_code),
          last4:String(tx.authorization.last4||''),brand:String(tx.authorization.brand||''),bank:String(tx.authorization.bank||''),
          exp_month:String(tx.authorization.exp_month||''),exp_year:String(tx.authorization.exp_year||''),amount_kobo:Number(tx.amount||0),
          next_payment_at:nextPaymentAt,status:'active',attempt_count:0,last_reference:reference,updated_at:new Date().toISOString()}),
        signal:AbortSignal.timeout(10000)
      });
      if(!saved.ok) return res.status(500).json({error:'Payment activated, but automatic renewal authorisation could not be saved. Webhook retry required.'});
    }
    return res.status(200).json({ received: true, activated: true, autoRenewSaved:!!tx.authorization?.reusable, result });
  } catch (e) {
    console.error('[paystack-webhook]', e?.message || e);
    return res.status(500).json({ error: 'Webhook processing failed.' });
  }
};
module.exports.config = { api: { bodyParser: false } };

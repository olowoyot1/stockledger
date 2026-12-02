'use strict';
const crypto=require('node:crypto');
const PRICE_PER_USER_KOBO=Number(process.env.STOCKLEDGER_PRICE_PER_USER_KOBO||150000);

module.exports=async function subscriptionRenewalCron(req,res){
  res.setHeader('Cache-Control','no-store');
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed.'});}
  try{
    const secret=process.env.CRON_SECRET, supplied=String(req.headers.authorization||'').replace(/^Bearer\\s+/i,'');
    if(!secret)return res.status(503).json({error:'CRON_SECRET is not configured.'});
    const a=Buffer.from(supplied),b=Buffer.from(secret);
    if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(401).json({error:'Unauthorized.'});
    const base=String(process.env.SUPABASE_URL||'').replace(/\\/$/,'');
    const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY, paystack=process.env.PAYSTACK_SECRET_KEY;
    if(!base||!key||!paystack)return res.status(503).json({error:'Supabase or Paystack is not configured.'});
    const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
    const now=new Date(), dueUrl=base+'/rest/v1/dc_subscriptions?select=workspace_id,customer_email,authorization_code,next_payment_at,attempt_count&status=eq.active&next_payment_at=lte.'+encodeURIComponent(now.toISOString())+'&limit=100';
    const dueResponse=await fetch(dueUrl,{headers,signal:AbortSignal.timeout(15000)}), due=await dueResponse.json().catch(()=>[]);
    if(!dueResponse.ok||!Array.isArray(due))throw new Error('Could not load subscriptions due for renewal.');
    const result={due:due.length,charged:0,failed:0,actionRequired:0,skipped:0};
    for(const sub of due){
      let currentReference='', paymentSucceeded=false;
      const wid=String(sub.workspace_id), claim=await fetch(base+'/rest/v1/dc_subscriptions?workspace_id=eq.'+encodeURIComponent(wid)+'&status=eq.active&next_payment_at=lte.'+encodeURIComponent(now.toISOString()),{
        method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify({status:'processing',updated_at:now.toISOString()}),signal:AbortSignal.timeout(10000)});
      const claimed=await claim.json().catch(()=>[]);
      if(!claim.ok||!Array.isArray(claimed)||!claimed.length){result.skipped++;continue;}
      try{
        const membersResponse=await fetch(base+'/rest/v1/dc_members?select=id&workspace_id=eq.'+encodeURIComponent(wid),{headers,signal:AbortSignal.timeout(10000)});
        const members=await membersResponse.json().catch(()=>[]);
        if(!membersResponse.ok||!Array.isArray(members))throw new Error('Could not calculate current workspace seats.');
        const amountKobo=PRICE_PER_USER_KOBO*(1+members.length), reference='SLR-'+crypto.randomUUID(); currentReference=reference;
        const payment=await fetch(base+'/rest/v1/dc_payments',{method:'POST',headers:{...headers,Prefer:'return=minimal'},body:JSON.stringify({
          reference,workspace_id:wid,amount_kobo:amountKobo,months:1,status:'pending',created_at:now.toISOString(),metadata:{autoRenew:true,renewal:true}
        }),signal:AbortSignal.timeout(10000)});
        if(!payment.ok)throw new Error('Could not create the renewal payment record.');
        const charge=await fetch('https://api.paystack.co/transaction/charge_authorization',{
          method:'POST',headers:{Authorization:'Bearer '+paystack,'Content-Type':'application/json'},
          body:JSON.stringify({authorization_code:sub.authorization_code,email:sub.customer_email,amount:amountKobo,currency:'NGN',reference,
            metadata:{workspaceId:wid,months:1,autoRenew:true,renewal:true,product:'StockLedger subscription'}}),
          signal:AbortSignal.timeout(15000)
        });
        const charged=await charge.json().catch(()=>({}));
        if(!charge.ok||!charged.status||charged.data?.status!=='success'){
          await fetch(base+'/rest/v1/dc_payments?reference=eq.'+encodeURIComponent(reference),{method:'PATCH',headers,body:JSON.stringify({status:'failed'}),signal:AbortSignal.timeout(10000)}).catch(()=>{});
          const attempts=Number(sub.attempt_count||0)+1, actionRequired=charged.data?.status==='send_otp';
          const status=actionRequired?'action_required':attempts>=5?'past_due':'active';
          await fetch(base+'/rest/v1/dc_subscriptions?workspace_id=eq.'+encodeURIComponent(wid),{method:'PATCH',headers,
            body:JSON.stringify({status,attempt_count:attempts,next_payment_at:new Date(Date.now()+86400000).toISOString(),
              last_error:String(charged.message||charged.data?.gateway_response||'Renewal declined').slice(0,250),updated_at:new Date().toISOString()}),
            signal:AbortSignal.timeout(10000)});
          if(actionRequired)result.actionRequired++;else result.failed++;
          continue;
        }
        paymentSucceeded=true;
        const verify=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(reference),{
          headers:{Authorization:'Bearer '+paystack},signal:AbortSignal.timeout(12000)});
        const verified=await verify.json().catch(()=>({})),tx=verified.data;
        if(!verify.ok||!verified.status||tx?.status!=='success'||String(tx.metadata?.workspaceId)!==wid||Number(tx.amount)!==amountKobo)
          throw new Error('Renewal payment verification failed.');
        const activation=await fetch(base+'/rest/v1/rpc/dc_activate_subscription',{method:'POST',headers,
          body:JSON.stringify({p_reference:reference,p_transaction_id:String(tx.id),p_workspace_id:wid,p_amount_kobo:amountKobo,
            p_paid_at:tx.paid_at||tx.transaction_date||new Date().toISOString()}),signal:AbortSignal.timeout(12000)});
        const activated=await activation.json().catch(()=>({}));
        if(!activation.ok) {
          const check=await fetch(base+'/rest/v1/dc_payments?select=status&reference=eq.'+encodeURIComponent(reference),{headers,signal:AbortSignal.timeout(10000)});
          const rows=await check.json().catch(()=>[]);
          if(!Array.isArray(rows)||rows[0]?.status!=='paid')throw new Error(activated.message||'Subscription activation failed.');
        }
        const workspace=await fetch(base+'/rest/v1/dc_workspaces?select=paid_until&id=eq.'+encodeURIComponent(wid),{headers,signal:AbortSignal.timeout(10000)});
        const workspaceRows=await workspace.json().catch(()=>[]);
        const next=workspaceRows?.[0]?.paid_until||new Date(Date.now()+30*86400000).toISOString();
        await fetch(base+'/rest/v1/dc_subscriptions?workspace_id=eq.'+encodeURIComponent(wid),{method:'PATCH',headers,
          body:JSON.stringify({status:'active',amount_kobo:amountKobo,next_payment_at:next,attempt_count:0,last_reference:reference,last_error:null,updated_at:new Date().toISOString()}),
          signal:AbortSignal.timeout(10000)});
        result.charged++;
      }catch(e){
        const attempts=Number(sub.attempt_count||0)+1,status=paymentSucceeded?'pending_activation':(attempts>=5?'past_due':'active');
        if(currentReference&&!paymentSucceeded) await fetch(base+'/rest/v1/dc_payments?reference=eq.'+encodeURIComponent(currentReference),{method:'PATCH',headers,body:JSON.stringify({status:'failed'}),signal:AbortSignal.timeout(10000)}).catch(()=>{});
        await fetch(base+'/rest/v1/dc_subscriptions?workspace_id=eq.'+encodeURIComponent(wid),{method:'PATCH',headers,
          body:JSON.stringify({status,attempt_count:attempts,next_payment_at:new Date(Date.now()+(paymentSucceeded?3600000:86400000)).toISOString(),
            last_error:String(e.message||'Renewal failed').slice(0,250),updated_at:new Date().toISOString()}),
          signal:AbortSignal.timeout(10000)}).catch(()=>{});
        result.failed++;
      }
    }
    return res.status(200).json({ok:true,...result});
  }catch(e){
    console.error('[subscription-renewal-cron]',e?.message||e);
    return res.status(500).json({error:'Subscription renewal job failed.'});
  }
};
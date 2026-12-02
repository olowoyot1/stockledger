'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const cron=require('../api/subscription-renewal-cron');
function response(){return {code:200,body:null,headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(x){this.body=x;return this;}};}
test('subscription renewal cron rejects invalid bearer credentials',async()=>{
  const old=process.env.CRON_SECRET;process.env.CRON_SECRET='cron-secret';
  try{const res=response();await cron({method:'GET',headers:{authorization:'Bearer invalid'}},res);assert.equal(res.code,401);}
  finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old;}
});
test('subscription renewal charges due authorisations and activates the verified payment',async()=>{
  const oldEnv={...process.env},oldFetch=global.fetch,calls=[];
  process.env.CRON_SECRET='cron-secret';process.env.SUPABASE_URL='https://example.supabase.co';
  process.env.SUPABASE_SECRET_KEY='service-role';process.env.PAYSTACK_SECRET_KEY='paystack-secret';
  const wid='12345678-1234-1234-1234-123456789012';
  global.fetch=async(url,options={})=>{
    const u=String(url),method=options.method||'GET';calls.push({url:u,method,body:options.body});
    if(u.includes('/dc_subscriptions?select='))return{ok:true,json:async()=>[{workspace_id:wid,customer_email:'owner@example.com',authorization_code:'AUTH_test',next_payment_at:'2026-12-01T00:00:00Z',attempt_count:0}]};
    if(u.includes('/dc_subscriptions?workspace_id=')&&method==='PATCH')return{ok:true,json:async()=>[{workspace_id:wid}]};
    if(u.includes('/dc_members?select='))return{ok:true,json:async()=>[{id:'member-1'}]};
    if(u.includes('/dc_payments')&&method==='POST')return{ok:true,json:async()=>[]};
    if(u.includes('/transaction/charge_authorization'))return{ok:true,json:async()=>({status:true,data:{status:'success'}})};
    if(u.includes('/transaction/verify/'))return{ok:true,json:async()=>({status:true,data:{id:987654,status:'success',currency:'NGN',amount:300000,reference:u.split('/').pop(),metadata:{workspaceId:wid},paid_at:'2026-12-02T04:00:00Z'}})};
    if(u.includes('/rpc/dc_activate_subscription'))return{ok:true,json:async()=>({ok:true,alreadyPaid:false,paidUntil:'2027-01-02T04:00:00Z'})};
    if(u.includes('/dc_workspaces?select=paid_until'))return{ok:true,json:async()=>[{paid_until:'2027-01-02T04:00:00Z'}]};
    return{ok:true,json:async()=>[]};
  };
  try{
    const res=response();await cron({method:'GET',headers:{authorization:'Bearer cron-secret'}},res);
    assert.equal(res.code,200);assert.equal(res.body.charged,1);
    const payment=JSON.parse(calls.find(x=>x.method==='POST'&&x.url.includes('/dc_payments')).body);
    assert.equal(payment.amount_kobo,300000);assert.equal(payment.months,1);
    const charge=JSON.parse(calls.find(x=>x.url.includes('/transaction/charge_authorization')).body);
    assert.equal(charge.authorization_code,'AUTH_test');assert.equal(charge.amount,300000);
    assert.ok(calls.some(x=>x.url.includes('/rpc/dc_activate_subscription')));
  }finally{
    global.fetch=oldFetch;
    for(const k of Object.keys(process.env))if(!(k in oldEnv))delete process.env[k];
    Object.assign(process.env,oldEnv);
  }
});
test('Vercel schedules the renewal cron daily',()=>{
  const config=require('../vercel.json');
  assert.ok(config.crons.some(x=>x.path==='/api/subscription-renewal-cron'&&x.schedule==='0 4 * * *'));
});
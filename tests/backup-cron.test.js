'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const cron=require('../api/backup-cron');
const { readFileSync }=require('node:fs');
const { join }=require('node:path');
function response(){return {code:200,body:null,headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(x){this.body=x;return this;}};}
test('backup cron rejects requests without the configured bearer secret',async()=>{
  const old=process.env.CRON_SECRET; process.env.CRON_SECRET='test-cron-secret';
  try{const res=response();await cron({method:'GET',headers:{authorization:'Bearer wrong'}},res);assert.equal(res.code,401);}
  finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old;}
});
test('backup cron snapshots workspace state and applies retention cleanup',async()=>{
  const oldEnv={...process.env}, oldFetch=global.fetch;
  process.env.CRON_SECRET='test-cron-secret';process.env.SUPABASE_URL='https://example.supabase.co';process.env.SUPABASE_SECRET_KEY='service-role';
  const calls=[];
  global.fetch=async(url,options={})=>{
    calls.push({url:String(url),method:options.method||'GET',body:options.body});
    if(String(url).includes('delite_cravings_state')) return {ok:true,json:async()=>[{id:'12345678-1234-1234-1234-123456789012',updated_at:'2026-12-01T00:00:00Z',data:{products:[]}}]};
    if(String(url).includes('dc_backups?on_conflict=')) return {ok:true};
    if(String(url).includes('dc_backups?snapshot_date=')) return {ok:true};
    throw new Error('Unexpected request');
  };
  try{
    const res=response();await cron({method:'GET',headers:{authorization:'Bearer test-cron-secret'}},res);
    assert.equal(res.code,200);assert.equal(res.body.workspacesBackedUp,1);
    assert.ok(calls.some(x=>x.method==='POST'&&x.url.includes('dc_backups')));
    assert.ok(calls.some(x=>x.method==='DELETE'&&x.url.includes('snapshot_date=lt.')));
    const body=JSON.parse(calls.find(x=>x.method==='POST').body);
    assert.equal(body[0].workspace_id,'12345678-1234-1234-1234-123456789012');
    assert.equal(body[0].checksum.length,64);
  }finally{
    global.fetch=oldFetch;
    for(const k of Object.keys(process.env))if(!(k in oldEnv))delete process.env[k];
    Object.assign(process.env,oldEnv);
  }
});
test('Vercel schedules the daily backup route',()=>{
  const config=JSON.parse(readFileSync(join(__dirname,'..','vercel.json'),'utf8'));
  assert.ok(config.crons.some(x=>x.path==='/api/backup-cron'&&x.schedule==='0 2 * * *'));
});
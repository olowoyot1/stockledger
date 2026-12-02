'use strict';
const crypto = require('node:crypto');

module.exports = async function backupCron(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET','POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Method not allowed.' }); }
  try {
    const cronSecret=process.env.CRON_SECRET;
    const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    if(!cronSecret) return res.status(503).json({error:'CRON_SECRET is not configured.'});
    const a=Buffer.from(supplied), b=Buffer.from(cronSecret);
    if(a.length!==b.length || !crypto.timingSafeEqual(a,b)) return res.status(401).json({error:'Unauthorized.'});

    const base=String(process.env.SUPABASE_URL||'').replace(/\/$/,'');
    const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!base || !key) return res.status(503).json({error:'Supabase backup service is not configured.'});
    const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
    const stateResponse=await fetch(base+'/rest/v1/delite_cravings_state?select=id,data,updated_at&limit=10000',{
      headers,signal:AbortSignal.timeout(20000)
    });
    const states=await stateResponse.json().catch(()=>[]);
    if(!stateResponse.ok || !Array.isArray(states)) throw new Error('Could not read workspace state for backup.');
    const snapshotDate=new Date().toISOString().slice(0,10);
    const snapshots=states.filter(x=>x && x.id && x.data && typeof x.data==='object').map(x=>({
      workspace_id:x.id,snapshot_date:snapshotDate,source_updated_at:x.updated_at||null,
      data:x.data,checksum:crypto.createHash('sha256').update(JSON.stringify(x.data)).digest('hex')
    }));
    if(snapshots.length){
      const save=await fetch(base+'/rest/v1/dc_backups?on_conflict=workspace_id,snapshot_date',{
        method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates,return=minimal'},
        body:JSON.stringify(snapshots),signal:AbortSignal.timeout(20000)
      });
      if(!save.ok) throw new Error('Could not save backup snapshots.');
    }
    const cutoff=new Date(Date.now()-90*86400000).toISOString().slice(0,10);
    const cleanup=await fetch(base+'/rest/v1/dc_backups?snapshot_date=lt.'+cutoff,{
      method:'DELETE',headers:{...headers,Prefer:'return=minimal'},signal:AbortSignal.timeout(20000)
    });
    if(!cleanup.ok) throw new Error('Backup saved but retention cleanup failed.');
    return res.status(200).json({ok:true,workspacesBackedUp:snapshots.length,snapshotDate,retentionDays:90});
  } catch(e) {
    console.error('[backup-cron]',e?.message||e);
    return res.status(500).json({error:'Scheduled backup failed.'});
  }
};
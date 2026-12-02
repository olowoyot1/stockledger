/* StockLedger — owner accounting and purchasing module. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const SL = () => window.StockLedger;
  const esc = x => SL().esc(x);
  const money = (x, currency='NGN') => SL().money(x, currency);
  const now = () => new Date().toISOString();
  const id = prefix => SL().uid(prefix);
  const read = (key, fallback = []) => SL().read(key, fallback);
  const write = (key, value) => SL().write(key, value);
  const monthStart = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-01'; };
  const records = key => Array.isArray(read(key, [])) ? read(key, []) : [];
  const byNewest = a => [...a].sort((x,y) => String(y.date || '').localeCompare(String(x.date || '')) || String(y.createdAt || '').localeCompare(String(x.createdAt || '')));
  const keys = () => SL().KEYS;
  const suppliers = () => records(keys().suppliers);
  const purchases = () => records(keys().purchases);
  const expenses = () => records(keys().expenses);
  const cashEntries = () => records(keys().cash);
  const transfers = () => records(keys().transfers);
  const adjustments = () => records(keys().adjustments);
  const batches = () => records(keys().batches);
  const accounts = () => records(keys().accounts);
  const journals = () => records(keys().journals);
  const supplierPayments = () => records(keys().supplierPayments);
  const posSales = () => records(keys().posSales);
  const bankReconciliations = () => records(keys().bankReconciliations);
  const products = () => records(keys().products);
  const DEFAULT_ACCOUNTS = [
    ['1000','Cash on Hand','asset','debit'],['1010','Bank','asset','debit'],['1100','Accounts Receivable','asset','debit'],['1150','Sales Clearing','asset','debit'],
    ['1200','Inventory','asset','debit'],['1300','Input VAT Recoverable','asset','debit'],['2000','Accounts Payable','liability','credit'],['2100','VAT Payable','liability','credit'],['3000',"Owner's Equity",'equity','credit'],
    ['4000','Sales Revenue','income','credit'],['4900','Inventory Gain','income','credit'],['5000','Cost of Goods Sold','expense','debit'],
    ['5100','Stock Loss','expense','debit'],['6000','Rent Expense','expense','debit'],['6010','Electricity Expense','expense','debit'],
    ['6020','Transport Expense','expense','debit'],['6030','Fuel Expense','expense','debit'],['6040','Wages Expense','expense','debit'],
    ['6050','Repairs Expense','expense','debit'],['6060','Packaging Expense','expense','debit'],['6070','Marketing Expense','expense','debit'],
    ['6080','Bank Charges','expense','debit'],['6090','Other Expense','expense','debit']
  ];
  function ensureAccounts() {
    const current=accounts(), byCode=new Set(current.map(a=>String(a.code)));
    let changed=false;
    DEFAULT_ACCOUNTS.forEach(([code,name,type,normal]) => { if(!byCode.has(code)) { current.push({id:'A'+code,code,name,type,normalBalance:normal,active:true,system:true}); changed=true; } });
    if(changed || !current.length) write(keys().accounts,current);
  }
  const accountByCode = code => accounts().find(a=>String(a.code)===String(code));
  const cashCode = method => /bank|pos/i.test(String(method||'')) ? '1010' : '1000';
  const expenseCode = category => ({Rent:'6000',Electricity:'6010',Transport:'6020',Fuel:'6030',Wages:'6040',Repairs:'6050',Packaging:'6060',Marketing:'6070','Bank charges':'6080'})[category] || '6090';
  const journalLine = (code,debit,credit,currency='NGN') => { const a=accountByCode(code); return {accountId:a?.id||'A'+code,accountCode:code,accountName:a?.name||code,debit:Number(debit||0),credit:Number(credit||0),currency}; };
  function upsertJournal(entry) {
    const all=journals(), index=all.findIndex(x=>x.id===entry.id);
    const old=index>=0?all[index]:null;
    const comparable=x=>JSON.stringify({date:x.date,description:x.description,lines:x.lines,status:x.status});
    if(old && comparable(old)===comparable(entry)) return false;
    entry.updatedAt=now(); entry.createdAt=old?.createdAt||entry.createdAt||now();
    if(index>=0) all[index]=entry; else all.push(entry);
    write(keys().journals,all); return true;
  }
  function postJournal(idValue,date,description,source,sourceId,branchId,lines) {
    const sums={};
    lines.forEach(l=>{const c=l.currency||'NGN';sums[c] ||= {d:0,c:0};sums[c].d+=Number(l.debit||0);sums[c].c+=Number(l.credit||0);});
    if(lines.length<2 || lines.every(l=>Number(l.debit||0)+Number(l.credit||0)<=0) || Object.values(sums).some(s=>Math.round(s.d*100)!==Math.round(s.c*100))) throw new Error('Journal entry is not balanced or has no value.');
    return upsertJournal({id:idValue,date,description,source,sourceId,branchId,status:'posted',lines,createdAt:now(),updatedAt:now()});
  }
  const activeBranch = () => SL().activeBranchId();
  const branchRecords = () => records(keys().branches);
  const inBranch = (rows, branch = activeBranch()) => rows.filter(x => x.branchId ? x.branchId === branch : branch === 'MAIN');
  const notify = msg => SL().toast(msg);
  const guard = () => SL().guard();
  const dateVal = id => $(id).value || SL().today();

  function renderBranches() {
    const list = branchRecords();
    $('activeBranchSelect').innerHTML = list.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('');
    $('activeBranchSelect').value = activeBranch();
    const branchOptions = list.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('');
    $('transferFromBranch').innerHTML = branchOptions; $('transferToBranch').innerHTML = branchOptions;
    $('transferFromBranch').value = activeBranch();
    $('transferToBranch').value = list.find(b => b.id !== activeBranch())?.id || '';
    $('branchList').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Branch</th><th>Stock records</th><th>Purchases</th><th>Expenses</th><th>Action</th></tr></thead><tbody>' +
      list.map(b => '<tr><td>' + esc(b.name) + '</td><td>' + Object.keys((read(keys().branchDays,{}) || {})[b.id] || {}).length + '</td><td>' + inBranch(purchases(),b.id).length + '</td><td>' + inBranch(expenses(),b.id).length + '</td><td>' + (b.id===activeBranch() ? '<b>Active</b>' : '<button class="btn branch-switch" type="button" data-branch="' + esc(b.id) + '">Switch</button>') + '</td></tr>').join('') +
      '</tbody></table></div>';
  }
  function supplierDueByCurrency(supplierId) {
    const due = {};
    inBranch(purchases()).filter(p => p.supplierId === supplierId && p.status === 'unpaid').forEach(p => {
      const currency = p.currency || 'NGN'; due[currency] = (due[currency] || 0) + Number(p.amount || 0);
    });
    inBranch(supplierPayments()).filter(p => p.supplierId === supplierId).forEach(p => {
      const currency = p.currency || 'NGN'; due[currency] = (due[currency] || 0) - Number(p.amount || 0);
    });
    return Object.fromEntries(Object.entries(due).map(([currency, amount]) => [currency, Math.max(0, amount)]));
  }
  function renderSupplierPaymentCurrencies() {
    const supplierId = $('supplierPayee').value, due = supplierDueByCurrency(supplierId);
    const options = Object.entries(due).filter(([, amount]) => amount > 0.005)
      .map(([currency]) => '<option value="' + esc(currency) + '">' + esc(currency) + '</option>').join('');
    $('supplierPaymentCurrency').innerHTML = options || '<option value="">No outstanding balance</option>';
    $('supplierPaymentCurrency').disabled = !options;
    const currency = $('supplierPaymentCurrency').value, amount = due[currency] || 0;
    $('supplierPaymentBalance').textContent = currency ? 'Outstanding balance: ' + money(amount, currency) : 'No outstanding supplier balance in this branch.';
    $('supplierPaymentAmount').setAttribute('max', amount > 0 ? String(amount) : '');
  }
  function renderSuppliers() {
    const list = suppliers();
    const supplierOptions = '<option value="">Choose supplier</option>' + list.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('');
    $('purchaseSupplier').innerHTML = supplierOptions; $('supplierPayee').innerHTML = supplierOptions;
    $('supplierList').innerHTML = list.length ? '<div class="table-wrap"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Balance</th></tr></thead><tbody>' +
      list.map(s => {
        const dueText = Object.entries(supplierDueByCurrency(s.id)).filter(([, amount]) => amount > 0.005)
          .map(([currency, amount]) => money(amount, currency)).join(' · ') || money(0);
        return '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.phone || '') + '</td><td>' + dueText + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">No suppliers added yet.</p>';
    renderSupplierPaymentCurrencies();
  }
  function renderProductOptions() {
    const ps = products();
    const options = '<option value="">Choose product</option>' + ps.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + ' (' + esc(p.baseUnit || 'Piece') + ')</option>').join('');
    $('purchaseProduct').innerHTML = options; $('transferProduct').innerHTML = options; $('countProduct').innerHTML = options;
    updateUnits(); updateTransferUnits(); updateCountUnit();
  }
  function updatePurchaseUnitCostSuggestion() {
    if ($('purchaseUnitCost').dataset.manual === 'true') return;
    const p = products().find(x => String(x.id) === String($('purchaseProduct').value));
    const factor = Number($('purchaseUnit').selectedOptions[0]?.dataset.factor || 1);
    $('purchaseUnitCost').value = String(Number(p?.costPrice || 0) * factor);
  }
  function updateUnits() {
    const p = products().find(x => String(x.id) === String($('purchaseProduct').value));
    const units = Array.isArray(p?.units) && p.units.length ? p.units : [{name:p?.baseUnit || 'Piece',factor:1}];
    $('purchaseUnit').innerHTML = units.map(u => '<option value="' + esc(u.name) + '" data-factor="' + Number(u.factor || 1) + '">' + esc(u.name) + ' (' + Number(u.factor || 1) + ' ' + esc(p?.baseUnit || 'base units') + ')</option>').join('');
    $('purchaseUnitCost').dataset.manual = 'false';
    updatePurchaseUnitCostSuggestion();
  }
  function updateTransferUnits() {
    const p = products().find(x => String(x.id) === String($('transferProduct').value));
    const units = Array.isArray(p?.units) && p.units.length ? p.units : [{name:p?.baseUnit || 'Piece',factor:1}];
    $('transferUnit').innerHTML = units.map(u => '<option value="' + esc(u.name) + '" data-factor="' + Number(u.factor || 1) + '">' + esc(u.name) + ' (' + Number(u.factor || 1) + ' ' + esc(p?.baseUnit || 'base units') + ')</option>').join('');
  }
  function updateCountUnit() {
    const p = products().find(x => String(x.id) === String($('countProduct').value));
    $('countBaseUnit').textContent = p?.baseUnit || 'base unit';
  }
  function renderInventoryTables() {
    $('transferTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>From</th><th>To</th><th>Qty</th></tr></thead><tbody>' +
      (byNewest(transfers().filter(x=>x.fromBranchId===activeBranch() || x.toBranchId===activeBranch())).slice(0,30).map(x => '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.name)+'</td><td>'+esc(branchRecords().find(b=>b.id===x.fromBranchId)?.name||'')+'</td><td>'+esc(branchRecords().find(b=>b.id===x.toBranchId)?.name||'')+'</td><td>'+Number(x.qty||0)+' '+esc(x.unit||'')+'</td></tr>').join('') || '<tr><td colspan="5" class="muted">No transfers recorded.</td></tr>') + '</tbody></table></div>';
    $('adjustmentTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>Counted</th><th>Reason</th></tr></thead><tbody>' +
      (byNewest(inBranch(adjustments())).slice(0,30).map(x => '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.name)+'</td><td>'+Number(x.qty||0)+' '+esc(x.unit||'')+'</td><td>'+esc(x.reason||'')+'</td></tr>').join('') || '<tr><td colspan="4" class="muted">No stock counts recorded.</td></tr>') + '</tbody></table></div>';
    const todayDate = SL().today(), expiring = inBranch(batches()).filter(x=>x.expiryDate&&Number(x.remainingBaseQty??x.baseQty)>0).sort((a,b)=>String(a.expiryDate).localeCompare(String(b.expiryDate)));
    const daysLeft = date => Math.ceil((new Date(date+'T00:00:00').getTime()-new Date(todayDate+'T00:00:00').getTime())/86400000);
    const overdue = expiring.filter(x=>daysLeft(x.expiryDate)<0).length, soon = expiring.filter(x=>daysLeft(x.expiryDate)>=0 && daysLeft(x.expiryDate)<=30).length;
    $('expirySummary').textContent = overdue+' expired · '+soon+' expiring in 30 days';
    $('batchTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Product</th><th>Batch</th><th>Received</th><th>Remaining (base units)</th><th>Expiry</th><th>Status</th></tr></thead><tbody>' +
      (expiring.map(x => { const left=daysLeft(x.expiryDate), status=left<0?'Expired':left<=30?'Expiring soon':'In date'; return '<tr><td>'+esc(x.name)+'</td><td>'+esc(x.batchNumber||'—')+'</td><td>'+Number(x.qty||0)+' '+esc(x.unit||'')+'</td><td>'+Number(x.remainingBaseQty??x.baseQty??0)+'</td><td>'+esc(x.expiryDate)+'</td><td>'+status+'</td></tr>'; }).join('') || '<tr><td colspan="6" class="muted">No batch expiry dates registered.</td></tr>') + '</tbody></table></div>';
  }
  function renderTables() {
    $('purchaseTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Supplier</th><th>Product</th><th>Qty</th><th>Total</th><th>Status</th><th>Reference</th></tr></thead><tbody>' +
      (byNewest(inBranch(purchases())).slice(0,100).map(p => '<tr><td>' + esc(p.date) + '</td><td>' + esc(suppliers().find(s=>s.id===p.supplierId)?.name || '—') + '</td><td>' + esc(p.name) + '</td><td>' + Number(p.qty || 0) + ' ' + esc(p.unit || '') + '</td><td>' + money(p.amount,p.currency||'NGN') + '</td><td>' + esc(p.status) + '</td><td>' + esc(p.reference || '') + '</td></tr>').join('') || '<tr><td colspan="7" class="muted">No purchases recorded.</td></tr>') + '</tbody></table></div>';
    $('expenseTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>Method</th></tr></thead><tbody>' +
      (byNewest(inBranch(expenses())).slice(0,100).map(e => '<tr><td>' + esc(e.date) + '</td><td>' + esc(e.category) + '</td><td>' + esc(e.name) + '</td><td>' + money(e.amount,e.currency||'NGN') + '</td><td>' + esc(e.paymentMethod || '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">No expenses recorded.</td></tr>') + '</tbody></table></div>';
    $('cashTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Direction</th><th>Description</th><th>Amount</th><th>Account</th></tr></thead><tbody>' +
      (byNewest(inBranch(cashEntries())).slice(0,100).map(e => '<tr><td>' + esc(e.date) + '</td><td>' + (e.direction === 'in' ? 'Money in' : 'Money out') + '</td><td>' + esc(e.name) + '</td><td>' + money(e.amount,e.currency||'NGN') + '</td><td>' + esc(e.paymentMethod || '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">No cashbook entries recorded.</td></tr>') + '</tbody></table></div>';
  }
  function syncSalesJournals() {
    const branchId=activeBranch();
    const allDays=SL().getBranchDays(branchId);
    const ps=products(), wanted=new Set();
    Object.entries(allDays || {}).forEach(([date,day]) => {
      if(!Array.isArray(day?.rows)) return;
      const grouped={};
      day.rows.forEach(row => {
        const available=Number(row.opening||0)+Number(row.added||0)+Number(row.transferIn||0)+Number(row.adjustmentIn||0);
        const closing=Math.min(Number(row.closing||0),available);
        const sold=Math.max(0,available-closing-Number(row.transferOut||0)-Number(row.adjustmentOut||0));
        const txQty=(row.transactions||[]).reduce((n,tx)=>n+Number(tx.baseQty||0),0);
        const sales=Number.isFinite(Number(row.salesTotal)) ? Number(row.salesTotal)+Math.max(0,sold-txQty)*Number(row.price||0) : sold*Number(row.price||0);
        const product=ps.find(p=>String(p.id)===String(row.id));
        const cogs=sold*Number(row.costPrice ?? product?.costPrice ?? 0);
        const currency=/^[A-Z]{3}$/.test(String(row.currency||''))?row.currency:'NGN';
        grouped[currency] ||= {sales:0,cogs:0};
        grouped[currency].sales+=sales; grouped[currency].cogs+=cogs;
      });
      Object.entries(grouped).forEach(([currency,totals]) => {
        const journalId='SALE-'+branchId+'-'+date+'-'+currency; wanted.add(journalId);
        if(!(totals.sales>0 || totals.cogs>0)) {
          const existing=journals().find(j=>j.id===journalId);
          if(existing && existing.status!=='void') upsertJournal({...existing,status:'void'});
          return;
        }
        const lines=[];
        if(totals.sales>0) lines.push(journalLine('1150',totals.sales,0,currency),journalLine('4000',0,totals.sales,currency));
        if(totals.cogs>0) lines.push(journalLine('5000',totals.cogs,0,currency),journalLine('1200',0,totals.cogs,currency));
        postJournal(journalId,date,'Daily sales and cost of goods sold','dailySales',date,branchId,lines);
      });
    });
    journals().filter(j=>j.source==='dailySales' && j.branchId===branchId && !wanted.has(j.id) && j.status!=='void')
      .forEach(j=>upsertJournal({...j,status:'void'}));
  }
  function syncCreditJournals() {
    const branchId=activeBranch(), debtorsList=records(keys().debtors), salesList=records(keys().credit), paymentList=records(keys().payments);
    debtorsList.filter(d=>(d.branchId||'MAIN')===branchId && Number(d.openingBalance||0)!==0).forEach(d=>{
      const balance=Number(d.openingBalance||0), abs=Math.abs(balance);
      const lines=balance>0 ? [journalLine('1100',abs,0,'NGN'),journalLine('3000',0,abs,'NGN')]
        : [journalLine('3000',abs,0,'NGN'),journalLine('1100',0,abs,'NGN')];
      postJournal('AR-OPEN-'+d.id,SL().today(),'Opening debtor balance — '+d.name,'openingReceivable',d.id,branchId,lines);
    });
    salesList.filter(s=>(s.branchId||'MAIN')===branchId).forEach(s=>{
      const amount=Number(s.total||0); if(!(amount>0)) return;
      const currency=/^[A-Z]{3}$/.test(String(s.currency||''))?s.currency:'NGN', tax=Number(s.taxAmount||0), net=Number(s.netAmount??(amount-tax));
      const lines=[journalLine('1100',amount,0,currency),journalLine('1150',0,net,currency)];
      if(tax>0) lines.push(journalLine('2100',0,tax,currency));
      postJournal('AR-SALE-'+s.id,s.date||SL().today(),'Credit sale — '+(debtorsList.find(d=>d.id===s.debtorId)?.name||'Customer'),'creditSale',s.id,branchId,lines);
    });
    paymentList.filter(p=>(p.branchId||'MAIN')===branchId && Number(p.amount||0)>0).forEach(p=>{
      const debtor=debtorsList.find(d=>d.id===p.debtorId);
      const currency=/^[A-Z]{3}$/.test(String(p.currency||''))?p.currency:'NGN';
      postJournal('AR-PAY-'+p.id,p.date||SL().today(),'Customer payment — '+(debtor?.name||'Customer'),'receivablePayment',p.id,branchId,
        [journalLine(cashCode(p.method),Number(p.amount),0,currency),journalLine('1100',0,Number(p.amount),currency)]);
    });
  }
  function syncPosJournals() {
    posSales().filter(s=>(s.branchId||'MAIN')===activeBranch() && Number(s.amount||0)>0).forEach(s=>{
      const currency=/^[A-Z]{3}$/.test(String(s.currency||''))?s.currency:'NGN';
      const net=Array.isArray(s.lines)?s.lines.reduce((n,l)=>n+Number(l.total||0),0):Number(s.subtotal||s.amount||0), tax=Number(s.taxAmount||0);
      const lines=[journalLine(cashCode(s.paymentMethod),Number(s.amount),0,currency),journalLine('1150',0,net,currency)];
      if(tax>0) lines.push(journalLine('2100',0,tax,currency));
      postJournal('POS-'+s.id,s.date||SL().today(),'POS receipt — '+(s.receiptNumber||s.id),'posSale',s.id,activeBranch(),lines);
    });
  }
  function parseStatementCsv(text) {
    const rows=[]; let row=[], value='', quoted=false;
    for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"'&&text[i+1]==='"'){value+='"';i++;}else if(ch==='"')quoted=false;else value+=ch;}
      else if(ch==='"')quoted=true;else if(ch===','){row.push(value);value='';}else if(ch==='\n'){row.push(value);rows.push(row);row=[];value='';}else if(ch!=='\r')value+=ch;}
    if(value.length||row.length){row.push(value);rows.push(row);}
    return rows.filter(r=>r.some(x=>String(x).trim()));
  }
  function renderBankReconciliation() {
    const rows=byNewest(inBranch(bankReconciliations())).slice(0,500), cash=inBranch(cashEntries()).filter(x=>/bank|pos/i.test(String(x.paymentMethod||'')));
    const matched=rows.filter(x=>x.status==='matched'), pending=rows.filter(x=>x.status!=='matched');
    const totals={};
    rows.forEach(x=>{const cur=x.currency||'NGN';totals[cur] ||= {statement:0,matched:0};totals[cur].statement+=(x.direction==='in'?1:-1)*Number(x.amount||0);if(x.status==='matched'){const book=cash.find(e=>e.id===x.matchedCashEntryId);if(book)totals[cur].matched+=(book.direction==='in'?1:-1)*Number(book.amount||0);}});
    $('bankReconciliationSummary').innerHTML=[['Statement lines',rows.length],['Matched',matched.length],['Unmatched',pending.length]].map(([a,b])=>'<div class="metric"><span>'+esc(a)+'</span><strong>'+esc(b)+'</strong></div>').join('')+
      Object.entries(totals).map(([cur,x])=>'<div class="metric"><span>'+esc(cur)+' statement net</span><strong>'+money(x.statement,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' matched net</span><strong>'+money(x.matched,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' difference</span><strong>'+money(x.statement-x.matched,cur)+'</strong></div>').join('');
    $('bankReconciliationTable').innerHTML='<div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th>Direction</th><th>Amount</th><th>Match</th></tr></thead><tbody>'+
      (rows.map(x=>{
        const options=cash.filter(e=>e.id===x.matchedCashEntryId || (e.direction===x.direction && (e.currency||'NGN')===(x.currency||'NGN') && Math.abs(Number(e.amount||0)-Number(x.amount||0))<0.01))
          .map(e=>'<option value="'+esc(e.id)+'"'+(e.id===x.matchedCashEntryId?' selected':'')+'>'+esc(e.date+' · '+e.name+' · '+money(e.amount,e.currency||'NGN'))+'</option>').join('');
        return '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.reference||'—')+'</td><td>'+esc(x.direction)+'</td><td>'+money(x.amount,x.currency||'NGN')+'</td><td>'+(x.status==='matched'?'<b>Matched</b>':'<select data-bank-match="'+esc(x.id)+'"><option value="">Choose cashbook entry</option>'+options+'</select><button type="button" class="btn btn-light bank-match-btn" data-id="'+esc(x.id)+'">Match</button>')+'</td></tr>';
      }).join('')||'<tr><td colspan="6" class="muted">Import a bank statement CSV to start reconciliation.</td></tr>')+'</tbody></table></div>';
  }
  async function importBankStatement() {
    if(!guard()) return;
    const file=$('bankStatementFile').files?.[0]; if(!file) return notify('Choose a bank statement CSV file.');
    if(file.size>5*1024*1024) return notify('Statement file exceeds 5 MB.');
    try{
      const parsed=parseStatementCsv(await file.text()), headers=(parsed.shift()||[]).map(x=>String(x).trim().toLowerCase());
      const idx={date:headers.findIndex(x=>x==='date'||x.includes('transaction date')),description:headers.findIndex(x=>x.includes('description')||x.includes('narration')),amount:headers.findIndex(x=>x==='amount'||x.includes('amount')),reference:headers.findIndex(x=>x.includes('reference')||x.includes('ref')),currency:headers.findIndex(x=>x.includes('currency'))};
      if(idx.date<0||idx.amount<0) throw new Error('CSV must include Date and Amount columns.');
      const existing=bankReconciliations(), cash=inBranch(cashEntries()).filter(x=>/bank|pos/i.test(String(x.paymentMethod||''))), stamp=now();
      let added=0;
      parsed.forEach((r,n)=>{
        const dateRaw=String(r[idx.date]||'').trim(), date=(()=>{const sep=dateRaw.includes('/')?'/':dateRaw.includes('.')?'.':'-';const parts=dateRaw.split(sep);if(parts.length===3&&parts[0].length===4)return parts[0]+'-'+parts[1].padStart(2,'0')+'-'+parts[2].padStart(2,'0');if(parts.length===3&&parts[2].length===4)return parts[2]+'-'+parts[1].padStart(2,'0')+'-'+parts[0].padStart(2,'0');const d=new Date(dateRaw);return Number.isNaN(d.getTime())?'':d.toISOString().slice(0,10);})();
        const amountRaw=String(r[idx.amount]||'').replace(/[₦$£€,\s]/g,'').replace(/^\((.*)\)$/,'-$1');
        const signed=Number(amountRaw); if(!date||!Number.isFinite(signed)||signed===0) return;
        const direction=signed>0?'in':'out', amount=Math.abs(signed), currency=idx.currency>=0&&/^[A-Z]{3}$/i.test(r[idx.currency]||'')?String(r[idx.currency]).toUpperCase():'NGN';
        const reference=idx.reference>=0?String(r[idx.reference]||'').trim():'', name=idx.description>=0?String(r[idx.description]||'').trim():'Bank statement line';
        const id='BANK-'+date+'-'+(reference||Math.round(amount*100)+'-'+n);
        const candidates=cash.filter(e=>e.direction===direction&&(e.currency||'NGN')===currency&&Math.abs(Number(e.amount||0)-amount)<0.01&&Math.abs((new Date(e.date+'T00:00:00')-new Date(date+'T00:00:00'))/86400000)<=5&&(!reference||!e.reference||String(e.reference)===reference));
        const old=existing.find(x=>x.id===id);
        const match=old?.matchedCashEntryId ? old.matchedCashEntryId : (candidates.length===1?candidates[0].id:'');
        const record={id,kind:'bankReconciliation',date,branchId:activeBranch(),statementName:file.name,name,reference,amount,currency,direction,status:match?'matched':'pending',matchedCashEntryId:match,createdAt:old?.createdAt||stamp,updatedAt:stamp};
        const at=existing.findIndex(x=>x.id===id); if(at>=0) existing[at]=record; else existing.push(record); added++;
      });
      if(!added) throw new Error('No valid statement lines found. Check the Date and Amount columns.');
      write(keys().bankReconciliations,existing); $('bankStatementFile').value=''; renderBankReconciliation(); notify(added+' bank statement line(s) imported.');
    }catch(e){notify(e.message||'Could not import statement.');}
  }
  function matchBankLine(idValue,cashId) {
    const list=bankReconciliations(), line=list.find(x=>x.id===idValue), cash=inBranch(cashEntries()).find(x=>x.id===cashId);
    if(!line||!cash||cash.direction!==line.direction||(cash.currency||'NGN')!==(line.currency||'NGN')||Math.abs(Number(cash.amount||0)-Number(line.amount||0))>=0.01) return notify('Selected cashbook entry does not match this statement line.');
    if(list.some(x=>x.matchedCashEntryId===cashId&&x.id!==idValue)) return notify('This cashbook entry is already matched.');
    line.matchedCashEntryId=cashId;line.status='matched';line.updatedAt=now();write(keys().bankReconciliations,list);renderBankReconciliation();
  }
  function renderAccounting() {
    $('accountTable').innerHTML='<div class="table-wrap"><table><thead><tr><th>Code</th><th>Account</th><th>Type</th></tr></thead><tbody>'+accounts().map(a=>'<tr><td>'+esc(a.code)+'</td><td>'+esc(a.name)+'</td><td>'+esc(a.type)+'</td></tr>').join('')+'</tbody></table></div>';
    const contra=accounts().filter(a=>a.active && !['1000','1010'].includes(a.code));
    $('cashContraAccount').innerHTML=contra.map(a=>'<option value="'+esc(a.code)+'">'+esc(a.code+' — '+a.name)+'</option>').join('');
    if(!$('cashContraAccount').value) $('cashContraAccount').value='3000';
    const accountOptions=accounts().filter(a=>a.active).map(a=>'<option value="'+esc(a.code)+'">'+esc(a.code+' — '+a.name)+'</option>').join('');
    $('manualJournalDebit').innerHTML=accountOptions; $('manualJournalCredit').innerHTML=accountOptions;
    if(!$('manualJournalDebit').value) $('manualJournalDebit').value='1000';
    if(!$('manualJournalCredit').value) $('manualJournalCredit').value='3000';
    const start=$('plFrom').value || monthStart(), end=$('plTo').value || SL().today();
    const entries=inBranch(journals()).filter(j=>j.status!=='void' && j.date>=start && j.date<=end);
    const sums={};
    entries.forEach(j=>j.lines.forEach(line=>{
      const a=accounts().find(x=>x.id===line.accountId); if(!a) return;
      const cur=line.currency||'NGN'; sums[cur] ||= {income:0,expenses:0,cogs:0};
      if(a.type==='income') sums[cur].income += Number(line.credit||0)-Number(line.debit||0);
      if(a.type==='expense') { const value=Number(line.debit||0)-Number(line.credit||0); sums[cur].expenses+=value; if(a.code==='5000') sums[cur].cogs+=value; }
    }));
    $('plSummary').innerHTML=Object.entries(sums).map(([cur,s])=>'<div class="metric"><span>'+cur+' revenue</span><strong>'+money(s.income,cur)+'</strong></div><div class="metric"><span>'+cur+' cost of sales</span><strong>'+money(s.cogs,cur)+'</strong></div><div class="metric"><span>'+cur+' gross profit</span><strong>'+money(s.income-s.cogs,cur)+'</strong></div><div class="metric"><span>'+cur+' net profit</span><strong>'+money(s.income-s.expenses,cur)+'</strong></div>').join('') || '<p class="muted">No posted journal activity in this date range.</p>';
    const vat={};
    [...inBranch(posSales()),...inBranch(records(keys().credit))].filter(s=>s.date>=start&&s.date<=end).forEach(s=>{const cur=s.currency||'NGN';vat[cur] ||= {output:0,input:0};vat[cur].output+=Number(s.taxAmount||0);});
    inBranch(purchases()).filter(p=>p.date>=start&&p.date<=end).forEach(p=>{const cur=p.currency||'NGN';vat[cur] ||= {output:0,input:0};vat[cur].input+=Number(p.taxAmount||0);});
    $('vatSummary').innerHTML=Object.entries(vat).map(([cur,x])=>'<div class="metric"><span>'+esc(cur)+' output VAT</span><strong>'+money(x.output,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' input VAT</span><strong>'+money(x.input,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' net VAT payable / credit</span><strong>'+money(x.output-x.input,cur)+'</strong></div>').join('')||'<p class="muted">No VAT transactions in this date range.</p>';
    const cashFlow={};
    entries.forEach(j=>j.lines.forEach(line=>{
      if(!['1000','1010'].includes(String(line.accountCode))) return;
      const cur=line.currency||'NGN';cashFlow[cur] ||= {inflow:0,outflow:0};
      cashFlow[cur].inflow+=Number(line.debit||0);cashFlow[cur].outflow+=Number(line.credit||0);
    }));
    $('cashFlowSummary').innerHTML=Object.entries(cashFlow).map(([cur,x])=>'<div class="metric"><span>'+esc(cur)+' cash inflows</span><strong>'+money(x.inflow,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' cash outflows</span><strong>'+money(x.outflow,cur)+'</strong></div><div class="metric"><span>'+esc(cur)+' net cash movement</span><strong>'+money(x.inflow-x.outflow,cur)+'</strong></div>').join('') || '<p class="muted">No cash or bank movements posted in this date range.</p>';
    const consolidated={};
    journals().filter(j=>j.status!=='void' && j.date>=start && j.date<=end).forEach(j=>{
      const branchId=j.branchId||'MAIN';
      j.lines.forEach(line=>{
        const a=accounts().find(x=>x.id===line.accountId); if(!a) return;
        const cur=line.currency||'NGN', key=branchId+'|'+cur;
        consolidated[key] ||= {branchId,currency:cur,revenue:0,cogs:0,expenses:0};
        const s=consolidated[key], debit=Number(line.debit||0), credit=Number(line.credit||0);
        if(a.type==='income') s.revenue+=credit-debit;
        if(a.type==='expense') { const value=debit-credit; if(a.code==='5000') s.cogs+=value; else s.expenses+=value; }
      });
    });
    const branchRows=Object.values(consolidated), totalsByCurrency={};
    branchRows.forEach(x=>{const t=totalsByCurrency[x.currency] ||= {revenue:0,cogs:0,expenses:0};t.revenue+=x.revenue;t.cogs+=x.cogs;t.expenses+=x.expenses;});
    $('branchPerformance').innerHTML='<div class="table-wrap"><table><thead><tr><th>Branch</th><th>Currency</th><th>Revenue</th><th>COGS</th><th>Gross profit</th><th>Other expenses</th><th>Net profit</th></tr></thead><tbody>'+
      branchRows.map(x=>'<tr><td>'+esc(branchRecords().find(b=>b.id===x.branchId)?.name||x.branchId)+'</td><td>'+esc(x.currency)+'</td><td>'+money(x.revenue,x.currency)+'</td><td>'+money(x.cogs,x.currency)+'</td><td>'+money(x.revenue-x.cogs,x.currency)+'</td><td>'+money(x.expenses,x.currency)+'</td><td>'+money(x.revenue-x.cogs-x.expenses,x.currency)+'</td></tr>').join('')+
      '</tbody><tfoot>'+Object.entries(totalsByCurrency).map(([cur,t])=>'<tr><th colspan="2">Total '+esc(cur)+'</th><th>'+money(t.revenue,cur)+'</th><th>'+money(t.cogs,cur)+'</th><th>'+money(t.revenue-t.cogs,cur)+'</th><th>'+money(t.expenses,cur)+'</th><th>'+money(t.revenue-t.cogs-t.expenses,cur)+'</th></tr>').join('')+'</tfoot></table></div>';
    const trial={};
    entries.forEach(j=>j.lines.forEach(line=>{
      const key=line.accountId+'|'+(line.currency||'NGN'); trial[key] ||= {accountId:line.accountId,code:line.accountCode,name:line.accountName,currency:line.currency||'NGN',debit:0,credit:0};
      trial[key].debit+=Number(line.debit||0); trial[key].credit+=Number(line.credit||0);
    }));
    $('trialBalance').innerHTML='<div class="table-wrap"><table><thead><tr><th>Code</th><th>Account</th><th>Currency</th><th>Debit</th><th>Credit</th></tr></thead><tbody>'+Object.values(trial).map(x=>'<tr><td>'+esc(x.code)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.currency)+'</td><td>'+money(x.debit,x.currency)+'</td><td>'+money(x.credit,x.currency)+'</td></tr>').join('')+'</tbody></table></div>';
    const bs={};
    inBranch(journals()).filter(j=>j.status!=='void' && j.date<=end).forEach(j=>j.lines.forEach(line=>{
      const a=accounts().find(x=>x.id===line.accountId); if(!a) return;
      const cur=line.currency||'NGN'; bs[cur] ||= {assets:0,liabilities:0,equity:0,income:0,expenses:0};
      const debit=Number(line.debit||0), credit=Number(line.credit||0);
      if(a.type==='asset') bs[cur].assets += debit-credit;
      else if(a.type==='liability') bs[cur].liabilities += credit-debit;
      else if(a.type==='equity') bs[cur].equity += credit-debit;
      else if(a.type==='income') bs[cur].income += credit-debit;
      else if(a.type==='expense') bs[cur].expenses += debit-credit;
    }));
    $('balanceSheetDate').textContent='As at '+end;
    $('balanceSheet').innerHTML=Object.entries(bs).map(([cur,x])=>{
      const equity=x.equity+x.income-x.expenses, difference=x.assets-x.liabilities-equity;
      return '<div class="table-wrap"><table><thead><tr><th>'+cur+' position</th><th>Amount</th></tr></thead><tbody>'+
        '<tr><td>Assets</td><td>'+money(x.assets,cur)+'</td></tr><tr><td>Liabilities</td><td>'+money(x.liabilities,cur)+'</td></tr>'+
        '<tr><td>Owner equity + retained profit</td><td>'+money(equity,cur)+'</td></tr><tr><th>Liabilities + equity</th><th>'+money(x.liabilities+equity,cur)+'</th></tr>'+
        '<tr><td>Balance check</td><td>'+money(difference,cur)+'</td></tr></tbody></table></div>';
    }).join('') || '<p class="muted">No balance sheet activity in this period.</p>';
    $('journalTable').innerHTML='<div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Source</th><th>Lines</th><th>Debit</th></tr></thead><tbody>'+byNewest(entries).slice(0,100).map(j=>'<tr><td>'+esc(j.date)+'</td><td>'+esc(j.description)+'</td><td>'+esc(j.source||'manual')+'</td><td>'+j.lines.length+'</td><td>'+money(j.lines.reduce((n,l)=>n+Number(l.debit||0),0))+'</td></tr>').join('')+'</tbody></table></div>';
  }
  function renderSummary() {
    const start = monthStart();
    const ps = inBranch(purchases()).filter(x => x.date >= start && x.status !== 'void');
    const es = inBranch(expenses()).filter(x => x.date >= start && x.status !== 'void');
    const cs = inBranch(cashEntries()).filter(x => x.date >= start && x.status !== 'void');
    const totals=(rows,fn)=>{const out={};rows.forEach(x=>{const cur=x.currency||'NGN';out[cur]=(out[cur]||0)+fn(x);});return Object.entries(out).map(([cur,v])=>money(v,cur)).join(' · ')||money(0);};
    $('finPurchases').textContent = totals(ps,x=>Number(x.amount||0));
    $('finExpenses').textContent = totals(es,x=>Number(x.amount||0));
    $('finCashNet').textContent = totals(cs,x=>(x.direction==='in'?1:-1)*Number(x.amount||0));
    const payables=[...inBranch(purchases()).filter(x=>x.status==='unpaid'),...inBranch(supplierPayments()).map(x=>({...x,amount:-Number(x.amount||0)}))];
    const dueBy={};payables.forEach(x=>{const cur=x.currency||'NGN';dueBy[cur]=(dueBy[cur]||0)+Number(x.amount||0);});
    $('finPayables').textContent = Object.entries(dueBy).filter(([,v])=>v>0.005).map(([cur,v])=>money(v,cur)).join(' · ')||money(0);
  }
  function render() {
    if (!$('finance') || !SL()) return;
    const owner = SL().account()?.role !== 'staff';
    ['branchForm','supplierForm','purchaseForm','expenseForm','cashForm','transferForm','stockCountForm','supplierPaymentForm','manualJournalForm'].forEach(id => { const form=$(id); if(form) form.querySelectorAll('input,select,button').forEach(x=>x.disabled=!owner); });
    if (owner) { ensureAccounts(); syncSalesJournals(); syncCreditJournals(); syncPosJournals(); }
    renderBranches(); renderSuppliers(); renderProductOptions(); renderTables(); renderInventoryTables(); renderBankReconciliation(); renderSummary(); renderAccounting();
  }
  function bind() {
    if (!$('finance') || $('finance').dataset.bound) return;
    $('finance').dataset.bound = '1';
    ['purchaseDate','expenseDate','cashDate','supplierPaymentDate','manualJournalDate'].forEach(id => { $(id).value = SL().today(); });
    $('plFrom').value = monthStart(); $('plTo').value = SL().today();
    $('runPLBtn').addEventListener('click', renderAccounting);
    $('importBankStatementBtn').disabled=!['owner','superadmin'].includes(SL().account()?.role);
    $('bankStatementFile').disabled=!['owner','superadmin'].includes(SL().account()?.role);
    $('importBankStatementBtn').addEventListener('click', importBankStatement);
    $('bankReconciliationTable').addEventListener('click', e=>{
      const btn=e.target.closest('.bank-match-btn'); if(!btn) return;
      const select=$('bankReconciliationTable').querySelector('select[data-bank-match="'+btn.dataset.id+'"]');
      if(select?.value) matchBankLine(btn.dataset.id,select.value);
    });
    if (!branchRecords().length) {
      write(keys().branches, [{ id: 'MAIN', name: 'Main Branch', createdAt: now(), updatedAt: now() }]);
    }
    $('activeBranchSelect').addEventListener('change', e => { SL().setActiveBranch(e.target.value); render(); });
    $('branchForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const name=$('branchName').value.trim(); if(!name) return;
      const list=branchRecords();
      if(list.some(x=>x.name.toLowerCase()===name.toLowerCase())) return notify('A branch with that name already exists.');
      list.push({id:id('BR'),name,createdAt:now(),updatedAt:now()});
      write(keys().branches,list); e.target.reset(); render(); notify('Branch added. Select it from the branch selector.');
    });
    $('branchList').addEventListener('click', e => {
      const btn=e.target.closest('.branch-switch'); if(!btn) return;
      SL().setActiveBranch(btn.dataset.branch); render();
    });
    $('supplierForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const name=$('supplierName').value.trim(); if(!name) return;
      const all=suppliers(); all.push({id:id('SUP'),name,phone:$('supplierPhone').value.trim(),address:$('supplierAddress').value.trim(),createdAt:now(),updatedAt:now()});
      write(keys().suppliers,all); e.target.reset(); render(); notify('Supplier saved.');
    });
    $('manualJournalForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const debit=$('manualJournalDebit').value, credit=$('manualJournalCredit').value, amount=Number($('manualJournalAmount').value);
      if(!debit || !credit || debit===credit || !(amount>0)) return notify('Choose two different accounts and enter a positive amount.');
      const stamp=now(), date=dateVal('manualJournalDate'), currency=$('manualJournalCurrency').value, journalId=id('JRN');
      try {
        postJournal(journalId,date,$('manualJournalDescription').value.trim(),'manual',journalId,activeBranch(),
          [journalLine(debit,amount,0,currency),journalLine(credit,0,amount,currency)]);
        e.target.reset(); $('manualJournalDate').value=SL().today(); render(); notify('Balanced journal posted.');
      } catch(err) { notify(err.message || 'Could not post journal.'); }
    });
    $('supplierPayee').addEventListener('change', renderSupplierPaymentCurrencies);
    $('supplierPaymentCurrency').addEventListener('change', renderSupplierPaymentCurrencies);
    $('supplierPaymentForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const supplier=suppliers().find(s=>s.id===$('supplierPayee').value), amount=Number($('supplierPaymentAmount').value);
      const currency=$('supplierPaymentCurrency').value || 'NGN';
      if(!supplier || !(amount>0)) return notify('Choose a supplier and enter a payment amount.');
      const due=supplierDueByCurrency(supplier.id)[currency] || 0;
      if(!(due>0.005)) return notify('This supplier has no outstanding balance in '+currency+'.');
      if(amount>due+0.005) return notify('Payment exceeds this supplier’s outstanding balance of '+money(due,currency)+'.');
      const stamp=now(), method=$('supplierPaymentMethod').value, record={id:id('SPAY'),kind:'supplierPayment',date:dateVal('supplierPaymentDate'),branchId:activeBranch(),supplierId:supplier.id,name:supplier.name,amount,currency,paymentMethod:method,reference:$('supplierPaymentRef').value.trim(),status:'paid',createdAt:stamp,updatedAt:stamp};
      const all=supplierPayments(); all.push(record); write(keys().supplierPayments,all);
      const cash=cashEntries(); cash.push({id:id('CASH'),kind:'cash',date:record.date,branchId:activeBranch(),name:'Supplier payment — '+supplier.name,amount,currency,direction:'out',paymentMethod:method,reference:record.reference,sourceId:record.id,createdAt:stamp,updatedAt:stamp}); write(keys().cash,cash);
      const lines=[journalLine('2000',amount,0,currency),journalLine(cashCode(method),0,amount,currency)];
      postJournal('SPAY-'+record.id,record.date,'Supplier payment — '+supplier.name,'supplierPayment',record.id,activeBranch(),lines);
      e.target.reset(); $('supplierPaymentDate').value=SL().today(); render(); notify('Supplier payment recorded and payable reduced.');
    });
    $('purchaseProduct').addEventListener('change', updateUnits);
    $('purchaseUnit').addEventListener('change', updatePurchaseUnitCostSuggestion);
    $('purchaseUnitCost').addEventListener('input', () => { $('purchaseUnitCost').dataset.manual = 'true'; });
    $('transferProduct').addEventListener('change', updateTransferUnits);
    $('countProduct').addEventListener('change', updateCountUnit);
    $('purchaseForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      if (dateVal('purchaseDate') !== SL().today()) return notify('For accurate stock balances, record stock receipts using today’s date. Enter older supplier invoices as expenses or contact support for a backdated adjustment.');
      const p=products().find(x=>String(x.id)===String($('purchaseProduct').value));
      const supplier=suppliers().find(x=>String(x.id)===String($('purchaseSupplier').value));
      const qty=Number($('purchaseQty').value), unit=$('purchaseUnit').value;
      const factor=Number($('purchaseUnit').selectedOptions[0]?.dataset.factor || 0), unitCost=Number($('purchaseUnitCost').value);
      if(!p||!supplier||!(qty>0)||!(factor>0)||!(unitCost>=0)) return notify('Complete the supplier, product, quantity and cost fields.');
      const total=qty*unitCost, taxAmount=Math.max(0,Number($('purchaseTaxAmount').value||0)), grossTotal=total+taxAmount, baseQty=qty*factor, stamp=now(), status=$('purchaseStatus').value;
      const batchNumber=$('purchaseBatchNumber').value.trim(), expiryDate=$('purchaseExpiryDate').value;
      const record={id:id('PUR'),kind:'purchase',date:dateVal('purchaseDate'),branchId:activeBranch(),supplierId:supplier.id,productId:p.id,name:p.name,qty,unit,baseQty,unitCost,amount:grossTotal,inventoryAmount:total,taxAmount,currency:p.currency||'NGN',status,paymentMethod:$('purchaseMethod').value,reference:$('purchaseRef').value.trim(),batchNumber,expiryDate,createdAt:stamp,updatedAt:stamp,lines:[{productId:p.id,description:p.name,qty,unit,unitCost,total}]};
      const branchDaysBefore=SL().getBranchDays(activeBranch()), todayRow=branchDaysBefore[SL().today()]?.rows?.find(r=>String(r.id)===String(p.id));
      const previousDate=Object.keys(branchDaysBefore).filter(d=>d<SL().today() && branchDaysBefore[d]?.rows?.some(r=>String(r.id)===String(p.id))).sort().pop();
      const previousRow=previousDate ? branchDaysBefore[previousDate].rows.find(r=>String(r.id)===String(p.id)) : null;
      const stockBefore=todayRow ? Number(todayRow.closing||0) : (previousRow ? Number(previousRow.closing||0) : Number(p.opening||0));
      const newUnitCost=unitCost/factor, oldUnitCost=Number(p.costPrice||newUnitCost);
      const weightedCost=(stockBefore+baseQty)>0 ? ((stockBefore*oldUnitCost)+(baseQty*newUnitCost))/(stockBefore+baseQty) : newUnitCost;
      try {
        SL().receiveStock(p.id,baseQty);
        const all=purchases(); all.push(record); write(keys().purchases,all);
        if (batchNumber || expiryDate) { const batchList=batches(); batchList.push({id:id('BAT'),kind:'batch',branchId:activeBranch(),productId:p.id,name:p.name,batchNumber,expiryDate,qty,unit,baseQty,remainingBaseQty:baseQty,purchaseId:record.id,date:record.date,createdAt:stamp,updatedAt:stamp}); write(keys().batches,batchList); }
        const payCode=status==='paid'?cashCode(record.paymentMethod):'2000';
        if (grossTotal>0) { const lines=[journalLine('1200',total,0,record.currency)]; if(taxAmount>0) lines.push(journalLine('1300',taxAmount,0,record.currency)); lines.push(journalLine(payCode,0,grossTotal,record.currency)); postJournal('PUR-'+record.id,record.date,'Stock purchase — '+p.name,'purchase',record.id,activeBranch(),lines); }
        if(status==='paid') { const cash=cashEntries(); cash.push({id:id('CASH'),kind:'cash',date:record.date,name:'Stock purchase — '+p.name,branchId:activeBranch(),amount:grossTotal,currency:record.currency,direction:'out',paymentMethod:record.paymentMethod,reference:record.reference,createdAt:stamp,updatedAt:stamp,sourceId:record.id}); write(keys().cash,cash); }
        SL().updateProductCost(p.id,weightedCost);
        e.target.reset(); $('purchaseDate').value=SL().today(); render(); notify('Purchase saved and stock received into today’s stock report.');
      } catch(err) { notify(err.message || 'Could not record purchase.'); }
    });
    $('transferForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const p=products().find(x=>String(x.id)===String($('transferProduct').value));
      const from=$('transferFromBranch').value, to=$('transferToBranch').value;
      const qty=Number($('transferQty').value), factor=Number($('transferUnit').selectedOptions[0]?.dataset.factor || 0);
      if(!p || !(qty>0) || !(factor>0) || !from || !to || from===to) return notify('Choose a product, quantity and two different branches.');
      const stamp=now(), baseQty=qty*factor, record={id:id('TRF'),kind:'transfer',date:SL().today(),productId:p.id,name:p.name,fromBranchId:from,toBranchId:to,qty,unit:$('transferUnit').value,baseQty,reason:$('transferReason').value.trim(),status:'posted',createdAt:stamp,updatedAt:stamp};
      try { SL().transferStock(p.id,baseQty,from,to); const all=transfers(); all.push(record); write(keys().transfers,all); e.target.reset(); $('transferFromBranch').value=activeBranch(); render(); notify('Stock transfer completed.'); }
      catch(err) { notify(err.message || 'Could not transfer stock.'); }
    });
    $('stockCountForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const p=products().find(x=>String(x.id)===String($('countProduct').value)), qty=Number($('countQty').value);
      if(!p || !Number.isFinite(qty) || qty<0) return notify('Choose a product and enter the physical count.');
      const stamp=now(), record={id:id('ADJ'),kind:'adjustment',date:SL().today(),branchId:activeBranch(),productId:p.id,name:p.name,qty,unit:p.baseUnit||'Piece',baseQty:qty,reason:$('countReason').value.trim(),status:'posted',createdAt:stamp,updatedAt:stamp};
      try {
        const branchDays=SL().getBranchDays(activeBranch()), prior=branchDays[SL().today()]?.rows?.find(r=>String(r.id)===String(p.id));
        const previousDate=Object.keys(branchDays).filter(d=>d<SL().today() && branchDays[d]?.rows?.some(r=>String(r.id)===String(p.id))).sort().pop();
        const previousRow=previousDate ? branchDays[previousDate].rows.find(r=>String(r.id)===String(p.id)) : null;
        const before=prior ? Number(prior.closing||0) : (previousRow ? Number(previousRow.closing||0) : Number(p.opening||0));
        SL().setBranchStock(p.id,qty,activeBranch());
        const all=adjustments(); all.push(record); write(keys().adjustments,all);
        const delta=Math.abs(qty-before), currency=p.currency||'NGN';
        if(delta>0) {
          const lines=qty>before ? [journalLine('1200',delta,0,currency),journalLine('4900',0,delta,currency)]
            : [journalLine('5100',delta,0,currency),journalLine('1200',0,delta,currency)];
          postJournal('ADJ-'+record.id,record.date,'Physical stock count — '+p.name,'stockCount',record.id,activeBranch(),lines);
        }
        e.target.reset(); render(); notify('Physical stock count saved and adjustment journal posted.');
      }
      catch(err) { notify(err.message || 'Could not save stock count.'); }
    });
    $('expenseForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const amount=Number($('expenseAmount').value); if(!(amount>0)) return;
      const currency=$('expenseCurrency').value || 'NGN';
      const stamp=now(), record={id:id('EXP'),kind:'expense',date:dateVal('expenseDate'),branchId:activeBranch(),category:$('expenseCategory').value,name:$('expenseName').value.trim(),amount,currency,status:'paid',paymentMethod:$('expenseMethod').value,reference:$('expenseRef').value.trim(),createdAt:stamp,updatedAt:stamp};
      const all=expenses(); all.push(record); write(keys().expenses,all);
      const cash=cashEntries(); cash.push({id:id('CASH'),kind:'cash',date:record.date,name:'Expense — '+record.name,branchId:activeBranch(),amount,currency,direction:'out',paymentMethod:record.paymentMethod,reference:record.reference,createdAt:stamp,updatedAt:stamp,sourceId:record.id}); write(keys().cash,cash);
      postJournal('EXP-'+record.id,record.date,'Expense — '+record.name,'expense',record.id,activeBranch(),[journalLine(expenseCode(record.category),amount,0,currency),journalLine(cashCode(record.paymentMethod),0,amount,currency)]);
      e.target.reset(); $('expenseDate').value=SL().today(); render(); notify('Expense saved.');
    });
    $('cashForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const amount=Number($('cashAmount').value); if(!(amount>0)) return;
      const currency=$('cashCurrency').value || 'NGN';
      const stamp=now(), record={id:id('CASH'),kind:'cash',date:dateVal('cashDate'),branchId:activeBranch(),name:$('cashName').value.trim(),amount,currency,direction:$('cashDirection').value,paymentMethod:$('cashMethod').value,status:'posted',createdAt:stamp,updatedAt:stamp};
      const all=cashEntries(); all.push(record); write(keys().cash,all);
      const cash= cashCode(record.paymentMethod), contra=$('cashContraAccount').value || '3000';
      const lines=record.direction==='in' ? [journalLine(cash,amount,0,currency),journalLine(contra,0,amount,currency)] : [journalLine(contra,amount,0,currency),journalLine(cash,0,amount,currency)];
      postJournal('CASH-'+record.id,record.date,record.name,'cashbook',record.id,activeBranch(),lines);
      e.target.reset(); $('cashDate').value=SL().today(); render(); notify('Cashbook entry saved and journal posted.');
    });
    render();
  }
  document.addEventListener('sl:ready', bind);
  document.addEventListener('sl:dayPersisted', () => { if (SL()?.account()?.role !== 'staff') { syncSalesJournals(); syncCreditJournals(); } renderAccounting(); });
  document.addEventListener('sl:creditPersisted', () => { if (SL()?.account()?.role !== 'staff') syncCreditJournals(); renderAccounting(); });
  document.addEventListener('sl:posPersisted', () => { if (SL()?.account()?.role !== 'staff') syncPosJournals(); renderAccounting(); });
  document.addEventListener('sl:data', render);
  document.addEventListener('sl:account', render);
  document.addEventListener('sl:branch', render);
  document.addEventListener('sl:branches', render);
  document.addEventListener('sl:tab', e => { if(e.detail==='finance') render(); });
  if (document.readyState !== 'loading') setTimeout(bind,0);
})();
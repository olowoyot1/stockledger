/* StockLedger — owner accounting and purchasing module. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const SL = () => window.StockLedger;
  const esc = x => SL().esc(x);
  const money = x => SL().money(x, 'NGN');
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
  const products = () => records(keys().products);
  const activeBranch = () => SL().activeBranchId();
  const branchRecords = () => records(keys().branches);
  const inBranch = rows => rows.filter(x => x.branchId ? x.branchId === activeBranch() : activeBranch() === 'MAIN');
  const notify = msg => SL().toast(msg);
  const guard = () => SL().guard();
  const dateVal = id => $(id).value || SL().today();

  function renderBranches() {
    const list = branchRecords();
    $('activeBranchSelect').innerHTML = list.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('');
    $('activeBranchSelect').value = activeBranch();
    $('branchList').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Branch</th><th>Stock records</th><th>Purchases</th><th>Expenses</th><th>Action</th></tr></thead><tbody>' +
      list.map(b => '<tr><td>' + esc(b.name) + '</td><td>' + Object.keys((read(keys().branchDays,{}) || {})[b.id] || {}).length + '</td><td>' + purchases().filter(p=>p.branchId===b.id).length + '</td><td>' + expenses().filter(x=>x.branchId===b.id).length + '</td><td>' + (b.id===activeBranch() ? '<b>Active</b>' : '<button class="btn branch-switch" type="button" data-branch="' + esc(b.id) + '">Switch</button>') + '</td></tr>').join('') +
      '</tbody></table></div>';
  }
  function renderSuppliers() {
    const list = suppliers();
    $('purchaseSupplier').innerHTML = '<option value="">Choose supplier</option>' + list.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('');
    $('supplierList').innerHTML = list.length ? '<div class="table-wrap"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Balance</th></tr></thead><tbody>' +
      list.map(s => {
        const due = inBranch(purchases()).filter(p => p.supplierId === s.id && p.status === 'unpaid').reduce((n,p) => n + Number(p.amount || 0), 0);
        return '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.phone || '') + '</td><td>' + money(due) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">No suppliers added yet.</p>';
  }
  function renderProductOptions() {
    const ps = products();
    $('purchaseProduct').innerHTML = '<option value="">Choose product</option>' + ps.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + ' (' + esc(p.baseUnit || 'Piece') + ')</option>').join('');
    updateUnits();
  }
  function updateUnits() {
    const p = products().find(x => String(x.id) === String($('purchaseProduct').value));
    const units = Array.isArray(p?.units) && p.units.length ? p.units : [{name:p?.baseUnit || 'Piece',factor:1}];
    $('purchaseUnit').innerHTML = units.map(u => '<option value="' + esc(u.name) + '" data-factor="' + Number(u.factor || 1) + '">' + esc(u.name) + ' (' + Number(u.factor || 1) + ' ' + esc(p?.baseUnit || 'base units') + ')</option>').join('');
    if (p && Number(p.costPrice) > 0) $('purchaseUnitCost').value = p.costPrice;
  }
  function renderTables() {
    $('purchaseTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Supplier</th><th>Product</th><th>Qty</th><th>Total</th><th>Status</th><th>Reference</th></tr></thead><tbody>' +
      (byNewest(inBranch(purchases())).slice(0,100).map(p => '<tr><td>' + esc(p.date) + '</td><td>' + esc(suppliers().find(s=>s.id===p.supplierId)?.name || '—') + '</td><td>' + esc(p.name) + '</td><td>' + Number(p.qty || 0) + ' ' + esc(p.unit || '') + '</td><td>' + money(p.amount) + '</td><td>' + esc(p.status) + '</td><td>' + esc(p.reference || '') + '</td></tr>').join('') || '<tr><td colspan="7" class="muted">No purchases recorded.</td></tr>') + '</tbody></table></div>';
    $('expenseTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>Method</th></tr></thead><tbody>' +
      (byNewest(inBranch(expenses())).slice(0,100).map(e => '<tr><td>' + esc(e.date) + '</td><td>' + esc(e.category) + '</td><td>' + esc(e.name) + '</td><td>' + money(e.amount) + '</td><td>' + esc(e.paymentMethod || '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">No expenses recorded.</td></tr>') + '</tbody></table></div>';
    $('cashTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Direction</th><th>Description</th><th>Amount</th><th>Account</th></tr></thead><tbody>' +
      (byNewest(inBranch(cashEntries())).slice(0,100).map(e => '<tr><td>' + esc(e.date) + '</td><td>' + (e.direction === 'in' ? 'Money in' : 'Money out') + '</td><td>' + esc(e.name) + '</td><td>' + money(e.amount) + '</td><td>' + esc(e.paymentMethod || '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">No cashbook entries recorded.</td></tr>') + '</tbody></table></div>';
  }
  function renderSummary() {
    const start = monthStart();
    const ps = inBranch(purchases()).filter(x => x.date >= start && x.status !== 'void');
    const es = inBranch(expenses()).filter(x => x.date >= start && x.status !== 'void');
    const cs = inBranch(cashEntries()).filter(x => x.date >= start && x.status !== 'void');
    $('finPurchases').textContent = money(ps.reduce((n,x)=>n+Number(x.amount||0),0));
    $('finExpenses').textContent = money(es.reduce((n,x)=>n+Number(x.amount||0),0));
    $('finCashNet').textContent = money(cs.reduce((n,x)=>n+(x.direction==='in'?1:-1)*Number(x.amount||0),0));
    $('finPayables').textContent = money(inBranch(purchases()).filter(x=>x.status==='unpaid').reduce((n,x)=>n+Number(x.amount||0),0));
  }
  function render() {
    if (!$('finance') || !SL()) return;
    const owner = SL().account()?.role !== 'staff';
    ['branchForm','supplierForm','purchaseForm','expenseForm','cashForm'].forEach(id => { const form=$(id); if(form) form.querySelectorAll('input,select,button').forEach(x=>x.disabled=!owner); });
    renderBranches(); renderSuppliers(); renderProductOptions(); renderTables(); renderSummary();
  }
  function bind() {
    if (!$('finance') || $('finance').dataset.bound) return;
    $('finance').dataset.bound = '1';
    ['purchaseDate','expenseDate','cashDate'].forEach(id => { $(id).value = SL().today(); });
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
    $('purchaseProduct').addEventListener('change', updateUnits);
    $('purchaseForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      if (dateVal('purchaseDate') !== SL().today()) return notify('For accurate stock balances, record stock receipts using today’s date. Enter older supplier invoices as expenses or contact support for a backdated adjustment.');
      const p=products().find(x=>String(x.id)===String($('purchaseProduct').value));
      const supplier=suppliers().find(x=>String(x.id)===String($('purchaseSupplier').value));
      const qty=Number($('purchaseQty').value), unit=$('purchaseUnit').value;
      const factor=Number($('purchaseUnit').selectedOptions[0]?.dataset.factor || 0), unitCost=Number($('purchaseUnitCost').value);
      if(!p||!supplier||!(qty>0)||!(factor>0)||!(unitCost>=0)) return notify('Complete the supplier, product, quantity and cost fields.');
      const total=qty*unitCost, baseQty=qty*factor, stamp=now(), status=$('purchaseStatus').value;
      const record={id:id('PUR'),kind:'purchase',date:dateVal('purchaseDate'),branchId:activeBranch(),supplierId:supplier.id,productId:p.id,name:p.name,qty,unit,baseQty,unitCost,amount:total,currency:p.currency||'NGN',status,paymentMethod:$('purchaseMethod').value,reference:$('purchaseRef').value.trim(),createdAt:stamp,updatedAt:stamp,lines:[{productId:p.id,description:p.name,qty,unit,unitCost,total}]};
      try {
        SL().receiveStock(p.id,baseQty);
        const all=purchases(); all.push(record); write(keys().purchases,all);
        if(status==='paid') { const cash=cashEntries(); cash.push({id:id('CASH'),kind:'cash',date:record.date,name:'Stock purchase — '+p.name,branchId:activeBranch(),amount:total,direction:'out',paymentMethod:record.paymentMethod,reference:record.reference,createdAt:stamp,updatedAt:stamp,sourceId:record.id}); write(keys().cash,cash); }
        const prod=products(); const target=prod.find(x=>String(x.id)===String(p.id)); if(target) { target.costPrice=unitCost/factor; write(keys().products,prod); }
        e.target.reset(); $('purchaseDate').value=SL().today(); render(); notify('Purchase saved and stock received into today’s stock report.');
      } catch(err) { notify(err.message || 'Could not record purchase.'); }
    });
    $('expenseForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const amount=Number($('expenseAmount').value); if(!(amount>0)) return;
      const stamp=now(), record={id:id('EXP'),kind:'expense',date:dateVal('expenseDate'),branchId:activeBranch(),category:$('expenseCategory').value,name:$('expenseName').value.trim(),amount,currency:'NGN',status:'paid',paymentMethod:$('expenseMethod').value,reference:$('expenseRef').value.trim(),createdAt:stamp,updatedAt:stamp};
      const all=expenses(); all.push(record); write(keys().expenses,all);
      const cash=cashEntries(); cash.push({id:id('CASH'),kind:'cash',date:record.date,name:'Expense — '+record.name,branchId:activeBranch(),amount,direction:'out',paymentMethod:record.paymentMethod,reference:record.reference,createdAt:stamp,updatedAt:stamp,sourceId:record.id}); write(keys().cash,cash);
      e.target.reset(); $('expenseDate').value=SL().today(); render(); notify('Expense saved.');
    });
    $('cashForm').addEventListener('submit', e => {
      e.preventDefault(); if(!guard()) return;
      const amount=Number($('cashAmount').value); if(!(amount>0)) return;
      const stamp=now(), record={id:id('CASH'),kind:'cash',date:dateVal('cashDate'),branchId:activeBranch(),name:$('cashName').value.trim(),amount,direction:$('cashDirection').value,paymentMethod:$('cashMethod').value,status:'posted',createdAt:stamp,updatedAt:stamp};
      const all=cashEntries(); all.push(record); write(keys().cash,all);
      e.target.reset(); $('cashDate').value=SL().today(); render(); notify('Cashbook entry saved.');
    });
    render();
  }
  document.addEventListener('sl:ready', bind);
  document.addEventListener('sl:data', render);
  document.addEventListener('sl:account', render);
  document.addEventListener('sl:branch', render);
  document.addEventListener('sl:branches', render);
  document.addEventListener('sl:tab', e => { if(e.detail==='finance') render(); });
  if (document.readyState !== 'loading') setTimeout(bind,0);
})();
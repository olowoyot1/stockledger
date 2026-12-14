'use strict';
(() => {
  const $=id=>document.getElementById(id);
  let cart=[], lastReceipt=null;
  const SL=()=>window.StockLedger;
  const products=()=>SL().read(SL().KEYS.products,[])||[];
  const posSales=()=>SL().read(SL().KEYS.posSales,[])||[];
  const branch=()=>SL().activeBranchId();
  const money=(n,c='NGN')=>SL().money(n,c);
  const esc=x=>SL().esc(x);
  const currencyOf=p=>/^[A-Z]{3}$/.test(String(p.currency||''))?p.currency:'NGN';
  const unitsOf=p=>Array.isArray(p.units)&&p.units.length?p.units:[{name:p.baseUnit||'Piece',factor:1}];
  function remainingStock(p){
    const stock=Number(SL().getProductStock?.(p.id)??0);
    const reserved=cart.filter(line=>String(line.productId)===String(p.id)).reduce((sum,line)=>sum+Number(line.baseQty||0),0);
    return Math.max(0,stock-reserved);
  }
  function renderProducts(){
    const query=$('posSearch').value.trim().toLocaleLowerCase(), selected=$('posProduct').value;
    const ps=products().filter(p=>[p.name,p.sku,p.barcode,p.baseUnit].some(value=>String(value||'').toLocaleLowerCase().includes(query)));
    $('posProduct').innerHTML='<option value="">Choose product</option>'+ps.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' · '+esc(p.baseUnit||'Piece')+'</option>').join('');
    if(ps.some(p=>String(p.id)===selected)) $('posProduct').value=selected;
    updateUnit();
  }
  function updateUnit(){
    const p=products().find(x=>String(x.id)===$('posProduct').value);
    $('posUnit').innerHTML=unitsOf(p||{}).map(u=>'<option value="'+esc(u.name)+'" data-factor="'+Number(u.factor||1)+'">'+esc(u.name)+' ('+Number(u.factor||1)+' '+esc(p?.baseUnit||'base units')+')</option>').join('');
    if(p){ $('posUnitPrice').value=(Number(p.price||0)*Number(unitsOf(p)[0]?.factor||1)).toFixed(2); renderStockStatus(p); }
    else $('posStockStatus').textContent='Choose a product to see available stock.';
  }
  function renderStockStatus(p){
    const stock=remainingStock(p), base=p.baseUnit||'Piece';
    $('posStockStatus').dataset.state=stock>0?'available':'empty';
    $('posStockStatus').textContent=stock>0?'Available: '+stock+' '+base:'Out of stock';
  }
  function total(){
    const subtotal=cart.reduce((n,x)=>n+x.total,0), discount=Math.max(0,Number($('posDiscount').value||0));
    const tax=cart.reduce((n,x)=>{const share=subtotal?discount*(x.total/subtotal):0;return n+Math.max(0,x.total-share)*Number(x.taxRate||0)/100;},0);
    return {subtotal,discount,tax,taxable:Math.max(0,subtotal-discount),total:Math.max(0,subtotal-discount)+tax};
  }
  function renderCart(){
    const t=total(), cur=cart[0]?.currency||'NGN';
    $('posCart').innerHTML=cart.length?'<div class="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th><th></th></tr></thead><tbody>'+
      cart.map(x=>'<tr><td>'+esc(x.name)+'<small class="muted">'+esc(x.unit)+'</small></td><td>'+x.qty+'</td><td>'+money(x.unitPrice,cur)+'</td><td>'+money(x.total,cur)+'</td><td><button type="button" class="btn btn-danger pos-remove" data-id="'+esc(x.id)+'">Remove</button></td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Cart is empty.</p>';
    $('posTotal').innerHTML='<span>Subtotal '+money(t.subtotal,cur)+' · Discount '+money(t.discount,cur)+' · VAT '+money(t.tax,cur)+'</span><strong>'+money(t.total,cur)+'</strong>';
    $('posCheckoutBtn').disabled=!cart.length||t.total<=0;
    const selected=products().find(p=>String(p.id)===$('posProduct').value);
    if(selected) renderStockStatus(selected);
  }
  function addItem(e){
    e.preventDefault(); if(!owner()) return;
    const p=products().find(x=>String(x.id)===$('posProduct').value), qty=Number($('posQty').value), unit=$('posUnit').value;
    const opt=$('posUnit').selectedOptions[0], factor=Number(opt?.dataset.factor||0), unitPrice=Number($('posUnitPrice').value);
    if(!p||!(qty>0)||!(factor>0)||!Number.isFinite(unitPrice)||unitPrice<0) return SL().toast('Choose a product and enter a valid quantity and price.');
    if(qty*factor>remainingStock(p)+0.000001) return SL().toast('Not enough stock available. Current remaining stock: '+remainingStock(p)+' '+(p.baseUnit||'Piece')+'.');
    if(cart.length&&cart[0].currency!==currencyOf(p)) return SL().toast('A single POS receipt can contain only one currency.');
    const taxRate=Number.isFinite(Number(p.taxRate))?Number(p.taxRate):(p.taxCode==='zero'||p.taxCode==='exempt'?0:7.5);
    const line={id:SL().uid('LINE'),productId:p.id,name:p.name,qty,unit,baseQty:qty*factor,factor,unitPrice,total:qty*unitPrice,taxRate,currency:currencyOf(p),costPrice:Number(p.costPrice||0)};
    cart.push(line); renderCart(); $('posQty').value='1';
  }
  function owner(){return ['owner','superadmin','staff'].includes(SL().account()?.role);}
  function renderRecent(){
    const rows=posSales().filter(x=>(x.branchId||'MAIN')===branch()).sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,30);
    $('posRecent').innerHTML='<div class="table-wrap"><table><thead><tr><th>Date</th><th>Receipt</th><th>Items</th><th>Amount</th><th>Payment</th></tr></thead><tbody>'+
      (rows.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+esc(x.receiptNumber||x.id)+'</td><td>'+Number(x.lines?.length||0)+'</td><td>'+money(x.amount,x.currency||'NGN')+'</td><td>'+esc(x.paymentMethod||'')+'</td></tr>').join('')||'<tr><td colspan="5" class="muted">No POS sales yet.</td></tr>')+'</tbody></table></div>';
  }
  function showReceipt(sale){
    const business=SL().account()?.businessName||'StockLedger Business';
    $('posReceipt').classList.remove('muted');
    $('posReceipt').innerHTML='<div class="receipt-head"><h2>'+esc(business)+'</h2><p>SALES RECEIPT</p><b>'+esc(sale.receiptNumber)+'</b><p>'+esc(sale.date)+' · '+esc(sale.branchName)+'</p></div>'+
      '<table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>'+sale.lines.map(x=>'<tr><td>'+esc(x.name)+'<small>'+esc(x.unit)+'</small></td><td>'+x.qty+'</td><td>'+money(x.total,sale.currency)+'</td></tr>').join('')+'</tbody></table>'+
      '<div class="receipt-total"><p>Subtotal: '+money(sale.subtotal,sale.currency)+'</p><p>Discount: '+money(sale.discount,sale.currency)+'</p><p>VAT: '+money(sale.taxAmount,sale.currency)+'</p><h3>Total paid: '+money(sale.amount,sale.currency)+'</h3><p>Payment: '+esc(sale.paymentMethod)+'</p><p>Thank you for your patronage.</p></div>';
    $('posPrintBtn').disabled=false;
  }
  function checkout(){
    if(!owner()) return SL().toast('POS sales are not enabled for this account.');
    if(!cart.length) return;
    const t=total(), currency=cart[0].currency;
    if(!(t.total>0)||t.discount>=t.subtotal) return SL().toast('Discount must be less than the sale subtotal.');
    const saleId=SL().uid('POS'), receiptNumber='SL-'+Date.now().toString(36).toUpperCase();
    const paymentMethod=$('posPaymentMethod').value, stamp=new Date().toISOString();
    let discountRemaining=t.discount, applied=[], saleRecord=null;
    const originalSales=posSales(), originalCash=SL().read(SL().KEYS.cash,[])||[];
    try{
      cart.forEach((line,index)=>{
        const lineDiscount=index===cart.length-1?discountRemaining:Math.min(discountRemaining,t.subtotal? t.discount*(line.total/t.subtotal):0);
        discountRemaining-=lineDiscount;
        const net=Math.max(0,line.total-lineDiscount), taxAmount=net*Number(line.taxRate||0)/100;
        const batchAllocations=SL().recordCashSale(line.productId,line.baseQty,net,saleId+'-'+line.id);
        applied.push({...line,total:net,taxAmount,discount:lineDiscount,batchAllocations});
      });
      const sale={id:saleId,kind:'posSale',date:SL().today(),branchId:branch(),branchName:branchName(),name:'POS Sale',receiptNumber,
        amount:t.total,subtotal:t.subtotal,discount:t.discount,taxAmount:t.tax,currency,paymentMethod,status:'paid',lines:applied.map(x=>({
          productId:x.productId,description:x.name,qty:x.qty,baseQty:x.baseQty,unit:x.unit,unitPrice:x.unitPrice,taxRate:x.taxRate,taxAmount:x.taxAmount,total:x.total,batchAllocations:x.batchAllocations
        })),createdAt:stamp,updatedAt:stamp};
      saleRecord=sale;
      const all=[...originalSales,sale];
      const cash=[...originalCash,{id:SL().uid('CASH'),kind:'cash',date:sale.date,branchId:sale.branchId,name:'POS sale '+receiptNumber,amount:sale.amount,
        currency,paymentMethod,direction:'in',reference:receiptNumber,sourceId:sale.id,status:'paid',createdAt:stamp,updatedAt:stamp}];
      if(!SL().write(SL().KEYS.posSales,all)||!SL().write(SL().KEYS.cash,cash)) throw new Error('Could not save the POS receipt. Please check device storage.');
      lastReceipt=sale; cart=[]; $('posDiscount').value='0'; renderCart();renderRecent();showReceipt(sale);
      document.dispatchEvent(new CustomEvent('sl:posPersisted')); SL().toast('Sale completed. Receipt '+receiptNumber);
    }catch(err){
      applied.forEach(x=>{try{SL().reverseCashSale(x.productId,saleId+'-'+x.id,x.baseQty,x.total);}catch(_){ }});
      if(saleRecord){SL().write(SL().KEYS.posSales,originalSales);SL().write(SL().KEYS.cash,originalCash);}
      SL().toast(err.message||'POS sale failed. No receipt was issued.');
    }
  }
  function branchName(){const list=SL().read(SL().KEYS.branches,[])||[];return list.find(x=>x.id===branch())?.name||'Main Branch';}
  function bind(){
    renderProducts();renderCart();renderRecent();
    const restricted=!owner();
    $('posItemForm').querySelectorAll('input,select,button').forEach(el=>{el.disabled=restricted;});
    $('posCheckoutBtn').disabled=restricted||!cart.length; $('posDiscount').disabled=restricted;
    $('posItemForm').addEventListener('submit',addItem);
    $('posSearch').addEventListener('input',renderProducts);
    $('posProduct').addEventListener('change',updateUnit);
    $('posUnit').addEventListener('change',()=>{const p=products().find(x=>String(x.id)===$('posProduct').value),u=unitsOf(p||{}).find(x=>x.name===$('posUnit').value);if(p&&u)$('posUnitPrice').value=(Number(p.price||0)*Number(u.factor||1)).toFixed(2);});
    $('posDiscount').addEventListener('input',renderCart);
    $('posCart').addEventListener('click',e=>{const b=e.target.closest('.pos-remove');if(b){cart=cart.filter(x=>x.id!==b.dataset.id);renderCart();}});
    $('posCheckoutBtn').addEventListener('click',checkout);
    $('posPrintBtn').addEventListener('click',()=>window.print());
    document.addEventListener('sl:branch',()=>{renderRecent();});
    document.addEventListener('sl:data',()=>{renderProducts();renderRecent();});
  }
  document.addEventListener('sl:ready',bind);
})();

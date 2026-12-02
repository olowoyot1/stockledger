/* StockLedger subscription checkout. Secret keys never reach the browser. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const bind = () => {
    const SL = window.StockLedger;
    if (!SL || !$('payNowBtn') || $('payNowBtn').dataset.bound) return;
    $('payNowBtn').dataset.bound = '1';
    const account = SL.account() || {};
    const eligible = account.role === 'owner';
    $('subscriptionPanel').classList.toggle('hidden', !eligible);
    $('payNowBtn').addEventListener('click', async () => {
      if (!SL.guard()) return;
      const months = Number($('subscriptionMonths').value || 1);
      const btn = $('payNowBtn'), msg = $('subscriptionMessage');
      btn.disabled = true; msg.textContent = 'Connecting securely to Paystack…';
      try {
        const autoRenew=$('autoRenewSubscription').checked;
        const out = await SL.api('initializePayment', { months, autoRenew });
        msg.textContent = 'Payment page opened. Complete your payment to activate your subscription.';
        window.location.assign(out.authorizationUrl);
      } catch (e) {
        msg.textContent = e.code === 'BILLING_EMAIL_REQUIRED'
          ? 'Your account login must be an email address to use online payment. Update your login first.'
          : (e.message || 'Could not start payment. Please try again.');
        btn.disabled = false;
      }
    });
    $('cancelAutoRenewBtn').addEventListener('click', async () => {
      const btn=$('cancelAutoRenewBtn'), msg=$('autoRenewStatus');
      if(!confirm('Cancel automatic subscription renewal? Your current paid period will remain active.')) return;
      btn.disabled=true;
      try { await SL.api('cancelAutoRenew'); msg.textContent='Automatic renewal cancelled. Your current paid period remains active.'; btn.classList.add('hidden'); $('autoRenewSubscription').checked=false; }
      catch(e) { msg.textContent=e.message||'Could not cancel automatic renewal.'; }
      finally { btn.disabled=false; }
    });
    const refreshAutoRenew = async () => {
      try {
        const out=await SL.api('getAutoRenewStatus'), sub=out.subscription;
        if(sub?.status==='active') {
          $('autoRenewSubscription').checked=true;
          $('autoRenewStatus').textContent='Automatic renewal is active'+(sub.last4?' · card ending '+sub.last4:'')+'. Next charge date: '+String(sub.next_payment_at||'').slice(0,10)+'.';
          $('cancelAutoRenewBtn').classList.remove('hidden');
        } else {
          $('autoRenewSubscription').checked=false;
          $('autoRenewStatus').textContent=sub?.status==='past_due'?'Automatic renewal needs attention after repeated payment failures. Please renew manually.':
            sub?.status==='action_required'?'Your bank requires an additional payment authorisation. Please renew manually.':
            sub?.status==='pending_activation'?'Payment received; subscription activation is being confirmed.':
            sub?.status==='cancelled'?'Automatic renewal is cancelled.':'Automatic renewal is not active.';
          $('cancelAutoRenewBtn').classList.add('hidden');
        }
      } catch(e) { $('autoRenewStatus').textContent='Automatic renewal status is unavailable.'; }
    };
    refreshAutoRenew();
    const monthly = Number(account.monthlyAmount || 1500);
    $('subscriptionSummary').textContent = 'Current monthly total: ' + SL.money(monthly, 'NGN') +
      '. Pricing is ₦1,500 per user per month. The total is calculated from your owner and staff accounts.';
  };
  document.addEventListener('sl:ready', bind);
  document.addEventListener('sl:account', bind);
  if (document.readyState !== 'loading') setTimeout(bind, 0);
})();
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
    const launchFree = account.launchFree === true;
    $('subscriptionPanel').classList.toggle('hidden', !eligible);
    if (launchFree) {
      $('subscriptionSummary').textContent = 'Launch offer active: this business has lifetime free StockLedger access as one of the first 100 registered businesses.';
      $('subscriptionMonths').classList.add('hidden');
      $('payNowBtn').classList.add('hidden');
      return;
    }
    $('subscriptionMonths').classList.remove('hidden');
    $('payNowBtn').classList.remove('hidden');
    $('payNowBtn').addEventListener('click', async () => {
      if (!SL.guard()) return;
      const months = Number($('subscriptionMonths').value || 1);
      const btn = $('payNowBtn'), msg = $('subscriptionMessage');
      btn.disabled = true; msg.textContent = 'Connecting securely to Paystack…';
      try {
        const out = await SL.api('initializePayment', { months });
        msg.textContent = 'Payment page opened. Complete your payment to activate your subscription.';
        window.location.assign(out.authorizationUrl);
      } catch (e) {
        msg.textContent = e.code === 'BILLING_EMAIL_REQUIRED'
          ? 'Your account login must be an email address to use online payment. Update your login first.'
          : (e.message || 'Could not start payment. Please try again.');
        btn.disabled = false;
      }
    });
    const monthly = Number(account.monthlyAmount || 1500);
    $('subscriptionSummary').textContent = 'Current monthly total: ' + SL.money(monthly, 'NGN') +
      '. Pricing is ₦1,500 per user per month. The total is calculated from your owner and staff accounts.';
  };
  document.addEventListener('sl:ready', bind);
  document.addEventListener('sl:account', bind);
  if (document.readyState !== 'loading') setTimeout(bind, 0);
})();
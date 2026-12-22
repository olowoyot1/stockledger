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
    $('subscriptionMonths').classList.remove('hidden');
    $('payNowBtn').classList.remove('hidden');
    const voucherBtn = $('redeemVoucherBtn'), voucherInput = $('voucherCode');
    if (voucherBtn && !voucherBtn.dataset.bound) {
      voucherBtn.dataset.bound = '1';
      voucherBtn.addEventListener('click', async () => {
        if (!SL.guard()) return;
        const code = String(voucherInput.value || '').trim().toUpperCase();
        const msg = $('subscriptionMessage');
        if (!code) { msg.textContent = 'Enter your voucher code first.'; return; }
        voucherBtn.disabled = true; msg.textContent = 'Validating voucher…';
        try {
          const out = await SL.api('redeemVoucher', { code });
          if (out.account) localStorage.setItem('dc_account', JSON.stringify(out.account));
          msg.textContent = 'Voucher accepted! Your subscription is active for 36 months.';
          $('subscriptionSummary').textContent = 'Launch voucher redeemed: 36 months of StockLedger access. Valid until ' + new Date(out.account.endsAt).toLocaleDateString() + '.';
          voucherInput.disabled = true; voucherBtn.classList.add('hidden'); $('subscriptionMonths').classList.add('hidden'); $('payNowBtn').classList.add('hidden');
          document.dispatchEvent(new CustomEvent('sl:account'));
        } catch (e) {
          msg.textContent = e.message || 'Voucher could not be redeemed.';
          voucherBtn.disabled = false;
        }
      });
    }
    if (account.plan === 'active' && account.endsAt) {
      $('subscriptionSummary').textContent = 'Subscription active until ' + new Date(account.endsAt).toLocaleDateString() + '.';
    }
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
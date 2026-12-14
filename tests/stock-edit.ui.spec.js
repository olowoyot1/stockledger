'use strict';

const { test, expect } = require('@playwright/test');

const account = {
  role: 'owner',
  businessName: 'Stock Edit UI Test',
  businessType: 'general-retail',
  canWrite: true,
  plan: 'active'
};

test('editing opening stock in Products persists the updated branch count', async ({ page }) => {
  await page.route('**/api/cloud', async route => {
    const request = route.request().postDataJSON();
    if (request.action === 'pull') {
      await route.fulfill({ json: { exists: false, account } });
      return;
    }
    if (request.action === 'push') {
      await route.fulfill({ json: { updatedAt: new Date().toISOString() } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await page.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();

    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const productId = 'STOCK-EDIT-UI';
    const row = {
      id: productId,
      name: 'Opening Stock Fixture',
      category: 'Staples',
      opening: 0,
      added: 0,
      closing: 0,
      price: 1,
      costPrice: 0,
      baseUnit: 'Piece',
      units: [{ name: 'Piece', factor: 1 }],
      currency: 'NGN',
      transferIn: 0,
      transferOut: 0,
      adjustmentIn: 0,
      adjustmentOut: 0,
      transactions: []
    };
    const day = { date, updatedAt: now.toISOString(), rows: [row] };
    const tokenPayload = btoa(JSON.stringify({ e: Date.now() + 60 * 60 * 1000 }))
      .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

    localStorage.setItem('dc_session_v3', JSON.stringify({ token: `e30.${tokenPayload}.test`, username: 'ui-test' }));
    localStorage.setItem('dc_account', JSON.stringify({
      role: 'owner', businessName: 'Stock Edit UI Test', businessType: 'general-retail', canWrite: true, plan: 'active'
    }));
    localStorage.setItem('dc_products_v3', JSON.stringify([{
      id: productId,
      name: row.name,
      category: row.category,
      sku: 'UI-001',
      price: 1,
      costPrice: 0,
      reorderLevel: 0,
      opening: 0,
      baseUnit: 'Piece',
      units: [{ name: 'Piece', factor: 1 }],
      currency: 'NGN'
    }]));
    localStorage.setItem('dc_days_v3', JSON.stringify({ [date]: day }));
    localStorage.setItem('sl_branch_days_v1', JSON.stringify({ MAIN: { [date]: day } }));
    localStorage.setItem('dc_active_branch_v1', 'MAIN');
  });

  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  await page.locator('[data-tab="products"]').click();

  const productRow = page.locator('#productsBody tr[data-pid="STOCK-EDIT-UI"]');
  const openingInput = productRow.locator('input[data-f="opening"]');
  await expect(openingInput).toHaveValue('0');
  await openingInput.fill('9');
  await openingInput.press('Tab');

  await expect.poll(() => page.evaluate(() => {
    const products = JSON.parse(localStorage.getItem('dc_products_v3') || '[]');
    const branchDays = JSON.parse(localStorage.getItem('sl_branch_days_v1') || '{}');
    const product = products.find(item => item.id === 'STOCK-EDIT-UI');
    const today = new Date();
    const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
    const row = branchDays.MAIN?.[date]?.rows?.find(item => item.id === 'STOCK-EDIT-UI');
    return { opening: product?.opening, closing: row?.closing, adjustmentIn: row?.adjustmentIn };
  })).toEqual({ opening: 9, closing: 9, adjustmentIn: 9 });
});

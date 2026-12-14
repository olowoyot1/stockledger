'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openingStockAfterEdit } = require('../stock-math');

test('adding opening stock adjusts an existing zero POS balance', () => {
  assert.equal(openingStockAfterEdit(0, 0, 24), 24);
});

test('opening stock edits preserve the existing on-hand balance plus the change', () => {
  assert.equal(openingStockAfterEdit(7, 0, 12), 19);
  assert.equal(openingStockAfterEdit(7, 12, 15), 10);
});

test('opening stock edits clamp reductions at zero and cap quantities', () => {
  assert.equal(openingStockAfterEdit(3, 10, 2), 0);
  assert.equal(openingStockAfterEdit(1e9, 0, 1e9), 1e9);
});

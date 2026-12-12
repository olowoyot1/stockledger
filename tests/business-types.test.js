'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'business-types.js'), 'utf8');
const context = { window: {} };
vm.runInNewContext(source, context);
const businessTypes = context.window.StockLedgerBusinessTypes;
const types = businessTypes.groups.flatMap(group => group.items);

test('every business type has usable, industry-specific starter items', () => {
  assert.equal(types.length, 83);
  for (const type of types) {
    const items = businessTypes.starterItemsFor(type.id);
    const categories = businessTypes.categoriesFor(type.id);
    assert.ok(items.length >= 3, `${type.id} should have starter items`);
    assert.equal(new Set(items.map(item => item.name.toLowerCase())).size, items.length, `${type.id} has duplicate starter names`);
    for (const item of items) {
      assert.ok(item.name.trim(), `${type.id} has an empty item name`);
      assert.ok(item.baseUnit.trim(), `${type.id}/${item.name} has no unit`);
      assert.ok(categories.includes(item.category), `${type.id}/${item.name} uses an unrelated category`);
    }
  }
});

test('crop farming suggests seed, fertiliser, and harvested crop items', () => {
  const items = businessTypes.starterItemsFor('crop-farming');
  assert.deepEqual([...items.map(item => item.name)], ['Maize seed (1 kg)', 'NPK fertiliser (50 kg)', 'Maize (50 kg)']);
  assert.deepEqual([...items.map(item => item.category)], ['Seeds & seedlings', 'Fertiliser', 'Harvested crops']);
});

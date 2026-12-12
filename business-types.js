/* Industry-specific starter product categories for Nigerian small businesses. */
(function (root) {
  'use strict';

  const types = [
    { group: 'Retail & trade', items: [
      ['general-retail', 'General retail', ['Drinks', 'Snacks', 'Household items', 'Other']],
      ['grocery-provision', 'Provision / grocery shop', ['Foodstuff', 'Drinks', 'Household essentials', 'Personal care']],
      ['mini-mart', 'Mini-mart / supermarket', ['Groceries', 'Beverages', 'Home care', 'Personal care']],
      ['fashion-clothing', 'Clothing / fashion', ['Women’s wear', 'Men’s wear', 'Children’s wear', 'Accessories']],
      ['footwear', 'Shoes / footwear', ['Men’s shoes', 'Women’s shoes', 'Children’s shoes', 'Care & accessories']],
      ['cosmetics-beauty', 'Cosmetics / beauty products', ['Skincare', 'Makeup', 'Fragrance', 'Beauty accessories']],
      ['hair-products', 'Hair products / wig sales', ['Wigs & extensions', 'Hair care', 'Braiding hair', 'Accessories']],
      ['hair-trading', 'Hair trading / wigs & extensions', ['Wigs & extensions', 'Weaves & closures', 'Braiding hair', 'Hair care & accessories']],
      ['phone-electronics',  'Phones / electronics', ['Mobile phones', 'Chargers & cables', 'Audio', 'Accessories']],
      ['computer-accessories', 'Computers / accessories', ['Computers', 'Storage & memory', 'Cables & power', 'Accessories']],
      ['household-goods', 'Household goods', ['Kitchenware', 'Cleaning supplies', 'Bedding', 'Home accessories']],
      ['building-materials', 'Building materials / hardware', ['Cement & blocks', 'Plumbing', 'Electrical', 'Tools & fittings']],
      ['auto-parts', 'Auto parts / motor spares', ['Engine parts', 'Tyres & batteries', 'Oils & fluids', 'Accessories']],
      ['pharmacy', 'Pharmacy / patent medicine', ['Prescription medicines', 'Over-the-counter', 'First aid', 'Health essentials']],
      ['bookstore-stationery', 'Books / stationery', ['Books', 'Writing supplies', 'Paper products', 'School supplies']],
      ['baby-products', 'Baby & children’s products', ['Baby care', 'Feeding', 'Clothing', 'Toys & accessories']],
      ['furniture', 'Furniture / home fittings', ['Living room', 'Bedroom', 'Office furniture', 'Home fittings']],
      ['jewelry', 'Jewelry / accessories', ['Jewelry', 'Watches', 'Bags', 'Fashion accessories']],
      ['wholesale-trading', 'Wholesale / distribution', ['Fast-moving goods', 'Beverages', 'Foodstuff', 'Other stock']],
      ['market-produce', 'Fresh produce / market stall', ['Vegetables', 'Fruits', 'Tubers', 'Other produce']]
    ]},
    { group: 'Food & drink', items: [
      ['restaurant-eatery', 'Restaurant / buka / eatery', ['Meals', 'Drinks', 'Sides', 'Packaging']],
      ['foodstuff-grains', 'Foodstuff / grains', ['Rice & grains', 'Beans & pulses', 'Flour & garri', 'Oils & seasonings']],
      ['bakery', 'Bakery', ['Bread', 'Pastries', 'Cakes', 'Ingredients']],
      ['snacks-small-chops', 'Snacks / small chops', ['Snacks', 'Small chops', 'Pastries', 'Drinks']],
      ['drinks-distributor', 'Drinks / beverage sales', ['Soft drinks', 'Water', 'Juice & malt', 'Other beverages']],
      ['frozen-food', 'Frozen foods', ['Chicken', 'Turkey', 'Fish', 'Other frozen foods']],
      ['butcher-poultry', 'Meat / poultry', ['Chicken', 'Beef', 'Goat meat', 'Processed meat']],
      ['fish-seafood', 'Fish / seafood', ['Fresh fish', 'Smoked fish', 'Dried fish', 'Seafood']],
      ['palm-oil', 'Palm oil / cooking oil', ['Palm oil', 'Groundnut oil', 'Vegetable oil', 'Other oils']],
      ['catering', 'Catering / food supply', ['Meal packages', 'Drinks', 'Ingredients', 'Disposables']]
    ]},
    { group: 'Services & production', items: [
      ['hairdressing', 'Hairdressing / hair salon', ['Haircuts', 'Braiding & styling', 'Treatments', 'Hair products']],
      ['salon-barbing', 'Barbing salon', ['Haircuts', 'Beard care', 'Treatments', 'Hair products']],
      ['services', 'Services / repairs', ['Service jobs', 'Repairs', 'Spare parts & materials', 'Other services']],
      ['tailoring', 'Tailoring / fashion design', ['Custom clothing', 'Alterations', 'Uniforms', 'Materials']],
      ['laundry', 'Laundry / dry cleaning', ['Washing', 'Ironing', 'Dry cleaning', 'Laundry supplies']],
      ['cosmetics-production', 'Cosmetics / skincare production', ['Skincare', 'Hair care', 'Body care', 'Packaging']],
      ['soap-detergent', 'Soap / detergent production', ['Bar soap', 'Liquid soap', 'Detergent', 'Cleaning products']],
      ['water-refill', 'Water / bottled water', ['Sachet water', 'Bottled water', 'Dispenser refills', 'Accessories']],
      ['farming-inputs', 'Farm inputs / agro-dealer', ['Seeds', 'Fertiliser', 'Crop protection', 'Farm tools']],
      ['livestock-poultry', 'Livestock / poultry farming', ['Day-old chicks', 'Feed', 'Eggs', 'Birds & livestock']],
      ['fish-farming', 'Fish farming / aquaculture', ['Fingerlings', 'Fish feed', 'Harvest fish', 'Farm supplies']],
      ['block-making', 'Block making / building products', ['Blocks', 'Paving stones', 'Sand & aggregates', 'Other products']],
      ['manufacturing-other', 'Small-scale manufacturing', ['Raw materials', 'Finished goods', 'Packaging', 'Other products']]
    ]}
  ];
  const lookup = Object.create(null);
  for (const group of types) for (const [id, label, categories] of group.items) lookup[id] = { id, label, categories };
  root.StockLedgerBusinessTypes = Object.freeze({
    groups: types.map(group => ({ label: group.group, items: group.items.map(([id, label]) => ({ id, label })) })),
    has(id) { return Object.prototype.hasOwnProperty.call(lookup, id); },
    categoriesFor(id) { return (lookup[id] || lookup['general-retail']).categories.slice(); },
    labelFor(id) { return (lookup[id] || lookup['general-retail']).label; }
  });
})(window);

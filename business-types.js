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
      ['crop-farming', 'Crop farming / arable farm', ['Seeds & seedlings', 'Fertiliser', 'Harvested crops', 'Farm supplies']],
      ['vegetable-farming', 'Vegetable / greenhouse farming', ['Vegetables', 'Seedlings', 'Growing supplies', 'Harvest boxes']],
      ['produce-trading', 'Farm produce buying / produce aggregation', ['Grains', 'Tubers', 'Fruits & vegetables', 'Packaging & transport']],
      ['grain-milling', 'Grain milling / food processing', ['Grains & raw produce', 'Milling services', 'Processed goods', 'Packaging']],
      ['poultry-farming', 'Poultry / egg production', ['Day-old chicks', 'Poultry feed', 'Eggs', 'Birds & supplies']],
      ['livestock-poultry', 'Livestock / poultry farming', ['Day-old chicks', 'Feed', 'Eggs', 'Birds & livestock']],
      ['animal-health', 'Veterinary / animal health services', ['Consultations', 'Vaccines & medicines', 'Treatments', 'Farm supplies']],
      ['fish-farming', 'Fish farming / aquaculture', ['Fingerlings', 'Fish feed', 'Harvest fish', 'Farm supplies']],
      ['fish-hatchery', 'Fish hatchery / fingerling supply', ['Fingerlings', 'Broodstock', 'Fish feed', 'Hatchery supplies']],
      ['farm-machinery', 'Farm machinery / equipment hire', ['Equipment hire', 'Repairs', 'Spare parts', 'Fuel & consumables']],
      ['block-making', 'Block making / building products', ['Blocks', 'Paving stones', 'Sand & aggregates', 'Other products']],
      ['manufacturing-other', 'Small-scale manufacturing', ['Raw materials', 'Finished goods', 'Packaging', 'Other products']]
    ]},
    { group: 'Local services & trades', items: [
      ['transport-logistics', 'Transport / logistics', ['Transport jobs', 'Delivery services', 'Fuel & consumables', 'Other services']],
      ['automobile-repair', 'Automobile repair / mechanic', ['Repairs', 'Servicing', 'Spare parts', 'Labour']],
      ['printing-branding', 'Printing / branding', ['Print jobs', 'Signage', 'Design services', 'Materials']],
      ['photography-media', 'Photography / media', ['Photo sessions', 'Video coverage', 'Prints', 'Equipment']],
      ['events-rentals', 'Events / rentals', ['Event services', 'Equipment hire', 'Decorations', 'Consumables']],
      ['education-training', 'Education / training', ['Tuition', 'Training sessions', 'Books & materials', 'Other services']],
      ['health-wellness', 'Health / wellness services', ['Consultations', 'Treatments', 'Wellness products', 'Other services']],
      ['hotel-hospitality', 'Hotel / hospitality', ['Room bookings', 'Food & drinks', 'Laundry', 'Guest supplies']],
      ['cleaning-services', 'Cleaning services', ['Cleaning jobs', 'Cleaning supplies', 'Equipment hire', 'Other services']],
      ['beauty-spa', 'Spa / beauty services', ['Treatments', 'Nail services', 'Beauty products', 'Other services']],
      ['real-estate', 'Real estate / property services', ['Property sales', 'Rentals', 'Agency services', 'Maintenance']],
      ['professional-services', 'Professional services', ['Consultations', 'Project work', 'Retainers', 'Other services']],
      ['telecom-services', 'Telecom / phone services', ['Airtime', 'Data', 'Device accessories', 'Service charges']],
      ['electrical-services', 'Electrical / solar services', ['Installations', 'Repairs', 'Electrical materials', 'Solar equipment']],
      ['plumbing-services', 'Plumbing services', ['Repairs', 'Installations', 'Pipes & fittings', 'Labour']],
      ['car-wash', 'Car wash / detailing', ['Wash services', 'Interior detailing', 'Polishing', 'Car-care supplies']],
      ['phone-repair', 'Phone / electronics repairs', ['Phone repairs', 'Computer repairs', 'Parts & accessories', 'Service labour']],
      ['refrigeration-repair', 'Refrigeration / appliance repair', ['Fridge & freezer repairs', 'Appliance repairs', 'Spare parts', 'Service labour']],
      ['generator-repair', 'Generator / small engine repair', ['Generator repairs', 'Servicing', 'Spare parts', 'Lubricants']],
      ['welding-fabrication', 'Welding / metal fabrication', ['Fabrication jobs', 'Welding services', 'Metal materials', 'Fittings']],
      ['carpentry-joinery', 'Carpentry / furniture making', ['Custom furniture', 'Repairs', 'Timber & materials', 'Fittings']],
      ['painting-decorating', 'Painting / decoration', ['Painting jobs', 'Decorating services', 'Paint & supplies', 'Labour']],
      ['construction-contractor', 'Construction / building contractor', ['Construction projects', 'Labour', 'Building materials', 'Equipment hire']],
      ['generator-fuel', 'Fuel / gas retail', ['Petrol & diesel', 'Cooking gas', 'Lubricants', 'Accessories']],
      ['dispatch-rider', 'Dispatch / courier services', ['Deliveries', 'Parcel collection', 'Logistics fees', 'Fuel & consumables']],
      ['driving-school', 'Driving school', ['Driving lessons', 'Test preparation', 'Registration services', 'Learning materials']],
      ['daycare', 'Daycare / crèche', ['Childcare', 'Meals & snacks', 'Learning materials', 'Care supplies']],
      ['event-planning', 'Event planning / decoration', ['Event planning', 'Decor & rentals', 'Coordination', 'Event supplies']],
      ['makeup-artist', 'Makeup artist / bridal services', ['Makeup sessions', 'Bridal packages', 'Beauty products', 'Travel fees']],
      ['fashion-accessories-making', 'Fashion accessories / crafts', ['Handmade accessories', 'Custom orders', 'Materials', 'Repairs']],
      ['waste-recycling', 'Waste collection / recycling', ['Collection services', 'Recyclables', 'Sorting services', 'Equipment & supplies']],
      ['other-local-business', 'Other local business', ['Products', 'Services', 'Materials', 'Other']]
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

(function attachStockMath(root, factory) {
  const stockMath = factory();
  if (typeof module === 'object' && module.exports) module.exports = stockMath;
  else root.StockLedgerStockMath = stockMath;
})(typeof globalThis === 'object' ? globalThis : this, function createStockMath() {
  const quantity = value => Math.min(1e9, Math.max(0, Number(value) || 0));

  function openingStockAfterEdit(currentStock, previousOpening, nextOpening) {
    return Math.min(1e9, Math.max(0, quantity(currentStock) + quantity(nextOpening) - quantity(previousOpening)));
  }

  return { openingStockAfterEdit };
});

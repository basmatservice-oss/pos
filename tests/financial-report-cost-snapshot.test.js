import test from 'node:test';
import assert from 'node:assert/strict';
import { getImmutableSaleLineCostTotal } from '../src/utils/salesCostSnapshot.js';

test('financial report cost snapshot helper never substitutes the current product cost', () => {
  const legacyLine = { productId: 42, quantity: 3 };
  assert.equal(getImmutableSaleLineCostTotal(legacyLine), null);
});

test('financial report cost snapshot helper uses the immutable saved unit cost', () => {
  assert.equal(getImmutableSaleLineCostTotal({ quantity: 3, costPriceAtTimeOfSale: 12 }), 36);
});

test('financial report cost snapshot helper supports saved FIFO batch allocations', () => {
  const line = {
    quantity: 3,
    conversionFactor: 1,
    batchAllocations: [
      { quantity: 2, costPrice: 10 },
      { quantity: 1, costPrice: 14 },
    ],
  };
  assert.equal(getImmutableSaleLineCostTotal(line), 34);
});

test('financial report cost snapshot helper rejects incomplete FIFO allocations', () => {
  const line = {
    quantity: 3,
    conversionFactor: 1,
    batchAllocations: [{ quantity: 2, costPrice: 10 }],
  };
  assert.equal(getImmutableSaleLineCostTotal(line), null);
});

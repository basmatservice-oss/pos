import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOperationalReports } from '../src/utils/operationalReports.js';

test('operational reports include detailed cash, bank, shift and sales-tax movements', () => {
  const report = buildOperationalReports({
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2026-01-31T23:59:59.999Z'),
    purchases: [{
      id: 'purchase-1',
      supplierId: 7,
      supplierName: 'مورد الاختبار',
      date: '2026-01-04T10:00:00.000Z',
      totalAmount: 200,
      paidAmount: 200,
    }],
    purchaseItems: [{
      id: 'purchase-item-1',
      purchaseId: 'purchase-1',
      productId: 5,
      productName: 'صنف مرتجع',
      quantity: 10,
      total: 200,
    }],
    purchaseReturns: [{
      id: 'purchase-return-1',
      returnNumber: 'PR-001',
      originalPurchaseId: 'purchase-1',
      supplierId: 7,
      supplierName: 'مورد الاختبار',
      refundMethod: 'cash',
      totalReturn: 40,
      reason: 'تالف',
      createdAt: '2026-01-10T10:00:00.000Z',
    }],
    purchaseReturnItems: [{
      id: 'purchase-return-item-1',
      purchaseReturnId: 'purchase-return-1',
      productId: 5,
      productName: 'صنف مرتجع',
      quantity: 2,
      costPrice: 20,
      total: 40,
    }],
    orders: [{
      id: 'sale-1',
      receiptNumber: 'S-001',
      createdAt: '2026-01-05T10:00:00.000Z',
      status: 'completed',
      netAmount: 120,
      taxAmount: 20,
      paymentMethod: 'cash',
      cashAmount: 120,
      shiftId: 'shift-1',
    }],
    returns: [{
      id: 'return-1',
      returnNumber: 'SR-001',
      originalReceiptNumber: 'S-001',
      customerName: 'عميل الاختبار',
      totalCostReversed: 8,
      originalOrderId: 'sale-1',
      createdAt: '2026-01-07T10:00:00.000Z',
      totalRefund: 12,
      taxAmount: 2,
      refundMethod: 'cash',
      shiftId: 'shift-1',
    }],
    returnItems: [{
      id: 'return-item-1',
      returnId: 'return-1',
      productId: 5,
      productName: 'صنف مرتجع',
      quantity: 1,
      condition: 'resalable',
      unitPrice: 12,
      costPrice: 8,
      taxAmount: 2,
      total: 12,
    }],
    shifts: [{
      id: 'shift-1',
      startTime: '2026-01-05T08:00:00.000Z',
      endTime: null,
      status: 'open',
      openingCash: 0,
      expectedCash: 108,
      actualCash: null,
    }],
    shiftMovements: [{
      id: 'shift-movement-1',
      shiftId: 'shift-1',
      createdAt: '2026-01-06T09:00:00.000Z',
      type: 'deposit',
      amount: 50,
      description: 'إيداع نقدي',
    }],
    accounts: [
      { code: '1010', name: 'الصندوق', balance: 100 },
      { code: '1020', name: 'البنك', balance: 500 },
    ],
    transactions: [
      { id: 'cash-1', accountId: '1010', createdAt: '2026-01-08T09:00:00.000Z', debit: 20, credit: 0, description: 'إيداع بالصندوق' },
      { id: 'bank-1', accountId: '1020', createdAt: '2026-01-09T09:00:00.000Z', type: 'credit', amount: 10, description: 'رسوم بنكية' },
    ],
  });

  assert.equal(report.salesReturns.count, 1);
  assert.equal(report.salesReturns.total, 12);
  assert.equal(report.salesReturns.rows[0].returnNumber, 'SR-001');
  assert.equal(report.salesReturns.rows[0].totalCostReversed, 8);
  assert.equal(report.salesReturns.items[0].quantity, 1);
  assert.equal(report.salesReturns.items[0].condition, 'resalable');
  assert.equal(report.purchaseReturns.count, 1);
  assert.equal(report.purchaseReturns.total, 40);
  assert.equal(report.purchaseReturns.rows[0].returnNumber, 'PR-001');
  assert.equal(report.purchaseReturns.items[0].quantity, 2);
  assert.equal(report.purchaseReturns.items[0].total, 40);
  assert.equal(report.shifts.movements.length, 1);
  assert.equal(report.shifts.movements[0].type, 'deposit');
  assert.equal(report.cashMovements.length, 1);
  assert.equal(report.cashMovements[0].debit, 20);
  assert.equal(report.bankMovements.length, 1);
  assert.equal(report.bankMovements[0].credit, 10);
  assert.equal(report.taxes.rows.length, 2);
  assert.equal(report.taxes.rows.find((row) => row.type === 'ضريبة مبيعات')?.tax, 20);
  assert.equal(report.taxes.rows.find((row) => row.type === 'ضريبة مرتجعات')?.tax, -2);
});

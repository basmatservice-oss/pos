import { useState, useMemo, useEffect } from 'react';
import { usePosEntityRecords } from '../hooks/usePosEntityRecords';
import type { Order, Purchase } from '../db/db';
import ReportExportActions from './ReportExportActions';
import {
  format,
  isWithinInterval,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
} from 'date-fns';
import { FileText, Activity, BookOpen, Calendar, Receipt, Scale, Clock, Wallet, Download } from 'lucide-react';
import { apiService } from '../services/apiService';
import { useSettings } from '../hooks/useSettings';
import { formatMoney, formatNumber } from '../utils/format';
import { getImmutableSaleLineCostTotal } from '../utils/salesCostSnapshot.js';
import { saveCsvContent } from '../utils/reportExport';

interface FinancialReportProps {
  onViewReceipt?: (order: Order) => void;
  onViewPurchase?: (purchase: Purchase) => void;
  showAndroidDetails?: boolean;
}

export default function FinancialReport({ onViewReceipt, onViewPurchase, showAndroidDetails = false }: FinancialReportProps) {
  const storeSettings = useSettings();
  const decimals = storeSettings.currencyDecimals ?? 2;
  const [activeSubTab, setActiveSubTab] = useState<'summary' | 'trialBalance' | 'balanceSheet' | 'aging_cashflow' | 'invoices' | 'ledger' | 'audit'>(
    'summary'
  );
  const [dateFilter, setDateFilter] = useState<'today' | 'thisWeek' | 'thisMonth' | 'all' | 'custom'>('thisMonth');
  const [customStartDate, setCustomStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [serverReport, setServerReport] = useState<any | null>(null);

  const orders = usePosEntityRecords<any>('orders');
  const orderItems = usePosEntityRecords<any>('orderItems');
  const returns = usePosEntityRecords<any>('returns');
  const purchases = usePosEntityRecords<any>('purchases');
  const purchaseReturns = usePosEntityRecords<any>('purchaseReturns');
  const auditLogs = usePosEntityRecords<any>('auditLogs');
  const expenses = usePosEntityRecords<any>('expenses');
  const inventoryBatches = usePosEntityRecords<any>('inventoryBatches');
  const products = usePosEntityRecords<any>('products');
  const payrolls = usePosEntityRecords<any>('payroll');
  const journalEntries = usePosEntityRecords<any>('journalEntries');
  const transactions = usePosEntityRecords<any>('transactions');
  const accounts = usePosEntityRecords<any>('accounts');
  const cashBankAccountCodes = useMemo(() => new Set(accounts.filter((account) => account.type === 'asset' && /cash|bank|صندوق|نقد|بنك|مصرف/i.test(String(account.name || '') + ' ' + String(account.code || ''))).map((account) => String(account.code))), [accounts]);
  const customers = usePosEntityRecords<any>('customers');
  const suppliers = usePosEntityRecords<any>('suppliers');

  const getDateRange = () => {
    const now = new Date();
    let start = new Date(0);
    let end = new Date(8640000000000000);

    if (dateFilter === 'today') {
      start = startOfDay(now);
      end = endOfDay(now);
    } else if (dateFilter === 'thisWeek') {
      start = startOfWeek(now, { weekStartsOn: 6 });
      end = endOfWeek(now, { weekStartsOn: 6 });
    } else if (dateFilter === 'thisMonth') {
      start = startOfMonth(now);
      end = endOfMonth(now);
    } else if (dateFilter === 'custom') {
      start = startOfDay(new Date(customStartDate));
      end = endOfDay(new Date(customEndDate));
    }
    return { start, end };
  };

  useEffect(() => {
    let active = true;
    const { start, end } = getDateRange();
    const params: Record<string, string> = {};
    if (dateFilter !== 'all') {
      params.startDate = start.toISOString();
      params.endDate = end.toISOString();
    }
    apiService
      .getFinancialReport(params)
      .then((data) => {
        if (active && data && data.balanceSheet) {
          setServerReport(data);
        }
      })
      .catch(() => {
        if (active) setServerReport(null);
      });
    return () => {
      active = false;
    };
  }, [dateFilter, customStartDate, customEndDate]);

  const reportRange = getDateRange();
  const reportPeriodLabel = dateFilter === 'all'
    ? 'كل الفترات'
    : `${format(reportRange.start, 'yyyy-MM-dd')} – ${format(reportRange.end, 'yyyy-MM-dd')}`;

  const getFilteredData = (data: any[], dateField: string) => {
    if (dateFilter === 'all') return data;
    const { start, end } = getDateRange();
    return data.filter((item) => {
      const date = new Date(item[dateField]);
      return isWithinInterval(date, { start, end });
    });
  };

  const filteredOrders = useMemo(() => getFilteredData(orders, 'createdAt'), [orders, dateFilter, customStartDate, customEndDate]);
  const filteredReturns = useMemo(() => getFilteredData(returns, 'createdAt'), [returns, dateFilter, customStartDate, customEndDate]);
  const filteredPurchases = useMemo(() => getFilteredData(purchases, 'date'), [purchases, dateFilter, customStartDate, customEndDate]);
  const filteredPurchaseReturns = useMemo(
    () => getFilteredData(purchaseReturns, 'createdAt'),
    [purchaseReturns, dateFilter, customStartDate, customEndDate]
  );
  const filteredExpenses = useMemo(() => getFilteredData(expenses, 'date'), [expenses, dateFilter, customStartDate, customEndDate]);
  const filteredPayrolls = useMemo(() => getFilteredData(payrolls, 'paymentDate'), [payrolls, dateFilter, customStartDate, customEndDate]);
  const filteredJournals = useMemo(() => getFilteredData(journalEntries, 'date'), [journalEntries, dateFilter, customStartDate, customEndDate]);

  const combinedLogs = useMemo(() => {
    const logs = [
      ...filteredOrders.map((o) => ({
        id: o.id!,
        type: 'sale' as const,
        receiptNumber: o.receiptNumber,
        date: o.createdAt,
        partyName: o.customerName || 'عميل نقدي',
        paymentMethod: o.paymentMethod,
        status: o.status,
        amount: o.netAmount,
        original: o,
      })),
      ...filteredPurchases.map((p) => ({
        id: p.id!,
        type: 'purchase' as const,
        receiptNumber: `PUR-${String(p.id).slice(0, 8)}`,
        date: p.date,
        partyName: p.supplierName,
        paymentMethod: p.paymentMethod || 'نقدي',
        status: p.paymentStatus,
        amount: p.totalAmount,
        original: p,
      })),
      ...filteredPurchaseReturns.map((pr) => ({
        id: pr.id!,
        type: 'purchase_return' as const,
        receiptNumber: pr.returnNumber,
        date: pr.createdAt,
        partyName: pr.supplierName || 'مورد',
        paymentMethod: pr.refundMethod,
        status: 'returned',
        amount: pr.totalReturn,
        original: pr,
      })),
    ];
    return logs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [filteredOrders, filteredPurchases, filteredPurchaseReturns]);

  // Local offline fallback metrics (VAT-exclusive revenue & historical COGS)
  const validOrders = filteredOrders.filter((o) => o.status !== 'void');
  const netSalesInclVat = validOrders.reduce((sum, o) => sum + Number(o.netAmount || 0), 0);
  const salesVat = validOrders.reduce((sum, o) => sum + Number(o.taxAmount || 0), 0);
  const totalReturnsInclVat = filteredReturns.reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);
  const returnsVat = filteredReturns.reduce((sum, r) => sum + Number(r.taxAmount || 0), 0);
  const netSalesExclTax = serverReport ? Number(serverReport.netSalesExclTax) : netSalesInclVat - salesVat - (totalReturnsInclVat - returnsVat);
  const netVatPayable = serverReport ? Number(serverReport.netVatPayable) : salesVat - returnsVat;

  const validOrderIds = new Set(validOrders.map((o) => o.id));
  const saleCostSummary = orderItems
    .filter((item) => validOrderIds.has(item.orderId))
    .reduce((summary, item) => {
      const lineCost = getImmutableSaleLineCostTotal(item);
      if (lineCost === null) summary.missingSnapshots += 1;
      else summary.cost += lineCost;
      return summary;
    }, { cost: 0, missingSnapshots: 0 });

  const returnedCOGS = filteredReturns.reduce((sum, r) => sum + Number(r.totalCostReversed || 0), 0);
  const totalCOGS = serverReport
    ? Number(serverReport.netCogs)
    : saleCostSummary.missingSnapshots > 0
    ? null
    : Math.max(0, saleCostSummary.cost - returnedCOGS);
  const totalExpenses = serverReport ? Number(serverReport.operatingExpenses) : filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalSalaries = serverReport ? Number(serverReport.payrollExpenses) : filteredPayrolls.reduce((sum, p) => sum + Number(p.netSalary || 0), 0);

  const stocktakeIds = useMemo(
    () => new Set(filteredJournals.filter((je) => je.referenceType === 'stocktake').map((je) => je.id)),
    [filteredJournals]
  );
  const stocktakeAdjustments = serverReport
    ? Number(serverReport.stocktakeAdjustments || 0)
    : transactions
        .filter((t) => t.accountId === '5400' && stocktakeIds.has(t.journalEntryId))
        .reduce((s, t) => s + Number(t.debit || 0) - Number(t.credit || 0), 0);

  const inventoryBatchValue = inventoryBatches.reduce(
    (sum, b) => sum + Math.max(0, Number(b.remainingQuantity || 0)) * Number(b.costPrice || 0),
    0
  );
  const inventoryCostValue = serverReport
    ? Number(serverReport.inventoryCostValue)
    : inventoryBatches.length > 0
    ? inventoryBatchValue
    : products.reduce((sum, p) => sum + Math.max(0, p.stockQuantity) * p.costPrice, 0);

  const netProfit = serverReport
    ? Number(serverReport.netProfit)
    : totalCOGS === null
    ? null
    : netSalesExclTax - totalCOGS - totalExpenses - totalSalaries - stocktakeAdjustments;

  // Double-entry General Ledger lines
  const filteredJournalIds = useMemo(() => new Set(filteredJournals.map((j) => j.id)), [filteredJournals]);
  const journalMap = useMemo(() => new Map(filteredJournals.map((j) => [j.id, j])), [filteredJournals]);

  const ledgerLines = useMemo(() => {
    return transactions
      .filter((t) => filteredJournalIds.has(t.journalEntryId) && t.accountId)
      .map((t) => {
        const j = journalMap.get(t.journalEntryId);
        return {
          id: t.id,
          date: j?.date || t.createdAt || new Date().toISOString(),
          description: t.description || j?.description || '',
          referenceType: j?.referenceType || '-',
          referenceId: j?.referenceId || '-',
          accountId: t.accountId,
          accountName: t.accountName || t.accountId,
          debit: Number(t.debit || 0),
          credit: Number(t.credit || 0),
        };
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, filteredJournalIds, journalMap]);

  const totalDebit = ledgerLines.reduce((sum, l) => sum + l.debit, 0);
  const totalCredit = ledgerLines.reduce((sum, l) => sum + l.credit, 0);

  // Offline/Online Balance Sheet computation
  const balanceSheetData = useMemo(() => {
    if (serverReport?.balanceSheet) return serverReport.balanceSheet;
    const assets = accounts.filter((a) => a.type === 'asset').map((a) => ({ code: a.code, name: a.name, balance: Number(a.balance || 0) }));
    const liabilities = accounts.filter((a) => a.type === 'liability').map((a) => ({ code: a.code, name: a.name, balance: Number(a.balance || 0) }));
    const equity = accounts.filter((a) => a.type === 'equity').map((a) => ({ code: a.code, name: a.name, balance: Number(a.balance || 0) }));
    const cumulativeNetIncome =
      accounts.filter((a) => a.type === 'revenue').reduce((s, a) => s + Number(a.balance || 0), 0) -
      accounts.filter((a) => a.type === 'expense').reduce((s, a) => s + Number(a.balance || 0), 0);
    const totalAssets = assets.reduce((s, a) => s + a.balance, 0);
    const totalLiabilities = liabilities.reduce((s, l) => s + l.balance, 0);
    const totalEquity = equity.reduce((s, e) => s + e.balance, 0);
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity + cumulativeNetIncome;
    return {
      assets,
      liabilities,
      equity,
      netIncome: cumulativeNetIncome,
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalLiabilitiesAndEquity,
      balanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) <= 0.05,
    };
  }, [serverReport, accounts]);

  const exportTrialBalanceCSV = async () => {
    const headers = ['رقم الحساب', 'اسم الحساب', 'افتتاحي مدين', 'افتتاحي دائن', 'حركة مدين', 'حركة دائن', 'ختامي مدين', 'ختامي دائن'];
    const rows = trialBalanceRows.map((account: any) => [
      account.code, account.name, account.openingDebit, account.openingCredit,
      account.periodDebit, account.periodCredit, account.closingDebit, account.closingCredit,
    ]);
    const totals = trialBalanceRows.reduce((sum: any, account: any) => ({
      openingDebit: sum.openingDebit + Number(account.openingDebit || 0),
      openingCredit: sum.openingCredit + Number(account.openingCredit || 0),
      periodDebit: sum.periodDebit + Number(account.periodDebit || 0),
      periodCredit: sum.periodCredit + Number(account.periodCredit || 0),
      closingDebit: sum.closingDebit + Number(account.closingDebit || 0),
      closingCredit: sum.closingCredit + Number(account.closingCredit || 0),
    }), { openingDebit: 0, openingCredit: 0, periodDebit: 0, periodCredit: 0, closingDebit: 0, closingCredit: 0 });
    rows.push(['', 'الإجمالي', totals.openingDebit, totals.openingCredit, totals.periodDebit, totals.periodCredit, totals.closingDebit, totals.closingCredit]);
    const cell = (value: unknown) => {
      const text = String(value ?? '');
      const safe = typeof value === 'string' && /^[\s\u0000]*[=+@-]/.test(text) ? "'" + text : text;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const content = '\uFEFF' + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
    await saveCsvContent('ميزان المراجعة التفصيلي', content);
  };

  const trialBalanceRows = useMemo(() => {
    if (serverReport?.trialBalance) return serverReport.trialBalance;
    const map = new Map<string, any>();
    for (const acc of accounts) {
      map.set(acc.code, {
        code: acc.code,
        name: acc.name,
        type: acc.type,
        openingDebit: 0,
        openingCredit: 0,
        periodDebit: 0,
        periodCredit: 0,
        closingDebit: 0,
        closingCredit: 0,
      });
    }
    for (const line of ledgerLines) {
      const key = line.accountId || 'unknown';
      const existing = map.get(key) || {
        code: key,
        name: line.accountName || key,
        type: 'account',
        openingDebit: 0,
        openingCredit: 0,
        periodDebit: 0,
        periodCredit: 0,
        closingDebit: 0,
        closingCredit: 0,
      };
      existing.periodDebit += line.debit;
      existing.periodCredit += line.credit;
      const net = existing.periodDebit - existing.periodCredit;
      existing.closingDebit = net > 0 ? net : 0;
      existing.closingCredit = net < 0 ? Math.abs(net) : 0;
      map.set(key, existing);
    }
    return Array.from(map.values()).filter(
      (a) => a.periodDebit > 0 || a.periodCredit > 0 || a.openingDebit > 0 || a.openingCredit > 0
    );
  }, [serverReport, accounts, ledgerLines]);

  const agingData = useMemo(() => {
    if (serverReport?.aging) return serverReport.aging;
    const nowMs = Date.now();
    const bucket = {
      bucket0_30: 0,
      bucket31_60: 0,
      bucket61_90: 0,
      bucket90Plus: 0,
      totalReceivables: customers.reduce((s, c) => s + Math.max(0, Number(c.balance || 0)), 0),
      totalPayables: suppliers.reduce((s, sup) => s + Math.max(0, Number(sup.balance || 0)), 0),
    };
    for (const o of orders) {
      if (o.status === 'void' || o.paymentMethod !== 'credit') continue;
      const unpaid = Number(o.netAmount || 0) - Number(o.paidAmount || 0) - Number(o.returnedAmount || 0);
      if (unpaid <= 0.01) continue;
      const days = Math.floor((nowMs - new Date(o.createdAt).getTime()) / (1000 * 60 * 60 * 24));
      if (days <= 30) bucket.bucket0_30 += unpaid;
      else if (days <= 60) bucket.bucket31_60 += unpaid;
      else if (days <= 90) bucket.bucket61_90 += unpaid;
      else bucket.bucket90Plus += unpaid;
    }
    return bucket;
  }, [serverReport, customers, suppliers, orders]);

  const cashFlowData = useMemo(() => {
    if (serverReport?.cashFlow) return serverReport.cashFlow;
    let inflows = 0;
    let outflows = 0;
    for (const l of ledgerLines) {
      if (l.accountId === '1010' || l.accountId === '1020') {
        inflows += l.debit;
        outflows += l.credit;
      }
    }
    return { inflows, outflows, netCashFlow: inflows - outflows };
  }, [serverReport, ledgerLines]);

  return (
    <div className="lineage-financial-report reports-workspace flex flex-col h-full bg-white rounded-2xl border border-slate-200 overflow-hidden" dir="rtl">
      {/* Header & Tabs */}
      <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
        <div className="flex bg-slate-200/70 p-1 rounded-xl overflow-x-auto w-full lg:w-auto border border-slate-200">
          <button
            onClick={() => setActiveSubTab('summary')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${activeSubTab === 'summary' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'}`}
          >
            <Activity className="w-4 h-4 inline-block ml-1.5" />
            الملخص
          </button>
          <button
            onClick={() => setActiveSubTab('trialBalance')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'trialBalance' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Activity className="w-4 h-4 inline-block ml-1.5" />
            ميزان المراجعة
          </button>
          <button
            onClick={() => setActiveSubTab('balanceSheet')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'balanceSheet' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Scale className="w-4 h-4 inline-block ml-1.5" />
            الميزانية العمومية
          </button>
          <button
            onClick={() => setActiveSubTab('aging_cashflow')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'aging_cashflow' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Clock className="w-4 h-4 inline-block ml-1.5" />
            أعمار الديون والتدفق النقدي
          </button>
          <button
            onClick={() => setActiveSubTab('invoices')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'invoices' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <FileText className="w-4 h-4 inline-block ml-1.5" />
            سجل الفواتير
          </button>
          <button
            onClick={() => setActiveSubTab('ledger')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'ledger' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4 inline-block ml-1.5" />
            دفتر الأستاذ
          </button>
          <button
            onClick={() => setActiveSubTab('audit')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === 'audit' ? 'bg-white text-indigo-600' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Calendar className="w-4 h-4 inline-block ml-1.5" />
            سجل التدقيق
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
          {(['today', 'thisWeek', 'thisMonth', 'all', 'custom'] as const).map((period) => (
            <button
              key={period}
              onClick={() => setDateFilter(period)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                dateFilter === period ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {period === 'today'
                ? 'اليوم'
                : period === 'thisWeek'
                ? 'الأسبوع'
                : period === 'thisMonth'
                ? 'الشهر'
                : period === 'all'
                ? 'الكل'
                : 'مخصص'}
            </button>
          ))}
        </div>
        {dateFilter === 'custom' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 bg-slate-50" data-report-section data-report-period={reportPeriodLabel} data-report-filters={reportPeriodLabel}>
        {showAndroidDetails && (
          <div className="mb-4 flex justify-end" data-no-print>
            <ReportExportActions business={{ name: storeSettings.businessName, address: storeSettings.businessAddress, phone: storeSettings.businessPhone, taxNumber: storeSettings.taxNumber }} title={({
              summary: 'الملخص المالي للفترة',
              trialBalance: 'ميزان المراجعة وقائمة الدخل',
              balanceSheet: 'الميزانية العمومية',
              aging_cashflow: 'أعمار الديون والتدفقات النقدية',
              invoices: 'سجل الفواتير',
              ledger: 'دفتر الأستاذ العام',
              audit: 'سجل التدقيق'
            } as const)[activeSubTab]} />
          </div>
        )}
        {activeSubTab === 'summary' && (
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-base font-black text-slate-900">الملخص المالي للفترة</h3>
              <p className="mt-1 text-xs text-slate-500">نظرة سريعة على الإيرادات والتكاليف والسيولة والذمم. افتح التبويبات الأخرى للوصول إلى السجلات والتحليل المحاسبي التفصيلي.</p>
              <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">صافي المبيعات دون الضريبة</p><p className="mt-1 text-lg font-black tabular-nums">{formatMoney(netSalesExclTax, storeSettings.currency, decimals)}</p></div>
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">تكلفة البضاعة المباعة</p><p className="mt-1 text-lg font-black tabular-nums">{totalCOGS === null ? 'غير مكتملة' : formatMoney(totalCOGS, storeSettings.currency, decimals)}</p></div>
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">المصروفات والرواتب</p><p className="mt-1 text-lg font-black tabular-nums">{formatMoney(totalExpenses + totalSalaries, storeSettings.currency, decimals)}</p></div>
                <div className="rounded-lg bg-indigo-50 p-3"><p className="text-xs text-indigo-700">صافي الربح المحاسبي</p><p className={`mt-1 text-lg font-black tabular-nums ${netProfit === null ? 'text-amber-700' : netProfit >= 0 ? 'text-indigo-800' : 'text-rose-700'}`}>{netProfit === null ? 'غير مكتمل' : formatMoney(netProfit, storeSettings.currency, decimals)}</p></div>
              </div>
              {saleCostSummary.missingSnapshots > 0 && !serverReport && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-800">تعذر اعتماد الربح لأن {saleCostSummary.missingSnapshots} بند بيع لا يحتوي على تكلفة تاريخية موثقة. لن نستخدم تكلفة المنتج الحالية بدلًا منها.</p>}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h4 className="mb-3 font-bold text-slate-800">الذمم والسيولة</h4>
                <div className="space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-3"><span className="text-slate-600">مستحقات العملاء</span><strong className="tabular-nums">{formatMoney(agingData.totalReceivables, storeSettings.currency, decimals)}</strong></div>
                  <div className="flex items-center justify-between gap-3"><span className="text-slate-600">مستحقات الموردين</span><strong className="tabular-nums">{formatMoney(agingData.totalPayables, storeSettings.currency, decimals)}</strong></div>
                  <div className="flex items-center justify-between gap-3"><span className="text-slate-600">صافي التدفق النقدي</span><strong className="tabular-nums">{formatMoney(cashFlowData.netCashFlow, storeSettings.currency, decimals)}</strong></div>
                </div>
              </section>
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h4 className="mb-3 font-bold text-slate-800">ملخص أعمار الديون</h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2"><span className="text-slate-500">حتى 30 يومًا</span><strong className="mt-1 block">{formatMoney(agingData.bucket0_30, storeSettings.currency, decimals)}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2"><span className="text-slate-500">31–60 يومًا</span><strong className="mt-1 block">{formatMoney(agingData.bucket31_60, storeSettings.currency, decimals)}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2"><span className="text-slate-500">61–90 يومًا</span><strong className="mt-1 block">{formatMoney(agingData.bucket61_90, storeSettings.currency, decimals)}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2"><span className="text-slate-500">أكثر من 90 يومًا</span><strong className="mt-1 block">{formatMoney(agingData.bucket90Plus, storeSettings.currency, decimals)}</strong></div>
                </div>
              </section>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setActiveSubTab('trialBalance')} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white">عرض قائمة الدخل وميزان المراجعة</button>
              <button onClick={() => setActiveSubTab('aging_cashflow')} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">تفاصيل الديون والتدفق النقدي</button>
              <button onClick={() => setActiveSubTab('ledger')} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">فتح دفتر الأستاذ</button>
            </div>
          </div>
        )}
        {activeSubTab === 'trialBalance' && (
          <div className="space-y-6 tabular-nums">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">ميزان المراجعة وقائمة الدخل (مفصول الضريبة)</h3>
              {!showAndroidDetails && (
                <button onClick={exportTrialBalanceCSV} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700">
                  <Download className="h-4 w-4" /> تصدير CSV
                </button>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[680px] text-right text-sm tabular-nums">
                <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-3">البند المالي</th><th className="px-4 py-3">القيمة</th><th className="px-4 py-3">التوضيح</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  <tr><td className="px-4 py-3 font-semibold">صافي المبيعات بدون ضريبة</td><td className="px-4 py-3 font-black">{formatNumber(netSalesExclTax, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">بعد فصل ضريبة القيمة المضافة والمرتجعات</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">صافي ضريبة القيمة المضافة</td><td className="px-4 py-3 font-black">{formatNumber(netVatPayable, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">حساب الضريبة المستحقة</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">تكلفة المبيعات (COGS)</td><td className="px-4 py-3 font-black">{totalCOGS === null ? 'غير مكتملة' : formatNumber(totalCOGS, decimals) + ' ' + storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">تعتمد على تكلفة البيع التاريخية الموثقة</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">المصروفات وتسوية الجرد</td><td className="px-4 py-3 font-black">{formatNumber(totalExpenses + stocktakeAdjustments, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">مصروفات الفترة وتسويات الجرد</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">الرواتب والأجور</td><td className="px-4 py-3 font-black">{formatNumber(totalSalaries, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">الرواتب المسجلة للفترة</td></tr>
                  <tr className="bg-slate-50"><td className="px-4 py-3 font-black">صافي الربح المحاسبي</td><td className="px-4 py-3 font-black text-indigo-700">{netProfit === null ? 'غير مكتمل' : formatMoney(netProfit, storeSettings.currency, decimals)}</td><td className="px-4 py-3 text-xs text-slate-500">بدون ضريبة القيمة المضافة؛ لا يعرض عند نقص التكلفة التاريخية</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">قيمة المخزون الحالية ({storeSettings.inventoryValuationMethod === 'weighted_average' ? 'المتوسط المرجح' : 'FIFO'})</td><td className="px-4 py-3 font-black">{formatMoney(inventoryCostValue, storeSettings.currency, decimals)}</td><td className="px-4 py-3 text-xs text-slate-500">تقييم المخزون الحالي بالتكلفة</td></tr>
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                <h4 className="font-bold text-slate-900 text-sm">ميزان المراجعة التفصيلي</h4>
                <span
                  className={`text-xs font-bold px-3 py-1 rounded-lg border ${
                    Math.abs(totalDebit - totalCredit) < 0.05
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  المدين: {formatNumber(totalDebit, decimals)} | الدائن: {formatNumber(totalCredit, decimals)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-bold">رقم الحساب</th>
                      <th className="px-4 py-3 font-bold">اسم الحساب</th>
                      <th className="px-4 py-3 font-bold">افتتاحي مدين</th>
                      <th className="px-4 py-3 font-bold">افتتاحي دائن</th>
                      <th className="px-4 py-3 font-bold text-emerald-700">حركة مدين</th>
                      <th className="px-4 py-3 font-bold text-rose-700">حركة دائن</th>
                      <th className="px-4 py-3 font-bold text-indigo-700">ختامي مدين</th>
                      <th className="px-4 py-3 font-bold text-indigo-700">ختامي دائن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trialBalanceRows.map((acc: any) => (
                      <tr key={acc.code} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-slate-500">{acc.code}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">{acc.name}</td>
                        <td className="px-4 py-2.5 text-slate-600">{formatNumber(acc.openingDebit, decimals)}</td>
                        <td className="px-4 py-2.5 text-slate-600">{formatNumber(acc.openingCredit, decimals)}</td>
                        <td className="px-4 py-2.5 font-bold text-emerald-600">{formatNumber(acc.periodDebit, decimals)}</td>
                        <td className="px-4 py-2.5 font-bold text-rose-600">{formatNumber(acc.periodCredit, decimals)}</td>
                        <td className="px-4 py-2.5 font-black text-indigo-700">{formatNumber(acc.closingDebit, decimals)}</td>
                        <td className="px-4 py-2.5 font-black text-indigo-700">{formatNumber(acc.closingCredit, decimals)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeSubTab === 'balanceSheet' && (
          <div className="space-y-6 tabular-nums">
            <div className="flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">الميزانية العمومية (Balance Sheet)</h3>
                <p className="text-xs text-slate-500">الأصول = الخصوم + حقوق الملكية + صافي الدخل التراكمي</p>
              </div>
              <span
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${
                  balanceSheetData.balanced
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                {balanceSheetData.balanced ? 'الميزانية متوازنة' : 'يوجد فرق في الميزانية'}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Assets */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="p-4 bg-emerald-50 border-b border-emerald-200 flex justify-between items-center">
                  <h4 className="font-bold text-emerald-950">الأصول (Assets)</h4>
                  <span className="font-black text-emerald-800">{formatMoney(balanceSheetData.totalAssets, storeSettings.currency, decimals)}</span>
                </div>
                {showAndroidDetails ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-right text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-3">رقم الحساب</th><th className="px-4 py-3">الحساب</th><th className="px-4 py-3">الرصيد</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {balanceSheetData.assets.map((a: any) => <tr key={a.code}><td className="px-4 py-2.5 font-mono text-slate-500">{a.code}</td><td className="px-4 py-2.5 font-bold text-slate-800">{a.name}</td><td className="px-4 py-2.5 font-bold tabular-nums">{formatNumber(a.balance, decimals)}</td></tr>)}
                    </tbody>
                    <tfoot className="bg-slate-50 font-black"><tr><td colSpan={2} className="px-4 py-3">إجمالي الأصول</td><td className="px-4 py-3">{formatNumber(balanceSheetData.totalAssets, decimals)}</td></tr></tfoot>
                  </table>
                </div>
                ) : (
                <div className="divide-y divide-slate-100">
                  {balanceSheetData.assets.map((a: any) => (
                    <div key={a.code} className="px-4 py-3 flex justify-between items-center text-sm">
                      <span><span className="font-mono text-xs text-slate-400 ml-2">[{a.code}]</span><span className="font-bold text-slate-800">{a.name}</span></span>
                      <span className="font-bold text-slate-900">{formatNumber(a.balance, decimals)}</span>
                    </div>
                  ))}
                </div>
                )}
              </div>

              {/* Liabilities & Equity */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="p-4 bg-indigo-50 border-b border-indigo-200 flex justify-between items-center">
                  <h4 className="font-bold text-indigo-950">الخصوم وحقوق الملكية</h4>
                  <span className="font-black text-indigo-800">
                    {formatMoney(balanceSheetData.totalLiabilitiesAndEquity, storeSettings.currency, decimals)}
                  </span>
                </div>
                {showAndroidDetails ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-right text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-3">رقم الحساب</th><th className="px-4 py-3">الحساب</th><th className="px-4 py-3">الرصيد</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {balanceSheetData.liabilities.map((row: any) => <tr key={row.code}><td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td><td className="px-4 py-2.5 font-bold text-slate-800">{row.name}</td><td className="px-4 py-2.5 font-bold tabular-nums">{formatNumber(row.balance, decimals)}</td></tr>)}
                      {balanceSheetData.equity.map((row: any) => <tr key={row.code}><td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td><td className="px-4 py-2.5 font-bold text-slate-800">{row.name}</td><td className="px-4 py-2.5 font-bold tabular-nums">{formatNumber(row.balance, decimals)}</td></tr>)}
                      <tr className="bg-slate-50"><td colSpan={2} className="px-4 py-3 font-bold text-indigo-700">صافي الدخل التراكمي للفترة الجارية</td><td className="px-4 py-3 font-black text-indigo-700">{formatNumber(balanceSheetData.netIncome, decimals)}</td></tr>
                    </tbody>
                    <tfoot className="bg-slate-50 font-black"><tr><td colSpan={2} className="px-4 py-3">إجمالي الخصوم وحقوق الملكية</td><td className="px-4 py-3">{formatNumber(Number(balanceSheetData.totalLiabilitiesAndEquity ?? (Number(balanceSheetData.totalLiabilities || 0) + Number(balanceSheetData.totalEquity || 0) + Number(balanceSheetData.netIncome || 0))), decimals)}</td></tr></tfoot>
                  </table>
                </div>
                ) : (
                <div className="divide-y divide-slate-100">
                  {balanceSheetData.liabilities.map((row: any) => (
                    <div key={row.code} className="px-4 py-3 flex justify-between items-center text-sm">
                      <span><span className="font-mono text-xs text-slate-400 ml-2">[{row.code}]</span><span className="font-bold text-slate-800">{row.name}</span></span>
                      <span className="font-bold text-slate-900">{formatNumber(row.balance, decimals)}</span>
                    </div>
                  ))}
                  {balanceSheetData.equity.map((row: any) => (
                    <div key={row.code} className="px-4 py-3 flex justify-between items-center text-sm">
                      <span><span className="font-mono text-xs text-slate-400 ml-2">[{row.code}]</span><span className="font-bold text-slate-800">{row.name}</span></span>
                      <span className="font-bold text-slate-900">{formatNumber(row.balance, decimals)}</span>
                    </div>
                  ))}
                  <div className="px-4 py-3 flex justify-between items-center text-sm bg-slate-50">
                    <span className="font-bold text-indigo-700">صافي الدخل التراكمي للفترة الجارية</span>
                    <span className="font-black text-indigo-700">{formatNumber(balanceSheetData.netIncome, decimals)}</span>
                  </div>
                </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Debt Aging & Cash Flow Tab */}
        {activeSubTab === 'aging_cashflow' && (
          <div className="space-y-6 tabular-nums">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center gap-2 mb-4">
                <Wallet className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">ملخص التدفقات النقدية (الصندوق والبنك 1010 + 1020)</h3>
                  <p className="text-xs text-slate-500">حركة السيولة النقدية الفعلية خلال الفترة المحددة</p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-xs font-bold text-emerald-700 mb-1">التدفقات النقدية الداخلة (مقبوضات)</p>
                  <p className="text-2xl font-black text-emerald-800">
                    {formatMoney(cashFlowData.inflows, storeSettings.currency, decimals)}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
                  <p className="text-xs font-bold text-rose-700 mb-1">التدفقات النقدية الخارجة (مدفوعات)</p>
                  <p className="text-2xl font-black text-rose-800">
                    {formatMoney(cashFlowData.outflows, storeSettings.currency, decimals)}
                  </p>
                </div>
                <div className={`p-4 rounded-xl border ${Number(cashFlowData.netCashFlow) >= 0 ? 'bg-indigo-50 border-indigo-200' : 'bg-amber-50 border-amber-200'}`}>
                  <p className="text-xs font-bold text-slate-700 mb-1">صافي التدفق النقدي للفترة</p>
                  <p className={`text-2xl font-black ${Number(cashFlowData.netCashFlow) >= 0 ? 'text-indigo-800' : 'text-amber-800'}`}>
                    {formatMoney(cashFlowData.netCashFlow, storeSettings.currency, decimals)}
                  </p>
                </div>
              </div>
            </div>

            {showAndroidDetails && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 className="mb-3 text-base font-bold text-slate-900">تفاصيل حركات الصندوق والبنك</h3>
              <p className="mb-3 text-xs text-slate-500">حركات الحسابات النقدية والبنكية المعرفة في دليل الحسابات ضمن الفترة المحددة.</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-right text-xs tabular-nums">
                  <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="px-3 py-2">التاريخ</th><th className="px-3 py-2">الحساب</th><th className="px-3 py-2">البيان</th><th className="px-3 py-2">المرجع</th><th className="px-3 py-2">مدين</th><th className="px-3 py-2">دائن</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerLines.filter((line) => cashBankAccountCodes.has(String(line.accountId))).map((line, index) => (
                      <tr key={line.id ?? index}>
                        <td className="px-3 py-2">{format(new Date(line.date), 'yyyy-MM-dd HH:mm')}</td>
                        <td className="px-3 py-2 font-bold">{line.accountName}</td>
                        <td className="px-3 py-2">{line.description}</td>
                        <td className="px-3 py-2">{line.referenceType || '—'}:{line.referenceId ? String(line.referenceId).slice(0, 8) : '—'}</td>
                        <td className="px-3 py-2">{formatNumber(line.debit, decimals)}</td>
                        <td className="px-3 py-2">{formatNumber(line.credit, decimals)}</td>
                      </tr>
                    ))}
                    {!ledgerLines.some((line) => cashBankAccountCodes.has(String(line.accountId))) && <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">لا توجد حركات نقدية أو بنكية في الفترة المحددة</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-amber-600" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">تقرير أعمار الديون والذمم (Debt Aging)</h3>
                    <p className="text-xs text-slate-500">توزيع الفواتير الآجلة غير المسددة حسب تاريخ استحقاقها</p>
                  </div>
                </div>
                <div className="flex gap-3 text-xs font-bold">
                  <span className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700">
                    إجمالي ذمم العملاء: {formatMoney(agingData.totalReceivables, storeSettings.currency, decimals)}
                  </span>
                  <span className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
                    إجمالي مستحقات الموردين: {formatMoney(agingData.totalPayables, storeSettings.currency, decimals)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-xs font-bold text-slate-500 mb-1">0 - 30 يوماً (حديثة)</p>
                  <p className="text-xl font-black text-slate-900">
                    {formatMoney(agingData.bucket0_30, storeSettings.currency, decimals)}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50">
                  <p className="text-xs font-bold text-amber-700 mb-1">31 - 60 يوماً</p>
                  <p className="text-xl font-black text-amber-800">
                    {formatMoney(agingData.bucket31_60, storeSettings.currency, decimals)}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-orange-200 bg-orange-50/60">
                  <p className="text-xs font-bold text-orange-700 mb-1">61 - 90 يوماً</p>
                  <p className="text-xl font-black text-orange-800">
                    {formatMoney(agingData.bucket61_90, storeSettings.currency, decimals)}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-rose-200 bg-rose-50">
                  <p className="text-xs font-bold text-rose-700 mb-1">أكثر من 90 يوماً (متأخرة جداً)</p>
                  <p className="text-xl font-black text-rose-800">
                    {formatMoney(agingData.bucket90Plus, storeSettings.currency, decimals)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Invoices Tab */}
        {activeSubTab === 'invoices' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">الرقم</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">التاريخ</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">الطرف</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">الدفع</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">الحالة</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">الإجمالي</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-600">معاينة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {combinedLogs.map((log) => (
                    <tr
                      key={`${log.type}-${log.id}`}
                      className={`hover:bg-slate-50 ${(log.type === 'sale' && onViewReceipt) || (log.type === 'purchase' && onViewPurchase) ? 'cursor-pointer' : ''}`}
                      onClick={() => {
                        if (log.type === 'sale' && onViewReceipt) onViewReceipt(log.original as Order);
                        else if (log.type === 'purchase' && onViewPurchase) onViewPurchase(log.original as Purchase);
                      }}
                    >
                      <td className="px-4 py-3 font-mono text-xs font-bold">{log.receiptNumber}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                        {format(new Date(log.date), 'yyyy-MM-dd HH:mm')}
                      </td>
                      <td className="px-4 py-3 font-bold">{log.partyName}</td>
                      <td className="px-4 py-3 text-xs font-bold">
                        {log.paymentMethod === 'cash'
                          ? 'نقدي'
                          : log.paymentMethod === 'card'
                          ? 'شبكة'
                          : log.paymentMethod === 'mixed'
                          ? 'مختلط'
                          : log.paymentMethod === 'credit'
                          ? 'آجل'
                          : log.paymentMethod}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-xs font-bold whitespace-nowrap ${
                            log.status === 'void' || log.status === 'returned' || log.status === 'unpaid'
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : log.status === 'completed' || log.status === 'paid'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-amber-50 border-amber-200 text-amber-700'
                          }`}
                        >
                          {log.status === 'completed'
                            ? 'مكتمل'
                            : log.status === 'void'
                            ? 'ملغاة'
                            : log.status === 'returned'
                            ? 'مرتجع'
                            : log.status === 'partially_returned'
                            ? 'مرتجع جزئي'
                            : log.status === 'paid'
                            ? 'مسدد'
                            : log.status === 'unpaid'
                            ? 'غير مسدد'
                            : log.status === 'partial'
                            ? 'جزئي'
                            : log.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900 tabular-nums">{formatNumber(log.amount, decimals)}</td>
                      <td className="px-4 py-3">
                        {(log.type === 'sale' || log.type === 'purchase') && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (log.type === 'sale' && onViewReceipt) onViewReceipt(log.original as Order);
                              else if (log.type === 'purchase' && onViewPurchase) onViewPurchase(log.original as Purchase);
                            }}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                          >
                            <Receipt className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {combinedLogs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        لا توجد فواتير في هذه الفترة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Double-Entry General Ledger Tab */}
        {activeSubTab === 'ledger' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden p-5">
            <div className="flex flex-wrap justify-between items-center gap-4 mb-5">
              <div>
                <h3 className="text-lg font-bold text-slate-900">دفتر الأستاذ العام (قيود القيد المزدوج)</h3>
                <p className="text-slate-500 text-xs">سطور القيود المحاسبية المتوازنة المسجلة في النظام</p>
              </div>
              <div className="flex gap-3 text-xs font-bold tabular-nums">
                <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700">
                  إجمالي المدين: {formatNumber(totalDebit, decimals)}
                </span>
                <span className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
                  إجمالي الدائن: {formatNumber(totalCredit, decimals)}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs">
                  <tr>
                    <th className="px-4 py-3 font-bold text-slate-600">التاريخ</th>
                    <th className="px-4 py-3 font-bold text-slate-600">الحساب</th>
                    <th className="px-4 py-3 font-bold text-slate-600">البيان</th>
                    <th className="px-4 py-3 font-bold text-slate-600">المرجع</th>
                    <th className="px-4 py-3 font-bold text-emerald-700">مدين</th>
                    <th className="px-4 py-3 font-bold text-rose-700">دائن</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {ledgerLines.map((line, idx) => (
                    <tr key={line.id ?? idx} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-slate-600">{format(new Date(line.date), 'yyyy-MM-dd HH:mm')}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-900">
                        <span className="font-mono text-slate-400 ml-1">[{line.accountId}]</span>
                        {line.accountName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{line.description}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">
                        {line.referenceType}:{String(line.referenceId).slice(0, 8)}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-emerald-600">
                        {line.debit > 0 ? formatNumber(line.debit, decimals) : '-'}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-rose-600">
                        {line.credit > 0 ? formatNumber(line.credit, decimals) : '-'}
                      </td>
                    </tr>
                  ))}
                  {ledgerLines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        لا توجد قيود محاسبية مسجلة في هذه الفترة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Audit Log Tab */}
        {activeSubTab === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden p-5">
            <h3 className="text-lg font-bold text-slate-900 mb-1">سجل التدقيق (Audit Log)</h3>
            <p className="text-slate-500 text-xs mb-5">تتبع دقيق لجميع العمليات التي تمت على النظام</p>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-bold text-slate-600">التاريخ والوقت</th>
                    <th className="px-4 py-3 font-bold text-slate-600">المستخدم</th>
                    <th className="px-4 py-3 font-bold text-slate-600">المعاملة</th>
                    <th className="px-4 py-3 font-bold text-slate-600">التفاصيل</th>
                    <th className="px-4 py-3 font-bold text-slate-600">الفرع</th>
                    <th className="px-4 py-3 font-bold text-slate-600">القيمة / الكمية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {[...auditLogs]
                    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                    .map((log, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-600">
                          {format(new Date(log.date), 'yyyy-MM-dd HH:mm:ss')}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">{log.userName}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 font-bold text-slate-700">
                            {log.operationName}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
                        <td className="px-4 py-2.5 text-slate-600">{log.branchId || '-'}</td>
                        <td className="px-4 py-2.5 font-bold" dir="ltr">
                          {formatNumber(log.value, decimals)} / {log.quantity || 0}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

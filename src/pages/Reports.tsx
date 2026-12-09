import { useState, useRef, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { getFirstPosRecordWhereEquals, getPosRecordsWhereEquals } from '../services/posDataAccess';
import { usePosEntityRecords } from '../hooks/usePosEntityRecords';
import type { Order, OrderItem, Purchase, PurchaseItem, Product } from '../db/db';
import { PurchaseReceipt } from '../components/PurchaseReceipt';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from 'recharts';
import {
  TrendingUp,
  ShoppingBag,
  CreditCard,
  Banknote,
  Receipt,
  Printer,
  X,
  Users,
  RotateCcw,
  Calendar,
  Package,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Download,
  DollarSign,
  PieChart as PieChartIcon,
  Activity,
  Ban,
  Eye,
} from 'lucide-react';
import { format, subDays, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, isWithinInterval } from 'date-fns';
import { arSA } from 'date-fns/locale';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'react-hot-toast';
import { Receipt as ReceiptComponent } from '../components/Receipt';
import { useSettings } from '../hooks/useSettings';
import FinancialReport from '../components/FinancialReport';
import OperationalReports from '../components/OperationalReports';
import ReportExportActions from '../components/ReportExportActions';
import { saveCsvContent } from '../utils/reportExport';
import { dispatchOperation } from '../services/operationService';
import { generateUUID } from '../utils/uuid';
import { useAuth } from '../context/AuthContext';
import ConfirmationModal from '../components/ConfirmationModal';
import { ItemCardModal } from '../components/ItemCardModal';
import { formatNumber, formatQty } from '../utils/format';
import { buildOperationalProductReport } from '../utils/operationalProductReport';
import { getImmutableSaleLineCostTotal } from '../utils/salesCostSnapshot';

export default function Reports() {
  const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const { user } = useAuth();
  const [activeMainTab, setActiveMainTab] = useState<'overview' | 'products' | 'operations' | 'financial'>('overview');
  const [productReportMode, setProductReportMode] = useState<'all' | 'selected'>('all');
  const [selectedReportProductIds, setSelectedReportProductIds] = useState<number[]>([]);
  const [showOverviewDetails, setShowOverviewDetails] = useState(false);
  const [showProductDetails, setShowProductDetails] = useState(false);
  const orders = usePosEntityRecords<any>('orders');
  const orderItems = usePosEntityRecords<any>('orderItems');
  const returns = usePosEntityRecords<any>('returns');
  const returnItems = usePosEntityRecords<any>('returnItems');
  const inventoryBatches = usePosEntityRecords<any>('inventoryBatches');
  const products = usePosEntityRecords<any>('products');
  const expenses = usePosEntityRecords<any>('expenses');
  const payrolls = usePosEntityRecords<any>('payroll');
  const journalEntries = usePosEntityRecords<any>('journalEntries');
  const transactions = usePosEntityRecords<any>('transactions');
  const customers = usePosEntityRecords<any>('customers');
  const suppliers = usePosEntityRecords<any>('suppliers');
  const purchases = usePosEntityRecords<any>('purchases');
  const loyaltyTransactions = usePosEntityRecords<any>('loyaltyTransactions');

  const [dateFilter, setDateFilter] = useState<'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'custom'>('today');
  const [customStartDate, setCustomStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));

  const storeSettings = useSettings();
  const decimals = storeSettings.currencyDecimals ?? 2;
  const qtyDecimals = storeSettings.quantityDecimals ?? 3;

  const [selectedOrder, setSelectedOrder] = useState<{ order: Order; items: OrderItem[] } | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<{ purchase: Purchase; items: PurchaseItem[] } | null>(null);
  const [returnTarget, setReturnTarget] = useState<{ order: Order; items: OrderItem[] } | null>(null);
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [itemCardProduct, setItemCardProduct] = useState<Product | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);

  const hasPermission = (permission: string) => {
    return user?.role === 'admin' || user?.permissions?.includes(permission);
  };

  const handlePrint = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: selectedOrder
      ? `Receipt-${selectedOrder.order.receiptNumber}`
      : selectedPurchase
      ? `Purchase-${selectedPurchase.purchase.id}`
      : 'Receipt',
  });

  const handleViewReceipt = async (order: Order) => {
    const items = await getPosRecordsWhereEquals<any>('orderItems', 'orderId', order.id!);
    setSelectedOrder({ order, items });
  };

  const handleViewPurchase = async (purchase: Purchase) => {
    const items = await getPosRecordsWhereEquals<any>('purchaseItems', 'purchaseId', purchase.id!);
    setSelectedPurchase({ purchase, items });
  };

  const handleReturnOrderClick = (order: Order, items: OrderItem[]) => {
    if (order.status === 'void') {
      toast.error('الفاتورة ملغاة بالكامل ولا يمكن إرجاعها');
      return;
    }
    if (order.netAmount < 0 || order.status === 'returned') {
      toast.error('تم إرجاع هذه الفاتورة بالكامل مسبقاً');
      return;
    }

    const returnableItems = items.filter((item) => Math.max(0, Number(item.quantity) - Number(item.returnedQuantity || 0)) > 0);
    if (returnableItems.length === 0) {
      toast.error('لا توجد كميات متبقية قابلة للإرجاع في هذه الفاتورة');
      return;
    }
    setReturnTarget({ order, items });
  };

  const confirmReturnOrder = async () => {
    if (!returnTarget) return;
    const { order, items } = returnTarget;
    const returnableItems = items
      .map((item) => ({
        item,
        remainingQty: Math.max(0, Number(item.quantity) - Number(item.returnedQuantity || 0)),
      }))
      .filter((entry) => entry.remainingQty > 0);

    try {
      const returnId = generateUUID();
      const returnNumber = `RET-${Date.now()}`;
      const currentShift = await getFirstPosRecordWhereEquals<any>('shifts', 'status', 'open');

      await dispatchOperation(
        'return',
        {
          id: returnId,
          returnNumber,
          originalOrderId: order.id!,
          refundMethod: order.paymentMethod === 'credit' ? 'credit_adjustment' : order.paymentMethod === 'card' ? 'card' : 'cash',
          reason: 'إرجاع كامل من شاشة التقارير',
          branchId: user?.branchId,
          shiftId: currentShift?.id,
          createdBy: user?.name || 'مستخدم',
          items: returnableItems.map(({ item, remainingQty }) => ({
            orderItemId: item.id,
            productId: item.productId,
            quantity: remainingQty,
          })),
        },
        user?.branchId
      );

      toast.success(`تم إصدار مستند المرتجع بنجاح: ${returnNumber}`);
      setSelectedOrder(null);
    } catch (error: any) {
      console.error('Error returning order:', error);
      toast.error(error?.message || 'حدث خطأ أثناء إرجاع الفاتورة');
    } finally {
      setReturnTarget(null);
    }
  };

  const confirmVoidOrder = async (reason?: string) => {
    if (!voidTarget) return;
    try {
      const currentShift = await getFirstPosRecordWhereEquals<any>('shifts', 'status', 'open');
      await dispatchOperation(
        'order_void',
        {
          orderId: voidTarget.id!,
          reason: reason || 'إلغاء فاتورة من شاشة التقارير',
          shiftId: currentShift?.id,
          branchId: user?.branchId,
          createdBy: user?.name || 'مستخدم',
        },
        user?.branchId
      );
      toast.success(`تم إلغاء الفاتورة ${voidTarget.receiptNumber} وعكس القيود والمخزون`);
      setSelectedOrder(null);
    } catch (error: any) {
      console.error('Error voiding order:', error);
      toast.error(error?.message || 'تعذر إلغاء الفاتورة');
    } finally {
      setVoidTarget(null);
    }
  };

  const stats = useMemo(() => {
    const today = new Date();
    let startDate = startOfDay(today);
    let endDate = endOfDay(today);

    switch (dateFilter) {
      case 'yesterday': {
        const yesterday = subDays(today, 1);
        startDate = startOfDay(yesterday);
        endDate = endOfDay(yesterday);
        break;
      }
      case 'thisWeek':
        startDate = startOfWeek(today, { weekStartsOn: 6 });
        endDate = endOfWeek(today, { weekStartsOn: 6 });
        break;
      case 'thisMonth':
        startDate = startOfMonth(today);
        endDate = endOfMonth(today);
        break;
      case 'custom':
        startDate = startOfDay(new Date(customStartDate));
        endDate = endOfDay(new Date(customEndDate));
        break;
      case 'today':
      default:
        startDate = startOfDay(today);
        endDate = endOfDay(today);
        break;
    }

    const filteredOrders = orders.filter((o) => {
      if (o.status === 'void') return false;
      const d = new Date(o.createdAt);
      return d >= startDate && d <= endDate;
    });

    const filteredReturns = returns.filter((r) => {
      const d = new Date(r.createdAt);
      return d >= startDate && d <= endDate;
    });

    const filteredExpenses = expenses.filter((e) => {
      const d = new Date(e.date);
      return d >= startDate && d <= endDate;
    });

    const filteredPayrolls = payrolls.filter((p) => {
      const d = new Date(p.paymentDate);
      return d >= startDate && d <= endDate;
    });

    const stocktakeJournalIds = new Set(
      journalEntries
        .filter((je) => {
          if (je.referenceType !== 'stocktake') return false;
          const d = new Date(je.date);
          return d >= startDate && d <= endDate;
        })
        .map((je) => je.id)
    );
    const stocktakeAdjustments = transactions
      .filter((t) => t.accountId === '5400' && stocktakeJournalIds.has(t.journalEntryId))
      .reduce((s, t) => s + Number(t.debit || 0) - Number(t.credit || 0), 0);

    // VAT-Inclusive separation: netRevenueExclTax excludes VAT payable (Account 2200)
    const grossSalesInclVat = filteredOrders.reduce((sum, o) => sum + Number(o.netAmount || 0), 0);
    const salesVat = filteredOrders.reduce((sum, o) => sum + Number(o.taxAmount || 0), 0);
    const totalReturnsInclVat = filteredReturns.reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);
    const returnsVat = filteredReturns.reduce((sum, r) => sum + Number(r.taxAmount || 0), 0);

    const netCollectedInclVat = grossSalesInclVat - totalReturnsInclVat;
    const netVatPayable = salesVat - returnsVat;
    const totalRevenueExclVat = netCollectedInclVat - netVatPayable;

    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const totalPayrolls = filteredPayrolls.reduce((sum, p) => sum + Number(p.netSalary || 0), 0);

    const cashReturns = filteredReturns.filter((r) => r.refundMethod === 'cash').reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);
    const cardReturns = filteredReturns.filter((r) => r.refundMethod === 'card').reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);
    const creditReturns = filteredReturns
      .filter((r) => r.refundMethod === 'credit_adjustment')
      .reduce((sum, r) => sum + Number(r.totalRefund || 0), 0);

    const cashRevenue =
      filteredOrders.reduce((sum, o) => {
        if (o.paymentMethod === 'cash') return sum + Number(o.netAmount || 0);
        if (o.paymentMethod === 'mixed') return sum + Number(o.cashAmount || 0);
        return sum;
      }, 0) - cashReturns;

    const cardRevenue =
      filteredOrders.reduce((sum, o) => {
        if (o.paymentMethod === 'card') return sum + Number(o.netAmount || 0);
        if (o.paymentMethod === 'mixed') return sum + Number(o.cardAmount || 0);
        return sum;
      }, 0) - cardReturns;

    const creditRevenue =
      filteredOrders
        .filter((o) => o.paymentMethod === 'credit')
        .reduce((sum, o) => sum + Number(o.netAmount || 0), 0) - creditReturns;

    const filteredOrderIds = new Set(filteredOrders.map((o) => o.id));
    const filteredOrderItems = orderItems.filter((item) => filteredOrderIds.has(item.orderId));

    let grossCost = 0;
    let missingCostSnapshotCount = 0;
    filteredOrderItems.forEach((item) => {
      const lineCost = getImmutableSaleLineCostTotal(item);
      if (lineCost === null) missingCostSnapshotCount += 1;
      else grossCost += lineCost;
    });

    const returnedCost = filteredReturns.reduce((sum, r) => sum + Number(r.totalCostReversed || 0), 0);
    const totalCost = Math.max(0, grossCost - returnedCost);

    const grossProfit = missingCostSnapshotCount > 0 ? null : totalRevenueExclVat - totalCost;
    const netProfit = grossProfit === null ? null : grossProfit - totalExpenses - totalPayrolls - stocktakeAdjustments;

    // Last 7 days chart excluding voided orders & separating VAT
    const chartData = Array.from({ length: 7 }).map((_, i) => {
      const date = subDays(today, 6 - i);
      const dayStart = startOfDay(date);
      const dayEnd = endOfDay(date);

      const dayOrders = orders.filter((o) => {
        if (o.status === 'void') return false;
        const d = new Date(o.createdAt);
        return d >= dayStart && d <= dayEnd;
      });
      const dayReturns = returns.filter((r) => {
        const d = new Date(r.createdAt);
        return d >= dayStart && d <= dayEnd;
      });
      const dayExpenses = expenses.filter((e) => {
        const d = new Date(e.date);
        return d >= dayStart && d <= dayEnd;
      });

      const dayNetSales =
        dayOrders.reduce((s, o) => s + (Number(o.netAmount || 0) - Number(o.taxAmount || 0)), 0) -
        dayReturns.reduce((s, r) => s + (Number(r.totalRefund || 0) - Number(r.taxAmount || 0)), 0);

      return {
        name: format(date, 'EEEE', { locale: arSA }),
        total: Math.round(dayNetSales * 100) / 100,
        expenses: Math.round(dayExpenses.reduce((s, e) => s + Number(e.amount || 0), 0) * 100) / 100,
      };
    });

    const productSales: Record<string, { productId: number; name: string; quantity: number; revenue: number }> = {};
    filteredOrderItems.forEach((item) => {
      if (!productSales[item.productId]) {
        productSales[item.productId] = { productId: item.productId, name: item.productName, quantity: 0, revenue: 0 };
      }
      productSales[item.productId].quantity += Number(item.quantity || 0);
      productSales[item.productId].revenue += Number(item.total || 0) - Number(item.taxAmount || 0);
    });

    const topProducts = Object.values(productSales)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    const expenseCategories: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      expenseCategories[e.category] = (expenseCategories[e.category] || 0) + Number(e.amount || 0);
    });

    const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'];
    const expenseData = Object.entries(expenseCategories).map(([name, value], index) => ({
      name,
      value,
      color: COLORS[index % COLORS.length],
    }));

    const batchValue = inventoryBatches.reduce(
      (sum, b) => sum + Math.max(0, Number(b.remainingQuantity || 0)) * Number(b.costPrice || 0),
      0
    );
    const productsFallbackValue = products.reduce(
      (sum, p) => sum + Math.max(0, Number(p.stockQuantity || 0)) * Number(p.costPrice || 0),
      0
    );
    const totalInventoryValue = inventoryBatches.length > 0 ? batchValue : productsFallbackValue;
    const totalRetailValue = products.reduce((sum, p) => sum + Math.max(0, p.stockQuantity) * p.sellingPrice, 0);
    const totalReceivables = customers.reduce((sum, c) => sum + Number(c.balance || 0), 0);
    const totalPayables = suppliers.reduce((sum, s) => sum + Number(s.balance || 0), 0);
    const lowStockItems = products.filter((p) => (!p.itemType || p.itemType === 'stock') && p.stockQuantity <= (p.minStockLevel || 10));

    const totalPurchases = purchases
      .filter((p) => isWithinInterval(new Date(p.date), { start: startDate, end: endDate }))
      .reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);

    const filteredLoyalty = loyaltyTransactions.filter((t) => {
      const d = new Date(t.date);
      return d >= startDate && d <= endDate;
    });

    const totalPointsEarned = filteredLoyalty.filter((t) => t.type === 'earn').reduce((sum, t) => sum + t.points, 0);
    const totalPointsRedeemed = filteredLoyalty.filter((t) => t.type === 'redeem').reduce((sum, t) => sum + Math.abs(t.points), 0);
    const pointsValueRedeemed = totalPointsRedeemed * 0.1;

    const recentOrders = [...filteredOrders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 10);

    return {
      totalRevenueExclVat,
      netCollectedInclVat,
      netVatPayable,
      totalExpenses,
      totalPayrolls,
      stocktakeAdjustments,
      totalCost,
      missingCostSnapshotCount,
      totalPurchases,
      totalPointsEarned,
      totalPointsRedeemed,
      pointsValueRedeemed,
      grossProfit,
      netProfit,
      totalOrders: filteredOrders.length,
      cashRevenue,
      cardRevenue,
      creditRevenue,
      chartData,
      topProducts,
      expenseData,
      totalInventoryValue,
      totalRetailValue,
      totalReceivables,
      totalPayables,
      lowStockItems,
      recentOrders,
      filteredOrders: [...filteredOrders].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      startDate,
      endDate,
    };
  }, [
    orders,
    orderItems,
    returns,
    inventoryBatches,
    products,
    expenses,
    payrolls,
    journalEntries,
    transactions,
    customers,
    suppliers,
    purchases,
    loyaltyTransactions,
    dateFilter,
    customStartDate,
    customEndDate,
  ]);

  const operationalProductRows = useMemo(() => buildOperationalProductReport({
    orders,
    orderItems,
    returns,
    returnItems,
    products,
    startDate: stats.startDate,
    endDate: stats.endDate,
    mode: productReportMode,
    selectedProductIds: selectedReportProductIds,
  }), [orders, orderItems, returns, returnItems, products, stats.startDate, stats.endDate, productReportMode, selectedReportProductIds]);

  const productReportTotals = useMemo(() => operationalProductRows.reduce((totals, row) => ({
    quantity: totals.quantity + row.netQuantity,
    sales: totals.sales + row.netSales,
    cost: totals.cost + row.netCost,
    profit: totals.profit + (row.profit ?? 0),
    missingCostSnapshots: totals.missingCostSnapshots + (row.missingCostSnapshot ? 1 : 0),
  }), { quantity: 0, sales: 0, cost: 0, profit: 0, missingCostSnapshots: 0 }), [operationalProductRows]);

  const handleExportCSV = async () => {
    const headers = ['رقم الفاتورة', 'التاريخ', 'الصافي بدون ضريبة', 'الضريبة', 'الإجمالي شامل الضريبة', 'طريقة الدفع', 'مزود الشبكة', 'رقم العملية', 'الحالة'];
    const rows = stats.filteredOrders.map((order) => [
      order.receiptNumber,
      format(new Date(order.createdAt), 'yyyy-MM-dd HH:mm'),
      (Number(order.netAmount || 0) - Number(order.taxAmount || 0)).toFixed(2),
      Number(order.taxAmount || 0).toFixed(2),
      Number(order.netAmount || 0).toFixed(2),
      order.paymentMethod,
      order.paymentProvider === 'bankak' ? 'بنكك' : order.paymentProvider === 'fawry' ? 'فوري' : order.paymentProvider === 'kashi' ? 'كاشي' : '',
      order.paymentReference || '',
      order.status,
    ]);
    const csvCell = (value: unknown) => {
      const text = String(value ?? '');
      const safeText = typeof value === 'string' && /^[\s\u0000]*[=+@-]/.test(text) ? "'" + text : text;
      return '"' + safeText.replace(/"/g, '""') + '"';
    };
    const csvContent = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    await saveCsvContent('تفاصيل المبيعات', csvContent);
    toast.success(isAndroidApp ? 'تم حفظ ملف CSV في التنزيلات' : 'تم تجهيز ملف CSV');
  };

  return (
    <div className="lineage-page lineage-reports-page reports-workspace flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-[var(--app-bg)] p-3 custom-scrollbar sm:p-6" dir="rtl" data-report-section data-report-period={`${format(stats.startDate, "yyyy-MM-dd")} – ${format(stats.endDate, "yyyy-MM-dd")}`} data-report-filters={activeMainTab === "products" ? (productReportMode === "selected" ? `عدد الأصناف المحددة: ${selectedReportProductIds.length}` : "كل الأصناف") : ""}>
      <div className="mb-4 flex shrink-0 flex-col items-stretch justify-between gap-3 sm:mb-6 md:flex-row md:items-center" data-no-print>
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Activity className="w-6 h-6 text-indigo-600" />
            <span>التقارير والمبيعات</span>
          </h2>
          <p className="text-slate-500 text-sm mt-1">
            تحليل صافي الإيرادات (بعد فصل ضريبة القيمة المضافة) والتكاليف والقوائم المالية
          </p>
          <div className="mt-3 flex w-full max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-200/70 p-1 sm:mt-4 sm:w-fit">
            <button
              onClick={() => setActiveMainTab('overview')}
              className={`px-5 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                activeMainTab === 'overview' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:bg-slate-200/50'
              }`}
            >
              نظرة عامة
            </button>
            <button
              onClick={() => setActiveMainTab('products')}
              className={`px-5 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                activeMainTab === 'products' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:bg-slate-200/50'
              }`}
            >
              تقارير الأصناف والأرباح
            </button>
            <button
              onClick={() => setActiveMainTab('operations')}
              className={`px-5 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                activeMainTab === 'operations' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:bg-slate-200/50'
              }`}
            >
              التقارير التشغيلية
            </button>
            <button
              onClick={() => setActiveMainTab('financial')}
              className={`px-5 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                activeMainTab === 'financial' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:bg-slate-200/50'
              }`}
            >
              التقارير المالية المتقدمة
            </button>
          </div>
        </div>

        {activeMainTab !== 'financial' && (
          <ReportExportActions business={{ name: storeSettings.businessName, address: storeSettings.businessAddress, phone: storeSettings.businessPhone, taxNumber: storeSettings.taxNumber }} title={activeMainTab === 'overview'
            ? 'نظرة عامة للمبيعات'
            : activeMainTab === 'products'
            ? 'تقارير الأصناف والأرباح'
            : 'التقارير التشغيلية'} />
        )}

        {activeMainTab === 'overview' && (
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
            {(['today', 'yesterday', 'thisWeek', 'thisMonth', 'custom'] as const).map((period) => (
              <button
                key={period}
                onClick={() => setDateFilter(period)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  dateFilter === period ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {period === 'today'
                  ? 'اليوم'
                  : period === 'yesterday'
                  ? 'الأمس'
                  : period === 'thisWeek'
                  ? 'هذا الأسبوع'
                  : period === 'thisMonth'
                  ? 'هذا الشهر'
                  : 'مخصص'}
              </button>
            ))}

            <div className="h-6 w-px bg-slate-200 mx-1" />

            <button
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold text-indigo-600 hover:bg-indigo-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>تصدير CSV</span>
            </button>
          </div>
        )}
      </div>

      {activeMainTab === 'overview' && (
        <>
          {dateFilter === 'custom' && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:mb-6 sm:gap-4 sm:p-4">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-500">من:</label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-500">إلى:</label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          )}

          <section className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">صافي المبيعات</p><p className="mt-1 text-lg font-black tabular-nums">{formatNumber(stats.totalRevenueExclVat, decimals)} <span className="text-xs">{storeSettings.currency}</span></p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">إجمالي التحصيل</p><p className="mt-1 text-lg font-black tabular-nums">{formatNumber(stats.netCollectedInclVat, decimals)} <span className="text-xs">{storeSettings.currency}</span></p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">المصروفات والرواتب</p><p className="mt-1 text-lg font-black tabular-nums">{formatNumber(stats.totalExpenses + stats.totalPayrolls, decimals)} <span className="text-xs">{storeSettings.currency}</span></p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">صافي الربح</p><p className={`mt-1 text-lg font-black tabular-nums ${stats.netProfit === null ? 'text-amber-700' : stats.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{stats.netProfit === null ? 'غير مكتمل' : formatNumber(stats.netProfit, decimals) + ' ' + storeSettings.currency}</p></div>
          </section>
          <details className="mb-4 overflow-hidden rounded-xl border border-slate-200 bg-white" open={showOverviewDetails} onToggle={(event) => setShowOverviewDetails((event.currentTarget as HTMLDetailsElement).open)}>
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-indigo-700 marker:hidden">عرض التفاصيل المالية وطرق التحصيل</summary>
          {/* Primary financial summary table */}
          <section className="mb-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-black text-slate-800">ملخص الأداء المالي</h3>
              <p className="mt-1 text-xs text-slate-500">القيم للفترة المحددة، مع فصل ضريبة القيمة المضافة عن الإيرادات.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-right text-sm tabular-nums">
                <thead className="bg-white text-xs text-slate-500"><tr>
                  <th className="px-4 py-3 font-bold">البند</th><th className="px-4 py-3 font-bold">القيمة</th><th className="px-4 py-3 font-bold">ملاحظات</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  <tr><td className="px-4 py-3 font-semibold">صافي المبيعات بدون الضريبة</td><td className="px-4 py-3 font-black">{formatNumber(stats.totalRevenueExclVat, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">بعد خصم المرتجعات</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">صافي ضريبة القيمة المضافة (2200)</td><td className="px-4 py-3 font-black">{formatNumber(stats.netVatPayable, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">المبيعات ناقص ضريبة المرتجعات</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">إجمالي التحصيل شامل الضريبة</td><td className="px-4 py-3 font-black">{formatNumber(stats.netCollectedInclVat, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">المبلغ بعد المرتجعات</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">المصروفات التشغيلية</td><td className="px-4 py-3 font-black">{formatNumber(stats.totalExpenses, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">خلال الفترة</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">الرواتب</td><td className="px-4 py-3 font-black">{formatNumber(stats.totalPayrolls, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">الرواتب المسددة</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">قيمة المخزون بالتكلفة ({storeSettings.inventoryValuationMethod === 'weighted_average' ? 'المتوسط المرجح' : 'FIFO'})</td><td className="px-4 py-3 font-black">{formatNumber(stats.totalInventoryValue, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">القيمة البيعية: {formatNumber(stats.totalRetailValue, decimals)} {storeSettings.currency}</td></tr>
                  <tr className="bg-slate-50"><td className="px-4 py-3 font-black">صافي الربح</td><td className="px-4 py-3 font-black">{stats.netProfit === null ? 'غير مكتمل' : formatNumber(stats.netProfit, decimals) + ' ' + storeSettings.currency}</td><td className="px-4 py-3 text-xs text-slate-500">{stats.netProfit === null ? 'توجد بنود تكلفة تاريخية غير مكتملة' : 'بعد المصروفات والرواتب والتسويات'}</td></tr>
                </tbody>
              </table>
            </div>
          </section>
          </details>

          {stats.missingCostSnapshotCount > 0 && (
            <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-800">
              لا يمكن عرض صافي الربح بدقة: توجد {stats.missingCostSnapshotCount} بنود بيع قديمة بلا تكلفة محفوظة وقت البيع أو تخصيص دفعات صالح. لم يستخدم النظام تكلفة المنتج الحالية بدلًا منها حتى لا يغيّر أرباح الفترات السابقة.
            </p>
          )}

          <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-black text-slate-800">توزيع التحصيل حسب وسيلة الدفع</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-right text-sm tabular-nums">
                <thead className="text-xs text-slate-500"><tr><th className="px-4 py-3">وسيلة الدفع</th><th className="px-4 py-3">صافي التحصيل</th><th className="px-4 py-3">النسبة من التحصيل</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  <tr><td className="px-4 py-3 font-semibold">نقدي</td><td className="px-4 py-3 font-black">{formatNumber(stats.cashRevenue, decimals)} {storeSettings.currency}</td><td className="px-4 py-3">{stats.netCollectedInclVat > 0 ? ((stats.cashRevenue / stats.netCollectedInclVat) * 100).toFixed(1) : '0.0'}%</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">بطاقة / شبكة</td><td className="px-4 py-3 font-black">{formatNumber(stats.cardRevenue, decimals)} {storeSettings.currency}</td><td className="px-4 py-3">{stats.netCollectedInclVat > 0 ? ((stats.cardRevenue / stats.netCollectedInclVat) * 100).toFixed(1) : '0.0'}%</td></tr>
                  <tr><td className="px-4 py-3 font-semibold">آجل / ذمم</td><td className="px-4 py-3 font-black">{formatNumber(stats.creditRevenue, decimals)} {storeSettings.currency}</td><td className="px-4 py-3">{stats.netCollectedInclVat > 0 ? ((stats.creditRevenue / stats.netCollectedInclVat) * 100).toFixed(1) : '0.0'}%</td></tr>
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50"><tr><td className="px-4 py-3 font-black">إجمالي التحصيل</td><td className="px-4 py-3 font-black">{formatNumber(stats.netCollectedInclVat, decimals)} {storeSettings.currency}</td><td className="px-4 py-3 font-black">100%</td></tr></tfoot>
              </table>
            </div>
          </section>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col min-h-[360px]">
              <div className="flex justify-between items-center mb-5">
                <h3 className="text-base font-bold text-slate-900">تحليل صافي المبيعات والمصروفات (آخر 7 أيام)</h3>
              </div>
              <div className="flex-1 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="total" stroke="#4f46e5" strokeWidth={2.5} fill="#4f46e5" fillOpacity={0.08} name="صافي المبيعات" />
                    <Area type="monotone" dataKey="expenses" stroke="#f43f5e" strokeWidth={2.5} fill="#f43f5e" fillOpacity={0.08} name="المصروفات" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col min-h-[360px]">
              <div className="flex justify-between items-center mb-5">
                <h3 className="text-base font-bold text-slate-900">توزيع المصروفات حسب الفئة</h3>
                <PieChartIcon className="w-5 h-5 text-slate-400" />
              </div>
              <div className="flex-1 flex flex-col md:flex-row items-center justify-center gap-6">
                <div className="w-full h-60 md:w-1/2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.expenseData.length > 0 ? stats.expenseData : [{ name: 'لا يوجد', value: 1, color: '#f1f5f9' }]}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={78}
                        paddingAngle={4}
                        dataKey="value"
                      >
                        {stats.expenseData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                        {stats.expenseData.length === 0 && <Cell fill="#f1f5f9" />}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="w-full md:w-1/2 space-y-2.5">
                  {stats.expenseData.map((item, index) => (
                    <div key={index} className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: item.color }} />
                        <span className="text-slate-600">{item.name}</span>
                      </div>
                      <span className="font-bold text-slate-900 tabular-nums">{item.value.toFixed(2)}</span>
                    </div>
                  ))}
                  {stats.expenseData.length === 0 && (
                    <p className="text-sm text-slate-400 text-center">لا توجد مصروفات في هذه الفترة</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Financial Statement Summary Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden mb-6">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">ملخص قائمة الدخل والمركز المالي</h3>
                <p className="text-xs text-slate-500 mt-0.5">فصل ضريبة القيمة المضافة عن صافي الإيرادات والأرباح المحاسبية</p>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-slate-500 tabular-nums">
                <Calendar className="w-4 h-4" />
                <span>
                  {format(stats.startDate, 'yyyy/MM/dd')} - {format(stats.endDate, 'yyyy/MM/dd')}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200">
                    <th className="px-6 py-3 font-bold">البند المحاسبي</th>
                    <th className="px-6 py-3 font-bold">التفاصيل</th>
                    <th className="px-6 py-3 font-bold text-left">المبلغ ({storeSettings.currency})</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-slate-100">
                  <tr className="bg-indigo-50/40">
                    <td className="px-6 py-3.5 font-black text-indigo-950" colSpan={2}>
                      صافي إيرادات المبيعات (بدون ضريبة القيمة المضافة)
                    </td>
                    <td className="px-6 py-3.5 font-black text-indigo-950 text-left">
                      {formatNumber(stats.totalRevenueExclVat, decimals)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3 text-slate-500 pr-10">ضريبة القيمة المضافة المستحقة للهيئة (حساب 2200)</td>
                    <td className="px-6 py-3 text-slate-500">صافي الضريبة المحصلة بعد المرتجعات</td>
                    <td className="px-6 py-3 text-amber-700 font-bold text-left">{formatNumber(stats.netVatPayable, decimals)}</td>
                  </tr>
                  <tr className="bg-rose-50/30">
                    <td className="px-6 py-3.5 font-black text-rose-900" colSpan={2}>
                      تكلفة البضاعة المباعة (COGS التاريخية)
                    </td>
                    <td className="px-6 py-3.5 font-black text-rose-900 text-left">({formatNumber(stats.totalCost, decimals)})</td>
                  </tr>
                  <tr className="bg-emerald-50/40">
                    <td className="px-6 py-3.5 font-black text-emerald-900" colSpan={2}>
                      مجمل الربح (Gross Profit)
                    </td>
                    <td className="px-6 py-3.5 font-black text-emerald-900 text-left">{stats.grossProfit === null ? 'غير مكتمل' : formatNumber(stats.grossProfit, decimals)}</td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3 text-slate-600 pr-10">المصروفات التشغيلية</td>
                    <td className="px-6 py-3 text-slate-500">مصروفات الفترة</td>
                    <td className="px-6 py-3 text-rose-600 font-bold text-left">({formatNumber(stats.totalExpenses, decimals)})</td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3 text-slate-600 pr-10">الرواتب والأجور</td>
                    <td className="px-6 py-3 text-slate-500">مسير الرواتب المنصرف</td>
                    <td className="px-6 py-3 text-rose-600 font-bold text-left">({formatNumber(stats.totalPayrolls, decimals)})</td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3 text-slate-600 pr-10">فروقات وتسويات الجرد (5400)</td>
                    <td className="px-6 py-3 text-slate-500">عجز / فائض المخزون المعتمد</td>
                    <td className="px-6 py-3 text-slate-900 font-bold text-left">
                      {stats.stocktakeAdjustments >= 0
                        ? `(${formatNumber(stats.stocktakeAdjustments, decimals)})`
                        : `+${formatNumber(Math.abs(stats.stocktakeAdjustments), decimals)}`}
                    </td>
                  </tr>
                  <tr className="bg-emerald-600 text-white">
                    <td className="px-6 py-4 font-black text-base" colSpan={2}>
                      صافي الربح المحاسبي النهائي (Net Profit)
                    </td>
                    <td className="px-6 py-4 font-black text-lg text-left">{stats.netProfit === null ? 'غير مكتمل' : formatNumber(stats.netProfit, decimals)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col min-h-[340px]">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900">الأكثر مبيعاً</h3>
                <ShoppingBag className="w-5 h-5 text-indigo-600" />
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto custom-scrollbar">
                {stats.topProducts.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-slate-400 text-sm">لا توجد بيانات</div>
                ) : (
                  stats.topProducts.map((product, index) => {
                    const matchedProd = products.find((p) => Number(p.id) === Number(product.productId));
                    return (
                      <div
                        key={index}
                        className="flex items-center justify-between p-3 rounded-xl border border-slate-100 bg-slate-50"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-sm text-indigo-600 tabular-nums">
                            {index + 1}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-900">{product.name}</p>
                            <p className="text-xs text-slate-500 tabular-nums">{formatQty(product.quantity, qtyDecimals)} وحدة مباعة</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-black text-emerald-600 tabular-nums">
                            {formatNumber(product.revenue, decimals)} {storeSettings.currency}
                          </p>
                          {matchedProd && (
                            <button
                              type="button"
                              onClick={() => setItemCardProduct(matchedProd)}
                              title="بطاقة الصنف"
                              className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-indigo-600"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col min-h-[340px]">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900">تنبيهات المخزون</h3>
                <AlertTriangle className="w-5 h-5 text-rose-500" />
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto custom-scrollbar">
                {stats.lowStockItems.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-emerald-600 text-sm font-bold">
                    المخزون متوفر بكميات كافية
                  </div>
                ) : (
                  stats.lowStockItems.map((product, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between p-3 rounded-xl border border-rose-200 bg-rose-50/40"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{product.name}</p>
                        <p className="text-xs text-rose-600 font-bold tabular-nums">
                          المتبقي: {formatQty(product.stockQuantity, qtyDecimals)} {product.unit || 'حبة'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setItemCardProduct(product)}
                          title="بطاقة الصنف"
                          className="p-1.5 rounded-lg bg-white border border-rose-200 text-slate-600 hover:text-indigo-600"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 py-0.5 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-bold whitespace-nowrap">
                          منخفض
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {stats.filteredOrders.some((order) => (order.paymentMethod === 'card' || order.paymentMethod === 'mixed') && order.paymentProvider) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">تفاصيل المبيعات عبر شبكة</h3>
                  <CreditCard className="h-5 w-5 text-indigo-600" />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([{ key: 'bankak', label: 'بنكك' }, { key: 'fawry', label: 'فوري' }, { key: 'kashi', label: 'كاشي' }] as const).map((provider) => {
                    const providerOrders = stats.filteredOrders.filter((order) => (order.paymentMethod === 'card' || order.paymentMethod === 'mixed') && order.paymentProvider === provider.key);
                    const amount = providerOrders.reduce((sum, order) => sum + Number(order.paymentMethod === 'mixed' ? order.cardAmount || 0 : order.netAmount || 0), 0);
                    return (
                      <div key={provider.key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-sm font-bold text-slate-700">{provider.label}</p>
                        <p className="mt-1 text-lg font-black tabular-nums text-indigo-700">{formatNumber(amount, decimals)}</p>
                        <p className="text-xs text-slate-500">{providerOrders.length} عملية</p>
                      </div>
                    );
                  })}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-right text-xs">
                    <thead><tr className="border-b border-slate-200 text-slate-500"><th className="p-2">الفاتورة</th><th className="p-2">المزود</th><th className="p-2">رقم العملية</th><th className="p-2">الإجمالي</th></tr></thead>
                    <tbody>
                      {stats.filteredOrders.filter((order) => (order.paymentMethod === 'card' || order.paymentMethod === 'mixed') && order.paymentProvider).map((order) => (
                        <tr key={order.id} className="border-b border-slate-100">
                          <td className="p-2 font-mono font-bold">{order.receiptNumber}</td>
                          <td className="p-2">{order.paymentProvider === 'bankak' ? 'بنكك' : order.paymentProvider === 'fawry' ? 'فوري' : 'كاشي'}</td>
                          <td className="p-2 font-mono">{order.paymentReference || '—'}</td>
                          <td className="p-2 font-bold tabular-nums">{formatNumber(order.paymentMethod === 'mixed' ? order.cardAmount || 0 : order.netAmount, decimals)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col min-h-[340px]">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900">أحدث الفواتير</h3>
                <Receipt className="w-5 h-5 text-indigo-600" />
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto custom-scrollbar">
                {stats.recentOrders.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-slate-400 text-sm">لا توجد مبيعات</div>
                ) : (
                  stats.recentOrders.map((order) => (
                    <button
                      key={order.id}
                      onClick={() => handleViewReceipt(order)}
                      className="w-full flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors text-right"
                    >
                      <div>
                        <p className="text-sm font-bold font-mono text-slate-900">{order.receiptNumber}</p>
                        <p className="text-xs text-slate-400 tabular-nums">
                          {format(new Date(order.createdAt), 'yyyy/MM/dd HH:mm')}
                        </p>
                      </div>
                      <div className="text-left tabular-nums">
                        <p className="text-sm font-black text-indigo-600">{formatNumber(order.netAmount, decimals)}</p>
                        <p className="text-xs font-bold text-slate-500">
                          {order.paymentMethod === 'cash'
                            ? 'نقدي'
                            : order.paymentMethod === 'card'
                            ? (order.paymentProvider === 'bankak' ? 'شبكة · بنكك' : order.paymentProvider === 'fawry' ? 'شبكة · فوري' : order.paymentProvider === 'kashi' ? 'شبكة · كاشي' : 'شبكة')
                            : order.paymentMethod === 'mixed'
                            ? (order.paymentProvider === 'bankak' ? 'مختلط · شبكة بنكك' : order.paymentProvider === 'fawry' ? 'مختلط · شبكة فوري' : order.paymentProvider === 'kashi' ? 'مختلط · شبكة كاشي' : 'مختلط')
                            : 'آجل'}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {activeMainTab === 'products' && (
        <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div>
            <h3 className="text-lg font-black text-slate-900">تقارير مبيعات الأصناف وأرباحها</h3>
            <p className="mt-1 text-sm text-slate-500">اختر فترة التقرير، ثم اعرض جميع الأصناف أو حدد صنفًا واحدًا أو مجموعة أصناف.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['today', 'yesterday', 'thisWeek', 'thisMonth', 'custom'] as const).map((period) => (
              <button key={period} onClick={() => setDateFilter(period)}
                className={`rounded-lg px-3 py-2 text-xs font-bold ${dateFilter === period ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {period === 'today' ? 'اليوم' : period === 'yesterday' ? 'الأمس' : period === 'thisWeek' ? 'هذا الأسبوع' : period === 'thisMonth' ? 'هذا الشهر' : 'فترة مخصصة'}
              </button>
            ))}
          </div>
          {dateFilter === 'custom' && (
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 text-sm">من
                <input type="date" value={customStartDate} onChange={(event) => setCustomStartDate(event.target.value)} className="rounded-lg border border-slate-300 px-2 py-2" />
              </label>
              <label className="flex items-center gap-2 text-sm">إلى
                <input type="date" value={customEndDate} onChange={(event) => setCustomEndDate(event.target.value)} className="rounded-lg border border-slate-300 px-2 py-2" />
              </label>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-bold text-slate-700">نطاق التقرير</label>
            <select value={productReportMode} onChange={(event) => setProductReportMode(event.target.value as 'all' | 'selected')}
              className="min-w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="all">كل الأصناف المباعة</option>
              <option value="selected">أصناف أختارها</option>
            </select>
            {productReportMode === 'selected' && (
              <button onClick={() => setSelectedReportProductIds([])} className="text-xs font-bold text-indigo-600">مسح الاختيار</button>
            )}
          </div>
          {productReportMode === 'selected' && (
            <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 p-3">
              {products.filter((product) => operationalProductRows.some((row) => row.productId === Number(product.id)) ||
                orderItems.some((item) => Number(item.productId) === Number(product.id))).map((product) => (
                <label key={product.id} className="flex cursor-pointer items-center gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
                  <input type="checkbox" checked={selectedReportProductIds.includes(Number(product.id))}
                    onChange={(event) => setSelectedReportProductIds((current) => event.target.checked
                      ? [...current, Number(product.id)]
                      : current.filter((id) => id !== Number(product.id)))} />
                  <span>{product.name}</span>
                  <span className="mr-auto text-xs text-slate-400">{product.barcode || ''}</span>
                </label>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">الكمية الصافية</p><p className="mt-1 text-lg font-black">{formatQty(productReportTotals.quantity, qtyDecimals)}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">صافي المبيعات</p><p className="mt-1 text-lg font-black">{formatNumber(productReportTotals.sales, decimals)} {storeSettings.currency}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">تكلفة الأصناف</p><p className="mt-1 text-lg font-black">{productReportTotals.missingCostSnapshots > 0 ? 'غير مكتملة' : formatNumber(productReportTotals.cost, decimals)} {productReportTotals.missingCostSnapshots > 0 ? '' : storeSettings.currency}</p></div>
            <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">الربح الإجمالي</p><p className="mt-1 text-lg font-black text-emerald-700">{productReportTotals.missingCostSnapshots > 0 ? 'غير مكتمل' : formatNumber(productReportTotals.profit, decimals)} {productReportTotals.missingCostSnapshots > 0 ? '' : storeSettings.currency}</p></div>
          </div>
          <details className="overflow-hidden rounded-xl border border-slate-200" open={showProductDetails} onToggle={(event) => setShowProductDetails((event.currentTarget as HTMLDetailsElement).open)}>
            <summary className="cursor-pointer bg-slate-50 px-4 py-3 text-sm font-bold text-indigo-700">تفاصيل الأصناف ({operationalProductRows.length}) — الكميات والمبيعات والتكلفة والربح</summary>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[760px] text-right text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr><th className="p-3">الصنف</th><th className="p-3">الكمية المباعة</th><th className="p-3">المرتجع</th><th className="p-3">الصافي</th><th className="p-3">صافي المبيعات</th><th className="p-3">التكلفة</th><th className="p-3">الربح</th></tr>
              </thead>
              <tbody>
                {operationalProductRows.length === 0 ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-500">{productReportMode === 'selected' && selectedReportProductIds.length === 0 ? 'حدد صنفًا واحدًا أو أكثر لعرض التقرير' : 'لا توجد مبيعات لهذه الفترة والاختيارات'}</td></tr>
                ) : operationalProductRows.map((row) => (
                  <tr key={row.productId} className="border-t border-slate-100">
                    <td className="p-3 font-bold">{row.name}<span className="mr-2 text-xs font-normal text-slate-400">{row.itemType === 'service' ? 'خدمة' : ''}</span></td>
                    <td className="p-3">{formatQty(row.quantitySold, qtyDecimals)}</td>
                    <td className="p-3">{formatQty(row.quantityReturned, qtyDecimals)}</td>
                    <td className="p-3 font-bold">{formatQty(row.netQuantity, qtyDecimals)}</td>
                    <td className="p-3">{formatNumber(row.netSales, decimals)}</td>
                    <td className="p-3">{row.missingCostSnapshot ? 'غير مكتملة' : formatNumber(row.netCost, decimals)}</td>
                    <td className={`p-3 font-black ${row.profit !== null && row.profit >= 0 ? 'text-emerald-700' : row.profit === null ? 'text-amber-700' : 'text-rose-700'}`}>{row.profit === null ? 'غير مكتمل' : formatNumber(row.profit, decimals)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </details>
          {productReportTotals.missingCostSnapshots > 0 && (
            <p className="text-xs leading-6 text-amber-700">هناك {productReportTotals.missingCostSnapshots} أصناف لا تتوفر لبعض مبيعاتها تكلفة تاريخية موثقة؛ لذلك لم نحسب ربحها بدل استخدام التكلفة الحالية.</p>
          )}
          <p className="text-xs leading-6 text-slate-500">الربح هنا قبل المصروفات العامة. تكلفة المنتجات المخزنية تُؤخذ من تكلفة البيع الفعلية، وتكلفة «الخدمة بمواد» من دفعات المواد المستهلكة. الخدمة العادية لا تخصم مخزونًا؛ لذلك تُسجل أجور التشغيل والعمالة في المصروفات ولا تُوزع على كل خدمة تلقائيًا. هذا التقرير تشغيلي ولا يحل محل القوائم المحاسبية أو دفتر الأستاذ.</p>
        </section>
      )}

      {activeMainTab === 'operations' && (
        <OperationalReports startDate={stats.startDate} endDate={stats.endDate} currency={storeSettings.currency} decimals={decimals} quantityDecimals={qtyDecimals} business={{ name: storeSettings.businessName, address: storeSettings.businessAddress, phone: storeSettings.businessPhone, taxNumber: storeSettings.taxNumber }} showAndroidDetails={true} />
      )}

      {activeMainTab === 'financial' && (
        <div className="flex-1 overflow-hidden">
          <FinancialReport onViewReceipt={handleViewReceipt} onViewPurchase={handleViewPurchase} showAndroidDetails={isAndroidApp} />
        </div>
      )}

      {/* Receipt Modal */}
      {selectedOrder && (
        <div className="lineage-dialog-backdrop lineage-receipt-modal-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel lineage-receipt-modal-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-indigo-600" />
                <span>تفاصيل الفاتورة {selectedOrder.order.status === 'void' ? '(ملغاة)' : ''}</span>
              </h3>
              <button onClick={() => setSelectedOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="lineage-receipt-preview flex-1 overflow-y-auto p-4 bg-slate-100 flex justify-center custom-scrollbar">
              <div className="lineage-receipt-paper bg-white border border-slate-200">
                <ReceiptComponent
                  ref={receiptRef}
                  order={selectedOrder.order}
                  items={selectedOrder.items}
                  settings={storeSettings}
                />
              </div>
            </div>

            <div className="lineage-receipt-modal-actions p-4 border-t border-slate-200 bg-white flex flex-wrap gap-2">
              <button
                onClick={() => setSelectedOrder(null)}
                className="flex-1 py-2.5 rounded-xl font-bold text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 whitespace-nowrap"
              >
                إغلاق
              </button>
              {hasPermission('void_items') &&
                selectedOrder.order.status === 'completed' &&
                Number(selectedOrder.order.returnedAmount || 0) === 0 && (
                  <button
                    onClick={() => setVoidTarget(selectedOrder.order)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-bold text-sm text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 whitespace-nowrap"
                  >
                    <Ban className="w-4 h-4" />
                    <span>إلغاء</span>
                  </button>
                )}
              {hasPermission('process_returns') && selectedOrder.order.status !== 'void' && (
                <button
                  onClick={() => handleReturnOrderClick(selectedOrder.order, selectedOrder.items)}
                  disabled={selectedOrder.order.netAmount < 0 || selectedOrder.order.status === 'returned'}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-bold text-sm text-rose-600 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>إرجاع</span>
                </button>
              )}
              <button
                onClick={() => handlePrint()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Purchase Receipt Modal */}
      {selectedPurchase && (
        <div className="lineage-dialog-backdrop lineage-receipt-modal-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel lineage-receipt-modal-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-blue-600" />
                <span>تفاصيل فاتورة الشراء</span>
              </h3>
              <button onClick={() => setSelectedPurchase(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="lineage-receipt-preview flex-1 overflow-y-auto p-4 bg-slate-100 flex justify-center custom-scrollbar">
              <div className="lineage-receipt-paper bg-white border border-slate-200">
                <PurchaseReceipt
                  ref={receiptRef}
                  purchase={selectedPurchase.purchase}
                  items={selectedPurchase.items}
                  settings={storeSettings}
                />
              </div>
            </div>

            <div className="lineage-receipt-modal-actions p-4 border-t border-slate-200 bg-white flex justify-end gap-3">
              <button
                onClick={() => setSelectedPurchase(null)}
                className="py-2.5 px-5 rounded-xl font-bold text-sm text-slate-700 bg-slate-100 hover:bg-slate-200"
              >
                إغلاق
              </button>
              <button
                onClick={() => handlePrint()}
                className="flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-700"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Order Return */}
      <ConfirmationModal
        isOpen={Boolean(returnTarget)}
        title="تأكيد إرجاع الفاتورة"
        message={`هل أنت متأكد من إرجاع الكميات المتبقية من الفاتورة "${returnTarget?.order.receiptNumber || ''}"؟ سيتم إصدار مستند مرتجع وإعادة المخزون وعكس القيود المحاسبية.`}
        confirmLabel="اعتماد المرتجع"
        variant="danger"
        onConfirm={confirmReturnOrder}
        onCancel={() => setReturnTarget(null)}
      />

      {/* Confirm Order Void */}
      <ConfirmationModal
        isOpen={Boolean(voidTarget)}
        title="إلغاء الفاتورة بالكامل (Void)"
        message={`هل تريد إلغاء الفاتورة "${voidTarget?.receiptNumber || ''}"؟ سيتم استرجاع المخزون وإلغاء ذمة العميل ونقاط الولاء وعكس القيد المحاسبي.`}
        confirmLabel="إلغاء الفاتورة"
        variant="danger"
        promptLabel="سبب الإلغاء"
        promptPlaceholder="مثال: خطأ في الإدخال أو إلغاء الطلب قبل التسليم"
        promptRequired={true}
        onConfirm={confirmVoidOrder}
        onCancel={() => setVoidTarget(null)}
      />

      {/* Item Card Modal */}
      <ItemCardModal
        product={itemCardProduct}
        onClose={() => setItemCardProduct(null)}
      />
    </div>
  );
}

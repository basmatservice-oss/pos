import { useState, useRef, useEffect, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { usePosFirstRecordWhereEquals } from '../hooks/usePosFirstRecordWhereEquals';
import { deletePosRecord, getFirstPosRecordWhereEquals, getPosRecord, getPosRecords, getPosRecordsWhereEquals, putPosRecord } from '../services/posDataAccess';
import { usePosEntityRecords } from '../hooks/usePosEntityRecords';
import { generateUUID } from '../utils/uuid';
import {
  Search,
  ScanLine,
  Trash2,
  Plus,
  Minus,
  CreditCard,
  Banknote,
  Receipt,
  Package,
  Printer,
  X,
  Users,
  UserCheck,
  Camera,
  LayoutGrid,
  PauseCircle,
  PlayCircle,
  Split,
  Percent,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useReactToPrint } from 'react-to-print';
import type { Order, OrderItem, Customer, HeldOrder } from '../db/db';
import { useInventoryStore } from '../store/useInventoryStore';
import { useAuth } from '../context/AuthContext';
import { useCartStore, getItemPrice, getProductUnits, getItemUnitFactor } from '../store/useCartStore';
import { useSettings } from '../hooks/useSettings';
import { Html5Qrcode } from 'html5-qrcode';
import { PRODUCT_BARCODE_FORMATS, createBarcodeScanGate, normalizeBarcodeValue, attachBarcodeKeyboardListener, optimizeBarcodeCamera } from '../utils/barcodeScanner';
import { startProductBarcodeCapture, type ProductBarcodeCaptureSession } from '../utils/productBarcodeCapture';
import { Receipt as ReceiptComponent } from '../components/Receipt';
import { printService } from '../services/printService';
import { dispatchOperation } from '../services/operationService';
import { roundMoney } from '../utils/tax';
import { formatMoney, formatNumber, formatQty, roundQty } from '../utils/format';
import ConfirmationModal from '../components/ConfirmationModal';
import { findProductBarcodeMatch } from '../utils/productUnits';

export default function POS() {
  const { user } = useAuth();

  const hasPermission = (permission: string) => {
    return user?.role === 'admin' || user?.permissions?.includes(permission);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scannerInputRef = useRef<HTMLInputElement>(null);
  const lastScannedTimeRef = useRef<Record<string, number>>({});
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | 'all'>('all');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCartExpanded, setIsCartExpanded] = useState(false);
  const cartSheetTouchStartY = useRef<number | null>(null);
  const cartSheetGestureHandled = useRef(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [completedOrder, setCompletedOrder] = useState<{ order: Order; items: OrderItem[] } | null>(null);
  const [tableNumber, setTableNumber] = useState('');
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');

  // Discount modals (replacing window.prompt / confirm)
  const [itemDiscountTarget, setItemDiscountTarget] = useState<{
    cartItemId: string;
    name: string;
    value: string;
    type: 'percentage' | 'fixed';
  } | null>(null);
  const [isGlobalDiscountOpen, setIsGlobalDiscountOpen] = useState(false);
  const [globalDiscountInput, setGlobalDiscountInput] = useState('0');
  const [globalDiscountInputType, setGlobalDiscountInputType] = useState<'percentage' | 'fixed'>('fixed');

  // Mixed / Split payment modal
  const [isMixedModalOpen, setIsMixedModalOpen] = useState(false);
  const [mixedCashInput, setMixedCashInput] = useState('0');
  const [mixedCardInput, setMixedCardInput] = useState('0');
  const [isNetworkPaymentOpen, setIsNetworkPaymentOpen] = useState(false);
  const [networkProvider, setNetworkProvider] = useState<'bankak' | 'fawry' | 'kashi'>('bankak');
  const [networkReference, setNetworkReference] = useState('');
  const [networkProofImage, setNetworkProofImage] = useState('');
  const [networkProofName, setNetworkProofName] = useState('');
  const [pendingMixedNetworkSplit, setPendingMixedNetworkSplit] = useState<{ cashAmount: number; cardAmount: number } | null>(null);

  // Held / Parked orders modals
  const [isHoldModalOpen, setIsHoldModalOpen] = useState(false);
  const [isHeldListOpen, setIsHeldListOpen] = useState(false);
  const [heldDeleteTarget, setHeldDeleteTarget] = useState<HeldOrder | null>(null);
  const [pendingOverrideCheckout, setPendingOverrideCheckout] = useState<{
    paymentMethod: 'cash' | 'card' | 'credit' | 'mixed';
    mixedSplit?: { cashAmount: number; cardAmount: number };
    networkDetails?: { provider: 'bankak' | 'fawry' | 'kashi'; reference?: string; proofImage?: string };
    message: string;
  } | null>(null);

  const receiptRef = useRef<HTMLDivElement>(null);
  const storeSettings = useSettings();
  const decimals = storeSettings.currencyDecimals ?? 2;
  const qtyDecimals = storeSettings.quantityDecimals ?? 3;
  const {
    items,
    globalDiscount,
    globalDiscountType,
    clearCart,
    loadCartState,
    updateQuantity,
    updateItemUnit,
    updateItemDiscount,
    addItem,
    setGlobalDiscount,
    setOfferDiscount,
    setLoyaltyDiscount,
    getTaxSummary,
    setTaxRate,
  } = useCartStore();

  const currentShift = usePosFirstRecordWhereEquals<any>('shifts', 'status', 'open');
  const allOffers = usePosEntityRecords<any>('offers');
  const heldOrders = usePosEntityRecords<any>('heldOrders');
  const serviceRecipes = usePosEntityRecords<any>('serviceRecipes');

  const allCustomers = usePosEntityRecords<any>('customers');
  const customers = useMemo(() => {
    const query = (customerSearchQuery || '').toLowerCase();
    const matches = query
      ? allCustomers.filter((customer) =>
          (customer.name || '').toLowerCase().includes(query) || (customer.phone || '').includes(query))
      : allCustomers;
    return matches.slice(0, 25);
  }, [allCustomers, customerSearchQuery]);

  useEffect(() => {
    if (storeSettings.taxRate !== undefined) {
      setTaxRate(storeSettings.taxRate);
    }
  }, [storeSettings.taxRate, setTaxRate]);

  // Compute automatic promotional offer discount from active db.offers
  const activeOfferDiscount = useMemo(() => {
    if (items.length === 0) return 0;
    const now = new Date();
    const activeOffers = allOffers.filter(
      (o) => o.isActive && new Date(o.startDate) <= now && new Date(o.endDate) >= now
    );
    const rawGrossSubtotal = items.reduce((sum, i) => sum + getItemPrice(i) * i.cartQuantity, 0);

    let totalOffer = 0;
    for (const offer of activeOffers) {
      if (offer.minPurchaseAmount && rawGrossSubtotal < offer.minPurchaseAmount) continue;
      if (offer.type === 'discount') {
        if (offer.applicableProducts && offer.applicableProducts.length > 0) {
          for (const item of items) {
            if (offer.applicableProducts.includes(item.id!)) {
              totalOffer += getItemPrice(item) * item.cartQuantity * (offer.value / 100);
            }
          }
        } else {
          totalOffer += rawGrossSubtotal * (offer.value / 100);
        }
      } else if (offer.type === 'bogo') {
        if (offer.applicableProducts && offer.applicableProducts.length > 0) {
          for (const item of items) {
            if (offer.applicableProducts.includes(item.id!)) {
              const freeQty = Math.floor(item.cartQuantity / 2);
              totalOffer += freeQty * getItemPrice(item);
            }
          }
        }
      } else if (offer.type === 'bundle') {
        if (offer.applicableProducts && offer.applicableProducts.length > 0) {
          const hasAll = offer.applicableProducts.every((pid) => items.some((i) => i.id === pid));
          if (hasAll) totalOffer += Number(offer.value || 0);
        }
      }
    }
    return roundMoney(totalOffer);
  }, [items, allOffers]);

  useEffect(() => {
    setOfferDiscount(activeOfferDiscount);
  }, [activeOfferDiscount, setOfferDiscount]);

  useEffect(() => {
    setLoyaltyDiscount(roundMoney(pointsToRedeem * 0.1));
  }, [pointsToRedeem, setLoyaltyDiscount]);

  const taxSummary = getTaxSummary(roundMoney(pointsToRedeem * 0.1));
  const cartQuantity = items.reduce((sum, item) => sum + Number(item.cartQuantity || 0), 0);

  useEffect(() => {
    if (completedOrder) {
      setIsCartOpen(false);
      setIsCartExpanded(false);
    }
  }, [completedOrder]);

  const {
    products: allProducts,
    categories,
    getMatchByBarcode,
  } = useInventoryStore();

  const liveProducts = usePosEntityRecords<any>('products');
  useEffect(() => {
    if (liveProducts) {
      useInventoryStore.getState().updateProducts(liveProducts);
    }
  }, [liveProducts]);

  const liveCategories = usePosEntityRecords<any>('categories');
  useEffect(() => {
    if (liveCategories) {
      useInventoryStore.getState().updateCategories(liveCategories);
    }
  }, [liveCategories]);

  useEffect(() => {
    const handler = setTimeout(() => {
      const currentVal = searchInputRef.current?.value || '';
      setDebouncedSearchQuery(currentVal);
    }, 250);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  const filteredProducts = useMemo(() => {
    let list = allProducts;
    if (selectedCategory !== 'all') {
      const categoryId = parseInt(selectedCategory, 10);
      list = allProducts.filter((p) => p.categoryId === categoryId);
    }
    return list.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(debouncedSearchQuery.toLowerCase()) ||
        (p.barcode || '').includes(debouncedSearchQuery)
    );
  }, [allProducts, selectedCategory, debouncedSearchQuery]);

  const handlePrint = useReactToPrint({ contentRef: receiptRef });

  const scannerRef = useRef<ProductBarcodeCaptureSession | null>(null);
  const cameraScanGateRef = useRef(createBarcodeScanGate(2200));
  const deviceScanGateRef = useRef(createBarcodeScanGate(300));

  useEffect(() => {
    const handleGlobalScan = (e: any) => {
      const barcode = normalizeBarcodeValue(e.detail);
      if (!deviceScanGateRef.current(barcode)) return;
      const match = getMatchByBarcode(barcode);
      if (match) {
        addItem(match.product, match.matchedUnit?.name);
        toast.success(`تم العثور على: ${match.product.name}${match.matchedUnit ? ` (${match.matchedUnit.name})` : ''}`);
      }
    };

    window.addEventListener('barcode-scanned' as any, handleGlobalScan);
    return () => window.removeEventListener('barcode-scanned' as any, handleGlobalScan);
  }, [getMatchByBarcode, addItem]);

  useEffect(() => {
    return attachBarcodeKeyboardListener((barcode) => {
      if (!deviceScanGateRef.current(barcode)) return;
      const indexedMatch = getMatchByBarcode(barcode);
      if (indexedMatch) {
        addItem(indexedMatch.product, indexedMatch.matchedUnit?.name);
        toast.success(`تم العثور على: ${indexedMatch.product.name}${indexedMatch.matchedUnit ? ` (${indexedMatch.matchedUnit.name})` : ''}`);
        return;
      }
      void getPosRecords<any>('products').then((products) => {
        const match = findProductBarcodeMatch(products, barcode);
        if (match) {
          addItem(match.product, match.matchedUnit?.name);
          toast.success(`تم العثور على: ${match.product.name}${match.matchedUnit ? ` (${match.matchedUnit.name})` : ''}`);
        } else {
          toast.error('المنتج غير موجود');
        }
      }).catch((error) => {
        console.error('Hardware barcode lookup failed:', error);
        toast.error('تعذر البحث عن الباركود');
      });
    });
  }, [getMatchByBarcode, addItem]);

  useEffect(() => {
    let isMounted = true;
    const stopScanner = async () => {
      const activeScanner = scannerRef.current;
      if (!activeScanner) return;
      scannerRef.current = null;
      try {
        await activeScanner.stop();
      } catch (err) {
        console.error('Error stopping scanner:', err);
      }
    };

    if (isScannerOpen) {
      const startScanner = async () => {
        try {
          const webScanner = Capacitor.getPlatform() === 'android' ? null : new Html5Qrcode('reader', {
            verbose: false,
            formatsToSupport: PRODUCT_BARCODE_FORMATS,
            useBarCodeDetectorIfSupported: false,
          } as any);
          let lastDecodeDiagnosticAt = 0;
          const session = await startProductBarcodeCapture(
            webScanner,
            (decodedText) => {
              const barcode = normalizeBarcodeValue(decodedText);
              if (!cameraScanGateRef.current(barcode)) return;
              const match = getMatchByBarcode(barcode);
              if (match) {
                addItem(match.product, match.matchedUnit?.name);
                toast.success('تم العثور على: ' + match.product.name + (match.matchedUnit ? ' (' + match.matchedUnit.name + ')' : ''));
                setIsScannerOpen(false);
              } else {
                void getPosRecords<any>('products').then((products) => {
                  const dbMatch = findProductBarcodeMatch(products, barcode);
                  if (dbMatch) {
                    addItem(dbMatch.product, dbMatch.matchedUnit?.name);
                    toast.success('تم العثور على: ' + dbMatch.product.name + (dbMatch.matchedUnit ? ' (' + dbMatch.matchedUnit.name + ')' : ''));
                    setIsScannerOpen(false);
                  } else {
                    toast.error('تمت قراءة الباركود لكن المنتج غير موجود');
                  }
                }).catch((error) => {
                  console.error('Camera barcode lookup failed:', error);
                  toast.error('تعذر البحث عن الباركود');
                });
              }
            },
            (decodeError) => {
              const now = Date.now();
              if (now - lastDecodeDiagnosticAt >= 8000) {
                lastDecodeDiagnosticAt = now;
                console.debug('Barcode camera is running; no code decoded in recent frames:', decodeError);
                toast('الكاميرا تعمل، لكن لم يُقرأ الرمز بعد. قرّب الملصق وثبّت الهاتف.', { duration: 2200 });
              }
            },
          );
          if (!isMounted) {
            await session.stop();
            return;
          }
          scannerRef.current = session;
          if (session.engine === 'android-mlkit') toast.success('تم تشغيل قارئ الكاميرا الأصلي. وجّه الباركود نحو العدسة.');
          if (webScanner) await optimizeBarcodeCamera(webScanner);
        } catch (err) {
          console.error('Error starting scanner:', err);
          if (isMounted) {
            toast.error(err instanceof Error ? err.message : 'تعذر تشغيل الكاميرا. تحقق من الصلاحيات ثم أعد المحاولة.');
            setIsScannerOpen(false);
          }
        }
      };
      startScanner();
    } else {
      stopScanner();
    }

    return () => {
      isMounted = false;
      stopScanner();
    };
  }, [isScannerOpen, getMatchByBarcode, addItem]);

  const handlePosDeviceScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Tab') return;
    e.preventDefault();
    const input = e.currentTarget;
    const barcode = normalizeBarcodeValue(input.value);
    input.value = '';
    if (!barcode) return;
    if (searchInputRef.current) searchInputRef.current.value = barcode;
    void handleBarcodeSubmit();
  };

  const handleBarcodeSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const barcode = normalizeBarcodeValue(searchInputRef.current?.value);
    if (!barcode) return;

    const now = Date.now();
    if (lastScannedTimeRef.current[barcode] && now - lastScannedTimeRef.current[barcode] < 500) {
      return;
    }
    lastScannedTimeRef.current[barcode] = now;

    const match = getMatchByBarcode(barcode);
    if (match) {
      addItem(match.product, match.matchedUnit?.name);
      if (searchInputRef.current) {
        searchInputRef.current.value = '';
        setSearchQuery('');
      }
    } else {
      const dbProducts = await getPosRecords<any>('products');
      const dbMatch = findProductBarcodeMatch(dbProducts, barcode);
      if (dbMatch) {
        addItem(dbMatch.product, dbMatch.matchedUnit?.name);
        if (searchInputRef.current) {
          searchInputRef.current.value = '';
          setSearchQuery('');
        }
      } else {
        toast.error('المنتج غير موجود');
      }
    }
  };

  const handleHoldCurrentOrder = async (labelInput?: string) => {
    if (items.length === 0) return;
    try {
      const id = generateUUID();
      const label = labelInput?.trim() || `فاتورة معلقة #${heldOrders.length + 1}`;
      await putPosRecord('heldOrders', {
        id,
        label,
        items: items.map((i) => ({ ...i })),
        globalDiscount,
        globalDiscountType,
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name,
        orderType: storeSettings.businessType === 'restaurant' ? orderType : undefined,
        tableNumber: storeSettings.businessType === 'restaurant' ? tableNumber : undefined,
        createdBy: user?.name || 'System',
        createdAt: new Date().toISOString(),
      });
      clearCart();
      setSelectedCustomer(null);
      setPointsToRedeem(0);
      setTableNumber('');
      setIsHoldModalOpen(false);
      toast.success(`تم تعليق الفاتورة: ${label}`);
    } catch (error) {
      console.error('Failed to hold order:', error);
      toast.error('تعذر تعليق الفاتورة');
    }
  };

  const handleResumeHeldOrder = async (held: HeldOrder) => {
    try {
      loadCartState({
        items: held.items || [],
        globalDiscount: held.globalDiscount || 0,
        globalDiscountType: held.globalDiscountType || 'percentage',
      });
      if (held.customerId) {
        const cust = await getPosRecord<any>('customers', held.customerId);
        setSelectedCustomer(cust || null);
      } else {
        setSelectedCustomer(null);
      }
      if (held.orderType) setOrderType(held.orderType);
      if (held.tableNumber) setTableNumber(held.tableNumber);
      setPointsToRedeem(0);
      await deletePosRecord('heldOrders', held.id);
      setIsHeldListOpen(false);
      toast.success(`تم استرجاع الفاتورة: ${held.label}`);
    } catch (error) {
      console.error('Failed to resume held order:', error);
      toast.error('تعذر استرجاع الفاتورة');
    }
  };

  const openMixedPaymentModal = () => {
    if (items.length === 0) return;
    if (!currentShift) {
      toast.error('يجب فتح وردية أولاً للتمكن من البيع');
      return;
    }
    const total = taxSummary.netAmount;
    const halfCash = roundMoney(total / 2);
    const halfCard = roundMoney(total - halfCash);
    setMixedCashInput(halfCash.toFixed(2));
    setMixedCardInput(halfCard.toFixed(2));
    setIsMixedModalOpen(true);
  };

  const handleCheckout = async (
    paymentMethod: 'cash' | 'card' | 'credit' | 'mixed',
    mixedSplit?: { cashAmount: number; cardAmount: number },
    overrideConfirmed = false,
    networkDetails?: { provider: 'bankak' | 'fawry' | 'kashi'; reference?: string; proofImage?: string }
  ) => {
    if (items.length === 0) return;

    if (!currentShift) {
      toast.error('يجب فتح وردية أولاً للتمكن من البيع');
      return;
    }

    if (paymentMethod === 'credit' && !selectedCustomer) {
      toast.error('يجب اختيار عميل للبيع الآجل');
      setIsCustomerModalOpen(true);
      return;
    }

    const effectivePolicy =
      storeSettings.offlineStockPolicy ||
      (storeSettings.allowNegativeStock === false ? 'block' : 'allow_with_alert');

    if ((effectivePolicy === 'block' || effectivePolicy === 'manager_override') && !overrideConfirmed) {
      const demandedByProduct = new Map<number, number>();
      for (const item of items) {
        const prod = allProducts.find((p) => p.id === item.id) || item;
        const itemType = prod.itemType || 'stock';
        if (itemType === 'service') continue;
        const factor = getItemUnitFactor(item);
        const baseQty = roundQty(item.cartQuantity * factor);
        if (itemType === 'service_with_materials' || itemType === 'bundle') {
          const recs = serviceRecipes.filter((r) => Number(r.parentProductId) === Number(prod.id));
          if (recs.length > 0) {
            for (const rec of recs) {
              const ingId = Number(rec.ingredientProductId);
              demandedByProduct.set(
                ingId,
                roundQty((demandedByProduct.get(ingId) || 0) + baseQty * Number(rec.quantity || 0))
              );
            }
            continue;
          }
          if (itemType === 'service_with_materials') continue;
        }
        demandedByProduct.set(
          Number(prod.id),
          roundQty((demandedByProduct.get(Number(prod.id)) || 0) + baseQty)
        );
      }

      const shortages: string[] = [];
      for (const [pid, needed] of demandedByProduct.entries()) {
        const prod = allProducts.find((p) => Number(p.id) === pid);
        if (prod && Number(prod.stockQuantity || 0) < needed) {
          shortages.push(`${prod.name} (المطلوب: ${formatQty(needed, qtyDecimals)} / المتاح: ${formatQty(prod.stockQuantity, qtyDecimals)})`);
        }
      }

      if (shortages.length > 0) {
        const msg = `الرصيد غير كافٍ: ${shortages.join('، ')}`;
        if (effectivePolicy === 'manager_override' && (user?.role === 'admin' || user?.role === 'manager')) {
          setPendingOverrideCheckout({ paymentMethod, mixedSplit, networkDetails, message: msg });
          return;
        }
        toast.error(msg);
        return;
      }
    }

    const summary = getTaxSummary(roundMoney(pointsToRedeem * 0.1));
    const grandTotal = summary.netAmount;

    let cashAmount = 0;
    let cardAmount = 0;
    if (paymentMethod === 'cash') {
      cashAmount = grandTotal;
    } else if (paymentMethod === 'card') {
      cardAmount = grandTotal;
    } else if (paymentMethod === 'mixed') {
      cashAmount = roundMoney(mixedSplit?.cashAmount || 0);
      cardAmount = roundMoney(mixedSplit?.cardAmount || 0);
      if (cashAmount < 0 || cardAmount < 0 || Math.abs(cashAmount + cardAmount - grandTotal) > 0.05) {
        toast.error(`مجموع النقدي والشبكة يجب أن يساوي الإجمالي (${formatNumber(grandTotal, decimals)})`);
        return;
      }
    }

    setIsProcessing(true);

    try {
      const orderId = generateUUID();
      const receiptNumber = `INV-${Date.now()}`;
      const now = new Date().toISOString();
      const pointsEarned = Math.floor(grandTotal / 10);

      const newOrder: Order = {
        id: orderId,
        receiptNumber,
        totalAmount: summary.totalAmountExclTax,
        discountAmount: summary.discountAmountExclTax,
        taxAmount: summary.taxAmount,
        netAmount: grandTotal,
        paidAmount: paymentMethod === 'credit' ? 0 : grandTotal,
        cashAmount: paymentMethod === 'mixed' ? cashAmount : undefined,
        cardAmount: paymentMethod === 'mixed' ? cardAmount : undefined,
        returnedAmount: 0,
        paymentMethod,
        paymentProvider: networkDetails?.provider,
        paymentReference: networkDetails?.reference,
        paymentProofImage: networkDetails?.proofImage,
        currency: storeSettings.currency,
        exchangeRate: storeSettings.exchangeRate || 1,
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name,
        shiftId: currentShift.id,
        branchId: user?.branchId,
        tableNumber: storeSettings.businessType === 'restaurant' ? tableNumber : undefined,
        orderType: storeSettings.businessType === 'restaurant' ? orderType : undefined,
        status: 'completed',
        createdBy: user?.name || 'مستخدم غير معروف',
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      };

      const orderItemsPayload: OrderItem[] = items.map((item, idx) => {
        const factor = getItemUnitFactor(item);
        const unitPrice = getItemPrice(item);
        const line = summary.lines[idx];

        return {
          orderId,
          productId: item.id!,
          productName: item.name,
          quantity: roundQty(item.cartQuantity),
          returnedQuantity: 0,
          unit: item.selectedUnit || item.unit || 'piece',
          conversionFactor: factor,
          itemType: item.itemType || 'stock',
          unitPrice,
          costPriceAtTimeOfSale: roundMoney((item.costPrice ?? 0) * factor),
          discountAmount: line.discountExclTax,
          subTotal: line.subTotalExclTax,
          taxAmount: line.taxAmount,
          total: line.finalGross,
          syncStatus: 'pending',
        };
      });

      const opResult = await dispatchOperation(
        'sale',
        {
          order: newOrder,
          items: orderItemsPayload,
          pointsEarned,
          pointsRedeemed: pointsToRedeem,
          managerOverride: overrideConfirmed,
          allowNegativeOverride: overrideConfirmed,
        },
        user?.branchId
      );

      if (opResult.synced) {
        toast.success(`تم إصدار الفاتورة بنجاح: ${receiptNumber}`);
      } else {
        toast.success(`تم حفظ الفاتورة محلياً (${receiptNumber}) وستُزامَن مع السيرفر تلقائياً`);
      }

      clearCart();
      setSelectedCustomer(null);
      setPointsToRedeem(0);
      setIsMixedModalOpen(false);
      setIsNetworkPaymentOpen(false);
      setNetworkReference('');
      setNetworkProofImage('');
      setNetworkProofName('');
      setPendingMixedNetworkSplit(null);
      setCompletedOrder({ order: newOrder, items: orderItemsPayload });

      if (storeSettings.enableDirectPrint) {
        try {
          await printService.connect(storeSettings.printerType);
          await printService.printReceipt(
            {
              id: receiptNumber,
              date: now,
              items: orderItemsPayload,
              subtotal: summary.netSalesExclTax.toFixed(2),
              tax: summary.taxAmount.toFixed(2),
              total: grandTotal.toFixed(2),
            },
            storeSettings
          );
        } catch (printErr) {
          console.error('Direct print failed:', printErr);
          toast.error('فشلت الطباعة المباشرة، يرجى التحقق من اتصال الطابعة');
        }
      }
    } catch (error: any) {
      console.error('Checkout failed', error);
      toast.error(error?.message || 'حدث خطأ أثناء إصدار الفاتورة');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="lineage-page lineage-pos-page flex h-full min-h-0 min-w-0 flex-col bg-[var(--app-bg)] relative lg:flex-row">
      {/* Products Section */}
      <div className="lineage-pos-products flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-3 sm:p-4">
        <div className="lineage-pos-toolbar mb-3 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:mb-4">
          <div className="min-w-0">
            <p className="lineage-pos-eyebrow text-[11px] font-bold tracking-wide text-slate-500">مساحة العمل</p>
            <h1 className="text-lg font-black text-slate-900 sm:text-xl">نقطة البيع</h1>
            <p className="hidden text-xs text-slate-500 sm:block">ابحث عن المنتجات أو امسح الباركود لإضافتها إلى الفاتورة</p>
          </div>
          <div className={`lineage-pos-shift-state inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${currentShift ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
            <span className={`h-2 w-2 rounded-full ${currentShift ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {currentShift ? 'الوردية مفتوحة' : 'الوردية مغلقة'}
          </div>
        </div>
        {/* Search & Top Actions */}
        <div className="mb-3 flex shrink-0 flex-wrap gap-2 sm:mb-4 sm:flex-nowrap">
          <form onSubmit={handleBarcodeSubmit} className="relative min-w-0 flex-1 basis-full sm:basis-auto">
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
              <Search className="h-5 w-5 text-slate-400" />
            </div>
            <input
              type="text"
              ref={searchInputRef}
              className="block w-full pl-10 pr-10 py-3 border border-slate-200 rounded-xl leading-5 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
              placeholder="ابحث بالاسم أو امسح الباركود..."
              defaultValue={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleBarcodeSubmit();
                }
              }}
            />
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <ScanLine className="h-5 w-5 text-slate-400" />
            </div>
          </form>

          <button
            type="button"
            onClick={() => setIsHeldListOpen(true)}
            className="flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 sm:px-4 sm:text-sm"
          >
            <PlayCircle className="w-4 h-4 text-amber-600" />
            <span>المعلقة</span>
            <span className="px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-700 text-xs tabular-nums">
              {heldOrders.length}
            </span>
          </button>

          {storeSettings.posScannerType === 'camera' && (
            <button
              onClick={() => setIsScannerOpen(true)}
              className="bg-indigo-600 text-white px-3.5 py-2.5 rounded-xl hover:bg-indigo-700 transition-colors flex items-center justify-center shrink-0"
              title="مسح الباركود بالكاميرا"
              type="button"
            >
              <Camera className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Categories */}
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 shrink-0 hide-scrollbar scroll-smooth">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-2 border ${
              selectedCategory === 'all'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>الكل</span>
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(String(cat.id!))}
              className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-2 border ${
                selectedCategory === String(cat.id)
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40'
              }`}
            >
              <span>{cat.name}</span>
            </button>
          ))}
        </div>

        {/* Products Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 custom-scrollbar">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredProducts.map((product) => (
              <button
                key={product.id}
                onClick={() => addItem(product, product.unit || 'piece')}
                className="lineage-pos-product-card flex min-h-36 flex-col items-center rounded-2xl border border-slate-200 bg-white p-2.5 text-center transition-colors hover:border-indigo-500 active:scale-98 group sm:p-3.5"
              >
                <div className="w-14 h-14 bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-center mb-2.5 group-hover:bg-indigo-50 transition-colors relative overflow-hidden">
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <Package className="w-7 h-7 text-slate-400 group-hover:text-indigo-500" />
                  )}
                  {(!product.itemType || product.itemType === 'stock') &&
                    product.stockQuantity <= (product.minStockLevel || 5) && (
                      <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 bg-rose-500 rounded-full border border-white" title="مخزون منخفض" />
                    )}
                </div>
                <h3 className="font-bold text-slate-800 text-sm mb-1 line-clamp-2">{product.name}</h3>
                {product.itemType && product.itemType !== 'stock' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 mb-1">
                    {product.itemType === 'service'
                      ? 'خدمة'
                      : product.itemType === 'service_with_materials'
                      ? 'خدمة بمواد'
                      : 'باقة'}
                  </span>
                )}
                <p className="text-indigo-600 font-extrabold mt-auto tabular-nums">
                  {formatMoney(product.sellingPrice, storeSettings.currency, decimals)}
                </p>
                {product.priceInUSD ? (
                  <p className="text-xs text-slate-500 font-medium tabular-nums">${formatNumber(product.priceInUSD, 2)}</p>
                ) : null}
                <p className="text-[11px] text-slate-400 mt-1 font-mono">{product.barcode}</p>
              </button>
            ))}
            {filteredProducts.length === 0 && (
              <div className="col-span-full flex flex-col items-center justify-center py-20 text-slate-400">
                <Package className="w-14 h-14 mb-3 opacity-30" />
                <p className="text-base font-medium">لا توجد منتجات مطابقة</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <div className={"lineage-pos-cart-summary " + (isCartOpen ? "is-hidden" : "")}>
          <button
            type="button"
            onClick={() => { setIsCartOpen(true); setIsCartExpanded(false); }}
            aria-expanded={isCartOpen}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-indigo-600 px-4 py-3 text-white shadow-xl"
          >
            <span className="flex min-w-0 flex-col items-start">
              <span className="text-[11px] font-bold text-indigo-100">{items.length} صنف · {formatQty(cartQuantity, qtyDecimals)} وحدة</span>
              <span className="text-lg font-black tabular-nums">{formatMoney(taxSummary.netAmount, storeSettings.currency, decimals)}</span>
            </span>
            <span className="shrink-0 rounded-xl bg-white px-4 py-2 text-sm font-black text-indigo-700">عرض السلة</span>
          </button>
        </div>
      )}

      {isCartOpen && (
        <button
          type="button"
          className="lineage-pos-cart-backdrop"
          aria-label="إغلاق السلة"
          onClick={() => { setIsCartOpen(false); setIsCartExpanded(false); }}
        />
      )}

      {/* Cart Section */}
      <div className={`lineage-pos-cart-panel z-10 flex min-h-0 shrink-0 flex-col border-t border-slate-200 bg-white lg:h-auto lg:max-h-none lg:w-[410px] lg:border-r lg:border-t-0 ${isCartOpen ? 'is-open' : 'is-closed'} ${isCartExpanded ? 'is-expanded' : ''}`} data-cart-open={isCartOpen ? 'true' : 'false'}>
        <button
          type="button"
          className="lineage-pos-cart-sheet-handle"
          aria-label={isCartExpanded ? "تصغير السلة" : "توسيع السلة"}
          onClick={() => {
            if (cartSheetGestureHandled.current) {
              cartSheetGestureHandled.current = false;
              return;
            }
            setIsCartExpanded((expanded) => !expanded);
          }}
          onTouchStart={(event) => {
            cartSheetGestureHandled.current = false;
            cartSheetTouchStartY.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(event) => {
            const startY = cartSheetTouchStartY.current;
            const endY = event.changedTouches[0]?.clientY;
            cartSheetTouchStartY.current = null;
            if (startY == null || endY == null) return;
            const delta = startY - endY;
            if (delta > 28) {
              cartSheetGestureHandled.current = true;
              setIsCartExpanded(true);
            } else if (delta < -28) {
              cartSheetGestureHandled.current = true;
              setIsCartExpanded(false);
            }
          }}
        >
          <span />
        </button>
        {/* Cart Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/70 p-3 sm:p-4">
          <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-indigo-600" />
            <span>الفاتورة الحالية</span>
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsHoldModalOpen(true)}
              disabled={items.length === 0}
              className="text-amber-600 hover:bg-amber-50 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-transparent hover:border-amber-200 transition-colors disabled:opacity-40 flex items-center gap-1 whitespace-nowrap shrink-0"
              title="تعليق الفاتورة"
            >
              <PauseCircle className="w-4 h-4" />
              <span>تعليق</span>
            </button>
            {hasPermission('void_items') && (
              <button
                onClick={clearCart}
                disabled={items.length === 0}
                className="text-rose-500 hover:bg-rose-50 p-2 rounded-lg transition-colors disabled:opacity-40"
                title="إفراغ السلة"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              className="lineage-pos-cart-close"
              aria-label="إغلاق السلة"
              onClick={() => { setIsCartOpen(false); setIsCartExpanded(false); }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Restaurant Options */}
        {storeSettings.businessType === 'restaurant' && (
          <div className="p-3.5 border-b border-slate-100 bg-white space-y-2.5">
            <div className="flex gap-2">
              {(['dine_in', 'takeaway', 'delivery'] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setOrderType(type)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors border whitespace-nowrap ${
                    orderType === type
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {type === 'dine_in' ? 'محلي' : type === 'takeaway' ? 'سفري' : 'توصيل'}
                </button>
              ))}
            </div>
            {orderType === 'dine_in' && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-500 whitespace-nowrap">رقم الطاولة:</label>
                <input
                  type="text"
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  placeholder="مثال: 5"
                  className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            )}
          </div>
        )}

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto p-3.5 custom-scrollbar">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-3">
              <div className="w-20 h-20 bg-slate-50 border border-slate-100 rounded-2xl flex items-center justify-center">
                <Receipt className="w-9 h-9 text-slate-300" />
              </div>
              <p className="text-sm font-medium">السلة فارغة، قم بإضافة منتجات</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const productUnits = getProductUnits(item);
                const selectedUnitObj = productUnits.find((u) => u.name === item.selectedUnit);
                const isFractional = Boolean(item.allowFractions) || Boolean(selectedUnitObj?.allowFractions);
                const qtyStep = isFractional ? 0.25 : 1;

                return (
                  <div key={item.cartItemId} className="lineage-pos-cart-item flex flex-col p-3 bg-white border border-slate-200 rounded-xl">
                    <div className="flex justify-between items-start gap-2 mb-2">
                      <h4 className="font-bold text-slate-800 text-sm">{item.name}</h4>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0">
                        {formatNumber(getItemPrice(item) * item.cartQuantity, decimals)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col gap-1">
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatMoney(getItemPrice(item), storeSettings.currency, decimals)} / {item.selectedUnit === 'piece' ? 'حبة' : item.selectedUnit === 'box' ? 'صندوق' : item.selectedUnit}
                        </p>
                        {productUnits.length > 1 && (
                          <select
                            value={item.selectedUnit}
                            onChange={(e) => updateItemUnit(item.cartItemId, e.target.value)}
                            className="text-xs border border-slate-200 rounded-lg p-1 bg-slate-50 text-slate-700 outline-none focus:border-indigo-500 w-fit"
                          >
                            {productUnits.map((u) => (
                              <option key={u.name} value={u.name}>
                                {u.name === 'piece' ? 'حبة' : u.name === 'box' ? 'صندوق' : u.name}
                                {u.conversionFactor !== 1 ? ` (×${formatQty(u.conversionFactor, qtyDecimals)})` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                        {item.discount > 0 && (
                          <p className="text-[11px] text-rose-600 font-bold tabular-nums">
                            خصم: {item.discountType === 'percentage' ? `${item.discount}%` : formatMoney(item.discount, storeSettings.currency, decimals)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {hasPermission('apply_discounts') && (
                          <button
                            type="button"
                            onClick={() =>
                              setItemDiscountTarget({
                                cartItemId: item.cartItemId,
                                name: item.name,
                                value: String(item.discount || 0),
                                type: item.discountType,
                              })
                            }
                            className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap"
                          >
                            خصم
                          </button>
                        )}
                        <div className="flex items-center gap-1 bg-slate-50 rounded-lg p-1 border border-slate-200">
                          {hasPermission('void_items') ? (
                            <button
                              onClick={() => updateQuantity(item.cartItemId, roundQty(item.cartQuantity - qtyStep))}
                              className="w-7 h-7 flex items-center justify-center bg-white rounded border border-slate-200 text-slate-600 hover:text-rose-600"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <div className="w-7 h-7" />
                          )}
                          <input
                            type="number"
                            step={isFractional ? '0.001' : '1'}
                            min={isFractional ? '0.001' : '1'}
                            value={item.cartQuantity}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              if (!isNaN(parsed) && parsed > 0) {
                                updateQuantity(item.cartItemId, parsed);
                              }
                            }}
                            className="font-bold w-14 text-center text-sm tabular-nums bg-transparent outline-none"
                          />
                          <button
                            onClick={() => updateQuantity(item.cartItemId, roundQty(item.cartQuantity + qtyStep))}
                            className="w-7 h-7 flex items-center justify-center bg-white rounded border border-slate-200 text-slate-600 hover:text-indigo-600"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart Totals & Actions */}
        <div className="lineage-pos-cart-footer p-4 bg-slate-50 border-t border-slate-200 shrink-0">
          {/* Customer Selection */}
          <div className="mb-3">
            {selectedCustomer ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 p-2.5 rounded-xl">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-indigo-600 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-indigo-950">{selectedCustomer.name}</p>
                      <p className="text-xs text-indigo-700 tabular-nums">
                        الرصيد: {formatMoney(selectedCustomer.balance, storeSettings.currency, decimals)} | النقاط: {formatQty(selectedCustomer.points || 0, 0)}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedCustomer(null);
                      setPointsToRedeem(0);
                    }}
                    className="text-indigo-500 hover:text-indigo-700 p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {selectedCustomer.points > 0 && (
                  <div className="bg-amber-50 border border-amber-200 p-2 rounded-xl flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-800">استبدال نقاط:</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        max={selectedCustomer.points}
                        min={0}
                        value={pointsToRedeem}
                        onChange={(e) =>
                          setPointsToRedeem(
                            Math.min(selectedCustomer.points, Math.max(0, parseInt(e.target.value, 10) || 0))
                          )
                        }
                        className="w-16 text-center text-xs border border-amber-300 bg-white rounded-lg p-1 focus:outline-none tabular-nums"
                      />
                      <span className="text-xs font-bold text-amber-700 tabular-nums">
                        (-{formatNumber(pointsToRedeem * 0.1, decimals)})
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => setIsCustomerModalOpen(true)}
                className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-700 py-2.5 rounded-xl font-bold text-xs transition-colors"
              >
                <Users className="w-4 h-4 text-indigo-600" />
                <span>ربط الفاتورة بعميل (اختياري)</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5 mb-3 text-xs tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>الصافي قبل الضريبة</span>
              <span className="font-bold">
                {formatMoney(taxSummary.netSalesExclTax, storeSettings.currency, decimals)}
              </span>
            </div>
            {activeOfferDiscount > 0 && (
              <div className="flex justify-between text-emerald-600 font-bold">
                <span>خصم العروض التلقائي</span>
                <span>
                  -{formatMoney(activeOfferDiscount, storeSettings.currency, decimals)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-center text-rose-600">
              <div className="flex items-center gap-2">
                <span>الخصم</span>
                {hasPermission('apply_discounts') && (
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalDiscountInput(String(globalDiscount || 0));
                      setGlobalDiscountInputType(globalDiscountType || 'fixed');
                      setIsGlobalDiscountOpen(true);
                    }}
                    className="text-[11px] bg-rose-50 border border-rose-200 hover:bg-rose-100 px-2 py-0.5 rounded-md font-bold text-rose-700 transition-colors"
                  >
                    تعديل
                  </button>
                )}
              </div>
              <span className="font-bold">
                -{formatMoney(taxSummary.grossDiscountTotal, storeSettings.currency, decimals)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>ضريبة القيمة المضافة المضمنة ({storeSettings.taxRate}%)</span>
              <span className="font-bold">
                {formatMoney(taxSummary.taxAmount, storeSettings.currency, decimals)}
              </span>
            </div>
            <div className="pt-2 mt-1 border-t border-slate-200 flex justify-between items-center">
              <span className="text-base font-bold text-slate-900">الإجمالي النهائي</span>
              <span className="text-2xl font-black text-indigo-600">
                {formatMoney(taxSummary.netAmount, storeSettings.currency, decimals)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              onClick={() => handleCheckout('cash')}
              disabled={items.length === 0 || isProcessing || !currentShift}
              className="flex flex-col items-center justify-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Banknote className="w-4 h-4" />
              <span>نقدي</span>
            </button>
            <button
              onClick={() => {
                setNetworkProvider('bankak');
                setNetworkReference('');
                setNetworkProofImage('');
                setNetworkProofName('');
                setIsNetworkPaymentOpen(true);
              }}
              disabled={items.length === 0 || isProcessing || !currentShift}
              className="flex flex-col items-center justify-center gap-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              <CreditCard className="w-4 h-4" />
              <span>شبكة</span>
            </button>
            <button
              onClick={openMixedPaymentModal}
              disabled={items.length === 0 || isProcessing || !currentShift}
              className="flex flex-col items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Split className="w-4 h-4" />
              <span>مختلط</span>
            </button>
            <button
              onClick={() => handleCheckout('credit')}
              disabled={items.length === 0 || isProcessing || !currentShift}
              className="flex flex-col items-center justify-center gap-1 bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Users className="w-4 h-4" />
              <span>آجل</span>
            </button>
          </div>
          {!currentShift && (
            <p className="text-center text-rose-600 text-xs mt-2 font-bold">يجب فتح وردية لإتمام البيع</p>
          )}
        </div>
      </div>

      {/* Network payment verification — must be completed before invoice creation. */}
      {isNetworkPaymentOpen && (
        <div className="lineage-dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="lineage-dialog-panel flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 p-4">
              <h3 className="text-base font-bold text-slate-900">توثيق الدفع عبر شبكة</h3>
              <button type="button" onClick={() => { setIsNetworkPaymentOpen(false); setPendingMixedNetworkSplit(null); }} className="rounded-lg p-1 text-slate-500" aria-label="إغلاق"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 overflow-y-auto p-4">
              <div>
                <label className="mb-2 block text-sm font-bold text-slate-700">اختر مزود الخدمة</label>
                <div className="grid grid-cols-3 gap-2">
                  {([{ value: 'bankak', label: 'بنكك' }, { value: 'fawry', label: 'فوري' }, { value: 'kashi', label: 'كاشي' }] as const).map((provider) => (
                    <button key={provider.value} type="button" onClick={() => setNetworkProvider(provider.value)} className={`rounded-xl border px-3 py-3 text-sm font-bold transition-colors ${networkProvider === provider.value ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-700'}`}>
                      {provider.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <label className="mb-2 block text-sm font-bold text-slate-700">رقم العملية (اختياري عند إرفاق الإشعار)</label>
                <input value={networkReference} onChange={(e) => setNetworkReference(e.target.value)} autoComplete="off" placeholder="أدخل رقم العملية" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500" />
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <label className="mb-2 block text-sm font-bold text-slate-700">صورة إشعار التحويل (اختياري عند إدخال الرقم)</label>
                <input type="file" accept="image/*" capture="environment" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (!file.type.startsWith('image/')) { toast.error('يرجى اختيار ملف صورة'); return; }
                  if (file.size > 8 * 1024 * 1024) { toast.error('حجم الصورة يجب ألا يتجاوز 8 ميجابايت'); return; }
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      setNetworkProofImage(reader.result);
                      setNetworkProofName(file.name);
                    }
                  };
                  reader.onerror = () => toast.error('تعذرت قراءة صورة الإشعار');
                  reader.readAsDataURL(file);
                }} className="block w-full text-sm text-slate-700 file:ml-2 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:font-bold file:text-indigo-700" />
                {networkProofName && <p className="mt-2 text-xs font-medium text-emerald-700">تم إرفاق: {networkProofName}</p>}
              </div>
              <p className="text-xs leading-6 text-slate-500">يجب إدخال رقم العملية أو إرفاق صورة الإشعار على الأقل قبل إصدار الفاتورة.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
              <button type="button" onClick={() => { setIsNetworkPaymentOpen(false); setPendingMixedNetworkSplit(null); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700">إلغاء</button>
              <button type="button" disabled={isProcessing || (!networkReference.trim() && !networkProofImage)} onClick={() => {
                if (!networkReference.trim() && !networkProofImage) { toast.error('أدخل رقم العملية أو أرفق صورة الإشعار'); return; }
                const networkDetails = {
                  provider: networkProvider,
                  reference: networkReference.trim() || undefined,
                  proofImage: networkProofImage || undefined,
                };
                if (pendingMixedNetworkSplit) {
                  handleCheckout('mixed', pendingMixedNetworkSplit, false, networkDetails);
                } else {
                  handleCheckout('card', undefined, false, networkDetails);
                }
              }} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">اعتماد الدفع وإصدار الفاتورة</button>
            </div>
          </div>
        </div>
      )}

      {/* Hold Order Modal */}
      <ConfirmationModal
        isOpen={isHoldModalOpen}
        title="تعليق الفاتورة الحالية"
        message="أدخل اسماً أو رقماً مرجعياً لتسهيل استرجاع الفاتورة لاحقاً:"
        confirmLabel="تعليق الفاتورة"
        promptLabel="الاسم المرجعي (اختياري)"
        promptPlaceholder={`فاتورة معلقة #${heldOrders.length + 1}`}
        onConfirm={(val) => handleHoldCurrentOrder(val)}
        onCancel={() => setIsHoldModalOpen(false)}
      />

      {/* Delete Held Order Confirm Modal */}
      <ConfirmationModal
        isOpen={Boolean(heldDeleteTarget)}
        title="حذف الفاتورة المعلقة"
        message={`هل تريد حذف "${heldDeleteTarget?.label || ''}" نهائياً؟`}
        confirmLabel="حذف"
        variant="danger"
        onConfirm={async () => {
          if (heldDeleteTarget) {
            await deletePosRecord('heldOrders', heldDeleteTarget.id);
            toast.success('تم حذف الفاتورة المعلقة');
          }
          setHeldDeleteTarget(null);
        }}
        onCancel={() => setHeldDeleteTarget(null)}
      />

      {/* Held Orders List Modal */}
      {isHeldListOpen && (
        <div className="lineage-dialog-backdrop lineage-receipt-modal-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <PauseCircle className="w-5 h-5 text-amber-600" />
                <span>الفواتير المعلقة ({heldOrders.length})</span>
              </h3>
              <button onClick={() => setIsHeldListOpen(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
              {heldOrders.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm">لا توجد فواتير معلقة حالياً</div>
              ) : (
                heldOrders.map((held) => (
                  <div
                    key={held.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-bold text-slate-900 text-sm">{held.label}</p>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {held.items?.length || 0} أصناف {held.customerName ? `• ${held.customerName}` : ''} •{' '}
                        {new Date(held.createdAt).toLocaleTimeString('ar-SA')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleResumeHeldOrder(held)}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                      >
                        <PlayCircle className="w-4 h-4" />
                        <span>استرجاع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeldDeleteTarget(held)}
                        className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                        title="حذف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Item Discount Modal */}
      {itemDiscountTarget && (
        <div className="lineage-dialog-backdrop lineage-receipt-modal-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Percent className="w-4 h-4 text-indigo-600" />
                <span>خصم على الصنف</span>
              </h3>
              <button onClick={() => setItemDiscountTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4 font-bold">{itemDiscountTarget.name}</p>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setItemDiscountTarget({ ...itemDiscountTarget, type: 'percentage' })}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    itemDiscountTarget.type === 'percentage'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  نسبة مئوية (%)
                </button>
                <button
                  type="button"
                  onClick={() => setItemDiscountTarget({ ...itemDiscountTarget, type: 'fixed' })}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    itemDiscountTarget.type === 'fixed'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  مبلغ ثابت ({storeSettings.currency})
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                autoFocus
                value={itemDiscountTarget.value}
                onChange={(e) => setItemDiscountTarget({ ...itemDiscountTarget, value: e.target.value })}
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-bold text-center tabular-nums focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setItemDiscountTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const num = Math.max(0, parseFloat(itemDiscountTarget.value) || 0);
                    updateItemDiscount(itemDiscountTarget.cartItemId, num, itemDiscountTarget.type);
                    setItemDiscountTarget(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700"
                >
                  تطبيق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Discount Modal */}
      {isGlobalDiscountOpen && (
        <div className="lineage-dialog-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900">تعديل الخصم العام للفاتورة</h3>
              <button onClick={() => setIsGlobalDiscountOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGlobalDiscountInputType('fixed')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    globalDiscountInputType === 'fixed'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  مبلغ ثابت ({storeSettings.currency})
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalDiscountInputType('percentage')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    globalDiscountInputType === 'percentage'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  نسبة مئوية (%)
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                autoFocus
                value={globalDiscountInput}
                onChange={(e) => setGlobalDiscountInput(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-bold text-center tabular-nums focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsGlobalDiscountOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const num = Math.max(0, parseFloat(globalDiscountInput) || 0);
                    setGlobalDiscount(num, globalDiscountInputType);
                    setIsGlobalDiscountOpen(false);
                  }}
                  className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700"
                >
                  تطبيق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mixed / Split Payment Modal */}
      {isMixedModalOpen && (
        <div className="lineage-dialog-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Split className="w-5 h-5 text-indigo-600" />
                <span>الدفع المختلط (نقدي + شبكة)</span>
              </h3>
              <button onClick={() => setIsMixedModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl flex justify-between items-center mb-5 tabular-nums">
              <span className="text-sm font-bold text-indigo-900">المبلغ المطلوب سداده</span>
              <span className="text-xl font-black text-indigo-700">
                {formatMoney(taxSummary.netAmount, storeSettings.currency, decimals)}
              </span>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">المبلغ المدفوع نقداً</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={taxSummary.netAmount}
                  autoFocus
                  value={mixedCashInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setMixedCashInput(raw);
                    const cashVal = Math.max(0, Math.min(taxSummary.netAmount, parseFloat(raw) || 0));
                    setMixedCardInput(roundMoney(taxSummary.netAmount - cashVal).toFixed(2));
                  }}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-base font-bold tabular-nums focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">المبلغ المدفوع بالشبكة</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={taxSummary.netAmount}
                  value={mixedCardInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setMixedCardInput(raw);
                    const cardVal = Math.max(0, Math.min(taxSummary.netAmount, parseFloat(raw) || 0));
                    setMixedCashInput(roundMoney(taxSummary.netAmount - cardVal).toFixed(2));
                  }}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-base font-bold tabular-nums focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setIsMixedModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  const split = {
                    cashAmount: parseFloat(mixedCashInput) || 0,
                    cardAmount: parseFloat(mixedCardInput) || 0,
                  };
                  if (split.cardAmount > 0) {
                    setPendingMixedNetworkSplit(split);
                    setNetworkProvider('bankak');
                    setNetworkReference('');
                    setNetworkProofImage('');
                    setNetworkProofName('');
                    setIsMixedModalOpen(false);
                    setIsNetworkPaymentOpen(true);
                  } else {
                    handleCheckout('mixed', split);
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 disabled:opacity-50"
              >
                اعتماد الدفع المختلط
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scanner Modal */}
      {isScannerOpen && (
        <div className="barcode-scanner-modal fixed inset-0 bg-transparent flex items-center justify-center z-50 p-4">
          <div className="bg-slate-950/75 text-white rounded-2xl border border-white/20 shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-4 border-b border-white/20 bg-slate-950/80">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Camera className="w-5 h-5 text-indigo-300" />
                مسح الباركود
              </h3>
              <button onClick={() => setIsScannerOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-4">
              <div id="reader" className="w-full min-h-[260px] aspect-video overflow-hidden rounded-xl bg-black/20" />
              <p className="text-center text-sm text-slate-500 mt-4">
                قم بتوجيه الكاميرا نحو الباركود لمسحه تلقائياً أو استخدم الماسح الخارجي
              </p>
              <input
                ref={scannerInputRef}
                type="text"
                autoFocus
                autoComplete="off"
                inputMode="none"
                placeholder="الماسح الخارجي USB / Bluetooth"
                onKeyDown={handlePosDeviceScan}
                className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-center font-mono text-base outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Customer Selection Modal */}
      {isCustomerModalOpen && (
        <div className="lineage-dialog-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                اختيار عميل
              </h3>
              <button onClick={() => setIsCustomerModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100">
              <div className="relative">
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                  <Search className="h-5 w-5 text-slate-400" />
                </div>
                <input
                  type="text"
                  className="block w-full pl-3 pr-10 py-2 border border-slate-200 rounded-xl leading-5 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:text-sm"
                  placeholder="ابحث باسم العميل أو رقم الهاتف..."
                  value={customerSearchQuery}
                  onChange={(e) => setCustomerSearchQuery(e.target.value)}
                  autoFocus
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
              {customers.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  <Users className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                  <p>لا يوجد عملاء مطابقين للبحث</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {customers.map((customer) => (
                    <button
                      key={customer.id}
                      onClick={() => {
                        setSelectedCustomer(customer);
                        setIsCustomerModalOpen(false);
                      }}
                      className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors text-right"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{customer.name}</p>
                        <p className="text-xs text-slate-500">{customer.phone}</p>
                      </div>
                      <div className="text-left tabular-nums">
                        <p className="text-xs text-slate-500 mb-1">الرصيد</p>
                        <p className={`text-sm font-bold ${customer.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {formatMoney(customer.balance, storeSettings.currency, decimals)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manager Negative Stock Override Modal */}
      <ConfirmationModal
        isOpen={Boolean(pendingOverrideCheckout)}
        title="تجاوز حد المخزون المتاح (صلاحية المدير)"
        message={`${pendingOverrideCheckout?.message || ''}. هل ترغب في تجاوز السياسة وإتمام البيع بالسالب؟`}
        confirmLabel="تجاوز وإتمام البيع"
        variant="danger"
        onConfirm={() => {
          const pending = pendingOverrideCheckout;
          setPendingOverrideCheckout(null);
          if (pending) {
            handleCheckout(pending.paymentMethod, pending.mixedSplit, true, pending.networkDetails);
          }
        }}
        onCancel={() => setPendingOverrideCheckout(null)}
      />

      {/* Receipt Modal */}
      {completedOrder && (
        <div className="lineage-dialog-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="lineage-dialog-panel lineage-receipt-modal-panel bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-indigo-600" />
                تم إصدار الفاتورة
              </h3>
              <button onClick={() => setCompletedOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="lineage-receipt-preview flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 bg-slate-100 flex justify-center custom-scrollbar">
              <div className="lineage-receipt-paper bg-white border border-slate-200">
                <ReceiptComponent
                  ref={receiptRef}
                  order={completedOrder.order}
                  items={completedOrder.items}
                  settings={storeSettings}
                />
              </div>
            </div>

            <div className="lineage-receipt-modal-actions p-4 border-t border-slate-200 bg-white grid grid-cols-2 gap-3">
              <button
                onClick={() => setCompletedOrder(null)}
                className="py-3 rounded-xl font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                طلب جديد
              </button>
              <button
                onClick={() => handlePrint()}
                className="flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors"
              >
                <Printer className="w-5 h-5" />
                طباعة الفاتورة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

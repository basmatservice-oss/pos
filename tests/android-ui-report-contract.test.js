import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Android guide is a local offline resource with the main operating topics', () => {
  const guide = read('../src/pages/Guide.tsx');
  assert.match(guide, /يعمل دون إنترنت/);
  assert.doesNotMatch(guide, /fetch\s*\(|axios\.|apiService/);
  for (const topic of [
    'exchange-pricing',
    'service-items',
    'cash-expenses',
    'employees',
    'branches-permissions',
    'sync-backup',
  ]) assert.match(guide, new RegExp(`id: '${topic}'`));
  assert.match(guide, /lineage-guide-page flex min-h-full/);
  assert.doesNotMatch(guide, /lineage-guide-page[^\n]*overflow-y-auto/);
});

test('Android POS uses a product-first cart summary and an accessible expandable sheet', () => {
  const pos = read('../src/pages/POS.tsx');
  const css = read('../src/index.css');
  assert.match(pos, /lineage-pos-cart-summary/);
  assert.match(pos, /aria-expanded=\{isCartOpen\}/);
  assert.match(pos, /lineage-pos-cart-sheet-handle/);
  assert.match(pos, /setIsCartExpanded\(true\)/);
  assert.match(css, /\.android-app-shell \.lineage-pos-cart-summary/);
  assert.match(css, /@media \(max-width: 767px\) and \(orientation: portrait\)/);
  assert.match(css, /@media \(min-width: 768px\) and \(max-width: 1023px\)/);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 600px\)/);
  assert.match(css, /lineage-pos-cart-footer \{[\s\S]*overflow-y: auto/);
  assert.match(css, /\.android-app-shell \.lineage-pos-page > \.lineage-pos-cart-panel/);
});

test('Android reports expose PDF and CSV exports through the native document bridge', () => {
  const actions = read('../src/components/ReportExportActions.tsx');
  const utility = read('../src/utils/reportExport.ts');
  const native = read('../src/native/posDocumentPrint.ts');
  const plugin = read('../native/android/PosDocumentPrintPlugin.kt');
  assert.match(actions, /FileText[\s\S]*PDF/);
  assert.match(actions, /Download[\s\S]*CSV/);
  assert.match(utility, /saveCsvContent/);
  assert.match(utility, /exportReportSectionCsv/);
  assert.match(utility, /exportReportSectionPdf/);
  assert.match(utility, /document\.styleSheets/);
  assert.match(utility, /landscape: wideReport/);
  assert.match(native, /saveCsv/);
  assert.match(native, /printHtml/);
  assert.match(plugin, /MediaStore\.Files\.getContentUri/);
  assert.match(plugin, /PrintAttributes\.MediaSize\.ISO_A4\.asLandscape/);
});

test('operational and financial Android reports include sales and purchase return details', () => {
  const operational = read('../src/components/OperationalReports.tsx');
  const financial = read('../src/components/FinancialReport.tsx');
  const sales = read('../src/pages/Reports.tsx');
  assert.match(operational, /مرتجعات المبيعات/);
  assert.match(operational, /مرتجعات المشتريات/);
  assert.match(operational, /report\.salesReturns\.items/);
  assert.match(operational, /report\.purchaseReturns\.items/);
  assert.match(operational, /ReportExportActions/);
  assert.match(financial, /ReportExportActions/);
  assert.match(sales, /ReportExportActions/);
});


test('Android dialogs remain scrollable within short viewport height', () => {
  const css = read('../src/index.css');
  assert.match(css, /\.android-app-shell \.lineage-dialog-panel\s*\{[^}]*max-height:\s*calc\(100dvh - 2rem\)/s);
  assert.match(css, /\.android-app-shell \.lineage-dialog-panel\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.android-app-shell \.lineage-dialog-backdrop\s*\{[^}]*overflow-y:\s*auto/s);
});


test('Android full-height workspace pages own vertical scrolling on older WebViews', () => {
  const css = read('../src/index.css');
  assert.doesNotMatch(css, /:has\(/);
  for (const page of ["lineage-inventory-page","lineage-reports-page","lineage-purchases-page","lineage-returns-page","lineage-customers-page","lineage-expenses-page","lineage-suppliers-page","lineage-employees-page","lineage-attendance-page","lineage-shifts-page","lineage-dashboard-page","lineage-apps-page"]) {
    assert.match(css, new RegExp('\\.android-app-content > \\.' + page + '[\\s\\S]*?overflow-y: auto'));
  }
});


test('Android POS keeps portrait cart as a sheet and landscape cart beside products', () => {
  const css = read('../src/index.css');
  assert.match(css, /@media \(max-width: 767px\) and \(orientation: portrait\), \(max-width: 519px\) and \(orientation: landscape\)/);
  assert.match(css, /\.android-app-shell \.lineage-pos-page > \.lineage-pos-cart-panel\.is-open\s*\{\s*display: flex !important/);
  assert.match(css, /\.android-app-shell \.lineage-pos-page > \.lineage-pos-cart-panel\.is-expanded\s*\{\s*height: min\(84dvh/);
  assert.match(css, /@media \(max-width: 767px\) and \(orientation: landscape\) and \(min-width: 520px\)/);
  assert.match(css, /flex: 0 0 min\(43vw, 22rem\)/);
  assert.match(css, /bottom: calc\(4\.25rem \+ env\(safe-area-inset-bottom\) \+ \.45rem\)/);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 600px\)/);
});


test('Android APK manifest leaves the activity free to rotate between portrait and landscape', () => {
  const workflow = read('../.github/workflows/build-release.yml');
  assert.match(workflow, /android:screenOrientation="unspecified"/);
  assert.match(workflow, /mainActivityPattern/);
  assert.match(workflow, /<activity\\b/);
  assert.doesNotMatch(workflow, /android:screenOrientation="portrait"/);
  assert.match(workflow, /\['minSdkVersion', 26\]/);
  assert.match(workflow, /\['targetSdkVersion', 36\]/);
  assert.match(workflow, /SmartPOS-Android-Modern-8-16\.apk/);
});


test('Android attendance and payroll exports contain structured tables, not only free-form text', () => {
  const operational = read('../src/components/OperationalReports.tsx');
  const section = operational.slice(operational.indexOf('الحضور والرواتب'), operational.indexOf('حركة المخزون بالوحدة الأساسية'));
  assert.match(section, /ReportExportActions/);
  assert.match(section, /<table/);
  assert.match(section, /إجمالي الرواتب حسب الموظف/);
  assert.match(section, /report\.employeePayroll\.map/);
  assert.match(section, /سجلات الحضور/);
});

test('Android guide search, categories, and navigation remain local and offline', () => {
  const guide = read('../src/pages/Guide.tsx');
  assert.match(guide, /useMemo/);
  assert.match(guide, /activeCategory/);
  assert.match(guide, /searchable\.includes\(normalized\)/);
  assert.match(guide, /from 'react-router-dom'/);
  assert.doesNotMatch(guide, /https?:\/\//);
  assert.doesNotMatch(guide, /<img\b|\bsrc=/);
  assert.doesNotMatch(guide, /fetch\s*\(|axios\.|apiService/);
});


test('Android sales and purchase receipt previews preserve thermal width and remain scrollable', () => {
  const salesReceipt = read('../src/components/Receipt.tsx');
  const purchaseReceipt = read('../src/components/PurchaseReceipt.tsx');
  const reportsPage = read('../src/pages/Reports.tsx');
  const css = read('../src/index.css');
  assert.match(salesReceipt, /w-\[80mm\]/);
  assert.match(purchaseReceipt, /lineage-purchase-receipt-document/);
  assert.match(reportsPage, /lineage-receipt-preview[^\n]*overflow-y-auto/);
  assert.match(css, /\.android-app-shell \.lineage-receipt-preview[\s\S]*?overflow-y:\s*auto/);
  assert.match(css, /\.android-app-shell \.lineage-receipt-document,[\s\S]*?\.android-app-shell \.lineage-purchase-receipt-document[\s\S]*?max-width:\s*80mm/);
  assert.match(css, /\.android-app-shell \.lineage-receipt-modal-actions button[\s\S]*?min-height:\s*2\.85rem/);
});


test('operational table reports expose individual PDF/CSV export actions', () => {
  const operational = read('../src/components/OperationalReports.tsx');
  const headings = [
    'ملخص النشاط للفترة', 'صافي المبيعات حسب وسيلة الدفع', 'مرتجعات المبيعات',
    'المصروفات حسب التصنيف', 'أداء الموظفين حسب منفذ الفاتورة', 'العملاء الأكثر شراءً',
    'الموردون والمشتريات', 'مرتجعات المشتريات', 'الأصناف الأكثر شراءً بعد خصم المرتجعات',
    'دوران المخزون والأصناف الراكدة', 'أعمار ديون العملاء والموردين',
    'الورديات وتسوية الصندوق', 'الحسابات البنكية والضرائب', 'الحضور والرواتب',
    'حركة المخزون بالوحدة الأساسية'
  ];
  for (const heading of headings) {
    const occurrences = [...operational.matchAll(new RegExp(heading, 'g'))];
    assert.ok(occurrences.length > 0, 'missing operational report: ' + heading);
    const hasLocalExportAction = occurrences.some(({ index }) =>
      operational.slice(index, index + 420).includes('ReportExportActions')
    );
    assert.ok(hasLocalExportAction, 'missing export action: ' + heading);
  }
});

test('Android responsive layout and all six themes share the same structural shell', () => {
  const css = read('../src/index.css');
  const themeManager = read('../src/utils/themeManager.ts');
  for (const theme of ['modern', 'classic', 'brutalist', 'glassmorphism', 'playful', 'lineageos24']) {
    assert.match(css, new RegExp('\\.theme-' + theme + '\\b'));
    assert.ok(themeManager.includes(theme), 'theme is missing from the theme manager: ' + theme);
  }
  assert.match(themeManager, /body\.classList\.add/);
  assert.match(css, /\.android-app-shell/);
  assert.match(css, /@media \(max-width: 380px\)/);
  assert.match(css, /@media \(max-width: 390px\)/);
  assert.match(css, /@media \(max-width: 640px\) and \(max-height: 720px\)/);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 600px\)/);
  assert.match(css, /@media \(min-width: 768px\) and \(max-width: 1023px\)/);
});

test('each financial report subtab selects its own export title and exports only the active report section', () => {
  const financial = read('../src/components/FinancialReport.tsx');
  for (const key of ['summary', 'trialBalance', 'balanceSheet', 'aging_cashflow', 'invoices', 'ledger', 'audit']) {
    assert.match(financial, new RegExp(key + ':'));
  }
  assert.match(financial, /activeSubTab === 'summary'/);
  assert.match(financial, /activeSubTab === 'trialBalance'/);
  assert.match(financial, /data-report-section data-report-period/);
  assert.match(financial, /title=\{\(\{/);
});


test('Android purchase editor and inventory actions fit compact viewports', () => {
  const css = read('../src/index.css');
  const purchases = read('../src/pages/Purchases.tsx');
  const inventory = read('../src/pages/Inventory.tsx');
  assert.match(purchases, /lineage-purchase-products/);
  assert.match(purchases, /lineage-purchase-cart/);
  assert.match(purchases, /lineage-purchase-meta/);
  assert.match(purchases, /lineage-purchase-cart-items/);
  assert.match(purchases, /lineage-purchase-footer/);
  assert.match(css, /\.android-app-shell \.lineage-purchase-editor-page/);
  assert.match(css, /@media \(max-width: 767px\) and \(orientation: portrait\)/);
  assert.match(css, /@media \(max-width: 767px\) and \(orientation: landscape\)/);
  assert.match(css, /lineage-inventory-header \.lineage-page-header__actions/);
  assert.match(css, /lineage-purchase-meta[\s\S]*max-height: 34%/);
  assert.match(css, /lineage-purchase-cart-items[\s\S]*min-height: 4\.25rem/);
  assert.match(css, /lineage-purchase-footer[\s\S]*max-height: 42%/);
  assert.match(inventory, /className="lineage-inventory-header"/);
  const inventorySearch = inventory.slice(inventory.indexOf('placeholder="بحث بالاسم أو الباركود'), inventory.indexOf('placeholder="بحث بالاسم أو الباركود') + 700);
  assert.doesNotMatch(inventorySearch, /autoFocus/);
  const pos = read('../src/pages/POS.tsx');
  const posSearchStart = pos.indexOf('ref={searchInputRef}');
  assert.ok(posSearchStart >= 0, 'POS search input ref is missing');
  assert.doesNotMatch(pos.slice(posSearchStart - 300, posSearchStart + 500), /autoFocus/);
});


test('LineageOS 24 Android bottom navigation uses the theme surface and tonal active indicator', () => {
  const css = read('../src/index.css');
  assert.match(css, /body\.theme-lineageos24 \.android-app-shell \.android-bottom-nav\s*\{[\s\S]*?background: #f7f2fa !important/);
  assert.match(css, /\.android-bottom-nav > a\[aria-current="page"\][\s\S]*?background: #eaddff !important/);
  assert.doesNotMatch(css.slice(css.lastIndexOf('Final Android LineageOS 24 layout')), /background: #e8eef5/);
});

test('LineageOS 24 Android inventory actions are constrained to a two-column in-viewport grid', () => {
  const css = read('../src/index.css');
  const inventory = read('../src/pages/Inventory.tsx');
  assert.match(inventory, /className="lineage-inventory-header"/);
  assert.match(css, /\.android-app-shell \.lineage-inventory-header \.lineage-page-header__actions\s*\{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important/);
  assert.match(css, /\.android-app-shell \.lineage-inventory-header \.lineage-page-header__actions > button,[\s\S]*?max-width: 100% !important/);
  assert.match(css, /\.android-app-shell \.lineage-inventory-page\s*\{[\s\S]*?overflow-x: hidden/);
});

test('sales and purchase receipt quantities and amounts remain inside preview paper', () => {
  const sales = read('../src/components/Receipt.tsx');
  const purchase = read('../src/components/PurchaseReceipt.tsx');
  const pos = read('../src/pages/POS.tsx');
  const purchases = read('../src/pages/Purchases.tsx');
  const css = read('../src/index.css');
  assert.match(sales, /<col style=\{\{ width: '18%' \}\}/);
  assert.match(purchase, /<col style=\{\{ width: '18%' \}\}/);
  assert.match(pos, /lineage-receipt-preview[\s\S]*overflow-x-hidden/);
  assert.match(purchases, /lineage-purchase-receipt-preview[\s\S]*overflow-x-hidden/);
  assert.match(css, /\.lineage-receipt-paper \.lineage-receipt-document table,[\s\S]*?table-layout: fixed !important/);
  assert.match(css, /\.lineage-purchase-receipt-preview \.lineage-purchase-receipt-document table/);
  assert.match(css, /\.lineage-receipt-document th:nth-child\(3\)/);
});

test('desktop reports expose the same PDF and CSV export entry point as Android', () => {
  const reports = read('../src/pages/Reports.tsx');
  const exporter = read('../src/utils/reportExport.ts');
  assert.match(reports, /activeMainTab !== 'financial' && \(/);
  assert.doesNotMatch(reports, /isAndroidApp && activeMainTab !== 'financial'/);
  assert.match(reports, /<OperationalReports[\\s\\S]*?showAndroidDetails=\\{true\\}/);
  assert.match(exporter, /URL\.createObjectURL/);
  assert.match(exporter, /frame\.contentWindow\?\.print\(\)/);
  assert.match(exporter, /Capacitor\.isNativePlatform\(\)/);
});

test('Windows packaging workflow builds and uploads the x64 installer from the packaging branch', () => {
  const workflow = read('../.github/workflows/build-windows.yml');
  assert.match(workflow, /runs-on: windows-2022/);
  assert.match(workflow, /npm run package:win/);
  assert.match(workflow, /node --import tsx --test \$testFiles/);
  assert.match(workflow, /npm run lint/);
  assert.match(workflow, /name: smartpos-windows-x64/);
  assert.match(workflow, /release\/\*\.exe/);
});

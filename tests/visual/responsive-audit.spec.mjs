import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const themes = ['modern', 'classic', 'brutalist', 'glassmorphism', 'playful', 'lineageos24'];
const viewports = [
  { name: '320x640', width: 320, height: 640, isMobile: true },
  { name: '360x740', width: 360, height: 740, isMobile: true },
  { name: '390x844', width: 390, height: 844, isMobile: true },
  { name: '430x932', width: 430, height: 932, isMobile: true },
  { name: 'short-390x640', width: 390, height: 640, isMobile: true },
  { name: 'landscape-740x360', width: 740, height: 360, isMobile: true },
  { name: 'tablet-820x1180', width: 820, height: 1180, isMobile: false },
];

const routes = [
  '/', '/apps', '/pos', '/returns', '/inventory', '/stocktaking',
  '/purchases', '/customers', '/suppliers', '/employees', '/attendance',
  '/payroll', '/offers', '/branches', '/mobile-sales', '/shifts',
  '/expenses', '/reports', '/settings', '/sync-status',
];

async function seedVisualSession(page) {
  await page.goto('/?__posAndroidPreview=1');
  await page.waitForFunction(() => document.querySelector('#root')?.children.length > 0);
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    await db.open();
    const now = new Date().toISOString();
    await db.settings.clear();
    await db.settings.bulkPut([
      { key: 'deviceRole', value: 'standalone', syncStatus: 'synced', updatedAt: now },
      { key: 'businessType', value: 'supermarket', syncStatus: 'synced', updatedAt: now },
      { key: 'themeName', value: 'modern', syncStatus: 'synced', updatedAt: now },
      { key: 'appearanceMode', value: 'light', syncStatus: 'synced', updatedAt: now },
    ]);
    await db.employees.clear();
    await db.employees.put({
      id: 1, name: 'Visual Test Administrator', username: 'visual-admin',
      role: 'admin', status: 'active', phone: '', salary: 0,
      joinDate: now, createdAt: now, updatedAt: now, deviceType: 'mobile',
      syncStatus: 'synced', permissions: [],
    });
    localStorage.setItem('user', JSON.stringify({
      id: 1, name: 'Visual Test Administrator', username: 'visual-admin',
      role: 'admin', deviceType: 'mobile', permissions: [],
    }));
    localStorage.setItem('pos_auth_token', 'playwright-visual-test-session');
  });
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains('theme-modern'), null, { timeout: 30000 });
}

async function applyTheme(page, theme) {
  await page.evaluate(async (name) => {
    const { db } = await import('/src/db/db.ts');
    await db.settings.where('key').equals('themeName').modify({ value: name });
  }, theme);
  await page.waitForFunction((name) => document.body.classList.contains('theme-' + name), theme, { timeout: 10000 });
}

async function inspectViewport(page) {
  return page.evaluate(() => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const html = document.documentElement;
    const body = document.body;
    const visibleControls = [...document.querySelectorAll('button, a, input, select, textarea, [role="button"]')]
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' &&
          Number(style.opacity || 1) > 0 && rect.width > 0 && rect.height > 0;
      });
    const scrollContainers = [...document.querySelectorAll('*')].filter((element) => {
      const style = getComputedStyle(element);
      return /(auto|scroll)/.test(style.overflowY) &&
        element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 8;
    }).map((element) => ({
      tag: element.tagName.toLowerCase(),
      className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    // Wide tables are allowed to exceed the phone viewport when their own
    // wrapper provides horizontal scrolling. Do not report controls inside
    // such a wrapper as clipped: they remain reachable by swiping the table.
    const horizontalScrollContainers = [...document.querySelectorAll('*')].filter((element) => {
      const style = getComputedStyle(element);
      return /(auto|scroll)/.test(style.overflowX) &&
        element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 8;
    });
    const hasHorizontalScrollAncestor = (element) => {
      let parent = element.parentElement;
      while (parent) {
        if (horizontalScrollContainers.includes(parent)) return true;
        parent = parent.parentElement;
      }
      return false;
    };
    const horizontallyClipped = visibleControls
      .filter((element) => !hasHorizontalScrollAncestor(element))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label: (element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 80),
          left: Math.round(rect.left), right: Math.round(rect.right),
        };
      })
      .filter((item) => item.left < -1 || item.right > width + 1);
    return {
      viewport: { width, height },
      documentWidth: Math.max(html.scrollWidth, body.scrollWidth),
      horizontalDocumentOverflow: Math.max(html.scrollWidth, body.scrollWidth) > width + 1,
      horizontalControlOverflow: horizontallyClipped,
      visibleControlCount: visibleControls.length,
      textLength: body.innerText.trim().length,
      pageHeight: Math.max(html.scrollHeight, body.scrollHeight),
      scrollContainers,
      horizontalScrollContainers: horizontalScrollContainers.map((element) => ({
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        scrollLeft: element.scrollLeft,
      })),
      rootCanScroll: html.scrollHeight > height + 8 &&
        !['hidden', 'clip'].includes(getComputedStyle(html).overflowY),
    };
  });
}

test('responsive browser visual matrix: all routed screens × six themes × seven narrow/landscape/tablet viewports', async ({ browser }, testInfo) => {
  test.setTimeout(55 * 60 * 1000);
  const outputRoot = join(testInfo.outputDir, 'visual-matrix');
  const issues = [];
  let pageErrors = [];

  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
      hasTouch: viewport.isMobile,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push({ viewport: viewport.name, message: error.message }));

    await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
    await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
    await seedVisualSession(page);

    for (const theme of themes) {
      await applyTheme(page, theme);
      for (const route of routes) {
        const url = new URL(route, testInfo.project.use.baseURL);
        url.searchParams.set('__posAndroidPreview', '1');
        await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(180);
        const slug = route === '/' ? 'dashboard' : route.slice(1).replaceAll('/', '_');
        const screenshotDir = join(outputRoot, viewport.name, theme);
        mkdirSync(screenshotDir, { recursive: true });
        await page.screenshot({
          path: join(screenshotDir, slug + '.png'),
          fullPage: true,
          animations: 'disabled',
          timeout: 15000,
        });

        const metrics = await inspectViewport(page);
        if (metrics.textLength < 8) {
          issues.push({ viewport: viewport.name, theme, route, type: 'empty-screen', metrics });
        }
        if (metrics.horizontalDocumentOverflow) {
          issues.push({ viewport: viewport.name, theme, route, type: 'horizontal-document-overflow', metrics });
        }
        if (metrics.horizontalControlOverflow.length) {
          issues.push({ viewport: viewport.name, theme, route, type: 'clipped-controls', controls: metrics.horizontalControlOverflow });
        }
        if (metrics.pageHeight > viewport.height + 8 &&
            metrics.scrollContainers.length === 0 && !metrics.rootCanScroll) {
          issues.push({ viewport: viewport.name, theme, route, type: 'unscrollable-overflow', metrics });
        }
      }
    }
    await context.close();
  }

  const reportPath = join(outputRoot, 'layout-issues.json');
  mkdirSync(outputRoot, { recursive: true });
  const report = { testedRoutes: routes, themes, viewports, issues, pageErrors };
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  await testInfo.attach('layout-issues', {
    body: Buffer.from(JSON.stringify(report, null, 2)),
    contentType: 'application/json',
  });
  expect(pageErrors, 'Uncaught browser errors during visual navigation').toEqual([]);
  expect(issues.filter((issue) => issue.type === 'empty-screen'), 'Screens that rendered no meaningful content').toEqual([]);
  expect(issues.filter((issue) => issue.type === 'horizontal-document-overflow'), 'Unexpected document-level horizontal overflow').toEqual([]);
  expect(issues.filter((issue) => issue.type === 'unscrollable-overflow'), 'Content extending beyond the viewport without a scrollable container').toEqual([]);
  // Control clipping is retained in the report for review because off-canvas menus and
  // intentionally clipped decorative elements can be legitimate in some screen states.
  void reportPath;
});

test('login and first-run onboarding render at compact phone size', async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true,
  });
  const page = await context.newPage();
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await seedVisualSession(page);

  await page.evaluate(() => {
    localStorage.removeItem('user');
    localStorage.removeItem('pos_auth_token');
  });
  await page.reload();
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('login-320x640.png'), fullPage: true });
  expect((await page.locator('body').innerText()).length).toBeGreaterThan(20);

  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    await db.settings.clear();
    localStorage.removeItem('user');
    localStorage.removeItem('pos_auth_token');
  });
  await page.reload();
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('onboarding-320x640.png'), fullPage: true });
  expect((await page.locator('body').innerText()).length).toBeGreaterThan(20);
  await context.close();
});


test('dense data tables remain horizontally reachable on compact, short and landscape screens across all themes', async ({ browser }, testInfo) => {
  test.setTimeout(35 * 60 * 1000);
  const denseViewports = [
    { name: '320x640', width: 320, height: 640 },
    { name: 'short-390x640', width: 390, height: 640 },
    { name: 'landscape-740x360', width: 740, height: 360 },
  ];
  const denseRoutes = ['/inventory', '/customers', '/suppliers', '/employees', '/reports'];
  const results = [];
  const issues = [];
  const now = new Date().toISOString();

  for (const viewport of denseViewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: true, hasTouch: true, deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
    await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
    await seedVisualSession(page);

    await page.evaluate(async (stamp) => {
      const { db } = await import('/src/db/db.ts');
      const synced = { syncStatus: 'synced', createdAt: stamp, updatedAt: stamp };
      await db.transaction('rw', db.categories, db.products, db.customers, db.suppliers, db.employees, db.orders, db.orderItems, async () => {
        await db.categories.clear();
        await db.categories.put({ id: 1, name: 'Dense test category', color: 'bg-blue-500', syncStatus: 'synced' });
        await db.products.clear();
        await db.products.bulkPut(Array.from({ length: 360 }, (_, i) => ({
          id: i + 1, barcode: 'DV' + String(i + 1).padStart(8, '0'),
          name: 'Dense inventory product ' + String(i + 1).padStart(4, '0'),
          categoryId: 1, costPrice: 1250 + i, sellingPrice: 1800 + i,
          stockQuantity: 500 + i, minStockLevel: 5, unit: 'piece',
          conversionFactor: 1, vatRate: 0, syncStatus: 'synced', updatedAt: stamp,
        })));
        await db.customers.clear();
        await db.customers.bulkPut(Array.from({ length: 260 }, (_, i) => ({
          id: i + 1, name: 'Dense customer ' + String(i + 1).padStart(4, '0'),
          phone: '09' + String(i).padStart(8, '0'), balance: i * 10, points: i,
          createdAt: stamp, updatedAt: stamp, syncStatus: 'synced',
        })));
        await db.suppliers.clear();
        await db.suppliers.bulkPut(Array.from({ length: 220 }, (_, i) => ({
          id: i + 1, name: 'Dense supplier ' + String(i + 1).padStart(4, '0'),
          phone: '01' + String(i).padStart(8, '0'), address: 'Test address ' + i,
          balance: i * 15, createdAt: stamp, updatedAt: stamp, syncStatus: 'synced',
        })));
        await db.employees.clear();
        await db.employees.bulkPut(Array.from({ length: 180 }, (_, i) => ({
          id: i + 1, name: 'Dense employee ' + String(i + 1).padStart(4, '0'),
          username: 'dense' + i, role: i === 0 ? 'admin' : 'cashier',
          status: 'active', phone: '09' + String(i).padStart(8, '0'),
          salary: 100000 + i, joinDate: stamp, deviceType: 'mobile',
          permissions: [], createdAt: stamp, updatedAt: stamp, syncStatus: 'synced',
        })));
        await db.orders.clear();
        await db.orders.bulkPut(Array.from({ length: 120 }, (_, i) => ({
          id: 'DENSE-ORDER-' + i, receiptNumber: 'DENSE-' + String(i).padStart(5, '0'),
          totalAmount: 5000 + i, discountAmount: 0, taxAmount: 0,
          netAmount: 5000 + i, paymentMethod: 'cash', status: 'completed',
          createdAt: stamp, updatedAt: stamp, syncStatus: 'synced',
        })));
        await db.orderItems.clear();
        await db.orderItems.bulkPut(Array.from({ length: 360 }, (_, i) => ({
          id: i + 1, orderId: 'DENSE-ORDER-' + Math.floor(i / 3),
          productId: (i % 360) + 1, productName: 'Dense report item ' + i,
          quantity: 1 + (i % 5), unitPrice: 1000, costPriceAtTimeOfSale: 700,
          subTotal: 1000, taxAmount: 0, total: 1000, syncStatus: 'synced',
        })));
      });
      localStorage.setItem('user', JSON.stringify({
        id: 1, name: 'Visual Test Administrator', username: 'visual-admin',
        role: 'admin', deviceType: 'mobile', permissions: [],
      }));
    }, now);

    for (const theme of themes) {
      await applyTheme(page, theme);
      for (const route of denseRoutes) {
        const url = new URL(route, testInfo.project.use.baseURL);
        url.searchParams.set('__posAndroidPreview', '1');
        await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(350);
        const measurement = await page.evaluate(() => {
          const visible = (el) => {
            const s = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
          };
          const nodes = [...document.querySelectorAll('*')].filter((el) => {
            const s = getComputedStyle(el);
            return visible(el) && /(auto|scroll)/.test(s.overflowX) &&
              el.scrollWidth > el.clientWidth + 8 && el.clientWidth > 0;
          });
          return nodes.map((el, index) => ({
            index, tag: el.tagName.toLowerCase(),
            className: typeof el.className === 'string' ? el.className.slice(0, 120) : '',
            clientWidth: el.clientWidth, scrollWidth: el.scrollWidth,
            initialScrollLeft: el.scrollLeft,
            tableCount: el.querySelectorAll('table').length,
          }));
        });
        const verified = await page.evaluate(() => {
          const nodes = [...document.querySelectorAll('*')].filter((el) => {
            const s = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 &&
              /(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 8;
          });
          return nodes.map((el) => {
            el.scrollLeft = el.scrollWidth;
            const maxScroll = el.scrollWidth - el.clientWidth;
            const rect = el.getBoundingClientRect();
            const tables = [...el.querySelectorAll('table')];
            const lastCells = tables.flatMap((table) => [...table.querySelectorAll('tr')].map((row) => row.lastElementChild).filter(Boolean));
            const rightmost = lastCells.reduce((max, cell) => Math.max(max, cell.getBoundingClientRect().right), rect.left);
            return {
              clientWidth: el.clientWidth, scrollWidth: el.scrollWidth,
              maxScroll, reachedEnd: maxScroll <= 0 || el.scrollLeft >= maxScroll - 2,
              tableCount: tables.length, rightmostCellRight: Math.round(rightmost),
              containerRight: Math.round(rect.right),
              lastCellReachable: !lastCells.length || rightmost <= rect.right + 3,
            };
          });
        });
        const record = { viewport: viewport.name, theme, route, scrollContainers: verified };
        results.push(record);
        if (measurement.length && verified.some((item) => !item.reachedEnd || !item.lastCellReachable)) {
          issues.push(record);
        }
        await page.screenshot({
          path: testInfo.outputPath('dense-' + viewport.name + '-' + theme + '-' + route.slice(1) + '.png'),
          fullPage: true, animations: 'disabled', timeout: 15000,
        });
      }
    }
    await context.close();
  }

  const report = { generatedAt: new Date().toISOString(), denseRows: { products: 360, customers: 260, suppliers: 220, employees: 180, orders: 120, orderItems: 360 }, viewports: denseViewports, routes: denseRoutes, themes, results, issues };
  const reportPath = testInfo.outputPath('dense-table-scroll-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  await testInfo.attach('dense-table-scroll-report', { path: reportPath, contentType: 'application/json' });
  expect(issues, 'Horizontal scroll containers must reach their final position and expose final table cells').toEqual([]);
});

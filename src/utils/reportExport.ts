import { Capacitor } from '@capacitor/core';
import { posDocumentPrint } from '../native/posDocumentPrint';

type CellValue = string | number | boolean | null | undefined;
export type ReportBusinessInfo = { name?: string; address?: string; phone?: string; taxNumber?: string };

const cleanFileName = (value: string): string =>
  value.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').slice(0, 90) || 'report';

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] || character);


const reportMetadata = (element: HTMLElement, attribute: string): string => {
  const ownValue = element.getAttribute(attribute);
  if (ownValue) return ownValue;
  const values = Array.from(element.querySelectorAll<HTMLElement>(`[${attribute}]`))
    .map((node) => node.getAttribute(attribute) || '')
    .filter(Boolean);
  return Array.from(new Set(values)).join(' | ');
};


export async function saveCsvContent(title: string, content: string): Promise<void> {
  const fileName = `${cleanFileName(title)}_${new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')}.csv`;
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await posDocumentPrint.saveCsv({ fileName, content });
    return;
  }
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const csvCell = (value: CellValue): string => {
  const text = value == null ? '' : String(value);
  const safeText = typeof value === 'string' && /^[\s\u0000]*[=+@-]/.test(text) ? "'" + text : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

const cellText = (cell: Element): string => {
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button,[data-no-export]').forEach((node) => node.remove());
  return clone.innerText?.replace(/\s+/g, ' ').trim() || clone.textContent?.replace(/\s+/g, ' ').trim() || '';
};

const findTableTitle = (table: HTMLTableElement, scope: HTMLElement): string => {
  let current: Element | null = table;
  while (current && current !== scope) {
    let sibling = current.previousElementSibling;
    while (sibling) {
      const heading = sibling.matches('h1,h2,h3,h4,h5,[data-report-table-title]')
        ? sibling
        : sibling.querySelector('h1,h2,h3,h4,h5,[data-report-table-title]');
      const title = heading ? cellText(heading) : '';
      if (title) return title;
      sibling = sibling.previousElementSibling;
    }
    current = current.parentElement;
  }
  return '';
};

export async function exportReportSectionCsv(title: string, element: HTMLElement, business?: ReportBusinessInfo): Promise<void> {
  const rows: CellValue[][] = [
    [title],
    ['المنشأة', business?.name || ''],
    ['العنوان', business?.address || ''],
    ['الهاتف', business?.phone || ''],
    ['الرقم الضريبي', business?.taxNumber || ''],
    ['تاريخ التصدير', new Date().toLocaleString()],
    ['الفترة', reportMetadata(element, 'data-report-period') || 'غير محددة'],
    ['الفلاتر', reportMetadata(element, 'data-report-filters')],
    []
  ];
  const tables = Array.from(element.querySelectorAll('table'));

  if (tables.length) {
    tables.forEach((table, index) => {
      const tableTitle = table.closest('[data-report-table-title]')?.getAttribute('data-report-table-title')
        || table.querySelector('caption')?.textContent?.trim()
        || (tables.length === 1 ? title : `${title} - جدول ${index + 1}`);
      rows.push([tableTitle]);
      const header = table.querySelector('thead tr');
      if (header) rows.push(Array.from(header.querySelectorAll('th,td')).map(cellText));
      else {
        const firstHeader = table.querySelector('tr');
        if (firstHeader) rows.push(Array.from(firstHeader.querySelectorAll('th,td')).map(cellText));
      }
      const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
      bodyRows.forEach((row) => rows.push(Array.from(row.querySelectorAll('th,td')).map(cellText)));
      Array.from(table.querySelectorAll('tfoot tr')).forEach((row) => rows.push(Array.from(row.querySelectorAll('th,td')).map(cellText)));
      rows.push([]);
    });
    const summaryClone = element.cloneNode(true) as HTMLElement;
    summaryClone.querySelectorAll('details').forEach((details) => { (details as HTMLDetailsElement).open = true; });
    summaryClone.querySelectorAll('table,.report-export-actions,button,input,select,textarea,[data-no-print]').forEach((node) => node.remove());
    const summaryLines = (summaryClone.innerText || summaryClone.textContent || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (summaryLines.length) {
      rows.push(['الملخص والملاحظات']);
      summaryLines.forEach((line) => rows.push([line]));
    }
  } else {
    const clone = element.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('details').forEach((details) => { (details as HTMLDetailsElement).open = true; });
    clone.querySelectorAll('.report-export-actions,button,input,select,textarea,[data-no-print]').forEach((node) => node.remove());
    const lines = (clone.innerText || clone.textContent || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    rows.push(['البيان']);
    lines.forEach((line) => rows.push([line]));
  }

  const content = '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  await saveCsvContent(title, content);
}

const buildPrintDocument = (title: string, element: HTMLElement, business?: ReportBusinessInfo): string => {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('details').forEach((details) => { (details as HTMLDetailsElement).open = true; });
  clone.querySelectorAll('.report-export-actions,button,input,select,textarea,[data-no-print]').forEach((node) => node.remove());
  // The Android print WebView is separate from Capacitor's main WebView, so it
  // cannot resolve the app's https://localhost asset URLs. Inline accessible CSS
  // rules to make the exported document self-contained.
  const linkedStyles = Array.from(document.styleSheets).filter((sheet) => Boolean(sheet.href)).map((sheet) => {
    try {
      return Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n');
    } catch {
      return '';
    }
  }).filter(Boolean).map((css) => `<style>${css}</style>`).join('');
  const inlineStyles = Array.from(document.querySelectorAll('style')).map((style) => style.outerHTML).join('');
  const stylesheets = linkedStyles + inlineStyles;
  const period = escapeHtml(reportMetadata(element, 'data-report-period'));
  const filters = escapeHtml(reportMetadata(element, 'data-report-filters'));
  const businessDetails = [business?.name, business?.address, business?.phone, business?.taxNumber ? 'الرقم الضريبي: ' + business.taxNumber : ''].filter(Boolean).map((value) => escapeHtml(String(value))).join(' | ');
  const safeTitle = escapeHtml(title);
  const wideReport = Array.from(element.querySelectorAll('table')).some((table) => table.querySelectorAll('thead th').length >= 8);
  const pageSize = wideReport ? 'A4 landscape' : 'A4';
  const tableFontSize = wideReport ? '7.5pt' : '9pt';
  const exportStyles = `
    <style>
      @page { size: ${pageSize}; margin: 10mm; }
      html, body { direction: rtl; text-align: right; background: #fff !important; color: #111827 !important; font-family: Tahoma, Arial, sans-serif; font-size: 10pt; }
      body { margin: 0; padding: 0; }
      .report-print-heading { margin: 0 0 12px; padding: 0 0 10px; border-bottom: 2px solid #334155; }
      .report-print-heading h1 { margin: 0 0 5px; font-size: 18pt; }
      button { background: transparent !important; border: 0 !important; color: inherit !important; padding: 0 !important; box-shadow: none !important; }
      .report-print-heading p { margin: 0; color: #64748b; font-size: 9pt; }
      table { width: 100%; border-collapse: collapse; font-size: ${tableFontSize}; page-break-inside: auto; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; page-break-inside: avoid; }
      th, td { border: 1px solid #cbd5e1 !important; padding: 5px 6px !important; color: #111827 !important; background: #fff !important; vertical-align: top; overflow-wrap: anywhere; }
      th { background: #e2e8f0 !important; font-weight: 700; }
      section, article, [data-report-section] { break-inside: auto; page-break-inside: auto; }
      svg { max-width: 100%; }
      .overflow-x-auto, .overflow-y-auto, .overflow-hidden { overflow: visible !important; max-height: none !important; }
      .h-full, .h-screen, .h-dvh { height: auto !important; }
      .flex-1 { flex: initial !important; }
      [class*='max-h-'] { max-height: none !important; }
      .min-w-\[680px\] { min-width: 0 !important; }
      .shadow, .shadow-sm, .shadow-md, .shadow-lg, .shadow-xl, .shadow-2xl { box-shadow: none !important; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    </style>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safeTitle}</title>${stylesheets}${exportStyles}</head><body><header class="report-print-heading"><h1>${safeTitle}</h1>${businessDetails ? `<p>${businessDetails}</p>` : ''}<p>تاريخ التصدير: ${new Date().toLocaleString()}${period ? ` | الفترة: ${period}` : ''}${filters ? ` | الفلاتر: ${filters}` : ''}</p></header><main>${clone.innerHTML}</main></body></html>`;
};

export async function exportReportSectionPdf(title: string, element: HTMLElement, business?: ReportBusinessInfo): Promise<void> {
  const wideReport = Array.from(element.querySelectorAll('table')).some((table) => table.querySelectorAll('thead th').length >= 8);
  const html = buildPrintDocument(title, element, business);
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await posDocumentPrint.printHtml({ title: cleanFileName(title), html, landscape: wideReport });
    return;
  }

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.width = '1px';
  frame.style.height = '1px';
  frame.style.opacity = '0';
  frame.style.pointerEvents = 'none';
  frame.style.right = '0';
  frame.style.bottom = '0';
  document.body.appendChild(frame);
  const frameDocument = frame.contentDocument;
  if (!frameDocument) {
    frame.remove();
    throw new Error('تعذر تجهيز مستند الطباعة');
  }
  frameDocument.open();
  frameDocument.write(html);
  frameDocument.close();
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  window.setTimeout(() => frame.remove(), 1500);
}

import { registerPlugin } from '@capacitor/core';

export interface PosDocumentPrintPlugin {
  printHtml(options: { title: string; html: string; landscape?: boolean }): Promise<{ started: boolean }>;
  saveCsv(options: { fileName: string; content: string }): Promise<{ saved: boolean; uri: string }>;
}

export const posDocumentPrint = registerPlugin<PosDocumentPrintPlugin>('PosDocumentPrint');

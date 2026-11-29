import { registerPlugin } from '@capacitor/core';

export interface PosDocumentPrintPlugin {
  printHtml(options: { title: string; html: string }): Promise<{ started: boolean }>;
}

export const posDocumentPrint = registerPlugin<PosDocumentPrintPlugin>('PosDocumentPrint');

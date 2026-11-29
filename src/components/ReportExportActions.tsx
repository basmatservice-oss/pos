import type { MouseEvent } from 'react';
import { Download, FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import { exportReportSectionCsv, exportReportSectionPdf, type ReportBusinessInfo } from '../utils/reportExport';

type Props = {
  title: string;
  compact?: boolean;
  business?: ReportBusinessInfo;
};

const findReportScope = (button: HTMLButtonElement): HTMLElement | null =>
  button.closest('[data-report-section]') as HTMLElement | null;

export default function ReportExportActions({ title, compact = false, business }: Props) {
  const handleCsv = async (event: MouseEvent<HTMLButtonElement>) => {
    const scope = findReportScope(event.currentTarget);
    if (!scope) {
      toast.error('تعذر تحديد محتوى التقرير للتصدير');
      return;
    }
    try {
      await exportReportSectionCsv(title, scope, business);
      toast.success('تم حفظ ملف CSV في التنزيلات');
    } catch (error) {
      console.error('CSV report export failed:', error);
      toast.error('تعذر تصدير التقرير إلى CSV');
    }
  };

  const handlePdf = async (event: MouseEvent<HTMLButtonElement>) => {
    const scope = findReportScope(event.currentTarget);
    if (!scope) {
      toast.error('تعذر تحديد محتوى التقرير للطباعة');
      return;
    }
    try {
      await exportReportSectionPdf(title, scope, business);
      toast.success('اختر «حفظ كملف PDF» من نافذة الطباعة');
    } catch (error) {
      console.error('PDF report export failed:', error);
      toast.error('تعذر فتح تصدير PDF');
    }
  };

  return (
    <div className={`report-export-actions no-print flex shrink-0 items-center gap-1.5 ${compact ? 'text-[10px]' : 'text-xs'}`}>
      <button type="button" onClick={handlePdf} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50">
        <FileText className="h-4 w-4" /> PDF
      </button>
      <button type="button" onClick={handleCsv} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50">
        <Download className="h-4 w-4" /> CSV
      </button>
    </div>
  );
}

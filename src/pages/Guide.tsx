import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Info, Search } from 'lucide-react';

type GuideArticle = {
  id: string;
  category: string;
  title: string;
  summary: string;
  steps: string[];
  note?: string;
  route?: string;
  routeLabel?: string;
};

const articles: GuideArticle[] = [
  {
    id: 'start',
    category: 'البدء والإعداد',
    title: 'البدء باستخدام النظام',
    summary: 'إرشادات البداية للوصول إلى مساحة العمل وتجهيز بيانات المنشأة قبل تسجيل العمليات.',
    steps: [
      'سجّل الدخول باستخدام الحساب المخصص لك.',
      'راجع إعدادات المنشأة والعملة والضريبة من صفحة الإعدادات.',
      'أضف المستخدمين وحدد الصلاحيات المناسبة لكل دور.',
      'أدخل المنتجات والموردين والعملاء قبل بدء التشغيل الفعلي.',
      'أنشئ نسخة احتياطية أولية بعد التأكد من صحة البيانات.'
    ],
    note: 'تختلف الخيارات الظاهرة حسب صلاحيات المستخدم ووضع تشغيل الجهاز.'
  },
  {
    id: 'pos',
    category: 'المبيعات ونقطة البيع',
    title: 'إنشاء فاتورة بيع',
    summary: 'خطوات البيع من اختيار الأصناف حتى اعتماد الدفع وإصدار الفاتورة.',
    steps: [
      'افتح نقطة البيع وتأكد من حالة الوردية؛ يجب فتح وردية قبل اعتماد البيع.',
      'ابحث عن الصنف بالاسم أو امسح الباركود لإضافته إلى السلة.',
      'راجع الكمية ووحدة البيع والسعر، وعدّلها عند الحاجة ووفق صلاحياتك.',
      'اربط الفاتورة بعميل عند الحاجة، وطبّق الخصم المسموح به.',
      'راجع الضريبة والإجمالي النهائي ثم اختر النقدي أو الشبكة أو الدفع المختلط أو الآجل.',
      'بعد اعتماد العملية، راجع الفاتورة واطبعها أو احتفظ بها.'
    ],
    note: 'البيع الآجل يتطلب اختيار عميل. لا تعتمد الربح التاريخي على سعر المنتج الحالي؛ تكلفة البيع المسجلة هي المرجع.',
    route: '/pos',
    routeLabel: 'فتح نقطة البيع'
  },
  {
    id: 'barcode',
    category: 'المنتجات والباركود',
    title: 'استخدام قارئ الباركود',
    summary: 'يمكن قراءة الباركود بكاميرا الهاتف أو باستخدام ماسح خارجي يعمل كلوحة مفاتيح.',
    steps: [
      'تأكد من تسجيل الباركود الصحيح ضمن بيانات الصنف.',
      'إذا كنت تستخدم الكاميرا، اسمح بإذن الكاميرا عند طلبه وافتح شاشة المسح.',
      'إذا كنت تستخدم ماسحًا خارجيًا، اضبط نوع القارئ من إعدادات الأجهزة.',
      'وجّه الكاميرا إلى الرمز كاملًا مع إضاءة كافية وثبات الهاتف.',
      'إذا لم يظهر الصنف، تحقق من تطابق الرمز وعدم وجود مسافات أو أحرف إضافية.'
    ],
    note: 'الملصقات الصغيرة أو التالفة قد تحتاج إلى تقريب الكاميرا أو تحسين الإضاءة. يمكن استخدام الماسح الخارجي عند توفره.',
    route: '/inventory',
    routeLabel: 'فتح إدارة المنتجات'
  },
  {
    id: 'products',
    category: 'المنتجات والباركود',
    title: 'إضافة منتج ووحدات البيع',
    summary: 'إدارة الصنف وسعره ومخزونه ووحداته المتعددة من سجل المنتج.',
    steps: [
      'افتح المخزون والأصناف ثم اختر إضافة منتج.',
      'أدخل الاسم والتصنيف والباركود والكمية الأساسية.',
      'أدخل سعر البيع والتكلفة والحد الأدنى للمخزون.',
      'أضف وحدات البيع الإضافية مثل الكرتونة إذا كان الصنف يدعمها، وحدد معامل التحويل.',
      'راجع بيانات الصنف ثم احفظه وتأكد من ظهوره في قائمة المنتجات.'
    ],
    note: 'تغيير سعر المنتج يؤثر على العمليات الجديدة فقط؛ لا ينبغي أن يعيد تسعير فواتير البيع السابقة.',
    route: '/inventory',
    routeLabel: 'فتح المخزون والأصناف'
  },
  {
    id: 'purchases',
    category: 'المشتريات والمرتجعات',
    title: 'تسجيل فاتورة شراء',
    summary: 'تسجيل الأصناف الواردة وتكلفتها وربط العملية بالمورد.',
    steps: [
      'افتح المشتريات وأنشئ فاتورة جديدة.',
      'اختر المورد وأدخل تاريخ الفاتورة وبياناتها.',
      'أضف الأصناف والكميات ووحدات الشراء والتكاليف.',
      'راجع الإجماليات والمدفوع والمتبقي قبل الاعتماد.',
      'اعتمد الفاتورة بعد التحقق من صحة الأصناف والكميات.'
    ],
    note: 'تعديل فاتورة شراء معتمدة أو إرجاع مشتريات قد يؤثر في المخزون والتكلفة والحسابات؛ راجع تفاصيل العملية قبل التأكيد.',
    route: '/purchases',
    routeLabel: 'فتح المشتريات'
  },
  {
    id: 'returns',
    category: 'المشتريات والمرتجعات',
    title: 'إدارة المرتجعات',
    summary: 'معالجة إرجاع أصناف المبيعات أو المشتريات مع الاحتفاظ بمرجع العملية الأصلية.',
    steps: [
      'افتح شاشة المرتجعات أو سجل الفاتورة الأصلية.',
      'حدد الفاتورة والأصناف المراد إرجاعها.',
      'أدخل الكمية المرتجعة وراجع المبلغ وطريقة التسوية.',
      'تحقق من أثر الإرجاع على المخزون والرصيد قبل الاعتماد.',
      'احتفظ برقم مستند المرتجع للرجوع إليه.'
    ],
    note: 'لا تنشئ مرتجعًا يدويًا بدل ربطه بالفاتورة الأصلية عندما تكون الفاتورة متاحة.'
  },
  {
    id: 'inventory',
    category: 'المخزون والجرد',
    title: 'متابعة المخزون وتنفيذ الجرد',
    summary: 'مراجعة الرصيد الفعلي ومقارنته برصيد النظام وتسجيل الفروقات.',
    steps: [
      'راجع رصيد الصنف وحركاته قبل بدء الجرد.',
      'افتح الجرد وحدد الأصناف أو جلسة الجرد المطلوبة.',
      'سجّل الكمية الفعلية بعد العد.',
      'راجع الفروقات وأسبابها قبل اعتماد التسوية.',
      'تحقق من سجل حركة المخزون بعد إتمام العملية.'
    ],
    note: 'لا تعتمد تسوية مخزون كبيرة قبل التحقق من وحدات القياس والعمليات المعلقة.',
    route: '/stocktaking',
    routeLabel: 'فتح الجرد'
  },
  {
    id: 'shifts',
    category: 'الورديات والصندوق',
    title: 'فتح الوردية وإغلاقها',
    summary: 'إدارة عهدة الصندوق ومراجعة المقبوضات والمدفوعات والفروقات.',
    steps: [
      'افتح شاشة الورديات وابدأ وردية جديدة.',
      'أدخل رصيد البداية الفعلي للصندوق.',
      'نفّذ عمليات البيع والتحصيل والصرف ضمن الوردية.',
      'عند الإغلاق، أدخل المبلغ الفعلي وعدّ النقدية.',
      'راجع الفرق بين المتوقع والفعلي قبل اعتماد الإغلاق.'
    ],
    note: 'إذا ظهر فرق، راجع الحركات المرتبطة بالوردية بدل تعديل الرصيد دون مستند.'
  },
  {
    id: 'reports',
    category: 'التقارير والتحليل',
    title: 'قراءة التقارير وتصديرها',
    summary: 'استخدم الفلاتر للوصول إلى التقرير المطلوب، ثم صدّره للطباعة أو التحليل.',
    steps: [
      'افتح التقارير واختر المجال: المبيعات أو الأصناف أو التشغيل أو المالية.',
      'حدد الفترة والفلاتر المتاحة قبل قراءة النتائج.',
      'ابدأ بالملخص ثم انتقل إلى الجداول والتفاصيل عند الحاجة.',
      'اختر PDF للحصول على نسخة منسقة للطباعة والمشاركة.',
      'اختر CSV لتحليل السجلات في برنامج جداول.'
    ],
    note: 'تأكد من الفترة والفلاتر قبل التصدير؛ الملف يعكس نطاق البيانات المحدد في التقرير.',
    route: '/reports',
    routeLabel: 'فتح التقارير'
  },
  {
    id: 'settings',
    category: 'الإعدادات والمزامنة',
    title: 'الإعدادات والنسخ الاحتياطي',
    summary: 'مراجعة إعدادات النظام وحماية البيانات وإدارة اتصال أجهزة العميل بالخادم.',
    steps: [
      'افتح الإعدادات وراجع بيانات المنشأة والعملة والضريبة.',
      'راجع المظهر والأجهزة والطابعة وقارئ الباركود حسب تجهيزاتك.',
      'في وضع العميل، تحقق من عنوان الخادم واتصال الشبكة المحلية.',
      'راجع حالة المزامنة عند استخدام أكثر من جهاز.',
      'أنشئ نسخًا احتياطية دورية واحفظ نسخة خارج الجهاز.'
    ],
    note: 'وضع التشغيل المستقل يعتمد على قاعدة بيانات الجهاز؛ احمِ النسخ الاحتياطية ولا تكتفِ بوجود البيانات على الهاتف.',
    route: '/settings',
    routeLabel: 'فتح الإعدادات'
  },
  {
    id: 'exchange-pricing',
    category: 'المنتجات والأسعار',
    title: 'سعر الصرف وتحديث أسعار المنتجات',
    summary: 'إدارة السعر الأساسي بالجنيه السوداني مع إمكانية ربط المنتج بسعر الصرف أو تعديل سعره يدويًا.',
    steps: [
      'راجع سعر الصرف المعتمد من إعدادات النظام قبل تحديث الأسعار.',
      'حدد المنتجات المرتبطة بسعر الصرف والمنتجات التي لها سعر يدوي مستقل.',
      'عند اعتماد سعر صرف جديد، راجع معاينة أثر التحديث على الأسعار قبل الحفظ.',
      'استخدم تعديل السعر الفردي أو الجماعي عندما يتغير سعر السوق دون تغير سعر الصرف.',
      'راجع سجل التعديلات للتأكد من المستخدم والتاريخ والقيم السابقة والجديدة.'
    ],
    note: 'تحديث السعر يؤثر على العمليات الجديدة فقط؛ أسعار وتكاليف فواتير البيع السابقة يجب أن تبقى كما سُجلت.',
    route: '/settings',
    routeLabel: 'فتح إعدادات الأسعار'
  },
  {
    id: 'service-items',
    category: 'المنتجات والخدمات',
    title: 'إضافة خدمة أو صنف بمكونات',
    summary: 'تسجيل خدمات مثل التصوير والتغليف، أو خدمة تستهلك مواد من المخزون مع إضافة أجرة الخدمة.',
    steps: [
      'افتح إدارة المنتجات وأنشئ صنفًا جديدًا.',
      'اختر نوع الصنف: خدمة لا تستهلك مخزونًا، أو خدمة بمكونات، بحسب طبيعة النشاط.',
      'في الخدمة ذات المكونات، أضف المواد والكميات التي تُستهلك عند تنفيذ الخدمة.',
      'حدد سعر الخدمة وأجرة العمل، ثم راجع التكلفة المتوقعة.',
      'نفّذ عملية بيع تجريبية وتحقق من أثرها على المخزون والتكلفة قبل التشغيل الفعلي.'
    ],
    note: 'لا تسجل المواد المستهلكة كخدمة عادية؛ استخدم نوع الخدمة المرتبط بالمكونات حتى تنعكس الحركة على المخزون.',
    route: '/inventory',
    routeLabel: 'فتح إدارة المنتجات'
  },
  {
    id: 'cash-expenses',
    category: 'الورديات والصندوق',
    title: 'الصندوق والمصروفات والحسابات البنكية',
    summary: 'متابعة النقدية والحركات المالية ومطابقة الأرصدة مع السجلات.',
    steps: [
      'افتح الورديات لمراجعة رصيد البداية والمقبوضات والمدفوعات.',
      'سجّل المصروف من شاشة المصروفات مع التصنيف والتاريخ وطريقة الدفع.',
      'استخدم الحساب البنكي المناسب عند تسجيل حركة تخص البنك.',
      'راجع تفاصيل الحركة والمستند المرتبط بها قبل اعتمادها.',
      'طابق الرصيد الدفتري مع النقدية أو كشف البنك، وسجّل الفروق بمستند واضح.'
    ],
    note: 'لا تعالج فرق الصندوق أو البنك بتغيير الرصيد مباشرة دون تسجيل الحركة التي تفسره.',
    route: '/expenses',
    routeLabel: 'فتح المصروفات'
  },
  {
    id: 'employees',
    category: 'الموظفون والموارد البشرية',
    title: 'الموظفون والحضور والرواتب',
    summary: 'إدارة بيانات الموظفين والحضور والاستحقاقات والرواتب المسجلة.',
    steps: [
      'أضف الموظف وحدد بياناته الوظيفية وحالة عمله.',
      'سجّل الحضور والانصراف من شاشة الحضور وراجع حالات التأخير والغياب.',
      'راجع الاستحقاقات والخصومات قبل تجهيز مسير الرواتب.',
      'اعتمد الرواتب بعد مراجعة صافي المستحق لكل موظف.',
      'استخدم تقارير الحضور والرواتب لمراجعة الفترة والتكاليف.'
    ],
    note: 'تأكد من صحة فترة الرواتب وعدم تكرار اعتماد المسير للفترة نفسها.',
    route: '/employees',
    routeLabel: 'فتح الموظفين'
  },
  {
    id: 'branches-permissions',
    category: 'المستخدمون والفروع',
    title: 'الفروع والمستخدمون والصلاحيات',
    summary: 'تنظيم الوصول إلى النظام وتحديد ما يمكن لكل مستخدم رؤيته أو تنفيذه.',
    steps: [
      'أنشئ الفروع وسجّل بيانات كل فرع قبل ربط العمليات به.',
      'أضف المستخدمين بأسماء دخول منفصلة ولا تشارك الحسابات بين الموظفين.',
      'اختر الدور المناسب وراجع الصلاحيات الممنوحة له.',
      'اختبر الحساب بصلاحياته الفعلية قبل تسليمه للموظف.',
      'راجع سجل التدقيق عند الحاجة لمعرفة من نفّذ التغيير ومتى.'
    ],
    note: 'امنح أقل قدر من الصلاحيات اللازمة للعمل، واحتفظ بحساب الإدارة للمهام الإدارية فقط.',
    route: '/branches',
    routeLabel: 'فتح إدارة الفروع'
  },
  {
    id: 'sync-backup',
    category: 'الإعدادات والمزامنة',
    title: 'التشغيل المستقل والمزامنة بين الأجهزة',
    summary: 'فهم الفرق بين قاعدة بيانات الجهاز المستقل ومزامنة أجهزة العميل مع الخادم المحلي.',
    steps: [
      'في وضع التشغيل المستقل، تتم العمليات على قاعدة بيانات الجهاز نفسه.',
      'في وضع العميل، تأكد من اتصال الجهاز بالخادم عبر الشبكة المحلية.',
      'راجع شاشة حالة المزامنة لمعرفة السجلات المعلقة أو المتعارضة.',
      'لا تحذف سجلًا متعارضًا قبل مراجعة تفاصيله ومصدره.',
      'أنشئ نسخة احتياطية قبل نقل الجهاز أو إعادة تثبيت التطبيق.'
    ],
    note: 'لا تعتبر ظهور رسالة نجاح المزامنة بديلًا عن التأكد من وصول السجلات إلى الجهاز أو الخادم المقصود.',
    route: '/sync-status',
    routeLabel: 'فتح حالة المزامنة'
  }
];

const categories = ['الكل', ...Array.from(new Set(articles.map((article) => article.category)))];

export default function Guide() {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('الكل');
  const [activeArticleId, setActiveArticleId] = useState(articles[0].id);

  const filteredArticles = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return articles.filter((article) => {
      const matchesCategory = activeCategory === 'الكل' || article.category === activeCategory;
      const searchable = [article.title, article.summary, article.category, ...article.steps, article.note || ''].join(' ').toLocaleLowerCase();
      return matchesCategory && (!normalized || searchable.includes(normalized));
    });
  }, [activeCategory, query]);

  const activeArticle = filteredArticles.find((article) => article.id === activeArticleId) || filteredArticles[0];

  return (
    <div className="lineage-page lineage-guide-page flex min-h-full min-w-0 flex-col bg-[var(--app-bg)] p-3 sm:p-6" dir="rtl">
      <header className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:mb-6 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><BookOpen className="h-5 w-5" /></span>
            <div className="min-w-0">
              <h1 className="text-lg font-black text-slate-900 sm:text-xl">دليل الاستخدام</h1>
              <p className="mt-1 text-xs text-slate-500">شرح وظائف النظام وخطوات العمل</p>
            </div>
          </div>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">يعمل دون إنترنت</span>
        </div>
        <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث في موضوعات الدليل..." className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
      </header>

      <div className="grid min-h-0 min-w-0 flex-1 gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="min-w-0">
          <div className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible">
            {categories.map((category) => (
              <button key={category} type="button" onClick={() => setActiveCategory(category)} className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition-colors lg:w-full lg:text-right ${activeCategory === category ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                {category}
              </button>
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {filteredArticles.map((article) => (
              <button key={article.id} type="button" onClick={() => setActiveArticleId(article.id)} className={`min-w-0 rounded-xl border p-3 text-right transition-colors ${activeArticle?.id === article.id ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                <span className="block text-[10px] font-bold text-indigo-600">{article.category}</span>
                <span className="mt-1 block text-sm font-bold text-slate-900">{article.title}</span>
                <span className="mt-1 block text-xs leading-5 text-slate-500">{article.summary}</span>
              </button>
            ))}
            {filteredArticles.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">لا توجد موضوعات مطابقة لبحثك.</p>}
          </div>
        </aside>

        <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          {activeArticle ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-xs font-bold text-indigo-600">{activeArticle.category}</span>
                  <h2 className="mt-1 text-xl font-black text-slate-900">{activeArticle.title}</h2>
                </div>
                <BookOpen className="h-6 w-6 text-slate-300" />
              </div>
              <p className="py-4 text-sm leading-7 text-slate-600">{activeArticle.summary}</p>
              <ol className="space-y-3">
                {activeArticle.steps.map((step, index) => (
                  <li key={index} className="flex items-start gap-3 text-sm leading-7 text-slate-700">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-black text-indigo-700">{index + 1}</span>
                    <span className="min-w-0">{step}</span>
                  </li>
                ))}
              </ol>
              {activeArticle.note && (
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
                  <Info className="mt-1 h-4 w-4 shrink-0" />
                  <p>{activeArticle.note}</p>
                </div>
              )}
              {activeArticle.route && (
                <Link to={activeArticle.route} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">
                  {activeArticle.routeLabel || 'فتح القسم'} <ArrowLeft className="h-4 w-4" />
                </Link>
              )}
            </>
          ) : (
            <div className="flex min-h-48 items-center justify-center text-sm text-slate-500">اختر موضوعًا من الدليل لعرض خطواته.</div>
          )}
        </article>
      </div>
    </div>
  );
}

import { WholesaleOrder } from '../types/taiba';

export interface SmartOrderAlert {
  orderId: string;
  customerLabel: string;
  severity: 'high' | 'medium';
  reasonAr: string;
  actionHintAr: string;
  ageLabel: string;
}

function getAgeHours(ms?: number): number {
  if (!ms) return 0;
  return Math.max(0, (Date.now() - ms) / (1000 * 60 * 60));
}

export function formatElapsedAr(ms?: number): string {
  if (!ms) return 'حديثاً';
  const mins = Math.max(0, Math.floor((Date.now() - ms) / (1000 * 60)));
  if (mins < 60) return `${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ساعة`;
  const days = Math.floor(hours / 24);
  return `${days} يوم`;
}

export function computeSmartOrderAlerts(orders: WholesaleOrder[]): SmartOrderAlert[] {
  const alerts: SmartOrderAlert[] = [];

  for (const o of orders) {
    if (o.status === 'completed' || o.status === 'rejected') continue;
    const customerLabel = o.customerCompany || o.customerName;
    const ageHours = getAgeHours(o.createdAtMs);
    const ageLabel = formatElapsedAr(o.createdAtMs);

    if (o.orderType === 'emergency') {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: 'high',
        reasonAr: 'طلب صهريج فوري (مسار سريع) نشط يحتاج متابعة لحظية',
        actionHintAr: o.assignedRepName
          ? `متابعة التنفيذ مع ${o.assignedRepName}`
          : 'إسناد فوري لمندوب وإصدار عرض السعر',
        ageLabel,
      });
      continue;
    }

    if (o.status === 'new' && !o.assignedRepName) {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: ageHours >= 2 ? 'high' : 'medium',
        reasonAr: 'طلب جديد لم يُسند لمندوب مبيعات بعد',
        actionHintAr: 'تعيين مندوب والبدء بالتسعير',
        ageLabel,
      });
    } else if (o.status === 'revision_requested') {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: 'high',
        reasonAr: 'طلب العميل تعديل عرض السعر الرسمي',
        actionHintAr: o.clientActionNote || 'مراجعة العرض وإعادة الإرسال',
        ageLabel,
      });
    } else if (o.status === 'accepted') {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: 'high',
        reasonAr: 'وافق العميل رقمياً — بانتظار تحريك الصهريج',
        actionHintAr: 'جدولة الشحن وتحديث الحالة إلى «قيد التوصيل»',
        ageLabel,
      });
    } else if (o.status === 'awaiting_approval' && ageHours >= 4) {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: 'medium',
        reasonAr: 'عرض السعر بانتظار رد العميل منذ أكثر من ٤ ساعات',
        actionHintAr: 'الاتصال بالعميل لتأكيد الاستلام قبل انتهاء الصلاحية',
        ageLabel,
      });
    } else if (o.status === 'pricing' && ageHours >= 3) {
      alerts.push({
        orderId: o.trackingNumber,
        customerLabel,
        severity: 'medium',
        reasonAr: 'الطلب قيد التسعير منذ مدة طويلة',
        actionHintAr: 'إنجاز عرض السعر الرسمي وإرساله للعميل',
        ageLabel,
      });
    }
  }

  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
}

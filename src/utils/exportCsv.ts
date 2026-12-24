import { ORDER_STATUS_META } from '../data/taibaDefaults';
import { WholesaleOrder } from '../types/taiba';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadOrdersCsv(orders: WholesaleOrder[], filename: string): void {
  const headers = [
    'رقم التتبع',
    'نوع الطلب',
    'الحالة',
    'تاريخ التسجيل',
    'نوع الوقود',
    'الكمية (لتر)',
    'المنشأة / الشركة',
    'اسم المستلم',
    'رقم التواصل',
    'المدينة',
    'العنوان التفصيلي',
    'الإحداثيات',
    'موعد التوريد المطلوب',
    'مندوب المبيعات',
    'التقدير الأولي (ل.س)',
    'العرض الرسمي الإجمالي (ل.س)',
    'كلفة التوصيل (ل.س)',
    'صلاحية العرض',
    'قرار العميل',
    'تاريخ قرار العميل',
    'ملاحظات العميل',
  ];

  const rows = orders.map((o) => [
    o.trackingNumber,
    o.orderType === 'emergency' ? 'صهريج فوري (مسار سريع)' : 'توريد جملة قياسي',
    ORDER_STATUS_META[o.status].labelAr,
    o.createdAtText,
    o.fuelNameAr,
    o.quantityLiters,
    o.customerCompany || '—',
    o.customerName,
    o.customerPhone,
    o.city,
    o.address,
    `${o.lat.toFixed(5)}, ${o.lng.toFixed(5)}`,
    o.requestedDeliveryAt,
    o.assignedRepName || 'غير مسند',
    o.estimatedSubtotal,
    o.quoteTotalPrice > 0 ? o.quoteTotalPrice : '',
    o.quoteDeliveryCost > 0 ? o.quoteDeliveryCost : '',
    o.quoteValidUntil || '',
    o.clientActionType === 'accepted'
      ? 'مقبول رقمياً'
      : o.clientActionType === 'revision_requested'
      ? 'طلب تعديل'
      : '',
    o.clientActionAt || '',
    o.customerNotes || '',
  ]);

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM guarantees flawless Arabic display in Microsoft Excel
  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface RepPerformanceRow {
  repName: string;
  totalOrders: number;
  completedCount: number;
  openCount: number;
  rejectedCount: number;
  conversionRate: number;
  totalLiters: number;
  completedRevenue: number;
}

export function downloadRepPerformanceCsv(rows: RepPerformanceRow[], filename: string): void {
  const headers = [
    'مندوب المبيعات',
    'إجمالي الطلبات',
    'المنفذة',
    'المفتوحة',
    'المرفوضة',
    'نسبة الإغلاق (%)',
    'إجمالي اللترات',
    'قيمة الطلبات المنفذة (ل.س)',
  ];

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.repName,
        r.totalOrders,
        r.completedCount,
        r.openCount,
        r.rejectedCount,
        `${r.conversionRate.toFixed(1)}%`,
        r.totalLiters,
        r.completedRevenue,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadWalletTransactionsCsv(
  transactions: {
    id: string;
    cardNumber: string;
    customerLabel: string;
    txType: string;
    txTypeLabel: string;
    amountSyp: number;
    liters: number;
    balanceBeforeSyp: number;
    balanceAfterSyp: number;
    reservedAfterSyp: number;
    orderRef: string;
    invoiceRef: string;
    paymentMethodLabel: string;
    note: string;
    createdByName: string;
    createdAtText: string;
  }[],
  filename: string
): void {
  const headers = [
    'رقم الحركة',
    'رقم البطاقة',
    'العميل / المنشأة',
    'نوع الحركة',
    'المبلغ (ل.س)',
    'الكمية (لتر)',
    'الرصيد المتاح قبل (ل.س)',
    'الرصيد المتاح بعد (ل.س)',
    'الرصيد المحجوز بعد (ل.س)',
    'رقم الطلب',
    'رقم الفاتورة / الإشعار',
    'طريقة الدفع / العملية',
    'البيان',
    'المسؤول',
    'التاريخ والوقت',
  ];

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...transactions.map((t) =>
      [
        t.id,
        t.cardNumber,
        t.customerLabel,
        t.txTypeLabel,
        t.amountSyp,
        t.liters,
        t.balanceBeforeSyp,
        t.balanceAfterSyp,
        t.reservedAfterSyp,
        t.orderRef || '—',
        t.invoiceRef || '—',
        t.paymentMethodLabel,
        t.note,
        t.createdByName,
        t.createdAtText,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

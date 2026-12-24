import React, { useEffect } from 'react';
import { Printer, X } from 'lucide-react';
import {
  ALLOWED_FUEL_LABELS,
  CARD_STATUS_META,
  formatLiters,
  formatSyp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  WALLET_TX_META,
  WALLET_TYPE_META,
} from '../data/taibaDefaults';
import {
  CustomerCard,
  PrintableOrderPayload,
  WalletTransaction,
  WholesaleOrder,
} from '../types/taiba';
import { RepPerformanceRow } from '../utils/exportCsv';

export type PrintableDocumentContent =
  | {
      kind: 'order';
      order: PrintableOrderPayload;
      subtitle?: string;
    }
  | {
      kind: 'orders_report';
      title: string;
      subtitle: string;
      reportCode: string;
      orders: WholesaleOrder[];
      generatedBy: string;
    }
  | {
      kind: 'management_summary';
      title: string;
      subtitle: string;
      generatedBy: string;
      totalOrders: number;
      completedCount: number;
      openCount: number;
      rejectedCount: number;
      fastTrackActiveCount: number;
      completedRevenue: number;
      completedLiters: number;
      openPipelineValue: number;
      repRows: RepPerformanceRow[];
      fuelRows: { name: string; count: number; liters: number; revenue: number }[];
      cityRows: { name: string; count: number; liters: number }[];
    }
  | {
      kind: 'card_statement';
      card: CustomerCard;
      transactions: WalletTransaction[];
      generatedBy: string;
    };

interface PrintableDocumentModalProps {
  content: PrintableDocumentContent | null;
  onClose: () => void;
}

export const PrintableDocumentModal: React.FC<PrintableDocumentModalProps> = ({
  content,
  onClose,
}) => {
  useEffect(() => {
    if (!content) {
      document.body.classList.remove('print-modal-open');
      return;
    }
    document.body.classList.add('print-modal-open');
    return () => {
      document.body.classList.remove('print-modal-open');
    };
  }, [content]);

  if (!content) return null;

  const printedAt = new Date().toLocaleString('ar-SY', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div
      id="print-modal-overlay"
      className="fixed inset-0 z-50 bg-[#0F1F1A]/65 backdrop-blur-[2px] flex items-start justify-center p-4 md:p-8 overflow-y-auto"
      dir="rtl"
    >
      <div className="w-full max-w-[920px] space-y-3 my-auto">
        {/* Non-printing Toolbar */}
        <div className="no-print bg-white border border-[#DDE5E1] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <p className="text-xs md:text-sm font-semibold text-[#1A2421]">
            معاينة مستند الطباعة (A4 — لحفظ PDF اختر «Save as PDF» من نافذة الطباعة)
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة / حفظ كملف PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-[#4B5B55] bg-[#EEF1F0] hover:bg-[#DDE5E1] rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <X className="w-4 h-4" />
              <span>إغلاق</span>
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <article
          id="print-sheet-container"
          className="bg-white border border-[#DDE5E1] rounded-xl p-7 md:p-10 text-[#1A2421] shadow-xl space-y-6"
        >
          {/* Official Taiba Petroleum Letterhead */}
          <header className="flex items-start justify-between gap-6 pb-5 border-b-2 border-[#154035]">
            <div className="space-y-1">
              <p className="font-display font-extrabold text-2xl text-[#154035]">
                شركة طيبة للمحروقات
              </p>
              <p className="text-xs text-[#4B5B55]">
                إدارة مبيعات الجملة والصهاريج والتوريد السريع
              </p>
            </div>
            <div className="text-left text-xs text-[#4B5B55] space-y-1 shrink-0">
              <p className="font-display font-bold text-base text-[#1A2421]">
                {content.kind === 'order'
                  ? 'بطاقة أمر توريد رسمي'
                  : content.kind === 'card_statement'
                  ? 'كشف حساب بطاقة ومحفظة إلكترونية'
                  : content.title}
              </p>
              <p className="tabular-nums">تاريخ الإصدار: {printedAt}</p>
              {content.kind === 'order' && (
                <p className="font-mono-code font-bold text-[#154035]" dir="ltr">
                  {content.order.trackingNumber}
                </p>
              )}
              {content.kind === 'card_statement' && (
                <p className="font-mono-code font-bold text-[#154035]" dir="ltr">
                  {content.card.cardNumber}
                </p>
              )}
              {content.kind === 'orders_report' && (
                <p className="font-mono-code text-[#154035]" dir="ltr">
                  {content.reportCode}
                </p>
              )}
            </div>
          </header>

          {/* 1. Single Complete Order Sheet */}
          {content.kind === 'order' && (
            <div className="space-y-6">
              {content.subtitle && (
                <p className="text-xs text-[#4B5B55]">{content.subtitle}</p>
              )}

              {/* Meta Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#F6F8F7] border border-[#DDE5E1] rounded-lg p-4 text-xs print-avoid-break">
                <div>
                  <p className="text-[#5D6B67] mb-0.5">رقم التتبع</p>
                  <p className="font-mono-code font-bold text-[#154035]" dir="ltr">
                    {content.order.trackingNumber}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67] mb-0.5">مسار ونوع الطلب</p>
                  <p className="font-bold text-[#1A2421]">
                    {content.order.orderType === 'emergency'
                      ? 'صهريج فوري (مسار سريع)'
                      : 'طلب جملة قياسي'}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67] mb-0.5">حالة الطلب</p>
                  <p className="font-bold text-[#154035]">
                    {ORDER_STATUS_META[content.order.status].labelAr}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67] mb-0.5">تاريخ ووقت التسجيل</p>
                  <p className="font-semibold text-[#1A2421] tabular-nums">
                    {content.order.createdAtText}
                  </p>
                </div>
              </div>

              {/* Recipient Contact & Full Delivery Address */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print-avoid-break">
                <div className="border border-[#DDE5E1] rounded-lg p-4 space-y-2 text-xs">
                  <h3 className="font-display font-bold text-sm text-[#154035] pb-1.5 border-b border-[#EEF1F0]">
                    بيانات العميل وأرقام التواصل
                  </h3>
                  <p>
                    <strong className="text-[#5D6B67]">الجهة / المنشأة: </strong>
                    <span className="font-semibold">
                      {content.order.customerCompany || '—'}
                    </span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">اسم المسؤول المستلم: </strong>
                    <span className="font-semibold">{content.order.customerName}</span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">رقم الهاتف للتواصل: </strong>
                    <span className="font-mono-code font-bold text-[#154035]" dir="ltr">
                      {content.order.customerPhone}
                    </span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">مندوب المبيعات المسؤول: </strong>
                    <span className="font-semibold">
                      {content.order.assignedRepName || 'قيد التعيين'}
                    </span>
                  </p>
                </div>

                <div className="border border-[#DDE5E1] rounded-lg p-4 space-y-2 text-xs">
                  <h3 className="font-display font-bold text-sm text-[#154035] pb-1.5 border-b border-[#EEF1F0]">
                    العنوان المرسل إليه وموقع التفريغ
                  </h3>
                  <p>
                    <strong className="text-[#5D6B67]">المدينة / المنطقة: </strong>
                    <span className="font-semibold">{content.order.city}</span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">العنوان التفصيلي: </strong>
                    <span className="font-semibold">{content.order.address}</span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">إحداثيات GPS للتفريغ: </strong>
                    <span className="font-mono-code" dir="ltr">
                      {content.order.lat.toFixed(6)}, {content.order.lng.toFixed(6)}
                    </span>
                  </p>
                  <p>
                    <strong className="text-[#5D6B67]">موعد التوريد المطلوب: </strong>
                    <span className="font-semibold">{content.order.requestedDeliveryAt}</span>
                  </p>
                </div>
              </div>

              {/* Fuel & Financial Summary Table */}
              <div className="print-avoid-break">
                <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                  تفاصيل المادة والكمية والبيان المالي
                </h3>
                <table className="w-full text-right text-xs border-collapse border border-[#DDE5E1]">
                  <thead>
                    <tr className="bg-[#154035] text-white">
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">نوع الوقود</th>
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">الكمية</th>
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">السعر الأساسي للتر</th>
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">التقدير الأولي</th>
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">أجور التوصيل الرسمية</th>
                      <th className="py-2.5 px-3 font-semibold border border-[#154035]">السعر الإجمالي الرسمي</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-semibold">
                        {content.order.fuelNameAr}
                      </td>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-mono-code tabular-nums">
                        {formatLiters(content.order.quantityLiters)}
                      </td>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-mono-code tabular-nums">
                        {formatSyp(content.order.basePricePerLiter)}
                      </td>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-mono-code tabular-nums">
                        {formatSyp(content.order.estimatedSubtotal)}
                      </td>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-mono-code tabular-nums">
                        {content.order.quoteDeliveryCost && content.order.quoteDeliveryCost > 0
                          ? formatSyp(content.order.quoteDeliveryCost)
                          : 'قيد التسعير'}
                      </td>
                      <td className="py-3 px-3 border border-[#DDE5E1] font-mono-code font-bold text-[#154035] tabular-nums">
                        {content.order.quoteTotalPrice && content.order.quoteTotalPrice > 0
                          ? formatSyp(content.order.quoteTotalPrice)
                          : 'بانتظار العرض الرسمي'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Notes & Digital Approval */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="bg-[#FAFBFB] border border-[#EEF1F0] rounded-lg p-3.5 space-y-1.5">
                  <p className="font-bold text-[#1A2421]">ملاحظات العميل والتفريغ:</p>
                  <p className="text-[#4B5B55]">
                    {content.order.customerNotes || 'لا توجد ملاحظات إضافية مسجلة من العميل.'}
                  </p>
                  {content.order.quoteNotes && (
                    <p className="text-[#154035] pt-1 border-t border-[#EEF1F0]">
                      <strong>شروط العرض الرسمي:</strong> {content.order.quoteNotes}
                    </p>
                  )}
                </div>
                <div className="bg-[#FAFBFB] border border-[#EEF1F0] rounded-lg p-3.5 space-y-1.5">
                  <p className="font-bold text-[#1A2421]">حالة الموافقة الرقمية:</p>
                  <p className="text-[#4B5B55]">
                    {content.order.clientActionType === 'accepted'
                      ? `معتمد ومقبول رقمياً بتاريخ ${content.order.clientActionAt}`
                      : content.order.clientActionType === 'revision_requested'
                      ? `طلب تعديل بتاريخ ${content.order.clientActionAt} — ${content.order.clientActionNote}`
                      : 'بانتظار إصدار العرض وموافقة العميل الرقمية.'}
                  </p>
                  {content.order.quoteValidUntil && (
                    <p className="text-[#92400E]">
                      صلاحية العرض الرسمي حتى: {content.order.quoteValidUntil}
                    </p>
                  )}
                </div>
              </div>

              {/* Timeline Events if available */}
              {content.order.timelineEvents && content.order.timelineEvents.length > 0 && (
                <div className="print-avoid-break">
                  <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                    سجل توثيق دورة حياة الطلب
                  </h3>
                  <table className="w-full text-right text-[11px] border-collapse border border-[#DDE5E1]">
                    <thead>
                      <tr className="bg-[#F6F8F7] text-[#1A2421]">
                        <th className="py-2 px-2.5 border border-[#DDE5E1]">الحدث</th>
                        <th className="py-2 px-2.5 border border-[#DDE5E1]">التفاصيل</th>
                        <th className="py-2 px-2.5 border border-[#DDE5E1]">بواسطة</th>
                        <th className="py-2 px-2.5 border border-[#DDE5E1]">التوقيت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {content.order.timelineEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 px-2.5 border border-[#DDE5E1] font-semibold">
                            {ev.titleAr}
                          </td>
                          <td className="py-2 px-2.5 border border-[#DDE5E1] text-[#4B5B55]">
                            {ev.detailsAr}
                          </td>
                          <td className="py-2 px-2.5 border border-[#DDE5E1]">{ev.actorName}</td>
                          <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums whitespace-nowrap">
                            {ev.createdAtText}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Signature Blocks */}
              <div className="grid grid-cols-3 gap-6 pt-8 text-xs text-center print-avoid-break">
                <div className="space-y-8">
                  <p className="font-bold text-[#1A2421]">مندوب المبيعات المسؤول</p>
                  <div className="border-t border-[#9CA3AF] pt-1.5 text-[#5D6B67]">
                    {content.order.assignedRepName || 'الاسم والتوقيع'}
                  </div>
                </div>
                <div className="space-y-8">
                  <p className="font-bold text-[#1A2421]">اعتماد مدير المبيعات</p>
                  <div className="border-t border-[#9CA3AF] pt-1.5 text-[#5D6B67]">
                    التوقيع والختم الرسمي
                  </div>
                </div>
                <div className="space-y-8">
                  <p className="font-bold text-[#1A2421]">استلام العميل عند التفريغ</p>
                  <div className="border-t border-[#9CA3AF] pt-1.5 text-[#5D6B67]">
                    الاسم والتوقيع وتاريخ الاستلام
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. Open / Completed Orders Report */}
          {content.kind === 'orders_report' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5B55]">
                <span>{content.subtitle}</span>
                <span>أُعد بواسطة: {content.generatedBy}</span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#F6F8F7] border border-[#DDE5E1] rounded-lg p-4 text-xs print-avoid-break">
                <div>
                  <p className="text-[#5D6B67]">عدد الطلبات</p>
                  <p className="font-display font-bold text-lg text-[#154035] tabular-nums">
                    {content.orders.length}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67]">إجمالي الكميات</p>
                  <p className="font-display font-bold text-lg text-[#1A2421] tabular-nums">
                    {formatLiters(
                      content.orders.reduce((sum, o) => sum + o.quantityLiters, 0)
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67]">إجمالي القيمة المالية</p>
                  <p className="font-display font-bold text-lg text-[#154035] tabular-nums">
                    {formatSyp(
                      content.orders.reduce(
                        (sum, o) =>
                          sum + (o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal),
                        0
                      )
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[#5D6B67]">طلبات المسار السريع</p>
                  <p className="font-display font-bold text-lg text-[#B45309] tabular-nums">
                    {content.orders.filter((o) => o.orderType === 'emergency').length}
                  </p>
                </div>
              </div>

              <table className="w-full text-right text-[11px] border-collapse border border-[#DDE5E1]">
                <thead>
                  <tr className="bg-[#154035] text-white">
                    <th className="py-2 px-2 border border-[#154035]">رقم التتبع</th>
                    <th className="py-2 px-2 border border-[#154035]">العميل والتواصل</th>
                    <th className="py-2 px-2 border border-[#154035]">الوقود والكمية</th>
                    <th className="py-2 px-2 border border-[#154035]">العنوان والمدينة</th>
                    <th className="py-2 px-2 border border-[#154035]">المندوب</th>
                    <th className="py-2 px-2 border border-[#154035]">الحالة</th>
                    <th className="py-2 px-2 border border-[#154035]">القيمة (ل.س)</th>
                  </tr>
                </thead>
                <tbody>
                  {content.orders.map((o) => (
                    <tr key={o.trackingNumber} className="print-avoid-break">
                      <td className="py-2 px-2 border border-[#DDE5E1] font-mono-code font-bold text-[#154035] whitespace-nowrap" dir="ltr">
                        {o.trackingNumber}
                        {o.orderType === 'emergency' ? ' ★' : ''}
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1]">
                        <p className="font-semibold">{o.customerCompany || o.customerName}</p>
                        <p className="font-mono-code text-[10px] text-[#5D6B67]" dir="ltr">
                          {o.customerPhone}
                        </p>
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1]">
                        <p>{o.fuelNameAr}</p>
                        <p className="tabular-nums font-semibold">{formatLiters(o.quantityLiters)}</p>
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1]">
                        <p className="font-semibold">{o.city}</p>
                        <p className="text-[10px] text-[#5D6B67]">{o.address}</p>
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1]">
                        {o.assignedRepName || 'غير مسند'}
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1] font-semibold">
                        {ORDER_STATUS_META[o.status].labelAr}
                      </td>
                      <td className="py-2 px-2 border border-[#DDE5E1] font-mono-code tabular-nums whitespace-nowrap">
                        {formatSyp(o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 3. Management Executive Summary */}
          {content.kind === 'management_summary' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5B55]">
                <span>{content.subtitle}</span>
                <span>أُعد بواسطة: {content.generatedBy}</span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs print-avoid-break">
                <div className="p-3.5 rounded-lg bg-[#F6F8F7] border border-[#DDE5E1]">
                  <p className="text-[#5D6B67]">إجمالي الطلبات</p>
                  <p className="font-display font-bold text-xl text-[#1A2421] tabular-nums">
                    {content.totalOrders}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#16A34A]/30">
                  <p className="text-[#065F46]">الطلبات المنفذة</p>
                  <p className="font-display font-bold text-xl text-[#065F46] tabular-nums">
                    {content.completedCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30">
                  <p className="text-[#92400E]">الطلبات المفتوحة</p>
                  <p className="font-display font-bold text-xl text-[#92400E] tabular-nums">
                    {content.openCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F0F4F2] border border-[#154035]/20">
                  <p className="text-[#154035]">إجمالي الإيرادات المنفذة</p>
                  <p className="font-display font-bold text-base text-[#154035] tabular-nums">
                    {formatSyp(content.completedRevenue)}
                  </p>
                </div>
              </div>

              <div className="print-avoid-break">
                <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                  أداء موظفي المبيعات ومعدلات الإغلاق
                </h3>
                <table className="w-full text-right text-xs border-collapse border border-[#DDE5E1]">
                  <thead>
                    <tr className="bg-[#154035] text-white">
                      <th className="py-2 px-2.5 border border-[#154035]">مندوب المبيعات</th>
                      <th className="py-2 px-2.5 border border-[#154035]">الإجمالي</th>
                      <th className="py-2 px-2.5 border border-[#154035]">المنفذة</th>
                      <th className="py-2 px-2.5 border border-[#154035]">المفتوحة</th>
                      <th className="py-2 px-2.5 border border-[#154035]">المرفوضة</th>
                      <th className="py-2 px-2.5 border border-[#154035]">نسبة الإغلاق</th>
                      <th className="py-2 px-2.5 border border-[#154035]">قيمة المنفذ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.repRows.map((r) => (
                      <tr key={r.repName}>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] font-semibold">{r.repName}</td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums">{r.totalOrders}</td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums">{r.completedCount}</td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums">{r.openCount}</td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums">{r.rejectedCount}</td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] tabular-nums font-bold text-[#154035]">
                          {r.conversionRate.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2.5 border border-[#DDE5E1] font-mono-code tabular-nums">
                          {formatSyp(r.completedRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print-avoid-break">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                    توزيع المبيعات حسب نوع الوقود
                  </h3>
                  <table className="w-full text-right text-xs border-collapse border border-[#DDE5E1]">
                    <thead>
                      <tr className="bg-[#F6F8F7]">
                        <th className="py-2 px-2 border border-[#DDE5E1]">المادة</th>
                        <th className="py-2 px-2 border border-[#DDE5E1]">الطلبات</th>
                        <th className="py-2 px-2 border border-[#DDE5E1]">اللترات</th>
                        <th className="py-2 px-2 border border-[#DDE5E1]">القيمة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {content.fuelRows.map((f) => (
                        <tr key={f.name}>
                          <td className="py-2 px-2 border border-[#DDE5E1] font-semibold">{f.name}</td>
                          <td className="py-2 px-2 border border-[#DDE5E1] tabular-nums">{f.count}</td>
                          <td className="py-2 px-2 border border-[#DDE5E1] tabular-nums">{formatLiters(f.liters)}</td>
                          <td className="py-2 px-2 border border-[#DDE5E1] font-mono-code tabular-nums">{formatSyp(f.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                    أعلى المدن والمناطق الصناعية طلباً
                  </h3>
                  <table className="w-full text-right text-xs border-collapse border border-[#DDE5E1]">
                    <thead>
                      <tr className="bg-[#F6F8F7]">
                        <th className="py-2 px-2 border border-[#DDE5E1]">المدينة / المنطقة</th>
                        <th className="py-2 px-2 border border-[#DDE5E1]">عدد الطلبات</th>
                        <th className="py-2 px-2 border border-[#DDE5E1]">إجمالي اللترات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {content.cityRows.slice(0, 8).map((c) => (
                        <tr key={c.name}>
                          <td className="py-2 px-2 border border-[#DDE5E1] font-semibold">{c.name}</td>
                          <td className="py-2 px-2 border border-[#DDE5E1] tabular-nums">{c.count}</td>
                          <td className="py-2 px-2 border border-[#DDE5E1] tabular-nums">{formatLiters(c.liters)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {content.kind === 'card_statement' && (
            <div className="space-y-6">
              <div className="border-b-2 border-[#154035] pb-4 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#154035]">
                    شركة طيبة للمحروقات · قسم البطاقات المؤتمتة والمحافظ الإلكترونية
                  </p>
                  <h2 className="font-display font-bold text-2xl text-[#1A2421] mt-1">
                    كشف حساب بطاقة عميل ومحفظة إلكترونية
                  </h2>
                  <p className="text-xs text-[#5D6B67] mt-1">
                    {content.card.customerCompany || content.card.customerName} · أعدّ التقرير: {content.generatedBy}
                  </p>
                </div>
                <div className="text-left text-xs space-y-1">
                  <p className="font-mono-code font-bold text-base text-[#154035]" dir="ltr">
                    {content.card.cardNumber}
                  </p>
                  <p className="text-[#5D6B67]">{printedAt}</p>
                  <p className="font-semibold text-[#1A2421]">
                    الحالة: {CARD_STATUS_META[content.card.status].labelAr}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#F6F8F7] border border-[#DDE5E1]">
                  <p className="text-[#5D6B67] mb-1">الرصيد المتاح</p>
                  <p className="font-display font-bold text-base text-[#154035] tabular-nums">
                    {formatSyp(content.card.balanceSyp)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/35">
                  <p className="text-[#92400E] mb-1">الرصيد المحجوز لطلبات</p>
                  <p className="font-display font-bold text-base text-[#B45309] tabular-nums">
                    {formatSyp(content.card.reservedSyp)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F6F8F7] border border-[#DDE5E1]">
                  <p className="text-[#5D6B67] mb-1">
                    {content.card.walletType === 'liter_quota' ? 'رصيد اللترات' : 'السقف الائتماني'}
                  </p>
                  <p className="font-display font-bold text-base text-[#1A2421] tabular-nums">
                    {content.card.walletType === 'liter_quota'
                      ? formatLiters(content.card.literBalance)
                      : formatSyp(content.card.creditLimitSyp)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#F6F8F7] border border-[#DDE5E1]">
                  <p className="text-[#5D6B67] mb-1">نوع المحفظة / المادة</p>
                  <p className="font-semibold text-[#1A2421]">
                    {WALLET_TYPE_META[content.card.walletType].labelAr}
                  </p>
                  <p className="text-[11px] text-[#5D6B67]">
                    {ALLOWED_FUEL_LABELS[content.card.allowedFuelTypes]}
                  </p>
                </div>
              </div>

              <div className="text-xs bg-[#FAFBFB] border border-[#DDE5E1] rounded-lg p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <span>
                  <strong>اسم المسؤول:</strong> {content.card.customerName}
                </span>
                <span>
                  <strong>الهاتف:</strong>{' '}
                  <span className="font-mono-code" dir="ltr">
                    {content.card.customerPhone}
                  </span>
                </span>
                <span>
                  <strong>المدينة:</strong> {content.card.city}
                </span>
              </div>

              <div className="print-avoid-break">
                <h3 className="font-display font-bold text-sm text-[#154035] mb-2">
                  سجل الحركات المالية ({content.transactions.length} حركة)
                </h3>
                <table className="w-full text-right text-[11px] border-collapse border border-[#DDE5E1]">
                  <thead>
                    <tr className="bg-[#154035] text-white">
                      <th className="py-2 px-2 border border-[#154035]">التاريخ</th>
                      <th className="py-2 px-2 border border-[#154035]">العملية</th>
                      <th className="py-2 px-2 border border-[#154035]">المبلغ / اللترات</th>
                      <th className="py-2 px-2 border border-[#154035]">الرصيد بعد</th>
                      <th className="py-2 px-2 border border-[#154035]">المحجوز بعد</th>
                      <th className="py-2 px-2 border border-[#154035]">الطلب / الفاتورة</th>
                      <th className="py-2 px-2 border border-[#154035]">البيان</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.transactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-6 text-center text-[#5D6B67] border border-[#DDE5E1]"
                        >
                          لا توجد حركات مسجلة بعد.
                        </td>
                      </tr>
                    ) : (
                      content.transactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] tabular-nums whitespace-nowrap">
                            {tx.createdAtText}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] font-semibold">
                            {WALLET_TX_META[tx.txType].labelAr}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] font-mono-code tabular-nums">
                            {tx.amountSyp > 0 ? formatSyp(tx.amountSyp) : ''}
                            {tx.liters > 0 ? `${tx.amountSyp > 0 ? ' · ' : ''}${formatLiters(tx.liters)}` : ''}
                            {tx.amountSyp === 0 && tx.liters === 0 ? '—' : ''}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] font-mono-code tabular-nums">
                            {formatSyp(tx.balanceAfterSyp)}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] font-mono-code tabular-nums">
                            {formatSyp(tx.reservedAfterSyp)}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1] font-mono-code">
                            {[tx.orderRef, tx.invoiceRef].filter(Boolean).join(' / ') || '—'}
                          </td>
                          <td className="py-1.5 px-2 border border-[#DDE5E1]">
                            {tx.note} ({PAYMENT_METHOD_LABELS[tx.paymentMethod] || tx.paymentMethod})
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 text-center text-xs print-avoid-break">
                <div className="border-t border-[#154035]/40 pt-2">
                  <p className="font-semibold text-[#1A2421]">قسم البطاقات المؤتمتة</p>
                  <p className="text-[11px] text-[#5D6B67]">الاسم والتوقيع</p>
                </div>
                <div className="border-t border-[#154035]/40 pt-2">
                  <p className="font-semibold text-[#1A2421]">الدائرة المالية</p>
                  <p className="text-[11px] text-[#5D6B67]">الاعتماد والمطابقة</p>
                </div>
                <div className="border-t border-[#154035]/40 pt-2">
                  <p className="font-semibold text-[#1A2421]">مندوب / ممثل العميل</p>
                  <p className="text-[11px] text-[#5D6B67]">الإقرار بالاستلام</p>
                </div>
              </div>
            </div>
          )}

          {/* Footer */}
          <footer className="pt-4 border-t border-[#DDE5E1] flex items-center justify-between text-[11px] text-[#5D6B67]">
            <span>شركة طيبة للمحروقات — وثيقة داخلية رسمية صادرة من نظام مبيعات الجملة</span>
            <span>نظام إدارة المبيعات (CRM)</span>
          </footer>
        </article>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  MessageSquarePlus,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  formatLiters,
  formatSyp,
  ORDER_STATUS_META,
} from '../data/taibaDefaults';
import {
  submitClientQuoteDecision,
  subscribeOrderTracking,
} from '../services/taibaDb';
import {
  FIELD_LIMITS,
  OrderEvent,
  OrderStatus,
  OrderTracking,
} from '../types/taiba';

interface OrderTrackingViewProps {
  initialTrackingNumber: string;
  recentTrackingNumbers: string[];
}

const LIFECYCLE_STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'new', label: 'استلام الطلب' },
  { key: 'pricing', label: 'قيد التسعير' },
  { key: 'awaiting_approval', label: 'عرض السعر الرسمي' },
  { key: 'accepted', label: 'موافقة العميل' },
  { key: 'in_delivery', label: 'قيد التوصيل' },
  { key: 'completed', label: 'مكتمل' },
];

export const OrderTrackingView: React.FC<OrderTrackingViewProps> = ({
  initialTrackingNumber,
  recentTrackingNumbers,
}) => {
  const [searchInput, setSearchInput] = useState<string>(initialTrackingNumber);
  const [activeTrackingId, setActiveTrackingId] = useState<string>(initialTrackingNumber);
  const [trackingDoc, setTrackingDoc] = useState<OrderTracking | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [formatError, setFormatError] = useState<string | null>(null);

  const [showRevisionForm, setShowRevisionForm] = useState<boolean>(false);
  const [revisionNote, setRevisionNote] = useState<string>('');
  const [approvalNote, setApprovalNote] = useState<string>('');
  const [acting, setActing] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialTrackingNumber && initialTrackingNumber !== activeTrackingId) {
      setSearchInput(initialTrackingNumber);
      setActiveTrackingId(initialTrackingNumber);
    }
  }, [initialTrackingNumber]);

  useEffect(() => {
    const clean = activeTrackingId.trim().toUpperCase();
    if (!clean) {
      setTrackingDoc(null);
      setEvents([]);
      setLoading(false);
      return;
    }

    if (!FIELD_LIMITS.trackingNumberRegex.test(clean)) {
      setFormatError('صيغة رقم التتبع يجب أن تكون بالشكل WR-XX-XXXXX (مثال: WR-26-10421).');
      setTrackingDoc(null);
      setEvents([]);
      setLoading(false);
      return;
    }

    setFormatError(null);
    setLoading(true);

    const unsub = subscribeOrderTracking(
      clean,
      (docData, timelineEvents) => {
        setTrackingDoc(docData);
        setEvents(timelineEvents);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );

    return unsub;
  }, [activeTrackingId]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setShowRevisionForm(false);
    setActiveTrackingId(searchInput.trim().toUpperCase());
  };

  const handleClientDecision = async (decision: 'accepted' | 'revision_requested') => {
    if (!trackingDoc) return;
    if (decision === 'revision_requested' && !revisionNote.trim()) {
      setActionFeedback('يرجى كتابة سبب طلب التعديل (مثلاً تعديل الكمية أو موعد التوريد).');
      return;
    }

    setActing(true);
    setActionFeedback(null);
    try {
      await submitClientQuoteDecision(
        trackingDoc.trackingNumber,
        decision,
        decision === 'accepted' ? approvalNote : revisionNote,
        trackingDoc.customerDisplayLabel
      );
      setShowRevisionForm(false);
      setRevisionNote('');
      setApprovalNote('');
      setActionFeedback(
        decision === 'accepted'
          ? 'تم توثيق موافقتك الرقمية على عرض السعر الرسمي وإشعار فريق المبيعات فوراً.'
          : 'تم إرسال طلب التعديل إلى مندوب المبيعات وتوثيق الوقت في سجل الطلب.'
      );
    } catch {
      setActionFeedback('تعذر تنفيذ الإجراء حالياً، يرجى التحقق من حالة الطلب والمحاولة مجدداً.');
    } finally {
      setActing(false);
    }
  };

  const statusMeta = trackingDoc ? ORDER_STATUS_META[trackingDoc.status] : null;
  const activeStepIndex = trackingDoc
    ? LIFECYCLE_STEPS.findIndex((s) => s.key === trackingDoc.status)
    : -1;

  return (
    <div className="space-y-6">
      {/* Search Bar Card */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#154035] mb-1">
            متابعة الطلبات والموافقة الرقمية
          </p>
          <h1 className="font-display font-bold text-2xl text-[#1A2421] mb-2">
            تتبع الطلب واستعراض عرض السعر الرسمي
          </h1>
          <p className="text-xs md:text-sm text-[#4B5B55] mb-4">
            أدخل رقم التتبع (WR-XX-XXXXX) لمتابعة مراحل الشحن أو اعتماد عرض السعر الرسمي رقمياً.
          </p>
        </div>

        <form onSubmit={handleLookupSubmit} className="flex flex-col sm:flex-row gap-3 max-w-2xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#5D6B67] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="مثال: WR-26-10421"
              dir="ltr"
              className="w-full pr-10 pl-4 py-2.5 text-sm font-mono-code uppercase rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
            />
          </div>
          <button
            type="submit"
            className="px-6 py-2.5 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg transition-colors whitespace-nowrap"
          >
            بحث وتتبع الطلب
          </button>
        </form>

        {recentTrackingNumbers.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[#EEF1F0] flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#5D6B67]">طلباتك الأخيرة على هذا الجهاز:</span>
            {recentTrackingNumbers.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => {
                  setSearchInput(num);
                  setActiveTrackingId(num);
                }}
                dir="ltr"
                className={`px-3 py-1 text-xs font-mono-code rounded-md border transition-colors ${
                  activeTrackingId === num
                    ? 'bg-[#154035] text-white border-[#154035]'
                    : 'bg-[#FAFBFB] text-[#154035] border-[#DDE5E1] hover:border-[#154035]'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
        )}
      </section>

      {formatError && (
        <div className="bg-[#FEF2F2] border border-[#DC2626]/30 text-[#991B1B] rounded-xl p-4 text-xs">
          {formatError}
        </div>
      )}

      {!activeTrackingId && !formatError && (
        <section className="bg-white border border-[#DDE5E1] rounded-xl p-10 text-center space-y-2">
          <p className="font-display font-bold text-base text-[#1A2421]">
            أدخل رقم التتبع لعرض تفاصيل الطلب وعرض السعر
          </p>
          <p className="text-xs text-[#5D6B67]">
            يمكنك استخدام أرقام التتبع التجريبية مثل WR-26-10421 بعد تهيئة البيانات من لوحة التشغيل، أو تقديم طلب جديد من بوابة الجملة.
          </p>
        </section>
      )}

      {loading && (
        <section className="bg-white border border-[#DDE5E1] rounded-xl p-10 text-center text-sm text-[#5D6B67]">
          جاري تحميل بيانات الطلب <span className="font-mono-code">{activeTrackingId}</span>...
        </section>
      )}

      {!loading && activeTrackingId && !formatError && !trackingDoc && (
        <section className="bg-white border border-[#DDE5E1] rounded-xl p-10 text-center space-y-2">
          <XCircle className="w-8 h-8 text-[#DC2626] mx-auto" />
          <p className="font-display font-bold text-base text-[#1A2421]">
            لم يتم العثور على طلب برقم التتبع {activeTrackingId}
          </p>
          <p className="text-xs text-[#5D6B67]">
            تحقق من كتابة الرقم بالصيغة الصحيحة WR-XX-XXXXX وتأكد من إتمام إرسال الطلب.
          </p>
        </section>
      )}

      {!loading && trackingDoc && statusMeta && (
        <div className="space-y-6">
          {/* Status Overview & Progress */}
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#EEF1F0]">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5D6B67] mb-1">
                  <span className="font-mono-code font-semibold text-[#154035]" dir="ltr">
                    {trackingDoc.trackingNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {trackingDoc.orderType === 'emergency' ? 'طلب صهريج فوري (مسار سريع)' : 'طلب توريد جملة'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{trackingDoc.createdAtText}</span>
                </div>
                <h2 className="font-display font-bold text-xl text-[#1A2421]">
                  {trackingDoc.customerDisplayLabel} — {trackingDoc.fuelNameAr}
                </h2>
              </div>

              <div className="flex items-center gap-2 self-start md:self-center">
                <span
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border ${
                    statusMeta.tone === 'green'
                      ? 'bg-[#ECFDF5] text-[#065F46] border-[#16A34A]/30'
                      : statusMeta.tone === 'amber'
                      ? 'bg-[#FFFBEB] text-[#92400E] border-[#F59E0B]/30'
                      : statusMeta.tone === 'red'
                      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]/30'
                      : statusMeta.tone === 'teal'
                      ? 'bg-[#F0F4F2] text-[#154035] border-[#154035]/30'
                      : 'bg-[#F3F5F4] text-[#4B5B55] border-[#DDE5E1]'
                  }`}
                >
                  {trackingDoc.status === 'accepted' || trackingDoc.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : trackingDoc.status === 'rejected' ? (
                    <XCircle className="w-3.5 h-3.5" />
                  ) : trackingDoc.status === 'in_delivery' ? (
                    <Truck className="w-3.5 h-3.5" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" />
                  )}
                  <span>{statusMeta.labelAr}</span>
                </span>
              </div>
            </div>

            {/* Stepper */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {LIFECYCLE_STEPS.map((st, idx) => {
                const isDone =
                  activeStepIndex >= idx ||
                  (trackingDoc.status === 'revision_requested' && idx <= 2);
                const isCurrent = trackingDoc.status === st.key;
                return (
                  <div
                    key={st.key}
                    className={`p-3 rounded-lg border text-xs ${
                      isCurrent
                        ? 'border-[#154035] bg-[#154035] text-white font-semibold'
                        : isDone
                        ? 'border-[#154035]/30 bg-[#F0F4F2] text-[#154035] font-medium'
                        : 'border-[#EEF1F0] bg-[#FAFBFB] text-[#788580]'
                    }`}
                  >
                    <p className="text-[11px] opacity-75 mb-0.5 tabular-nums">0{idx + 1}</p>
                    <p>{st.label}</p>
                  </div>
                );
              })}
            </div>

            {/* Order Specs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-[#EEF1F0] text-xs">
              <div>
                <p className="text-[#5D6B67] mb-0.5">الكمية المطلوبة</p>
                <p className="font-semibold text-[#1A2421] tabular-nums">
                  {formatLiters(trackingDoc.quantityLiters)}
                </p>
              </div>
              <div>
                <p className="text-[#5D6B67] mb-0.5">مدينة التفريغ</p>
                <p className="font-semibold text-[#1A2421]">{trackingDoc.city}</p>
              </div>
              <div>
                <p className="text-[#5D6B67] mb-0.5">موعد التوريد المطلوب</p>
                <p className="font-semibold text-[#1A2421]">{trackingDoc.requestedDeliveryAt}</p>
              </div>
              <div>
                <p className="text-[#5D6B67] mb-0.5">مندوب المبيعات المسؤول</p>
                <p className="font-semibold text-[#1A2421]">
                  {trackingDoc.assignedRepName || 'قيد التعيين'}
                </p>
              </div>
            </div>
          </section>

          {/* Official Quotation & Digital Approval Card */}
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF1F0]">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-5 h-5 text-[#154035]" />
                <div>
                  <h3 className="font-display font-bold text-lg text-[#1A2421]">
                    عرض السعر الرسمي والموافقة الرقمية
                  </h3>
                  <p className="text-xs text-[#5D6B67]">
                    {trackingDoc.quoteSentAt
                      ? `صدر بتاريخ ${trackingDoc.quoteSentAt} بواسطة ${trackingDoc.quoteSentByName}`
                      : 'بانتظار قيام فريق المبيعات بإعداد وإرسال عرض السعر الرسمي'}
                  </p>
                </div>
              </div>
              {trackingDoc.quoteValidUntil && (
                <span className="text-xs font-semibold text-[#B45309]">
                  صالح حتى: {trackingDoc.quoteValidUntil}
                </span>
              )}
            </div>

            {actionFeedback && (
              <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#16A34A]/30 text-xs text-[#065F46]">
                {actionFeedback}
              </div>
            )}

            {!trackingDoc.quoteSentAt ? (
              <div className="bg-[#FAFBFB] border border-[#EEF1F0] rounded-xl p-5 flex items-center gap-3 text-xs text-[#4B5B55]">
                <Clock className="w-5 h-5 text-[#154035] shrink-0" />
                <div>
                  <p className="font-semibold text-[#1A2421]">
                    طلبك الآن في مرحلة: {statusMeta.labelAr}
                  </p>
                  <p className="mt-0.5">{statusMeta.shortDescAr}</p>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#DDE5E1]">
                    <p className="text-xs text-[#5D6B67] mb-1">السعر الإجمالي الرسمي</p>
                    <p className="font-display font-bold text-2xl text-[#154035] tabular-nums">
                      {formatSyp(trackingDoc.quoteTotalPrice)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#FAFBFB] border border-[#DDE5E1]">
                    <p className="text-xs text-[#5D6B67] mb-1">كلفة التوصيل والتفريغ</p>
                    <p className="font-display font-bold text-xl text-[#1A2421] tabular-nums">
                      {formatSyp(trackingDoc.quoteDeliveryCost)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#FAFBFB] border border-[#DDE5E1]">
                    <p className="text-xs text-[#5D6B67] mb-1">مدة صلاحية العرض</p>
                    <p className="font-display font-bold text-base text-[#1A2421]">
                      {trackingDoc.quoteValidUntil || '24 ساعة'}
                    </p>
                  </div>
                </div>

                {trackingDoc.quoteNotes && (
                  <div className="p-3.5 rounded-lg bg-[#FAFBFB] border border-[#EEF1F0] text-xs text-[#4B5B55]">
                    <span className="font-semibold text-[#1A2421]">ملاحظات العرض الرسمي: </span>
                    {trackingDoc.quoteNotes}
                  </div>
                )}

                {/* Documented Client Decision */}
                {trackingDoc.clientActionType && (
                  <div
                    className={`p-4 rounded-xl border text-xs space-y-1 ${
                      trackingDoc.clientActionType === 'accepted'
                        ? 'bg-[#ECFDF5] border-[#16A34A]/30 text-[#065F46]'
                        : 'bg-[#FFFBEB] border-[#F59E0B]/30 text-[#92400E]'
                    }`}
                  >
                    <p className="font-bold text-sm">
                      {trackingDoc.clientActionType === 'accepted'
                        ? 'تم توثيق قبول العرض رقمياً'
                        : 'تم تسجيل طلب تعديل العرض'}
                    </p>
                    <p>تاريخ ووقت التوثيق: {trackingDoc.clientActionAt}</p>
                    {trackingDoc.clientActionNote && (
                      <p>ملاحظة العميل: {trackingDoc.clientActionNote}</p>
                    )}
                  </div>
                )}

                {/* Action Buttons when awaiting_approval */}
                {trackingDoc.status === 'awaiting_approval' && (
                  <div className="pt-2 border-t border-[#EEF1F0] space-y-4">
                    {!showRevisionForm ? (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                            ملاحظة اختيارية مع القبول (مثال: اسم مسؤول البوابة في الموقع)
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.clientActionNoteMax}
                            value={approvalNote}
                            onChange={(e) => setApprovalNote(e.target.value)}
                            placeholder="اختياري..."
                            className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => handleClientDecision('accepted')}
                            className="px-6 py-2.5 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-60 rounded-lg flex items-center gap-2 transition-colors"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{acting ? 'جاري التوثيق...' : 'قبول العرض'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => setShowRevisionForm(true)}
                            className="px-5 py-2.5 text-sm font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#F59E0B]/40 hover:bg-[#FEF3C7] rounded-lg flex items-center gap-2 transition-colors"
                          >
                            <MessageSquarePlus className="w-4 h-4" />
                            <span>طلب تعديل</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#78350F]">
                          <AlertTriangle className="w-4 h-4" />
                          <span>تفاصيل التعديل المطلوب على العرض</span>
                        </div>
                        <textarea
                          rows={3}
                          maxLength={FIELD_LIMITS.clientActionNoteMax}
                          value={revisionNote}
                          onChange={(e) => setRevisionNote(e.target.value)}
                          placeholder="اكتب التعديل المطلوب (تغيير الكمية، موعد التوريد، أو مراجعة أجور التوصيل)..."
                          className="w-full p-3 text-xs rounded-lg border border-[#F59E0B]/40 bg-white focus:outline-none focus:border-[#B45309]"
                        />
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => handleClientDecision('revision_requested')}
                            className="px-5 py-2 text-xs font-semibold text-white bg-[#B45309] hover:bg-[#92400E] disabled:opacity-60 rounded-lg"
                          >
                            {acting ? 'جاري الإرسال...' : 'إرسال طلب التعديل وتوثيقه'}
                          </button>
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => setShowRevisionForm(false)}
                            className="px-4 py-2 text-xs font-semibold text-[#4B5B55] bg-white border border-[#DDE5E1] rounded-lg"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Timestamped Timeline */}
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-[#1A2421] pb-2 border-b border-[#EEF1F0]">
              سجل توثيق الحالات والموافقات
            </h3>
            {events.length === 0 ? (
              <p className="text-xs text-[#5D6B67]">لا توجد أحداث مسجلة بعد.</p>
            ) : (
              <div className="space-y-3">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 border-b border-[#F3F5F4] last:border-b-0"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#1A2421]">{ev.titleAr}</p>
                      <p className="text-xs text-[#4B5B55] mt-0.5">{ev.detailsAr}</p>
                    </div>
                    <div className="text-[11px] text-[#5D6B67] shrink-0 text-left sm:text-left">
                      <span className="font-medium text-[#154035]">{ev.actorName}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="tabular-nums">{ev.createdAtText}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Fuel,
  KeyRound,
  PhoneCall,
  Printer,
  RefreshCw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  formatLiters,
  formatSyp,
  SYRIAN_CITIES,
} from '../data/taibaDefaults';
import { createWholesaleOrder } from '../services/taibaDb';
import {
  EmergencyUrgency,
  FIELD_LIMITS,
  FuelPrice,
  FuelType,
  OrderType,
} from '../types/taiba';
import { UnloadingMapPicker } from './UnloadingMapPicker';
import { PrintableDocumentContent } from './PrintableDocumentModal';
import heroBannerImg from '../assets/images/taiba_tanker_hero_1798116850380.jpg';

interface ClientOrderPortalProps {
  fuelPrices: Record<FuelType, FuelPrice>;
  orderType: OrderType;
  onOrderTypeChange: (type: OrderType) => void;
  onOrderCreated: (trackingNumber: string) => void;
  onOpenPrint: (doc: PrintableDocumentContent) => void;
}

const FUEL_ORDER: FuelType[] = ['mazot', 'gas90', 'gas95'];

const QUANTITY_PRESETS = [2000, 5000, 10000, 20000, 32000];

export const ClientOrderPortal: React.FC<ClientOrderPortalProps> = ({
  fuelPrices,
  orderType,
  onOrderTypeChange,
  onOrderCreated,
  onOpenPrint,
}) => {
  const [fuelType, setFuelType] = useState<FuelType>('mazot');
  const [quantityLiters, setQuantityLiters] = useState<number>(5000);
  const [city, setCity] = useState<string>(SYRIAN_CITIES[0].name);
  const [address, setAddress] = useState<string>('');
  const [lat, setLat] = useState<number>(SYRIAN_CITIES[0].lat);
  const [lng, setLng] = useState<number>(SYRIAN_CITIES[0].lng);

  const [requestedDeliveryAt, setRequestedDeliveryAt] = useState<string>(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return `${tomorrow.toISOString().slice(0, 10)} 10:00`;
  });
  const [emergencyUrgency, setEmergencyUrgency] = useState<EmergencyUrgency>('immediate_2h');

  const [customerName, setCustomerName] = useState<string>('');
  const [customerCompany, setCustomerCompany] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerNotes, setCustomerNotes] = useState<string>('');

  // OTP flow state
  const [step, setStep] = useState<'form' | 'otp' | 'success'>('form');
  const [generatedOtp, setGeneratedOtp] = useState<string>('');
  const [enteredOtp, setEnteredOtp] = useState<string>('');
  const [otpSecondsLeft, setOtpSecondsLeft] = useState<number>(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [issuedTracking, setIssuedTracking] = useState<string>('');
  const [copiedTracking, setCopiedTracking] = useState<boolean>(false);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);

  const activeFuel = fuelPrices[fuelType];

  useEffect(() => {
    if (otpSecondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setOtpSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [otpSecondsLeft]);

  const estimate = useMemo(() => {
    const qty = Number.isFinite(quantityLiters) ? Math.max(500, quantityLiters) : 500;
    const fuelCost = qty * activeFuel.basePricePerLiter;
    const deliveryFee = activeFuel.deliveryBaseFeeSyp;
    const emergencyFee = orderType === 'emergency' ? activeFuel.emergencyFeeSyp : 0;
    return {
      fuelCost,
      deliveryFee,
      emergencyFee,
      total: fuelCost + deliveryFee + emergencyFee,
    };
  }, [quantityLiters, activeFuel, orderType]);

  const minAllowedLiters = orderType === 'emergency' ? 500 : activeFuel.minWholesaleLiters;

  const generateAndSendOtp = () => {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setGeneratedOtp(code);
    setEnteredOtp('');
    setOtpSecondsLeft(60);
    setFormError(null);
  };

  const handleProceedToOtp = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (quantityLiters < minAllowedLiters || quantityLiters > 250000) {
      setFormError(
        `الكمية المطلوبة يجب أن تكون بين ${minAllowedLiters.toLocaleString('en-US')} و 250,000 لتر.`
      );
      return;
    }
    if (!address.trim()) {
      setFormError('يرجى إدخال العنوان التفصيلي لموقع التفريغ.');
      return;
    }
    if (!customerName.trim()) {
      setFormError('يرجى إدخال الاسم الكامل للمسؤول عن الاستلام.');
      return;
    }
    const cleanPhone = customerPhone.trim();
    if (cleanPhone.length < 7) {
      setFormError('يرجى إدخال رقم هاتف جوال صحيح لإرسال رمز التحقق OTP.');
      return;
    }

    generateAndSendOtp();
    setStep('otp');
  };

  const handleVerifyAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (enteredOtp.trim() !== generatedOtp) {
      setFormError('رمز التحقق غير مطابق للرمز المرسل. يرجى التحقق والمحاولة مجدداً.');
      return;
    }

    setSubmitting(true);
    try {
      const effectiveDeliveryAt =
        orderType === 'emergency'
          ? emergencyUrgency === 'immediate_2h'
            ? 'فوري (أولوية قصوى): خلال ساعتين'
            : 'توريد سريع: نفس اليوم خلال ٤ ساعات'
          : requestedDeliveryAt;

      const trackingNumber = await createWholesaleOrder({
        orderType,
        fuelType,
        fuelPrice: activeFuel,
        quantityLiters,
        city,
        address,
        lat,
        lng,
        requestedDeliveryAt: effectiveDeliveryAt,
        emergencyUrgency: orderType === 'emergency' ? emergencyUrgency : 'standard',
        customerName,
        customerCompany,
        customerPhone,
        customerNotes,
      });

      setIssuedTracking(trackingNumber);
      setStep('success');
      onOrderCreated(trackingNumber);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? 'تعذر حفظ الطلب في قاعدة البيانات. يرجى المحاولة مرة أخرى.'
          : 'حدث خطأ أثناء إرسال الطلب.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetNewOrder = () => {
    setStep('form');
    setIssuedTracking('');
    setEnteredOtp('');
    setFormError(null);
  };

  const handleCopyTracking = async () => {
    if (!issuedTracking) return;
    try {
      await navigator.clipboard.writeText(issuedTracking);
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner with Tanker Fleet Photography */}
      <section className="relative rounded-2xl overflow-hidden border border-[#DDE5E1] bg-[#154035]">
        {!heroImgFailed && (
          <img
            src={heroBannerImg}
            alt="أسطول صهاريج شركة طيبة للمحروقات في محطة التوزيع"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-l from-[#154035]/95 via-[#154035]/85 to-[#0F2F27]/70" />

        <div className="relative z-10 px-6 py-8 md:px-10 md:py-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl text-white">
            <p className="text-xs font-medium text-[#A7D7C5] mb-2">
              شركة طيبة للمحروقات · التوريد التجاري والصناعي المباشر
            </p>
            <h1 className="font-display font-bold text-2xl md:text-4xl leading-snug mb-3">
              بوابة طلبات الجملة والتوريد السريع
            </h1>
            <p className="text-sm md:text-base text-white/85 leading-relaxed">
              اطلب كميات المازوت والبنزين بالجملة أو فعّل مسار الصهريج الفوري (Express) مع تحديد موقع التفريغ الدقيق على الخريطة، التحقق برمز OTP، وإصدار بطاقة الطلب PDF وعرض السعر الرسمي.
            </p>
          </div>

          {/* Mode Switcher: Standard Wholesale vs Fast-Track Emergency Tanker */}
          <div className="bg-white/10 backdrop-blur-xs p-1.5 rounded-xl border border-white/20 flex items-center gap-1.5 self-start lg:self-end shrink-0">
            <button
              type="button"
              onClick={() => {
                onOrderTypeChange('wholesale');
                if (step === 'otp') setStep('form');
              }}
              className={`px-4 py-2.5 rounded-lg text-xs md:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                orderType === 'wholesale'
                  ? 'bg-white text-[#154035]'
                  : 'text-white hover:bg-white/10'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>طلب جملة قياسي</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOrderTypeChange('emergency');
                if (step === 'otp') setStep('form');
              }}
              className={`px-4 py-2.5 rounded-lg text-xs md:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                orderType === 'emergency'
                  ? 'bg-[#D97706] text-white'
                  : 'text-white hover:bg-white/10'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>طلب صهريج فوري</span>
            </button>
          </div>
        </div>
      </section>

      {/* Fast-Track Express Notice */}
      {orderType === 'emergency' && step !== 'success' && (
        <div className="bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl p-4 md:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display font-bold text-sm md:text-base text-[#78350F]">
                المسار السريع (Express): توريد فوري للمنشآت والمولدات والمستشفيات
              </h2>
              <p className="text-xs text-[#92400E] mt-0.5">
                يُمنح هذا الطلب أولوية قصوى لدى مدير وفريق المبيعات والتشغيل مع خيار التوريد خلال ساعتين وإضافة رسم التوريد الفوري ({formatSyp(activeFuel.emergencyFeeSyp)}).
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
            أولوية قصوى 24/7
          </span>
        </div>
      )}

      {/* Main Content Area */}
      {step === 'success' ? (
        <section className="bg-white border border-[#DDE5E1] rounded-2xl p-6 md:p-10 max-w-3xl mx-auto">
          <div className="flex flex-col items-center text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#154035]/10 text-[#154035] flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#154035] mb-1">
                {orderType === 'emergency'
                  ? 'تم تسجيل طلب الصهريج الفوري (المسار السريع) بنجاح'
                  : 'تم تسجيل طلب الجملة بنجاح'}
              </p>
              <h2 className="font-display font-bold text-2xl text-[#1A2421]">
                تم التحقق وإصدار رقم التتبع الخاص بك
              </h2>
            </div>

            <div className="w-full max-w-md bg-[#F6F8F7] border border-[#DDE5E1] rounded-xl p-5 flex items-center justify-between gap-4">
              <div className="text-right">
                <p className="text-xs text-[#5D6B67] mb-1">رقم التتبع الرسمي</p>
                <p
                  className="font-mono-code font-bold text-2xl text-[#154035] tracking-wider tabular-nums"
                  dir="ltr"
                >
                  {issuedTracking}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyTracking}
                className="px-3.5 py-2 text-xs font-semibold bg-white border border-[#DDE5E1] hover:border-[#154035] text-[#1A2421] rounded-lg flex items-center gap-1.5 transition-colors"
              >
                {copiedTracking ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ الرقم</span>
                  </>
                )}
              </button>
            </div>

            <div className="w-full max-w-xl grid grid-cols-2 sm:grid-cols-4 gap-3 text-right pt-2 border-t border-[#EEF1F0]">
              <div>
                <p className="text-[11px] text-[#5D6B67]">نوع الوقود</p>
                <p className="text-xs font-semibold text-[#1A2421] mt-0.5">{activeFuel.nameAr}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#5D6B67]">الكمية</p>
                <p className="text-xs font-semibold text-[#1A2421] tabular-nums mt-0.5">
                  {formatLiters(quantityLiters)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#5D6B67]">المدينة</p>
                <p className="text-xs font-semibold text-[#1A2421] mt-0.5">{city}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#5D6B67]">التقدير الأولي</p>
                <p className="text-xs font-semibold text-[#154035] tabular-nums mt-0.5">
                  {formatSyp(estimate.total)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
              <button
                type="button"
                onClick={() =>
                  onOpenPrint({
                    kind: 'order',
                    subtitle: 'بطاقة تسجيل طلب رسمية صادرة فور تأكيد الطلب — تحتوي كامل بيانات التوريد والعنوان وأرقام التواصل.',
                    order: {
                      trackingNumber: issuedTracking,
                      orderType,
                      fuelNameAr: activeFuel.nameAr,
                      quantityLiters,
                      basePricePerLiter: activeFuel.basePricePerLiter,
                      estimatedSubtotal: estimate.total,
                      city,
                      address,
                      lat,
                      lng,
                      requestedDeliveryAt:
                        orderType === 'emergency'
                          ? emergencyUrgency === 'immediate_2h'
                            ? 'فوري (أولوية قصوى): خلال ساعتين'
                            : 'توريد سريع: نفس اليوم خلال ٤ ساعات'
                          : requestedDeliveryAt,
                      customerName,
                      customerCompany,
                      customerPhone,
                      customerNotes,
                      status: 'new',
                      assignedRepName: 'قيد التعيين من مدير المبيعات',
                      createdAtText: new Date().toLocaleString('ar-SY', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    },
                  })
                }
                className="px-5 py-2.5 text-sm font-semibold text-[#154035] bg-white border border-[#154035] hover:bg-[#154035]/5 rounded-lg flex items-center gap-2 transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>تصدير بطاقة الطلب PDF</span>
              </button>
              <button
                type="button"
                onClick={() => onOrderCreated(issuedTracking)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg flex items-center gap-2 transition-colors"
              >
                <span>متابعة الطلب والموافقة على العرض</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleResetNewOrder}
                className="px-4 py-2.5 text-sm font-semibold text-[#4B5B55] bg-[#EEF1F0] hover:bg-[#DDE5E1] rounded-lg transition-colors"
              >
                تقديم طلب جديد
              </button>
            </div>
          </div>
        </section>
      ) : step === 'otp' ? (
        <section className="bg-white border border-[#DDE5E1] rounded-2xl p-6 md:p-8 max-w-xl mx-auto">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-[#154035]/10 text-[#154035] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-[#1A2421]">
                التحقق من رقم الهاتف (OTP)
              </h2>
              <p className="text-xs text-[#5D6B67]">
                تم إرسال رمز تحقق مكوّن من 6 أرقام إلى الرقم{' '}
                <span className="font-mono-code text-[#1A2421]" dir="ltr">
                  {customerPhone}
                </span>
              </p>
            </div>
          </div>

          <div className="bg-[#F0F4F2] border border-[#DDE5E1] rounded-xl p-4 mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#4B5B55]">رمز التحقق التجريبي للمعاينة الفورية:</p>
              <p className="font-mono-code font-bold text-lg text-[#154035] tracking-widest mt-0.5" dir="ltr">
                {generatedOtp}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEnteredOtp(generatedOtp)}
              className="px-3 py-1.5 text-xs font-semibold text-[#154035] bg-white border border-[#154035]/30 rounded-lg hover:bg-[#154035]/5 whitespace-nowrap"
            >
              تعبئة الرمز تلقائياً
            </button>
          </div>

          {formError && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B]">
              {formError}
            </div>
          )}

          <form onSubmit={handleVerifyAndSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                أدخل رمز التحقق المكوّن من 6 أرقام
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={enteredOtp}
                onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                dir="ltr"
                className="w-full px-4 py-3 text-center font-mono-code text-xl tracking-[0.4em] rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-[#5D6B67]">
              <span>
                {otpSecondsLeft > 0
                  ? `يمكنك إعادة الإرسال خلال ${otpSecondsLeft} ثانية`
                  : 'لم يصلك الرمز؟'}
              </span>
              <button
                type="button"
                disabled={otpSecondsLeft > 0}
                onClick={generateAndSendOtp}
                className={`flex items-center gap-1 font-semibold ${
                  otpSecondsLeft > 0
                    ? 'text-[#9CA3AF] cursor-not-allowed'
                    : 'text-[#154035] hover:underline'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة إرسال الرمز</span>
              </button>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 px-5 py-3 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting ? 'جاري تسجيل الطلب وإصدار رقم التتبع...' : 'تأكيد الرمز وإرسال الطلب'}
              </button>
              <button
                type="button"
                onClick={() => setStep('form')}
                disabled={submitting}
                className="px-4 py-3 text-sm font-semibold text-[#4B5B55] bg-[#EEF1F0] hover:bg-[#DDE5E1] rounded-lg transition-colors"
              >
                تعديل البيانات
              </button>
            </div>
          </form>
        </section>
      ) : (
        <form onSubmit={handleProceedToOtp} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form Left/Main Column (8 cols) */}
          <div className="lg:col-span-8 space-y-6">
            {/* Step 1: Fuel Type & Quantity */}
            <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#1A2421]">
                    ١. اختيار نوع الوقود والكمية
                  </h2>
                  <p className="text-xs text-[#5D6B67]">
                    الأسعار الأساسية محدثة لحظياً من لوحة أسعار التشغيل
                  </p>
                </div>
                <span className="text-xs text-[#154035] font-medium">
                  الحد الأدنى: {formatLiters(minAllowedLiters)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {FUEL_ORDER.map((fKey) => {
                  const item = fuelPrices[fKey];
                  const selected = fuelType === fKey;
                  return (
                    <button
                      key={fKey}
                      type="button"
                      onClick={() => setFuelType(fKey)}
                      className={`text-right p-4 rounded-xl border transition-all ${
                        selected
                          ? 'border-[#154035] bg-[#154035]/[0.04] ring-1 ring-[#154035]'
                          : 'border-[#DDE5E1] bg-white hover:border-[#154035]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <Fuel
                          className={`w-4 h-4 ${
                            selected ? 'text-[#154035]' : 'text-[#5D6B67]'
                          }`}
                        />
                        {selected && (
                          <span className="text-[11px] font-semibold text-[#154035]">محدد</span>
                        )}
                      </div>
                      <p className="font-display font-bold text-sm text-[#1A2421] mb-1">
                        {item.nameAr}
                      </p>
                      <p className="font-mono-code font-bold text-base text-[#154035] tabular-nums">
                        {formatSyp(item.basePricePerLiter)}
                        <span className="text-[11px] font-normal text-[#5D6B67]"> / لتر</span>
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#1A2421]">
                    الكمية المطلوبة (باللتر)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUANTITY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setQuantityLiters(preset)}
                        className={`px-2.5 py-1 text-xs rounded-md border tabular-nums transition-colors ${
                          quantityLiters === preset
                            ? 'bg-[#154035] text-white border-[#154035]'
                            : 'bg-[#FAFBFB] text-[#4B5B55] border-[#DDE5E1] hover:border-[#154035]'
                        }`}
                      >
                        {preset.toLocaleString('en-US')} لتر
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  min={minAllowedLiters}
                  max={250000}
                  step={100}
                  required
                  value={quantityLiters}
                  onChange={(e) => setQuantityLiters(Number(e.target.value))}
                  className="w-full px-4 py-2.5 text-base font-semibold font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                />
              </div>
            </section>

            {/* Step 2: Unloading Location & Map */}
            <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
              <div className="pb-3 border-b border-[#EEF1F0]">
                <h2 className="font-display font-bold text-lg text-[#1A2421]">
                  ٢. موقع التفريغ الدقيق
                </h2>
                <p className="text-xs text-[#5D6B67]">
                  اختر المدينة واكتب العنوان أو ثبّت نقطة التفريغ مباشرة على الخريطة
                </p>
              </div>

              <UnloadingMapPicker
                city={city}
                address={address}
                lat={lat}
                lng={lng}
                onCityChange={(nextCity, nextLat, nextLng) => {
                  setCity(nextCity);
                  setLat(nextLat);
                  setLng(nextLng);
                }}
                onAddressChange={setAddress}
                onCoordinatesChange={(nextLat, nextLng) => {
                  setLat(nextLat);
                  setLng(nextLng);
                }}
              />
            </section>

            {/* Step 3: Schedule & Contact Details */}
            <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
              <div className="pb-3 border-b border-[#EEF1F0]">
                <h2 className="font-display font-bold text-lg text-[#1A2421]">
                  ٣. موعد التوريد وبيانات المستلم
                </h2>
                <p className="text-xs text-[#5D6B67]">
                  سيتم إرسال رمز التحقق OTP إلى رقم الهاتف المدخل لتأكيد جدية الطلب وإصدار رقم التتبع
                </p>
              </div>

              {orderType === 'emergency' ? (
                <div>
                  <label className="block text-xs font-semibold text-[#78350F] mb-2">
                    أولوية التوريد السريع المطلوبة
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setEmergencyUrgency('immediate_2h')}
                      className={`p-3.5 rounded-xl border text-right transition-colors ${
                        emergencyUrgency === 'immediate_2h'
                          ? 'border-[#D97706] bg-[#FFFBEB] text-[#78350F]'
                          : 'border-[#DDE5E1] bg-white text-[#4B5B55]'
                      }`}
                    >
                      <p className="font-display font-bold text-sm">توريد فوري خلال ساعتين</p>
                      <p className="text-xs opacity-80 mt-0.5">
                        تحريك أقرب صهريج جاهز في نطاق المحافظة فوراً
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmergencyUrgency('same_day_4h')}
                      className={`p-3.5 rounded-xl border text-right transition-colors ${
                        emergencyUrgency === 'same_day_4h'
                          ? 'border-[#D97706] bg-[#FFFBEB] text-[#78350F]'
                          : 'border-[#DDE5E1] bg-white text-[#4B5B55]'
                      }`}
                    >
                      <p className="font-display font-bold text-sm">توريد سريع خلال ٤ ساعات</p>
                      <p className="text-xs opacity-80 mt-0.5">
                        أولوية الشحن ضمن دفعة المسار السريع لليوم ذاته
                      </p>
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                    موعد التوريد المطلوب (التاريخ والوقت)
                  </label>
                  <div className="relative">
                    <CalendarClock className="w-4 h-4 text-[#5D6B67] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.requestedDeliveryAtMax}
                      value={requestedDeliveryAt}
                      onChange={(e) => setRequestedDeliveryAt(e.target.value)}
                      placeholder="YYYY-MM-DD HH:MM"
                      className="w-full pr-10 pl-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                    اسم المسؤول / مقدم الطلب *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.customerNameMax}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="الاسم الثلاثي"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                    اسم المنشأة / الشركة (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.customerCompanyMax}
                    value={customerCompany}
                    onChange={(e) => setCustomerCompany(e.target.value)}
                    placeholder="شركة / مصنع / مشفى / محطة"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                    رقم الهاتف الجوال (للتحقق OTP) *
                  </label>
                  <div className="relative">
                    <PhoneCall className="w-4 h-4 text-[#5D6B67] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      required
                      maxLength={FIELD_LIMITS.customerPhoneMax}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+963 9XX XXX XXX"
                      dir="ltr"
                      className="w-full pr-10 pl-3 py-2.5 text-sm font-mono-code rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
                    ملاحظات التفريغ أو سعة الخزان
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.customerNotesMax}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder="طول الخرطوم المطلوب، ساعات استلام البوابة..."
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Summary Sticky Sidebar (4 cols) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
            <div className="pb-3 border-b border-[#EEF1F0]">
              <p className="text-xs font-semibold text-[#154035] mb-1">
                {orderType === 'emergency' ? 'ملخص طلب الصهريج الفوري' : 'حاسبة الجملة التقديرية'}
              </p>
              <h3 className="font-display font-bold text-lg text-[#1A2421]">
                ملخص الطلب والتكلفة المبدئية
              </h3>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#5D6B67]">المادة المطلوبة</span>
                <span className="font-semibold text-[#1A2421]">{activeFuel.nameAr}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5D6B67]">الكمية</span>
                <span className="font-semibold text-[#1A2421] tabular-nums">
                  {formatLiters(quantityLiters)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5D6B67]">سعر اللتر الأساسي</span>
                <span className="font-semibold text-[#1A2421] tabular-nums">
                  {formatSyp(activeFuel.basePricePerLiter)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5D6B67]">قيمة الوقود</span>
                <span className="font-semibold text-[#1A2421] tabular-nums">
                  {formatSyp(estimate.fuelCost)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5D6B67]">رسم النقل الأساسي</span>
                <span className="font-semibold text-[#1A2421] tabular-nums">
                  {formatSyp(estimate.deliveryFee)}
                </span>
              </div>
              {orderType === 'emergency' && (
                <div className="flex items-center justify-between text-[#B45309]">
                  <span>رسم التوريد الفوري (Express)</span>
                  <span className="font-semibold tabular-nums">
                    {formatSyp(estimate.emergencyFee)}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#EEF1F0]">
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-xs font-semibold text-[#1A2421]">الإجمالي التقديري</span>
                <span className="font-display font-bold text-xl text-[#154035] tabular-nums">
                  {formatSyp(estimate.total)}
                </span>
              </div>
              <p className="text-[11px] text-[#5D6B67] leading-relaxed">
                يُعتمد السعر النهائي وكلفة التوصيل الدقيقة في عرض السعر الرسمي الصادر من فريق المبيعات.
              </p>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B]">
                {formError}
              </div>
            )}

            <button
              type="submit"
              className={`w-full py-3 px-4 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors ${
                orderType === 'emergency'
                  ? 'bg-[#B45309] hover:bg-[#92400E]'
                  : 'bg-[#154035] hover:bg-[#0F2F27]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {orderType === 'emergency'
                  ? 'تحقق OTP وإرسال الطلب الفوري'
                  : 'تحقق OTP وإصدار رقم التتبع'}
              </span>
            </button>
          </aside>
        </form>
      )}
    </div>
  );
};

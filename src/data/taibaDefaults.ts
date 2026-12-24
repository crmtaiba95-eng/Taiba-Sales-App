import {
  AllowedFuelScope,
  CardStatus,
  FuelPrice,
  FuelType,
  OrderStatus,
  WalletTxType,
  WalletType,
} from '../types/taiba';

export const BOOTSTRAPPED_SUPERVISOR_EMAIL = 'crmtaiba95@gmail.com';

export const DEFAULT_FUEL_PRICES: Record<FuelType, FuelPrice> = {
  mazot: {
    fuelType: 'mazot',
    nameAr: 'مازوت صناعي وتدفئة',
    unitLabel: 'لتر',
    basePricePerLiter: 11800,
    minWholesaleLiters: 1000,
    emergencyFeeSyp: 450000,
    deliveryBaseFeeSyp: 350000,
    updatedByUid: 'system',
    updatedByName: 'التسعيرة الافتراضية للتشغيل',
    updatedByEmail: BOOTSTRAPPED_SUPERVISOR_EMAIL,
    updatedAtText: 'تسعيرة مرجعية',
  },
  gas90: {
    fuelType: 'gas90',
    nameAr: 'بنزين أوكتان ٩٠',
    unitLabel: 'لتر',
    basePricePerLiter: 13200,
    minWholesaleLiters: 1000,
    emergencyFeeSyp: 500000,
    deliveryBaseFeeSyp: 380000,
    updatedByUid: 'system',
    updatedByName: 'التسعيرة الافتراضية للتشغيل',
    updatedByEmail: BOOTSTRAPPED_SUPERVISOR_EMAIL,
    updatedAtText: 'تسعيرة مرجعية',
  },
  gas95: {
    fuelType: 'gas95',
    nameAr: 'بنزين أوكتان ٩٥',
    unitLabel: 'لتر',
    basePricePerLiter: 15400,
    minWholesaleLiters: 1000,
    emergencyFeeSyp: 550000,
    deliveryBaseFeeSyp: 400000,
    updatedByUid: 'system',
    updatedByName: 'التسعيرة الافتراضية للتشغيل',
    updatedByEmail: BOOTSTRAPPED_SUPERVISOR_EMAIL,
    updatedAtText: 'تسعيرة مرجعية',
  },
};

export interface SyrianCityPreset {
  name: string;
  lat: number;
  lng: number;
  regionLabel: string;
}

export const SYRIAN_CITIES: SyrianCityPreset[] = [
  { name: 'دمشق', lat: 33.5138, lng: 36.2765, regionLabel: 'دمشق وريفها' },
  { name: 'ريف دمشق — عدرا الصناعية', lat: 33.6214, lng: 36.5122, regionLabel: 'دمشق وريفها' },
  { name: 'حلب — المدينة الصناعية الشيخ نجار', lat: 36.2736, lng: 37.2695, regionLabel: 'حلب والشمال' },
  { name: 'حمص — حسياء الصناعية', lat: 34.4328, lng: 36.7578, regionLabel: 'حمص والوسطى' },
  { name: 'حماة', lat: 35.1318, lng: 36.7578, regionLabel: 'حمص والوسطى' },
  { name: 'اللاذقية', lat: 35.5317, lng: 35.7901, regionLabel: 'الساحل' },
  { name: 'طرطوس', lat: 34.8890, lng: 35.8866, regionLabel: 'الساحل' },
  { name: 'درعا', lat: 32.6189, lng: 36.1021, regionLabel: 'المنطقة الجنوبية' },
  { name: 'السويداء', lat: 32.7089, lng: 36.5695, regionLabel: 'المنطقة الجنوبية' },
  { name: 'دير الزور', lat: 35.3359, lng: 40.1408, regionLabel: 'المنطقة الشرقية' },
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { labelAr: string; shortDescAr: string; tone: 'neutral' | 'amber' | 'green' | 'red' | 'teal' }
> = {
  new: {
    labelAr: 'جديد',
    shortDescAr: 'تم استلام الطلب والتحقق من رقم الهاتف وبانتظار المراجعة.',
    tone: 'neutral',
  },
  pricing: {
    labelAr: 'قيد التسعير',
    shortDescAr: 'يعمل مندوب المبيعات على احتساب العرض الرسمي وكلفة النقل.',
    tone: 'amber',
  },
  awaiting_approval: {
    labelAr: 'بانتظار موافقة العميل',
    shortDescAr: 'تم إرسال عرض السعر الرسمي وبانتظار اعتمادك الرقمي.',
    tone: 'teal',
  },
  revision_requested: {
    labelAr: 'طلب تعديل العرض',
    shortDescAr: 'طلب العميل مراجعة عرض السعر أو شروط التوصيل.',
    tone: 'amber',
  },
  accepted: {
    labelAr: 'مقبول',
    shortDescAr: 'وافق العميل رقمياً على العرض وجارٍ جدولة الصهريج.',
    tone: 'green',
  },
  in_delivery: {
    labelAr: 'قيد التوصيل',
    shortDescAr: 'الصهريج في طريقه إلى موقع التفريغ المحدد.',
    tone: 'teal',
  },
  completed: {
    labelAr: 'مكتمل',
    shortDescAr: 'تم التفريغ وإغلاق الطلب بنجاح.',
    tone: 'green',
  },
  rejected: {
    labelAr: 'مرفوض',
    shortDescAr: 'تم إلغاء الطلب أو تعذر تنفيذه.',
    tone: 'red',
  },
};

export function formatSyp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ل.س`;
}

export function formatLiters(liters: number): string {
  return `${Math.round(liters).toLocaleString('en-US')} لتر`;
}

export function generateTrackingNumber(): string {
  const yearSuffix = new Date().getFullYear().toString().slice(-2);
  const randomFive = Math.floor(10000 + Math.random() * 90000);
  return `WR-${yearSuffix}-${randomFive}`;
}

export function generateCardNumber(): string {
  const yearSuffix = new Date().getFullYear().toString().slice(-2);
  const randomFive = Math.floor(10000 + Math.random() * 90000);
  return `TC-${yearSuffix}-${randomFive}`;
}

export const WALLET_TYPE_META: Record<WalletType, { labelAr: string; shortDescAr: string }> = {
  prepaid_cash: {
    labelAr: 'محفظة مسبقة الدفع',
    shortDescAr: 'رصيد مالي مشحون مسبقاً يُحجز ويُسوّى مع كل طلب.',
  },
  liter_quota: {
    labelAr: 'محفظة حصص لترات',
    shortDescAr: 'كمية وقود محجوزة باللتر مع حماية من تغيّر السعر.',
  },
  credit_limit: {
    labelAr: 'سقف ائتماني (آجل)',
    shortDescAr: 'تسهيل ائتماني معتمد للشركات والجهات الكبرى.',
  },
};

export const CARD_STATUS_META: Record<
  CardStatus,
  { labelAr: string; tone: 'green' | 'amber' | 'red' }
> = {
  active: { labelAr: 'نشطة', tone: 'green' },
  frozen: { labelAr: 'مجمدة مؤقتاً', tone: 'amber' },
  suspended: { labelAr: 'موقوفة', tone: 'red' },
};

export const ALLOWED_FUEL_LABELS: Record<AllowedFuelScope, string> = {
  all: 'جميع أنواع الوقود',
  mazot: 'مازوت فقط',
  gas90: 'بنزين ٩٠ فقط',
  gas95: 'بنزين ٩٥ فقط',
};

export const WALLET_TX_META: Record<
  WalletTxType,
  { labelAr: string; sign: '+' | '-' | '~'; tone: 'green' | 'amber' | 'red' | 'teal' }
> = {
  topup: { labelAr: 'شحن رصيد', sign: '+', tone: 'green' },
  hold: { labelAr: 'حجز لطلب', sign: '~', tone: 'amber' },
  settle: { labelAr: 'تسوية تنفيذ طلب', sign: '-', tone: 'teal' },
  release: { labelAr: 'تحرير حجز', sign: '+', tone: 'green' },
  refund: { labelAr: 'استرداد فرق كمية', sign: '+', tone: 'green' },
  adjustment: { labelAr: 'تعديل محاسبي', sign: '~', tone: 'red' },
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'تحويل بنكي',
  cash: 'نقدي / صندوق',
  cheque: 'شيك مصدق',
  order_hold: 'حجز آلي لطلب',
  order_settle: 'تسوية تسليم فعلي',
  order_release: 'تحرير حجز طلب',
  adjustment: 'تسوية يدوية (مشرف)',
};

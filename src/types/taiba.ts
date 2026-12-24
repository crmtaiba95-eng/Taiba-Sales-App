export type FuelType = 'mazot' | 'gas90' | 'gas95';

export type OrderType = 'wholesale' | 'emergency';

export type OrderStatus =
  | 'new'
  | 'pricing'
  | 'awaiting_approval'
  | 'accepted'
  | 'in_delivery'
  | 'completed'
  | 'rejected'
  | 'revision_requested';

export type EmergencyUrgency = 'standard' | 'immediate_2h' | 'same_day_4h';

export type SalesRole = 'supervisor' | 'sales_rep';

export const FIELD_LIMITS = {
  trackingNumberRegex: /^WR-[0-9]{2}-[0-9]{5}$/,
  trackingNumberMax: 16,
  fuelNameArMax: 60,
  unitLabelMax: 30,
  cityMax: 80,
  addressMax: 300,
  requestedDeliveryAtMax: 60,
  emergencyUrgencyMax: 40,
  customerNameMax: 100,
  customerCompanyMax: 120,
  customerPhoneMax: 30,
  customerNotesMax: 500,
  quoteValidUntilMax: 60,
  quoteNotesMax: 500,
  clientActionNoteMax: 400,
  displayNameMax: 100,
  emailMax: 150,
  regionMax: 80,
  reasonMax: 300,
  titleArMax: 140,
  detailsArMax: 400,
  reminderNoteMax: 300,
  cardNumberRegex: /^TC-[0-9]{2}-[0-9]{5}$/,
  cardNumberMax: 16,
  cardNotesMax: 400,
  invoiceRefMax: 60,
  txNoteMax: 300,
} as const;

export interface FuelPrice {
  fuelType: FuelType;
  nameAr: string;
  unitLabel: string;
  basePricePerLiter: number;
  minWholesaleLiters: number;
  emergencyFeeSyp: number;
  deliveryBaseFeeSyp: number;
  updatedByUid: string;
  updatedByName: string;
  updatedByEmail: string;
  updatedAt?: unknown;
  updatedAtText?: string;
}

export interface PriceAuditLog {
  id: string;
  fuelType: FuelType;
  fuelNameAr: string;
  previousPrice: number;
  newPrice: number;
  previousEmergencyFee: number;
  newEmergencyFee: number;
  previousDeliveryFee: number;
  newDeliveryFee: number;
  reason: string;
  changedByUid: string;
  changedByName: string;
  changedByEmail: string;
  changedAtText: string;
}

export interface SalesUser {
  uid: string;
  displayName: string;
  email: string;
  role: SalesRole;
  region: string;
  phone: string;
  active: boolean;
  createdAtText?: string;
}

export interface SalesInvite {
  email: string;
  displayName: string;
  role: SalesRole;
  region: string;
  phone: string;
  active: boolean;
  createdByUid: string;
  createdAtText?: string;
}

export interface WholesaleOrder {
  trackingNumber: string;
  orderType: OrderType;
  fuelType: FuelType;
  fuelNameAr: string;
  quantityLiters: number;
  city: string;
  address: string;
  lat: number;
  lng: number;
  requestedDeliveryAt: string;
  emergencyUrgency: EmergencyUrgency;
  customerName: string;
  customerCompany: string;
  customerPhone: string;
  customerNotes: string;
  otpVerified: boolean;
  basePriceSnapshot: number;
  estimatedSubtotal: number;
  status: OrderStatus;
  assignedRepId: string;
  assignedRepName: string;
  quoteTotalPrice: number;
  quoteDeliveryCost: number;
  quoteValidUntil: string;
  quoteNotes: string;
  quoteSentAt: string;
  quoteSentByName: string;
  clientActionType: '' | 'accepted' | 'revision_requested';
  clientActionNote: string;
  clientActionAt: string;
  createdAtText: string;
  updatedAtText: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface OrderTracking {
  trackingNumber: string;
  orderType: OrderType;
  fuelType: FuelType;
  fuelNameAr: string;
  quantityLiters: number;
  city: string;
  requestedDeliveryAt: string;
  emergencyUrgency: EmergencyUrgency;
  customerDisplayLabel: string;
  basePriceSnapshot: number;
  estimatedSubtotal: number;
  status: OrderStatus;
  assignedRepName: string;
  quoteTotalPrice: number;
  quoteDeliveryCost: number;
  quoteValidUntil: string;
  quoteNotes: string;
  quoteSentAt: string;
  quoteSentByName: string;
  clientActionType: '' | 'accepted' | 'revision_requested';
  clientActionNote: string;
  clientActionAt: string;
  createdAtText: string;
  updatedAtText: string;
}

export interface OrderEvent {
  id: string;
  orderId: string;
  status: string;
  titleAr: string;
  detailsAr: string;
  actorName: string;
  actorRole: 'client' | 'sales_rep' | 'supervisor' | 'system';
  createdAtText: string;
}

export interface OrderReminder {
  id: string;
  orderId: string;
  customerLabel: string;
  dueAt: string;
  note: string;
  priority: 'high' | 'normal';
  done: boolean;
  assignedRepName: string;
  createdByUid: string;
  createdByName: string;
  createdAtText: string;
}

export interface PrintableOrderPayload {
  trackingNumber: string;
  orderType: OrderType;
  fuelNameAr: string;
  quantityLiters: number;
  basePricePerLiter: number;
  estimatedSubtotal: number;
  city: string;
  address: string;
  lat: number;
  lng: number;
  requestedDeliveryAt: string;
  customerName: string;
  customerCompany: string;
  customerPhone: string;
  customerNotes: string;
  status: OrderStatus;
  assignedRepName: string;
  quoteTotalPrice?: number;
  quoteDeliveryCost?: number;
  quoteValidUntil?: string;
  quoteNotes?: string;
  quoteSentAt?: string;
  quoteSentByName?: string;
  clientActionType?: '' | 'accepted' | 'revision_requested';
  clientActionNote?: string;
  clientActionAt?: string;
  createdAtText: string;
  updatedAtText?: string;
  timelineEvents?: OrderEvent[];
}

export type WalletType = 'prepaid_cash' | 'liter_quota' | 'credit_limit';
export type CardStatus = 'active' | 'frozen' | 'suspended';
export type AllowedFuelScope = 'all' | FuelType;
export type WalletTxType = 'topup' | 'hold' | 'settle' | 'release' | 'refund' | 'adjustment';

export interface CustomerCard {
  cardNumber: string;
  customerName: string;
  customerCompany: string;
  customerPhone: string;
  city: string;
  walletType: WalletType;
  allowedFuelTypes: AllowedFuelScope;
  status: CardStatus;
  balanceSyp: number;
  reservedSyp: number;
  creditLimitSyp: number;
  literBalance: number;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAtText: string;
  updatedAtText: string;
}

export interface WalletTransaction {
  id: string;
  cardNumber: string;
  customerLabel: string;
  txType: WalletTxType;
  amountSyp: number;
  liters: number;
  balanceBeforeSyp: number;
  balanceAfterSyp: number;
  reservedBeforeSyp: number;
  reservedAfterSyp: number;
  orderRef: string;
  invoiceRef: string;
  paymentMethod: string;
  note: string;
  createdByUid: string;
  createdByName: string;
  createdAtText: string;
}

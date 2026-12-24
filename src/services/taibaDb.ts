import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BOOTSTRAPPED_SUPERVISOR_EMAIL,
  DEFAULT_FUEL_PRICES,
  generateCardNumber,
  generateTrackingNumber,
} from '../data/taibaDefaults';
import {
  AllowedFuelScope,
  CardStatus,
  CustomerCard,
  EmergencyUrgency,
  FIELD_LIMITS,
  FuelPrice,
  FuelType,
  OrderEvent,
  OrderReminder,
  OrderStatus,
  OrderTracking,
  OrderType,
  PriceAuditLog,
  SalesInvite,
  SalesRole,
  SalesUser,
  WalletTransaction,
  WalletTxType,
  WalletType,
  WholesaleOrder,
} from '../types/taiba';

function clip(value: string, max: number): string {
  return (value || '').trim().slice(0, max);
}

function formatTs(ts: unknown): string {
  if (!ts) return 'الآن';
  if (ts instanceof Timestamp) {
    return ts.toDate().toLocaleString('ar-SY', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (typeof ts === 'string') return ts;
  return 'الآن';
}

function makeEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function subscribeFuelPrices(
  onUpdate: (prices: Record<FuelType, FuelPrice>, hasLiveDocs: boolean) => void
): () => void {
  const path = 'fuel_prices';
  const q = query(
    collection(db, path),
    where('fuelType', 'in', ['mazot', 'gas90', 'gas95']),
    limit(10)
  );

  return onSnapshot(
    q,
    (snap) => {
      const merged: Record<FuelType, FuelPrice> = {
        mazot: { ...DEFAULT_FUEL_PRICES.mazot },
        gas90: { ...DEFAULT_FUEL_PRICES.gas90 },
        gas95: { ...DEFAULT_FUEL_PRICES.gas95 },
      };

      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const fType = d.fuelType as FuelType;
        if (fType === 'mazot' || fType === 'gas90' || fType === 'gas95') {
          merged[fType] = {
            fuelType: fType,
            nameAr: String(d.nameAr || merged[fType].nameAr),
            unitLabel: String(d.unitLabel || 'لتر'),
            basePricePerLiter: Number(d.basePricePerLiter || merged[fType].basePricePerLiter),
            minWholesaleLiters: Number(d.minWholesaleLiters || merged[fType].minWholesaleLiters),
            emergencyFeeSyp: Number(d.emergencyFeeSyp ?? merged[fType].emergencyFeeSyp),
            deliveryBaseFeeSyp: Number(d.deliveryBaseFeeSyp ?? merged[fType].deliveryBaseFeeSyp),
            updatedByUid: String(d.updatedByUid || ''),
            updatedByName: String(d.updatedByName || ''),
            updatedByEmail: String(d.updatedByEmail || ''),
            updatedAtText: formatTs(d.updatedAt),
          };
        }
      });

      onUpdate(merged, !snap.empty);
    },
    (err) => {
      onUpdate({
        mazot: { ...DEFAULT_FUEL_PRICES.mazot },
        gas90: { ...DEFAULT_FUEL_PRICES.gas90 },
        gas95: { ...DEFAULT_FUEL_PRICES.gas95 },
      }, false);
      console.warn('Firestore unavailable. Using reference fuel prices.', err);
    }
  );
}

export interface CreateOrderInput {
  orderType: OrderType;
  fuelType: FuelType;
  fuelPrice: FuelPrice;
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
}

const DEMO_ORDERS_KEY = 'taiba_demo_orders_v1';

function saveDemoOrder(
  trackingNumber: string,
  input: CreateOrderInput,
  quantityLiters: number,
  estimatedSubtotal: number,
  displayLabel: string
) {
  try {
    const saved = localStorage.getItem(DEMO_ORDERS_KEY);
    const orders = saved ? (JSON.parse(saved) as Record<string, unknown>[]) : [];
    orders.unshift({
      trackingNumber,
      orderType: input.orderType,
      fuelType: input.fuelType,
      fuelNameAr: input.fuelPrice.nameAr,
      quantityLiters,
      city: input.city,
      address: input.address,
      lat: input.lat,
      lng: input.lng,
      requestedDeliveryAt: input.requestedDeliveryAt,
      emergencyUrgency: input.emergencyUrgency,
      customerDisplayLabel: displayLabel,
      basePriceSnapshot: input.fuelPrice.basePricePerLiter,
      estimatedSubtotal,
      status: 'new',
      assignedRepName: '',
      quoteTotalPrice: 0,
      quoteDeliveryCost: 0,
      quoteValidUntil: '',
      quoteNotes: '',
      quoteSentAt: '',
      quoteSentByName: '',
      clientActionType: '',
      clientActionNote: '',
      clientActionAt: '',
      createdAtText: 'تم الإنشاء في الوضع التجريبي',
      updatedAtText: 'تم الإنشاء في الوضع التجريبي',
    });
    localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(orders.slice(0, 50)));
  } catch {
    // The demo remains usable even if browser storage is unavailable.
  }
}

function getDemoOrder(trackingNumber: string): Record<string, unknown> | null {
  try {
    const saved = localStorage.getItem(DEMO_ORDERS_KEY);
    if (!saved) return null;
    const orders = JSON.parse(saved) as Record<string, unknown>[];
    return orders.find((order) => order.trackingNumber === trackingNumber) || null;
  } catch {
    return null;
  }
}

export async function createWholesaleOrder(input: CreateOrderInput): Promise<string> {
  const trackingNumber = generateTrackingNumber();
  const orderRef = doc(db, 'orders', trackingNumber);
  const trackingRef = doc(db, 'order_tracking', trackingNumber);
  const eventId = makeEventId('ev_create');
  const orderTimelineRef = doc(db, 'orders', trackingNumber, 'timeline', eventId);
  const trackingTimelineRef = doc(db, 'order_tracking', trackingNumber, 'timeline', eventId);

  const qty = Math.min(250000, Math.max(500, Math.round(input.quantityLiters)));
  const extraFee =
    input.orderType === 'emergency'
      ? input.fuelPrice.emergencyFeeSyp + input.fuelPrice.deliveryBaseFeeSyp
      : input.fuelPrice.deliveryBaseFeeSyp;
  const estimatedSubtotal = Math.round(qty * input.fuelPrice.basePricePerLiter + extraFee);

  const safeCompany = clip(input.customerCompany, FIELD_LIMITS.customerCompanyMax);
  const safeName = clip(input.customerName, FIELD_LIMITS.customerNameMax);
  const displayLabel = safeCompany || safeName;

  const batch = writeBatch(db);

  batch.set(orderRef, {
    trackingNumber,
    orderType: input.orderType,
    fuelType: input.fuelType,
    fuelNameAr: clip(input.fuelPrice.nameAr, FIELD_LIMITS.fuelNameArMax),
    quantityLiters: qty,
    city: clip(input.city, FIELD_LIMITS.cityMax),
    address: clip(input.address, FIELD_LIMITS.addressMax),
    lat: Number(input.lat.toFixed(6)),
    lng: Number(input.lng.toFixed(6)),
    requestedDeliveryAt: clip(input.requestedDeliveryAt, FIELD_LIMITS.requestedDeliveryAtMax),
    emergencyUrgency: input.emergencyUrgency,
    customerName: safeName,
    customerCompany: safeCompany,
    customerPhone: clip(input.customerPhone, FIELD_LIMITS.customerPhoneMax),
    customerNotes: clip(input.customerNotes, FIELD_LIMITS.customerNotesMax),
    otpVerified: true,
    basePriceSnapshot: input.fuelPrice.basePricePerLiter,
    estimatedSubtotal,
    status: 'new',
    assignedRepId: '',
    assignedRepName: '',
    quoteTotalPrice: 0,
    quoteDeliveryCost: 0,
    quoteValidUntil: '',
    quoteNotes: '',
    quoteSentAt: '',
    quoteSentByName: '',
    clientActionType: '',
    clientActionNote: '',
    clientActionAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(trackingRef, {
    trackingNumber,
    orderType: input.orderType,
    fuelType: input.fuelType,
    fuelNameAr: clip(input.fuelPrice.nameAr, FIELD_LIMITS.fuelNameArMax),
    quantityLiters: qty,
    city: clip(input.city, FIELD_LIMITS.cityMax),
    requestedDeliveryAt: clip(input.requestedDeliveryAt, FIELD_LIMITS.requestedDeliveryAtMax),
    emergencyUrgency: input.emergencyUrgency,
    customerDisplayLabel: clip(displayLabel, FIELD_LIMITS.customerCompanyMax),
    basePriceSnapshot: input.fuelPrice.basePricePerLiter,
    estimatedSubtotal,
    status: 'new',
    assignedRepName: '',
    quoteTotalPrice: 0,
    quoteDeliveryCost: 0,
    quoteValidUntil: '',
    quoteNotes: '',
    quoteSentAt: '',
    quoteSentByName: '',
    clientActionType: '',
    clientActionNote: '',
    clientActionAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const titleAr =
    input.orderType === 'emergency'
      ? 'تسجيل طلب صهريج فوري (مسار سريع)'
      : 'تسجيل طلب توريد جملة جديد';
  const detailsAr = `تم التحقق عبر OTP وتسجيل طلب ${qty.toLocaleString('en-US')} لتر من ${input.fuelPrice.nameAr} إلى ${input.city}.`;

  const eventPayload = {
    orderId: trackingNumber,
    status: 'new',
    titleAr: clip(titleAr, FIELD_LIMITS.titleArMax),
    detailsAr: clip(detailsAr, FIELD_LIMITS.detailsArMax),
    actorName: safeName,
    actorRole: 'client',
    createdAt: serverTimestamp(),
  };

  batch.set(orderTimelineRef, eventPayload);
  batch.set(trackingTimelineRef, eventPayload);

  try {
    await batch.commit();
    return trackingNumber;
  } catch (err) {
    saveDemoOrder(trackingNumber, input, qty, estimatedSubtotal, displayLabel);
    console.warn('Firestore unavailable. Order saved in local demo mode.', err);
    return trackingNumber;
  }
}

function mapTrackingDoc(d: Record<string, unknown>): OrderTracking {
  return {
    trackingNumber: String(d.trackingNumber || ''),
    orderType: (d.orderType as OrderType) || 'wholesale',
    fuelType: (d.fuelType as FuelType) || 'mazot',
    fuelNameAr: String(d.fuelNameAr || ''),
    quantityLiters: Number(d.quantityLiters || 0),
    city: String(d.city || ''),
    requestedDeliveryAt: String(d.requestedDeliveryAt || ''),
    emergencyUrgency: (d.emergencyUrgency as EmergencyUrgency) || 'standard',
    customerDisplayLabel: String(d.customerDisplayLabel || ''),
    basePriceSnapshot: Number(d.basePriceSnapshot || 0),
    estimatedSubtotal: Number(d.estimatedSubtotal || 0),
    status: (d.status as OrderStatus) || 'new',
    assignedRepName: String(d.assignedRepName || ''),
    quoteTotalPrice: Number(d.quoteTotalPrice || 0),
    quoteDeliveryCost: Number(d.quoteDeliveryCost || 0),
    quoteValidUntil: String(d.quoteValidUntil || ''),
    quoteNotes: String(d.quoteNotes || ''),
    quoteSentAt: String(d.quoteSentAt || ''),
    quoteSentByName: String(d.quoteSentByName || ''),
    clientActionType: (d.clientActionType as '' | 'accepted' | 'revision_requested') || '',
    clientActionNote: String(d.clientActionNote || ''),
    clientActionAt: String(d.clientActionAt || ''),
    createdAtText: formatTs(d.createdAt),
    updatedAtText: formatTs(d.updatedAt),
  };
}

export function subscribeOrderTracking(
  trackingNumber: string,
  onData: (tracking: OrderTracking | null, events: OrderEvent[]) => void,
  onInvalidId?: () => void
): () => void {
  const cleanId = trackingNumber.trim().toUpperCase();
  if (!FIELD_LIMITS.trackingNumberRegex.test(cleanId)) {
    onInvalidId?.();
    return () => {};
  }

  let currentTracking: OrderTracking | null = null;
  let currentEvents: OrderEvent[] = [];

  const emit = () => onData(currentTracking, currentEvents);

  const trackRef = doc(db, 'order_tracking', cleanId);
  const unsubDoc = onSnapshot(
    trackRef,
    (snap) => {
      if (snap.exists()) {
        currentTracking = mapTrackingDoc(snap.data());
      } else {
        const demoOrder = getDemoOrder(cleanId);
        currentTracking = demoOrder ? mapTrackingDoc(demoOrder) : null;
      }
      emit();
    },
    (err) => {
      const demoOrder = getDemoOrder(cleanId);
      currentTracking = demoOrder ? mapTrackingDoc(demoOrder) : null;
      emit();
    }
  );

  const timelinePath = `order_tracking/${cleanId}/timeline`;
  const timelineQ = query(
    collection(db, timelinePath),
    where('orderId', '==', cleanId),
    orderBy('createdAt', 'asc'),
    limit(50)
  );
  const unsubEvents = onSnapshot(
    timelineQ,
    (snap) => {
      currentEvents = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          orderId: String(d.orderId || cleanId),
          status: String(d.status || ''),
          titleAr: String(d.titleAr || ''),
          detailsAr: String(d.detailsAr || ''),
          actorName: String(d.actorName || ''),
          actorRole: (d.actorRole as OrderEvent['actorRole']) || 'system',
          createdAtText: formatTs(d.createdAt),
        };
      });
      emit();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, timelinePath);
    }
  );

  return () => {
    unsubDoc();
    unsubEvents();
  };
}

export async function submitClientQuoteDecision(
  trackingNumber: string,
  decision: 'accepted' | 'revision_requested',
  note: string,
  clientLabel: string
): Promise<void> {
  const cleanId = trackingNumber.trim().toUpperCase();
  const orderRef = doc(db, 'orders', cleanId);
  const trackingRef = doc(db, 'order_tracking', cleanId);
  const eventId = makeEventId('ev_client');
  const orderTimelineRef = doc(db, 'orders', cleanId, 'timeline', eventId);
  const trackingTimelineRef = doc(db, 'order_tracking', cleanId, 'timeline', eventId);

  const actedAtText = new Date().toLocaleString('ar-SY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const safeNote = clip(note, FIELD_LIMITS.clientActionNoteMax);

  const batch = writeBatch(db);
  const patch = {
    status: decision,
    clientActionType: decision,
    clientActionNote: safeNote,
    clientActionAt: clip(actedAtText, 60),
    updatedAt: serverTimestamp(),
  };

  batch.update(orderRef, patch);
  batch.update(trackingRef, patch);

  const eventPayload = {
    orderId: cleanId,
    status: decision,
    titleAr:
      decision === 'accepted'
        ? 'تمت الموافقة الرقمية على عرض السعر'
        : 'طلب العميل تعديل عرض السعر',
    detailsAr: clip(
      decision === 'accepted'
        ? `أقر العميل بقبول العرض الرسمي بتاريخ ${actedAtText}.${safeNote ? ` ملاحظة: ${safeNote}` : ''}`
        : `طلب العميل مراجعة العرض بتاريخ ${actedAtText}. السبب: ${safeNote || 'مراجعة الشروط والسعر'}`,
      FIELD_LIMITS.detailsArMax
    ),
    actorName: clip(clientLabel || 'العميل', FIELD_LIMITS.customerNameMax),
    actorRole: 'client',
    createdAt: serverTimestamp(),
  };

  batch.set(orderTimelineRef, eventPayload);
  batch.set(trackingTimelineRef, eventPayload);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `order_tracking/${cleanId}`);
  }
}

// --- Sales Team Authentication & Profile ---

export async function ensureSalesUserProfile(user: User): Promise<SalesUser | null> {
  if (!user.emailVerified || !user.email) return null;

  const emailLower = user.email.trim().toLowerCase();
  const userRef = doc(db, 'sales_users', user.uid);

  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      const d = existingSnap.data();
      return {
        uid: String(d.uid || user.uid),
        displayName: String(d.displayName || user.displayName || emailLower),
        email: String(d.email || emailLower),
        role: (d.role as SalesRole) || 'sales_rep',
        region: String(d.region || ''),
        phone: String(d.phone || ''),
        active: Boolean(d.active),
        createdAtText: formatTs(d.createdAt),
      };
    }

    // Check if bootstrapped supervisor
    if (emailLower === BOOTSTRAPPED_SUPERVISOR_EMAIL) {
      const profilePayload = {
        uid: user.uid,
        displayName: clip(user.displayName || 'مشرف التشغيل والمبيعات', FIELD_LIMITS.displayNameMax),
        email: clip(emailLower, FIELD_LIMITS.emailMax),
        role: 'supervisor' as SalesRole,
        region: 'الإدارة المركزية — دمشق',
        phone: '',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, profilePayload);
      return {
        ...profilePayload,
        createdAtText: 'الآن',
      };
    }

    // Check pre-authorized invite by email
    const inviteRef = doc(db, 'sales_invites', emailLower);
    const inviteSnap = await getDoc(inviteRef);
    if (inviteSnap.exists()) {
      const inv = inviteSnap.data();
      if (inv.active) {
        const profilePayload = {
          uid: user.uid,
          displayName: clip(String(inv.displayName || user.displayName || emailLower), FIELD_LIMITS.displayNameMax),
          email: clip(emailLower, FIELD_LIMITS.emailMax),
          role: (inv.role as SalesRole) || 'sales_rep',
          region: clip(String(inv.region || ''), FIELD_LIMITS.regionMax),
          phone: clip(String(inv.phone || ''), FIELD_LIMITS.customerPhoneMax),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(userRef, profilePayload);
        return {
          ...profilePayload,
          createdAtText: 'الآن',
        };
      }
    }

    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `sales_users/${user.uid}`);
  }
}

export function subscribeSalesOrders(
  enabled: boolean,
  onOrders: (orders: WholesaleOrder[]) => void
): () => void {
  if (!enabled) return () => {};
  const path = 'orders';
  const q = query(
    collection(db, path),
    where('orderType', 'in', ['wholesale', 'emergency']),
    orderBy('createdAt', 'desc'),
    limit(100)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: WholesaleOrder[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          trackingNumber: String(d.trackingNumber || docSnap.id),
          orderType: (d.orderType as OrderType) || 'wholesale',
          fuelType: (d.fuelType as FuelType) || 'mazot',
          fuelNameAr: String(d.fuelNameAr || ''),
          quantityLiters: Number(d.quantityLiters || 0),
          city: String(d.city || ''),
          address: String(d.address || ''),
          lat: Number(d.lat || 33.5138),
          lng: Number(d.lng || 36.2765),
          requestedDeliveryAt: String(d.requestedDeliveryAt || ''),
          emergencyUrgency: (d.emergencyUrgency as EmergencyUrgency) || 'standard',
          customerName: String(d.customerName || ''),
          customerCompany: String(d.customerCompany || ''),
          customerPhone: String(d.customerPhone || ''),
          customerNotes: String(d.customerNotes || ''),
          otpVerified: Boolean(d.otpVerified),
          basePriceSnapshot: Number(d.basePriceSnapshot || 0),
          estimatedSubtotal: Number(d.estimatedSubtotal || 0),
          status: (d.status as OrderStatus) || 'new',
          assignedRepId: String(d.assignedRepId || ''),
          assignedRepName: String(d.assignedRepName || ''),
          quoteTotalPrice: Number(d.quoteTotalPrice || 0),
          quoteDeliveryCost: Number(d.quoteDeliveryCost || 0),
          quoteValidUntil: String(d.quoteValidUntil || ''),
          quoteNotes: String(d.quoteNotes || ''),
          quoteSentAt: String(d.quoteSentAt || ''),
          quoteSentByName: String(d.quoteSentByName || ''),
          clientActionType: (d.clientActionType as '' | 'accepted' | 'revision_requested') || '',
          clientActionNote: String(d.clientActionNote || ''),
          clientActionAt: String(d.clientActionAt || ''),
          createdAtText: formatTs(d.createdAt),
          updatedAtText: formatTs(d.updatedAt),
          createdAtMs: d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : undefined,
          updatedAtMs: d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : undefined,
        };
      });
      onOrders(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeOrderInternalTimeline(
  orderId: string | null,
  enabled: boolean,
  onEvents: (events: OrderEvent[]) => void
): () => void {
  if (!enabled || !orderId) return () => {};
  const path = `orders/${orderId}/timeline`;
  const q = query(
    collection(db, path),
    where('orderId', '==', orderId),
    orderBy('createdAt', 'asc'),
    limit(50)
  );

  return onSnapshot(
    q,
    (snap) => {
      const events = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          orderId: String(d.orderId || orderId),
          status: String(d.status || ''),
          titleAr: String(d.titleAr || ''),
          detailsAr: String(d.detailsAr || ''),
          actorName: String(d.actorName || ''),
          actorRole: (d.actorRole as OrderEvent['actorRole']) || 'system',
          createdAtText: formatTs(d.createdAt),
        };
      });
      onEvents(events);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function assignOrderToRep(
  order: WholesaleOrder,
  repId: string,
  repName: string,
  actor: SalesUser
): Promise<void> {
  const orderRef = doc(db, 'orders', order.trackingNumber);
  const trackingRef = doc(db, 'order_tracking', order.trackingNumber);
  const eventId = makeEventId('ev_assign');
  const orderTimelineRef = doc(db, 'orders', order.trackingNumber, 'timeline', eventId);
  const trackingTimelineRef = doc(db, 'order_tracking', order.trackingNumber, 'timeline', eventId);

  const nextStatus: OrderStatus = order.status === 'new' ? 'pricing' : order.status;
  const safeRepName = clip(repName, FIELD_LIMITS.displayNameMax);

  const batch = writeBatch(db);
  batch.update(orderRef, {
    assignedRepId: clip(repId, 128),
    assignedRepName: safeRepName,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(trackingRef, {
    assignedRepName: safeRepName,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  const ev = {
    orderId: order.trackingNumber,
    status: nextStatus,
    titleAr: 'إسناد الطلب إلى مندوب المبيعات',
    detailsAr: clip(`تم إسناد متابعة الطلب والتسعير إلى: ${safeRepName}.`, FIELD_LIMITS.detailsArMax),
    actorName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    actorRole: actor.role,
    createdAt: serverTimestamp(),
  };

  batch.set(orderTimelineRef, ev);
  batch.set(trackingTimelineRef, ev);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.trackingNumber}`);
  }
}

export async function sendOfficialQuotation(
  order: WholesaleOrder,
  quoteTotalPrice: number,
  quoteDeliveryCost: number,
  quoteValidUntil: string,
  quoteNotes: string,
  actor: SalesUser
): Promise<void> {
  const orderRef = doc(db, 'orders', order.trackingNumber);
  const trackingRef = doc(db, 'order_tracking', order.trackingNumber);
  const eventId = makeEventId('ev_quote');
  const orderTimelineRef = doc(db, 'orders', order.trackingNumber, 'timeline', eventId);
  const trackingTimelineRef = doc(db, 'order_tracking', order.trackingNumber, 'timeline', eventId);

  const sentAtText = new Date().toLocaleString('ar-SY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const repId = order.assignedRepId || actor.uid;
  const repName = order.assignedRepName || actor.displayName;

  const batch = writeBatch(db);
  batch.update(orderRef, {
    status: 'awaiting_approval',
    assignedRepId: clip(repId, 128),
    assignedRepName: clip(repName, FIELD_LIMITS.displayNameMax),
    quoteTotalPrice: Math.max(0, Math.round(quoteTotalPrice)),
    quoteDeliveryCost: Math.max(0, Math.round(quoteDeliveryCost)),
    quoteValidUntil: clip(quoteValidUntil, FIELD_LIMITS.quoteValidUntilMax),
    quoteNotes: clip(quoteNotes, FIELD_LIMITS.quoteNotesMax),
    quoteSentAt: clip(sentAtText, 60),
    quoteSentByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    updatedAt: serverTimestamp(),
  });

  batch.update(trackingRef, {
    status: 'awaiting_approval',
    assignedRepName: clip(repName, FIELD_LIMITS.displayNameMax),
    quoteTotalPrice: Math.max(0, Math.round(quoteTotalPrice)),
    quoteDeliveryCost: Math.max(0, Math.round(quoteDeliveryCost)),
    quoteValidUntil: clip(quoteValidUntil, FIELD_LIMITS.quoteValidUntilMax),
    quoteNotes: clip(quoteNotes, FIELD_LIMITS.quoteNotesMax),
    quoteSentAt: clip(sentAtText, 60),
    quoteSentByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    updatedAt: serverTimestamp(),
  });

  const ev = {
    orderId: order.trackingNumber,
    status: 'awaiting_approval',
    titleAr: 'إصدار وإرسال عرض السعر الرسمي',
    detailsAr: clip(
      `الإجمالي: ${Math.round(quoteTotalPrice).toLocaleString('en-US')} ل.س (شاملاً توصيل ${Math.round(quoteDeliveryCost).toLocaleString('en-US')} ل.س) · صالح حتى ${quoteValidUntil}.`,
      FIELD_LIMITS.detailsArMax
    ),
    actorName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    actorRole: actor.role,
    createdAt: serverTimestamp(),
  };

  batch.set(orderTimelineRef, ev);
  batch.set(trackingTimelineRef, ev);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.trackingNumber}`);
  }
}

export async function updateOrderWorkflowStatus(
  order: WholesaleOrder,
  newStatus: OrderStatus,
  titleAr: string,
  detailsAr: string,
  actor: SalesUser
): Promise<void> {
  const orderRef = doc(db, 'orders', order.trackingNumber);
  const trackingRef = doc(db, 'order_tracking', order.trackingNumber);
  const eventId = makeEventId('ev_status');
  const orderTimelineRef = doc(db, 'orders', order.trackingNumber, 'timeline', eventId);
  const trackingTimelineRef = doc(db, 'order_tracking', order.trackingNumber, 'timeline', eventId);

  const batch = writeBatch(db);
  batch.update(orderRef, {
    status: newStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(trackingRef, {
    status: newStatus,
    updatedAt: serverTimestamp(),
  });

  const ev = {
    orderId: order.trackingNumber,
    status: newStatus,
    titleAr: clip(titleAr, FIELD_LIMITS.titleArMax),
    detailsAr: clip(detailsAr, FIELD_LIMITS.detailsArMax),
    actorName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    actorRole: actor.role,
    createdAt: serverTimestamp(),
  };

  batch.set(orderTimelineRef, ev);
  batch.set(trackingTimelineRef, ev);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.trackingNumber}`);
  }
}

// --- Ops Pricing & Audit Log ---

export async function updateFuelPriceWithAudit(
  current: FuelPrice,
  nextPricePerLiter: number,
  nextMinLiters: number,
  nextDeliveryFee: number,
  nextEmergencyFee: number,
  reason: string,
  supervisor: SalesUser
): Promise<void> {
  const priceRef = doc(db, 'fuel_prices', current.fuelType);
  const logId = makeEventId(`log_${current.fuelType}`);
  const logRef = doc(db, 'price_audit_logs', logId);

  const batch = writeBatch(db);

  batch.set(priceRef, {
    fuelType: current.fuelType,
    nameAr: clip(current.nameAr, FIELD_LIMITS.fuelNameArMax),
    unitLabel: clip(current.unitLabel, FIELD_LIMITS.unitLabelMax),
    basePricePerLiter: Math.max(1, Math.round(nextPricePerLiter)),
    minWholesaleLiters: Math.min(100000, Math.max(100, Math.round(nextMinLiters))),
    emergencyFeeSyp: Math.max(0, Math.round(nextEmergencyFee)),
    deliveryBaseFeeSyp: Math.max(0, Math.round(nextDeliveryFee)),
    updatedByUid: supervisor.uid,
    updatedByName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
    updatedByEmail: clip(supervisor.email, FIELD_LIMITS.emailMax),
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    fuelType: current.fuelType,
    fuelNameAr: clip(current.nameAr, FIELD_LIMITS.fuelNameArMax),
    previousPrice: current.basePricePerLiter,
    newPrice: Math.max(1, Math.round(nextPricePerLiter)),
    previousEmergencyFee: current.emergencyFeeSyp,
    newEmergencyFee: Math.max(0, Math.round(nextEmergencyFee)),
    previousDeliveryFee: current.deliveryBaseFeeSyp,
    newDeliveryFee: Math.max(0, Math.round(nextDeliveryFee)),
    reason: clip(reason || 'تحديث تسعيرة التشغيل', FIELD_LIMITS.reasonMax),
    changedByUid: supervisor.uid,
    changedByName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
    changedByEmail: clip(supervisor.email, FIELD_LIMITS.emailMax),
    changedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `fuel_prices/${current.fuelType}`);
  }
}

export function subscribePriceAuditLogs(
  enabled: boolean,
  onLogs: (logs: PriceAuditLog[]) => void
): () => void {
  if (!enabled) return () => {};
  const path = 'price_audit_logs';
  const q = query(
    collection(db, path),
    where('fuelType', 'in', ['mazot', 'gas90', 'gas95']),
    orderBy('changedAt', 'desc'),
    limit(50)
  );

  return onSnapshot(
    q,
    (snap) => {
      const logs: PriceAuditLog[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          fuelType: (d.fuelType as FuelType) || 'mazot',
          fuelNameAr: String(d.fuelNameAr || ''),
          previousPrice: Number(d.previousPrice || 0),
          newPrice: Number(d.newPrice || 0),
          previousEmergencyFee: Number(d.previousEmergencyFee || 0),
          newEmergencyFee: Number(d.newEmergencyFee || 0),
          previousDeliveryFee: Number(d.previousDeliveryFee || 0),
          newDeliveryFee: Number(d.newDeliveryFee || 0),
          reason: String(d.reason || ''),
          changedByUid: String(d.changedByUid || ''),
          changedByName: String(d.changedByName || ''),
          changedByEmail: String(d.changedByEmail || ''),
          changedAtText: formatTs(d.changedAt),
        };
      });
      onLogs(logs);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

// --- Sales Team Management ---

export function subscribeSalesTeam(
  enabled: boolean,
  isSupervisorUser: boolean,
  onTeam: (users: SalesUser[], invites: SalesInvite[]) => void
): () => void {
  if (!enabled) return () => {};

  let users: SalesUser[] = [];
  let invites: SalesInvite[] = [];
  const emit = () => onTeam(users, invites);

  const usersQ = query(
    collection(db, 'sales_users'),
    where('role', 'in', ['supervisor', 'sales_rep']),
    limit(50)
  );
  const unsubUsers = onSnapshot(
    usersQ,
    (snap) => {
      users = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: String(d.uid || docSnap.id),
          displayName: String(d.displayName || ''),
          email: String(d.email || ''),
          role: (d.role as SalesRole) || 'sales_rep',
          region: String(d.region || ''),
          phone: String(d.phone || ''),
          active: Boolean(d.active),
          createdAtText: formatTs(d.createdAt),
        };
      });
      emit();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'sales_users');
    }
  );

  let unsubInvites = () => {};
  if (isSupervisorUser) {
    const invQ = query(
      collection(db, 'sales_invites'),
      where('role', 'in', ['supervisor', 'sales_rep']),
      limit(50)
    );
    unsubInvites = onSnapshot(
      invQ,
      (snap) => {
        invites = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            email: String(d.email || docSnap.id),
            displayName: String(d.displayName || ''),
            role: (d.role as SalesRole) || 'sales_rep',
            region: String(d.region || ''),
            phone: String(d.phone || ''),
            active: Boolean(d.active),
            createdByUid: String(d.createdByUid || ''),
            createdAtText: formatTs(d.createdAt),
          };
        });
        emit();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'sales_invites');
      }
    );
  }

  return () => {
    unsubUsers();
    unsubInvites();
  };
}

export async function inviteSalesMember(
  email: string,
  displayName: string,
  role: SalesRole,
  region: string,
  phone: string,
  supervisor: SalesUser
): Promise<void> {
  const emailLower = clip(email.toLowerCase(), FIELD_LIMITS.emailMax);
  const inviteRef = doc(db, 'sales_invites', emailLower);
  try {
    await setDoc(inviteRef, {
      email: emailLower,
      displayName: clip(displayName, FIELD_LIMITS.displayNameMax),
      role,
      region: clip(region, FIELD_LIMITS.regionMax),
      phone: clip(phone, FIELD_LIMITS.customerPhoneMax),
      active: true,
      createdByUid: supervisor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sales_invites/${emailLower}`);
  }
}

export async function toggleSalesUserActive(user: SalesUser): Promise<void> {
  const userRef = doc(db, 'sales_users', user.uid);
  const batch = writeBatch(db);
  batch.update(userRef, {
    active: !user.active,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sales_users/${user.uid}`);
  }
}

export async function removeSalesInvite(email: string): Promise<void> {
  const emailLower = email.trim().toLowerCase();
  try {
    await deleteDoc(doc(db, 'sales_invites', emailLower));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sales_invites/${emailLower}`);
  }
}

export async function seedInitialWorkspaceData(supervisor: SalesUser): Promise<void> {
  const existingPrices = await getDocs(
    query(collection(db, 'fuel_prices'), where('fuelType', 'in', ['mazot', 'gas90', 'gas95']), limit(5))
  );

  const batch = writeBatch(db);
  if (existingPrices.empty) {
    (['mazot', 'gas90', 'gas95'] as FuelType[]).forEach((fType) => {
      const def = DEFAULT_FUEL_PRICES[fType];
      batch.set(doc(db, 'fuel_prices', fType), {
        fuelType: def.fuelType,
        nameAr: def.nameAr,
        unitLabel: def.unitLabel,
        basePricePerLiter: def.basePricePerLiter,
        minWholesaleLiters: def.minWholesaleLiters,
        emergencyFeeSyp: def.emergencyFeeSyp,
        deliveryBaseFeeSyp: def.deliveryBaseFeeSyp,
        updatedByUid: supervisor.uid,
        updatedByName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
        updatedByEmail: clip(supervisor.email, FIELD_LIMITS.emailMax),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Seed 2 realistic sample orders only if orders collection is empty
  const existingOrders = await getDocs(
    query(collection(db, 'orders'), where('orderType', 'in', ['wholesale', 'emergency']), limit(2))
  );

  if (existingOrders.empty) {
    const sample1Id = 'WR-26-10421';
    const sample2Id = 'WR-26-10422';

    batch.set(doc(db, 'orders', sample1Id), {
      trackingNumber: sample1Id,
      orderType: 'wholesale',
      fuelType: 'mazot',
      fuelNameAr: 'مازوت صناعي وتدفئة',
      quantityLiters: 15000,
      city: 'ريف دمشق — عدرا الصناعية',
      address: 'المنطقة الصناعية بعدرا · القطاع 4 · معمل النسيج الحديث',
      lat: 33.6214,
      lng: 36.5122,
      requestedDeliveryAt: '2026-12-26 09:00',
      emergencyUrgency: 'standard',
      customerName: 'م. سامر الحمصي',
      customerCompany: 'شركة الشام للصناعات الغذائية',
      customerPhone: '+963 944 512 880',
      customerNotes: 'يرجى التنسيق مع بوابة المستودع الشرقي قبل الوصول بـ 30 دقيقة.',
      otpVerified: true,
      basePriceSnapshot: 11800,
      estimatedSubtotal: 177350000,
      status: 'awaiting_approval',
      assignedRepId: supervisor.uid,
      assignedRepName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
      quoteTotalPrice: 177800000,
      quoteDeliveryCost: 800000,
      quoteValidUntil: '2026-12-25 18:00',
      quoteNotes: 'شامل التفريغ بالعداد المعاير والتوصيل إلى عدرا الصناعية.',
      quoteSentAt: 'اليوم 10:15 ص',
      quoteSentByName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
      clientActionType: '',
      clientActionNote: '',
      clientActionAt: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'order_tracking', sample1Id), {
      trackingNumber: sample1Id,
      orderType: 'wholesale',
      fuelType: 'mazot',
      fuelNameAr: 'مازوت صناعي وتدفئة',
      quantityLiters: 15000,
      city: 'ريف دمشق — عدرا الصناعية',
      requestedDeliveryAt: '2026-12-26 09:00',
      emergencyUrgency: 'standard',
      customerDisplayLabel: 'شركة الشام للصناعات الغذائية',
      basePriceSnapshot: 11800,
      estimatedSubtotal: 177350000,
      status: 'awaiting_approval',
      assignedRepName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
      quoteTotalPrice: 177800000,
      quoteDeliveryCost: 800000,
      quoteValidUntil: '2026-12-25 18:00',
      quoteNotes: 'شامل التفريغ بالعداد المعاير والتوصيل إلى عدرا الصناعية.',
      quoteSentAt: 'اليوم 10:15 ص',
      quoteSentByName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
      clientActionType: '',
      clientActionNote: '',
      clientActionAt: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const ev1 = {
      orderId: sample1Id,
      status: 'awaiting_approval',
      titleAr: 'إصدار وإرسال عرض السعر الرسمي',
      detailsAr: 'تم تجهيز العرض الرسمي بقيمة 177,800,000 ل.س وبانتظار موافقة العميل الرقمية.',
      actorName: clip(supervisor.displayName, FIELD_LIMITS.displayNameMax),
      actorRole: 'supervisor',
      createdAt: serverTimestamp(),
    };
    batch.set(doc(db, 'orders', sample1Id, 'timeline', 'ev_seed_1'), ev1);
    batch.set(doc(db, 'order_tracking', sample1Id, 'timeline', 'ev_seed_1'), ev1);

    batch.set(doc(db, 'orders', sample2Id), {
      trackingNumber: sample2Id,
      orderType: 'emergency',
      fuelType: 'mazot',
      fuelNameAr: 'مازوت صناعي وتدفئة',
      quantityLiters: 5000,
      city: 'دمشق',
      address: 'المزة أوتوستراد · مولدات التغذية الاحتياطية — مجمع البتراء',
      lat: 33.5042,
      lng: 36.2512,
      requestedDeliveryAt: 'فوري خلال ساعتين',
      emergencyUrgency: 'immediate_2h',
      customerName: 'خالد العبدالله',
      customerCompany: 'مستشفى المواساة التخصصي',
      customerPhone: '+963 933 219 405',
      customerNotes: 'نفاد وشيك في خزان المولدات — أولوية قصوى.',
      otpVerified: true,
      basePriceSnapshot: 11800,
      estimatedSubtotal: 59800000,
      status: 'new',
      assignedRepId: '',
      assignedRepName: '',
      quoteTotalPrice: 0,
      quoteDeliveryCost: 0,
      quoteValidUntil: '',
      quoteNotes: '',
      quoteSentAt: '',
      quoteSentByName: '',
      clientActionType: '',
      clientActionNote: '',
      clientActionAt: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'order_tracking', sample2Id), {
      trackingNumber: sample2Id,
      orderType: 'emergency',
      fuelType: 'mazot',
      fuelNameAr: 'مازوت صناعي وتدفئة',
      quantityLiters: 5000,
      city: 'دمشق',
      requestedDeliveryAt: 'فوري خلال ساعتين',
      emergencyUrgency: 'immediate_2h',
      customerDisplayLabel: 'مستشفى المواساة التخصصي',
      basePriceSnapshot: 11800,
      estimatedSubtotal: 59800000,
      status: 'new',
      assignedRepName: '',
      quoteTotalPrice: 0,
      quoteDeliveryCost: 0,
      quoteValidUntil: '',
      quoteNotes: '',
      quoteSentAt: '',
      quoteSentByName: '',
      clientActionType: '',
      clientActionNote: '',
      clientActionAt: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const ev2 = {
      orderId: sample2Id,
      status: 'new',
      titleAr: 'تسجيل طلب صهريج فوري (مسار سريع)',
      detailsAr: 'طلب توريد فوري 5,000 لتر مازوت في دمشق — بانتظار الإسناد والتسعير السريع.',
      actorName: 'خالد العبدالله',
      actorRole: 'client',
      createdAt: serverTimestamp(),
    };
    batch.set(doc(db, 'orders', sample2Id, 'timeline', 'ev_seed_2'), ev2);
    batch.set(doc(db, 'order_tracking', sample2Id, 'timeline', 'ev_seed_2'), ev2);
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedInitialWorkspaceData');
  }
}

// --- Shared Sales Order Follow-Up Reminders ---

export function subscribeOrderReminders(
  enabled: boolean,
  onReminders: (reminders: OrderReminder[]) => void
): () => void {
  if (!enabled) return () => {};
  const path = 'order_reminders';
  const q = query(
    collection(db, path),
    where('priority', 'in', ['high', 'normal']),
    orderBy('createdAt', 'desc'),
    limit(100)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: OrderReminder[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          orderId: String(d.orderId || ''),
          customerLabel: String(d.customerLabel || ''),
          dueAt: String(d.dueAt || ''),
          note: String(d.note || ''),
          priority: d.priority === 'high' ? 'high' : 'normal',
          done: Boolean(d.done),
          assignedRepName: String(d.assignedRepName || ''),
          createdByUid: String(d.createdByUid || ''),
          createdByName: String(d.createdByName || ''),
          createdAtText: formatTs(d.createdAt),
        };
      });
      onReminders(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function createOrderReminder(
  order: WholesaleOrder,
  dueAt: string,
  note: string,
  priority: 'high' | 'normal',
  actor: SalesUser
): Promise<void> {
  const reminderId = makeEventId('rem');
  const ref = doc(db, 'order_reminders', reminderId);
  const label = clip(order.customerCompany || order.customerName, FIELD_LIMITS.customerCompanyMax);

  try {
    await setDoc(ref, {
      orderId: order.trackingNumber,
      customerLabel: label,
      dueAt: clip(dueAt, 40),
      note: clip(note, FIELD_LIMITS.reminderNoteMax),
      priority,
      done: false,
      assignedRepName: clip(order.assignedRepName || actor.displayName, FIELD_LIMITS.displayNameMax),
      createdByUid: actor.uid,
      createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `order_reminders/${reminderId}`);
  }
}

export async function toggleOrderReminderDone(reminder: OrderReminder): Promise<void> {
  const ref = doc(db, 'order_reminders', reminder.id);
  const batch = writeBatch(db);
  batch.update(ref, {
    done: !reminder.done,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `order_reminders/${reminder.id}`);
  }
}

export async function deleteOrderReminder(reminderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'order_reminders', reminderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `order_reminders/${reminderId}`);
  }
}

// --- Automated Fuel Cards & Customer Electronic Wallets (Supervisor write, Sales read) ---

export function subscribeCustomerCards(
  enabled: boolean,
  onCards: (cards: CustomerCard[]) => void
): () => void {
  if (!enabled) return () => {};
  const path = 'customer_cards';
  const q = query(
    collection(db, path),
    where('status', 'in', ['active', 'frozen', 'suspended']),
    orderBy('updatedAt', 'desc'),
    limit(150)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: CustomerCard[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          cardNumber: String(d.cardNumber || docSnap.id),
          customerName: String(d.customerName || ''),
          customerCompany: String(d.customerCompany || ''),
          customerPhone: String(d.customerPhone || ''),
          city: String(d.city || ''),
          walletType: (d.walletType as WalletType) || 'prepaid_cash',
          allowedFuelTypes: (d.allowedFuelTypes as AllowedFuelScope) || 'all',
          status: (d.status as CardStatus) || 'active',
          balanceSyp: Number(d.balanceSyp || 0),
          reservedSyp: Number(d.reservedSyp || 0),
          creditLimitSyp: Number(d.creditLimitSyp || 0),
          literBalance: Number(d.literBalance || 0),
          notes: String(d.notes || ''),
          createdByUid: String(d.createdByUid || ''),
          createdByName: String(d.createdByName || ''),
          createdAtText: formatTs(d.createdAt),
          updatedAtText: formatTs(d.updatedAt),
        };
      });
      onCards(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeWalletTransactions(
  enabled: boolean,
  onTxs: (txs: WalletTransaction[]) => void
): () => void {
  if (!enabled) return () => {};
  const path = 'wallet_transactions';
  const q = query(
    collection(db, path),
    where('txType', 'in', ['topup', 'hold', 'settle', 'release', 'refund', 'adjustment']),
    orderBy('createdAt', 'desc'),
    limit(200)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: WalletTransaction[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          cardNumber: String(d.cardNumber || ''),
          customerLabel: String(d.customerLabel || ''),
          txType: (d.txType as WalletTxType) || 'topup',
          amountSyp: Number(d.amountSyp || 0),
          liters: Number(d.liters || 0),
          balanceBeforeSyp: Number(d.balanceBeforeSyp || 0),
          balanceAfterSyp: Number(d.balanceAfterSyp || 0),
          reservedBeforeSyp: Number(d.reservedBeforeSyp || 0),
          reservedAfterSyp: Number(d.reservedAfterSyp || 0),
          orderRef: String(d.orderRef || ''),
          invoiceRef: String(d.invoiceRef || ''),
          paymentMethod: String(d.paymentMethod || ''),
          note: String(d.note || ''),
          createdByUid: String(d.createdByUid || ''),
          createdByName: String(d.createdByName || ''),
          createdAtText: formatTs(d.createdAt),
        };
      });
      onTxs(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export interface CreateCustomerCardInput {
  customerName: string;
  customerCompany: string;
  customerPhone: string;
  city: string;
  walletType: WalletType;
  allowedFuelTypes: AllowedFuelScope;
  initialBalanceSyp: number;
  creditLimitSyp: number;
  initialLiters: number;
  notes: string;
  invoiceRef: string;
  paymentMethod: string;
}

export async function createCustomerCard(
  input: CreateCustomerCardInput,
  actor: SalesUser
): Promise<string> {
  const cardNumber = generateCardNumber();
  const cardRef = doc(db, 'customer_cards', cardNumber);
  const safeBalance = Math.max(0, Math.round(input.initialBalanceSyp || 0));
  const safeCredit = Math.max(0, Math.round(input.creditLimitSyp || 0));
  const safeLiters = Math.max(0, Math.round(input.initialLiters || 0));
  const customerLabel = clip(
    input.customerCompany || input.customerName,
    FIELD_LIMITS.customerCompanyMax
  );

  const batch = writeBatch(db);
  batch.set(cardRef, {
    cardNumber,
    customerName: clip(input.customerName, FIELD_LIMITS.customerNameMax),
    customerCompany: clip(input.customerCompany, FIELD_LIMITS.customerCompanyMax),
    customerPhone: clip(input.customerPhone, FIELD_LIMITS.customerPhoneMax),
    city: clip(input.city, FIELD_LIMITS.cityMax),
    walletType: input.walletType,
    allowedFuelTypes: input.allowedFuelTypes,
    status: 'active',
    balanceSyp: safeBalance,
    reservedSyp: 0,
    creditLimitSyp: safeCredit,
    literBalance: safeLiters,
    notes: clip(input.notes, FIELD_LIMITS.cardNotesMax),
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (safeBalance > 0 || safeLiters > 0 || safeCredit > 0) {
    const txId = makeEventId('wtx_init');
    batch.set(doc(db, 'wallet_transactions', txId), {
      cardNumber,
      customerLabel,
      txType: 'topup',
      amountSyp: safeBalance,
      liters: safeLiters,
      balanceBeforeSyp: 0,
      balanceAfterSyp: safeBalance,
      reservedBeforeSyp: 0,
      reservedAfterSyp: 0,
      orderRef: '',
      invoiceRef: clip(input.invoiceRef, FIELD_LIMITS.invoiceRefMax),
      paymentMethod: clip(input.paymentMethod || 'bank_transfer', 40),
      note: clip(
        input.walletType === 'credit_limit' && safeBalance === 0
          ? `إصدار بطاقة بسقف ائتماني ${safeCredit.toLocaleString('en-US')} ل.س`
          : 'رصيد افتتاحي عند إصدار البطاقة الإلكترونية',
        FIELD_LIMITS.txNoteMax
      ),
      createdByUid: actor.uid,
      createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return cardNumber;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customer_cards/${cardNumber}`);
  }
}

export async function setCustomerCardStatus(
  card: CustomerCard,
  nextStatus: CardStatus,
  reason: string,
  actor: SalesUser
): Promise<void> {
  const cardRef = doc(db, 'customer_cards', card.cardNumber);
  const txId = makeEventId('wtx_status');
  const customerLabel = clip(
    card.customerCompany || card.customerName,
    FIELD_LIMITS.customerCompanyMax
  );
  const statusAr =
    nextStatus === 'active'
      ? 'إعادة تفعيل البطاقة'
      : nextStatus === 'frozen'
      ? 'تجميد البطاقة مؤقتاً'
      : 'إيقاف البطاقة';

  const batch = writeBatch(db);
  batch.update(cardRef, {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallet_transactions', txId), {
    cardNumber: card.cardNumber,
    customerLabel,
    txType: 'adjustment',
    amountSyp: 0,
    liters: 0,
    balanceBeforeSyp: card.balanceSyp,
    balanceAfterSyp: card.balanceSyp,
    reservedBeforeSyp: card.reservedSyp,
    reservedAfterSyp: card.reservedSyp,
    orderRef: '',
    invoiceRef: '',
    paymentMethod: 'adjustment',
    note: clip(`${statusAr}${reason ? ` — ${reason}` : ''}`, FIELD_LIMITS.txNoteMax),
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customer_cards/${card.cardNumber}`);
  }
}

export interface WalletOperationInput {
  card: CustomerCard;
  txType: 'topup' | 'hold' | 'settle' | 'release' | 'refund';
  amountSyp: number;
  liters?: number;
  orderRef?: string;
  invoiceRef?: string;
  paymentMethod?: string;
  note?: string;
  heldAmountForOrder?: number;
}

export async function executeWalletOperation(
  input: WalletOperationInput,
  actor: SalesUser
): Promise<void> {
  const { card, txType } = input;
  const amount = Math.max(0, Math.round(input.amountSyp || 0));
  const litersDelta = Math.max(0, Math.round(input.liters || 0));

  let nextBalance = card.balanceSyp;
  let nextReserved = card.reservedSyp;
  let nextLiters = card.literBalance;
  let effectiveNote = input.note || '';
  let defaultPaymentMethod = input.paymentMethod || 'bank_transfer';

  if (txType === 'topup') {
    nextBalance = card.balanceSyp + amount;
    nextLiters = card.literBalance + litersDelta;
    if (!effectiveNote) effectiveNote = 'شحن رصيد للمحفظة الإلكترونية';
  } else if (txType === 'hold') {
    if (card.status !== 'active') {
      throw new Error('البطاقة غير نشطة حالياً ولا يمكن الحجز منها.');
    }
    const maxSpendable =
      card.walletType === 'credit_limit'
        ? card.balanceSyp + card.creditLimitSyp
        : card.balanceSyp;
    if (amount <= 0 || amount > maxSpendable) {
      throw new Error('الرصيد المتاح في البطاقة لا يكفي لحجز هذا المبلغ.');
    }
    nextBalance = Math.max(0, card.balanceSyp - amount);
    nextReserved = card.reservedSyp + amount;
    defaultPaymentMethod = 'order_hold';
    if (!effectiveNote) effectiveNote = `حجز مالي لتغطية الطلب ${input.orderRef || ''}`.trim();
  } else if (txType === 'settle') {
    const heldBase = Math.max(0, Math.round(input.heldAmountForOrder || amount));
    if (card.reservedSyp < heldBase) {
      throw new Error('قيمة الحجز المدخلة أكبر من الرصيد المحجوز الحالي.');
    }
    const refundDiff = Math.max(0, heldBase - amount);
    nextReserved = Math.max(0, card.reservedSyp - heldBase);
    nextBalance = card.balanceSyp + refundDiff;
    nextLiters = Math.max(0, card.literBalance - litersDelta);
    defaultPaymentMethod = 'order_settle';
    if (!effectiveNote) {
      effectiveNote =
        refundDiff > 0
          ? `تسوية تنفيذ فعلي وإعادة فرق ${refundDiff.toLocaleString('en-US')} ل.س للمحفظة`
          : `تسوية نهائية للطلب ${input.orderRef || ''}`.trim();
    }
  } else if (txType === 'release') {
    if (amount <= 0 || amount > card.reservedSyp) {
      throw new Error('المبلغ المطلوب تحريره يتجاوز الرصيد المحجوز.');
    }
    nextReserved = card.reservedSyp - amount;
    nextBalance = card.balanceSyp + amount;
    defaultPaymentMethod = 'order_release';
    if (!effectiveNote) effectiveNote = `تحرير حجز الطلب ${input.orderRef || ''}`.trim();
  } else if (txType === 'refund') {
    nextBalance = card.balanceSyp + amount;
    nextLiters = card.literBalance + litersDelta;
    defaultPaymentMethod = input.paymentMethod || 'adjustment';
    if (!effectiveNote) effectiveNote = 'استرداد رصيد إلى المحفظة الإلكترونية';
  }

  const cardRef = doc(db, 'customer_cards', card.cardNumber);
  const txId = makeEventId(`wtx_${txType}`);
  const customerLabel = clip(
    card.customerCompany || card.customerName,
    FIELD_LIMITS.customerCompanyMax
  );

  const batch = writeBatch(db);
  batch.update(cardRef, {
    balanceSyp: nextBalance,
    reservedSyp: nextReserved,
    literBalance: nextLiters,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'wallet_transactions', txId), {
    cardNumber: card.cardNumber,
    customerLabel,
    txType,
    amountSyp: amount,
    liters: litersDelta,
    balanceBeforeSyp: card.balanceSyp,
    balanceAfterSyp: nextBalance,
    reservedBeforeSyp: card.reservedSyp,
    reservedAfterSyp: nextReserved,
    orderRef: clip(input.orderRef || '', 20),
    invoiceRef: clip(input.invoiceRef || '', FIELD_LIMITS.invoiceRefMax),
    paymentMethod: clip(defaultPaymentMethod, 40),
    note: clip(effectiveNote, FIELD_LIMITS.txNoteMax),
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wallet_transactions/${txId}`);
  }
}

export async function seedSampleCustomerCards(actor: SalesUser): Promise<void> {
  if (actor.role !== 'supervisor') return;
  const year = new Date().getFullYear().toString().slice(-2);
  const c1 = `TC-${year}-10101`;
  const c2 = `TC-${year}-10102`;
  const c3 = `TC-${year}-10103`;

  const existingSnap = await getDoc(doc(db, 'customer_cards', c1));
  if (existingSnap.exists()) return;

  const batch = writeBatch(db);

  batch.set(doc(db, 'customer_cards', c1), {
    cardNumber: c1,
    customerName: 'خالد العبدالله',
    customerCompany: 'مستشفى المواساة التخصصي',
    customerPhone: '+963944001122',
    city: 'دمشق',
    walletType: 'prepaid_cash',
    allowedFuelTypes: 'mazot',
    status: 'active',
    balanceSyp: 85000000,
    reservedSyp: 0,
    creditLimitSyp: 0,
    literBalance: 0,
    notes: 'بطاقة مسبقة الدفع خاصة بمولدات الطابق الأرضي — أولوية توريد فوري.',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallet_transactions', 'wtx_seed_c1'), {
    cardNumber: c1,
    customerLabel: 'مستشفى المواساة التخصصي',
    txType: 'topup',
    amountSyp: 85000000,
    liters: 0,
    balanceBeforeSyp: 0,
    balanceAfterSyp: 85000000,
    reservedBeforeSyp: 0,
    reservedAfterSyp: 0,
    orderRef: '',
    invoiceRef: 'INV-2026-0412',
    paymentMethod: 'bank_transfer',
    note: 'إيداع بنكي افتتاحي — رصيد محفظة المستشفى',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'customer_cards', c2), {
    cardNumber: c2,
    customerName: 'م. سامر الحسن',
    customerCompany: 'معمل النور للصناعات الغذائية',
    customerPhone: '+963933552211',
    city: 'ريف دمشق — عدرا الصناعية',
    walletType: 'credit_limit',
    allowedFuelTypes: 'all',
    status: 'active',
    balanceSyp: 140000000,
    reservedSyp: 118350000,
    creditLimitSyp: 200000000,
    literBalance: 0,
    notes: 'حساب فئة أولى مع سقف ائتماني متجدد شهرياً.',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallet_transactions', 'wtx_seed_c2'), {
    cardNumber: c2,
    customerLabel: 'معمل النور للصناعات الغذائية',
    txType: 'topup',
    amountSyp: 140000000,
    liters: 0,
    balanceBeforeSyp: 0,
    balanceAfterSyp: 140000000,
    reservedBeforeSyp: 0,
    reservedAfterSyp: 0,
    orderRef: '',
    invoiceRef: 'INV-2026-0419',
    paymentMethod: 'cheque',
    note: 'دفعة تغطية مالية + تفعيل سقف ائتماني ٢٠٠ مليون ل.س',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'customer_cards', c3), {
    cardNumber: c3,
    customerName: 'أحمد الخطيب',
    customerCompany: 'أسطول الشرق للنقل البري',
    customerPhone: '+963955778899',
    city: 'حمص — حسياء الصناعية',
    walletType: 'liter_quota',
    allowedFuelTypes: 'mazot',
    status: 'active',
    balanceSyp: 0,
    reservedSyp: 0,
    creditLimitSyp: 0,
    literBalance: 25000,
    notes: 'حصة تعاقدية مسبقة التثبيت — ٢٥,٠٠٠ لتر مازوت للأسطول.',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallet_transactions', 'wtx_seed_c3'), {
    cardNumber: c3,
    customerLabel: 'أسطول الشرق للنقل البري',
    txType: 'topup',
    amountSyp: 0,
    liters: 25000,
    balanceBeforeSyp: 0,
    balanceAfterSyp: 0,
    reservedBeforeSyp: 0,
    reservedAfterSyp: 0,
    orderRef: '',
    invoiceRef: 'QUOTA-2026-088',
    paymentMethod: 'bank_transfer',
    note: 'تخصيص حصة وقود ٢٥,٠٠٠ لتر مازوت مثبتة السعر',
    createdByUid: actor.uid,
    createdByName: clip(actor.displayName, FIELD_LIMITS.displayNameMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedSampleCustomerCards');
  }
}


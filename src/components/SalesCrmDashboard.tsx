import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Truck,
  UserCheck,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  CARD_STATUS_META,
  formatLiters,
  formatSyp,
  ORDER_STATUS_META,
  WALLET_TYPE_META,
} from '../data/taibaDefaults';
import {
  assignOrderToRep,
  createOrderReminder,
  deleteOrderReminder,
  sendOfficialQuotation,
  subscribeOrderInternalTimeline,
  toggleOrderReminderDone,
  updateOrderWorkflowStatus,
} from '../services/taibaDb';
import {
  CustomerCard,
  FIELD_LIMITS,
  FuelPrice,
  FuelType,
  OrderEvent,
  OrderReminder,
  OrderStatus,
  OrderType,
  SalesInvite,
  SalesUser,
  WholesaleOrder,
} from '../types/taiba';
import { PrintableDocumentContent } from './PrintableDocumentModal';
import { computeSmartOrderAlerts, formatElapsedAr } from '../utils/orderAlerts';
import { downloadOrdersCsv } from '../utils/exportCsv';
import {
  formatDueDeltaAr,
  parseReminderDueMs,
  playGentleChime,
  toLocalDatetimeInputValue,
  unlockReminderAudio,
} from '../utils/reminderNotifications';

interface SalesCrmDashboardProps {
  currentUser: SalesUser;
  orders: WholesaleOrder[];
  reminders: OrderReminder[];
  customerCards: CustomerCard[];
  fuelPrices: Record<FuelType, FuelPrice>;
  salesUsers: SalesUser[];
  salesInvites: SalesInvite[];
  onSeedSampleData: () => Promise<void>;
  seeding: boolean;
  onOpenPrint: (doc: PrintableDocumentContent) => void;
  initialSelectedOrderId?: string | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onJumpToCard: (cardNumber: string) => void;
}

type FilterStatus = 'all' | OrderStatus;
type FilterType = 'all' | OrderType;

export const SalesCrmDashboard: React.FC<SalesCrmDashboardProps> = ({
  currentUser,
  orders,
  reminders,
  customerCards,
  fuelPrices,
  salesUsers,
  salesInvites,
  onSeedSampleData,
  seeding,
  onOpenPrint,
  initialSelectedOrderId,
  soundEnabled,
  onToggleSound,
  onJumpToCard,
}) => {
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [typeFilter, setTypeFilter] = useState<FilterType>('all');
  const [repFilter, setRepFilter] = useState<string>('all');
  const [fuelFilter, setFuelFilter] = useState<'all' | FuelType>('all');
  const [deliveryPreset, setDeliveryPreset] = useState<'all' | 'immediate' | 'today' | 'tomorrow' | 'custom'>('all');
  const [deliveryDateFilter, setDeliveryDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    initialSelectedOrderId || null
  );
  const [timelineEvents, setTimelineEvents] = useState<OrderEvent[]>([]);

  // Follow-up reminder creation state (accurate local datetime)
  const [remDueAt, setRemDueAt] = useState<string>(() =>
    toLocalDatetimeInputValue(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [remNote, setRemNote] = useState<string>('');
  const [remPriority, setRemPriority] = useState<'high' | 'normal'>('normal');
  const [savingReminder, setSavingReminder] = useState<boolean>(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () =>
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported'
  );

  // Rep Assignment state
  const [selectedRepKey, setSelectedRepKey] = useState<string>('');
  const [assigning, setAssigning] = useState<boolean>(false);

  // Official Quotation state
  const [quoteTotalPrice, setQuoteTotalPrice] = useState<number>(0);
  const [quoteDeliveryCost, setQuoteDeliveryCost] = useState<number>(0);
  const [quoteValidUntil, setQuoteValidUntil] = useState<string>('');
  const [quoteNotes, setQuoteNotes] = useState<string>('');
  const [sendingQuote, setSendingQuote] = useState<boolean>(false);
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
  const [crmFeedback, setCrmFeedback] = useState<string | null>(null);

  const assignableReps = useMemo(() => {
    const map = new Map<string, { id: string; name: string; roleLabel: string }>();
    map.set(currentUser.uid, {
      id: currentUser.uid,
      name: currentUser.displayName,
      roleLabel: currentUser.role === 'supervisor' ? 'مشرف' : 'مندوب',
    });
    salesUsers
      .filter((u) => u.active)
      .forEach((u) => {
        map.set(u.uid, {
          id: u.uid,
          name: u.displayName,
          roleLabel: u.role === 'supervisor' ? 'مشرف' : 'مندوب',
        });
      });
    salesInvites
      .filter((inv) => inv.active)
      .forEach((inv) => {
        const existsByEmail = salesUsers.some(
          (u) => u.email.toLowerCase() === inv.email.toLowerCase()
        );
        if (!existsByEmail) {
          map.set(`invite:${inv.email}`, {
            id: `invite:${inv.email}`,
            name: inv.displayName,
            roleLabel: inv.role === 'supervisor' ? 'مشرف مدعو' : 'مندوب مدعو',
          });
        }
      });
    return Array.from(map.values());
  }, [currentUser, salesUsers, salesInvites]);

  const kpis = useMemo(() => {
    return {
      total: orders.length,
      newCount: orders.filter((o) => o.status === 'new').length,
      emergencyActive: orders.filter(
        (o) =>
          o.orderType === 'emergency' &&
          !['completed', 'rejected'].includes(o.status)
      ).length,
      awaitingApproval: orders.filter((o) => o.status === 'awaiting_approval').length,
      inProgress: orders.filter((o) =>
        ['accepted', 'in_delivery'].includes(o.status)
      ).length,
    };
  }, [orders]);

  const filterRepOptions = useMemo(() => {
    const names = new Set<string>();
    assignableReps.forEach((r) => {
      if (r.name.trim()) names.add(r.name.trim());
    });
    orders.forEach((o) => {
      if (o.assignedRepName.trim()) names.add(o.assignedRepName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [assignableReps, orders]);

  const toLocalDateStr = (d: Date): string => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStr = toLocalDateStr(new Date());
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrowStr = toLocalDateStr(tomorrowDate);

    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (typeFilter !== 'all' && o.orderType !== typeFilter) return false;

      if (repFilter === 'unassigned') {
        if (o.assignedRepName.trim()) return false;
      } else if (repFilter !== 'all') {
        if (o.assignedRepName.trim() !== repFilter) return false;
      }

      if (fuelFilter !== 'all' && o.fuelType !== fuelFilter) return false;

      const reqText = o.requestedDeliveryAt || '';
      const dateMatch = reqText.match(/(\d{4}-\d{2}-\d{2})/);
      const orderDateStr = dateMatch ? dateMatch[1] : '';

      if (deliveryPreset === 'immediate') {
        const isImmediate =
          o.orderType === 'emergency' ||
          reqText.includes('فوري') ||
          reqText.includes('ساعتين') ||
          reqText.includes('4 ساعات') ||
          reqText.includes('اليوم') ||
          orderDateStr === todayStr;
        if (!isImmediate) return false;
      } else if (deliveryPreset === 'today') {
        const isToday =
          orderDateStr === todayStr ||
          reqText.includes('اليوم') ||
          reqText.includes('فوري');
        if (!isToday) return false;
      } else if (deliveryPreset === 'tomorrow') {
        const isTomorrow =
          orderDateStr === tomorrowStr || reqText.includes('غداً');
        if (!isTomorrow) return false;
      } else if (deliveryPreset === 'custom' && deliveryDateFilter) {
        if (orderDateStr !== deliveryDateFilter) return false;
      }

      if (!q) return true;
      const hay = [
        o.trackingNumber,
        o.customerName,
        o.customerCompany,
        o.customerPhone,
        o.city,
        o.address,
        o.fuelNameAr,
        o.assignedRepName,
        o.requestedDeliveryAt,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    orders,
    statusFilter,
    typeFilter,
    repFilter,
    fuelFilter,
    deliveryPreset,
    deliveryDateFilter,
    searchQuery,
  ]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (statusFilter !== 'all') count++;
    if (typeFilter !== 'all') count++;
    if (repFilter !== 'all') count++;
    if (fuelFilter !== 'all') count++;
    if (deliveryPreset !== 'all' || deliveryDateFilter) count++;
    if (searchQuery.trim()) count++;
    return count;
  }, [
    statusFilter,
    typeFilter,
    repFilter,
    fuelFilter,
    deliveryPreset,
    deliveryDateFilter,
    searchQuery,
  ]);

  const handleResetAllFilters = () => {
    setStatusFilter('all');
    setTypeFilter('all');
    setRepFilter('all');
    setFuelFilter('all');
    setDeliveryPreset('all');
    setDeliveryDateFilter('');
    setSearchQuery('');
  };

  useEffect(() => {
    if (initialSelectedOrderId) {
      setSelectedOrderId(initialSelectedOrderId);
    }
  }, [initialSelectedOrderId]);

  const smartAlerts = useMemo(() => computeSmartOrderAlerts(orders), [orders]);

  const openRemindersCount = useMemo(
    () => reminders.filter((r) => !r.done).length,
    [reminders]
  );

  const selectedOrder = useMemo(() => {
    if (selectedOrderId) {
      const found = orders.find((o) => o.trackingNumber === selectedOrderId);
      if (found) return found;
    }
    return filteredOrders[0] || null;
  }, [orders, filteredOrders, selectedOrderId]);

  const selectedOrderReminders = useMemo(() => {
    if (!selectedOrder) return [];
    return reminders.filter((r) => r.orderId === selectedOrder.trackingNumber);
  }, [reminders, selectedOrder?.trackingNumber]);

  useEffect(() => {
    if (!selectedOrder) {
      setTimelineEvents([]);
      return;
    }
    const unsub = subscribeOrderInternalTimeline(
      selectedOrder.trackingNumber,
      true,
      (ev) => setTimelineEvents(ev)
    );
    return unsub;
  }, [selectedOrder?.trackingNumber]);

  useEffect(() => {
    if (!selectedOrder) return;
    setCrmFeedback(null);
    setSelectedRepKey(selectedOrder.assignedRepId || currentUser.uid);

    const liveFuel = fuelPrices[selectedOrder.fuelType];
    const baseDelivery =
      selectedOrder.orderType === 'emergency'
        ? liveFuel.deliveryBaseFeeSyp + liveFuel.emergencyFeeSyp
        : liveFuel.deliveryBaseFeeSyp;
    const calcTotal =
      selectedOrder.quantityLiters * liveFuel.basePricePerLiter + baseDelivery;

    setQuoteDeliveryCost(
      selectedOrder.quoteDeliveryCost > 0
        ? selectedOrder.quoteDeliveryCost
        : baseDelivery
    );
    setQuoteTotalPrice(
      selectedOrder.quoteTotalPrice > 0 ? selectedOrder.quoteTotalPrice : calcTotal
    );

    const validDefault = new Date(Date.now() + 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');
    setQuoteValidUntil(selectedOrder.quoteValidUntil || validDefault);
    setQuoteNotes(selectedOrder.quoteNotes || '');
  }, [selectedOrder?.trackingNumber]);

  const liveCalculator = useMemo(() => {
    if (!selectedOrder) return null;
    const liveFuel = fuelPrices[selectedOrder.fuelType];
    const deliveryFee =
      selectedOrder.orderType === 'emergency'
        ? liveFuel.deliveryBaseFeeSyp + liveFuel.emergencyFeeSyp
        : liveFuel.deliveryBaseFeeSyp;
    const fuelOnly = selectedOrder.quantityLiters * liveFuel.basePricePerLiter;
    return {
      pricePerLiter: liveFuel.basePricePerLiter,
      fuelOnly,
      deliveryFee,
      total: fuelOnly + deliveryFee,
    };
  }, [selectedOrder, fuelPrices]);

  const handleApplyLiveCalculator = () => {
    if (!liveCalculator) return;
    setQuoteDeliveryCost(liveCalculator.deliveryFee);
    setQuoteTotalPrice(liveCalculator.total);
  };

  const handleAssignRep = async () => {
    if (!selectedOrder) return;
    const rep = assignableReps.find((r) => r.id === selectedRepKey);
    if (!rep) return;
    setAssigning(true);
    setCrmFeedback(null);
    try {
      await assignOrderToRep(selectedOrder, rep.id, rep.name, currentUser);
      setCrmFeedback(`تم إسناد الطلب ${selectedOrder.trackingNumber} إلى ${rep.name}.`);
    } catch {
      setCrmFeedback('تعذر إسناد الطلب. تأكد من صلاحيات الحساب.');
    } finally {
      setAssigning(false);
    }
  };

  const handleSendQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    if (quoteTotalPrice <= 0) {
      setCrmFeedback('يرجى إدخال السعر الإجمالي الرسمي.');
      return;
    }
    setSendingQuote(true);
    setCrmFeedback(null);
    try {
      await sendOfficialQuotation(
        selectedOrder,
        quoteTotalPrice,
        quoteDeliveryCost,
        quoteValidUntil,
        quoteNotes,
        currentUser
      );
      setCrmFeedback(
        `تم إرسال عرض السعر الرسمي للطلب ${selectedOrder.trackingNumber} وبانتظار موافقة العميل.`
      );
    } catch {
      setCrmFeedback('تعذر إرسال عرض السعر. تأكد أن الطلب ليس في حالة منتهية.');
    } finally {
      setSendingQuote(false);
    }
  };

  const handleStatusStep = async (
    nextStatus: OrderStatus,
    titleAr: string,
    detailsAr: string
  ) => {
    if (!selectedOrder) return;
    setUpdatingStatus(true);
    setCrmFeedback(null);
    try {
      await updateOrderWorkflowStatus(
        selectedOrder,
        nextStatus,
        titleAr,
        detailsAr,
        currentUser
      );
      setCrmFeedback(`تم تحديث حالة الطلب إلى: ${ORDER_STATUS_META[nextStatus].labelAr}.`);
    } catch {
      setCrmFeedback('تعذر تحديث حالة الطلب.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleExportOrderPdf = () => {
    if (!selectedOrder) return;
    onOpenPrint({
      kind: 'order',
      order: {
        trackingNumber: selectedOrder.trackingNumber,
        orderType: selectedOrder.orderType,
        fuelNameAr: selectedOrder.fuelNameAr,
        quantityLiters: selectedOrder.quantityLiters,
        basePricePerLiter: selectedOrder.basePriceSnapshot,
        estimatedSubtotal: selectedOrder.estimatedSubtotal,
        city: selectedOrder.city,
        address: selectedOrder.address,
        lat: selectedOrder.lat,
        lng: selectedOrder.lng,
        requestedDeliveryAt: selectedOrder.requestedDeliveryAt,
        customerName: selectedOrder.customerName,
        customerCompany: selectedOrder.customerCompany,
        customerPhone: selectedOrder.customerPhone,
        customerNotes: selectedOrder.customerNotes,
        status: selectedOrder.status,
        assignedRepName: selectedOrder.assignedRepName,
        quoteTotalPrice: selectedOrder.quoteTotalPrice,
        quoteDeliveryCost: selectedOrder.quoteDeliveryCost,
        quoteValidUntil: selectedOrder.quoteValidUntil,
        quoteNotes: selectedOrder.quoteNotes,
        quoteSentAt: selectedOrder.quoteSentAt,
        quoteSentByName: selectedOrder.quoteSentByName,
        clientActionType: selectedOrder.clientActionType,
        clientActionNote: selectedOrder.clientActionNote,
        clientActionAt: selectedOrder.clientActionAt,
        createdAtText: selectedOrder.createdAtText,
        updatedAtText: selectedOrder.updatedAtText,
        timelineEvents,
      },
    });
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !remNote.trim()) return;
    setSavingReminder(true);
    setCrmFeedback(null);
    try {
      const formattedDue = remDueAt.replace('T', ' ');
      await createOrderReminder(
        selectedOrder,
        formattedDue,
        remNote.trim(),
        remPriority,
        currentUser
      );
      setRemNote('');
      setRemPriority('normal');
      setCrmFeedback(`تمت إضافة تذكير متابعة للطلب ${selectedOrder.trackingNumber}.`);
    } catch {
      setCrmFeedback('تعذر حفظ تذكير المتابعة.');
    } finally {
      setSavingReminder(false);
    }
  };

  const handleToggleReminder = async (reminder: OrderReminder) => {
    try {
      await toggleOrderReminderDone(reminder);
    } catch {
      setCrmFeedback('تعذر تحديث حالة التذكير.');
    }
  };

  const handleDeleteReminder = async (reminderId: string) => {
    try {
      await deleteOrderReminder(reminderId);
    } catch {
      setCrmFeedback('لا تملك صلاحية حذف هذا التذكير.');
    }
  };

  const isTerminalForRep =
    selectedOrder &&
    ['completed', 'rejected'].includes(selectedOrder.status) &&
    currentUser.role !== 'supervisor';

  return (
    <div className="space-y-6">
      {/* Top CRM Header & KPI Strip */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#EEF1F0]">
          <div>
            <p className="text-xs font-semibold text-[#154035] mb-1">
              لوحة فريق المبيعات (CRM) · {currentUser.displayName} (
              {currentUser.role === 'supervisor' ? 'مدير مبيعات ومشرف' : 'مندوب مبيعات'})
            </p>
            <h1 className="font-display font-bold text-2xl text-[#1A2421]">
              إدارة طلبات الجملة والتوريد السريع لحظياً
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              onClick={() => {
                unlockReminderAudio();
                const nextEnabled = !soundEnabled;
                onToggleSound();
                if (nextEnabled) {
                  playGentleChime('normal');
                }
              }}
              className={`px-3 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap border ${
                soundEnabled
                  ? 'bg-[#ECFDF5] text-[#065F46] border-[#16A34A]/30 hover:bg-[#D1FAE5]'
                  : 'bg-[#F3F5F4] text-[#5D6B67] border-[#DDE5E1] hover:bg-[#E5EAE7]'
              }`}
              title="تفعيل أو كتم الإشعار الصوتي الخفيف للتذكيرات"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>{soundEnabled ? 'التنبيه الصوتي: مفعّل' : 'التنبيه الصوتي: مكتوم'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockReminderAudio();
                playGentleChime('normal');
              }}
              className="px-3 py-2 text-xs font-medium text-[#154035] bg-white border border-[#DDE5E1] hover:bg-[#F3F5F4] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              title="سماع النغمة الخفيفة وتفعيل الصوت في المتصفح"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>تجربة النغمة</span>
            </button>

            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await Notification.requestPermission();
                    setNotifPermission(res);
                  } catch {
                    // ignore permission error in restricted frames
                  }
                }}
                className="px-3 py-2 text-xs font-medium text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B]/35 hover:bg-[#FEF3C7] rounded-lg whitespace-nowrap"
              >
                تفعيل إشعارات المتصفح
              </button>
            )}

            {orders.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadOrdersCsv(filteredOrders, `طلبات_طيبة_${new Date().toISOString().slice(0, 10)}.csv`)
                }
                className="px-3.5 py-2 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير القائمة Excel</span>
              </button>
            )}
            {orders.length === 0 && currentUser.role === 'supervisor' && (
              <button
                type="button"
                disabled={seeding}
                onClick={onSeedSampleData}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg transition-colors whitespace-nowrap"
              >
                {seeding ? 'جاري التهيئة...' : 'تهيئة بيانات وطلبات تجريبية'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">إجمالي الطلبات</p>
            <p className="font-display font-bold text-2xl text-[#1A2421] tabular-nums">
              {kpis.total}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">طلبات جديدة</p>
            <p className="font-display font-bold text-2xl text-[#154035] tabular-nums">
              {kpis.newCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">توريد فوري نشط</p>
            <p className="font-display font-bold text-2xl text-[#D97706] tabular-nums">
              {kpis.emergencyActive}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">بانتظار موافقة العميل</p>
            <p className="font-display font-bold text-2xl text-[#1A2421] tabular-nums">
              {kpis.awaitingApproval}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">مقبول / قيد التوصيل</p>
            <p className="font-display font-bold text-2xl text-[#16A34A] tabular-nums">
              {kpis.inProgress}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">تذكيرات متابعة نشطة</p>
            <p className="font-display font-bold text-2xl text-[#B45309] tabular-nums">
              {openRemindersCount}
            </p>
          </div>
        </div>
      </section>

      {/* Live Smart Alerts Strip */}
      {smartAlerts.length > 0 && (
        <section className="bg-[#FFFBEB] border border-[#F59E0B]/35 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#92400E]">
              <Bell className="w-4 h-4 shrink-0" />
              <h2 className="font-display font-bold text-sm">
                تنبيهات وتذكيرات المتابعة التلقائية ({smartAlerts.length})
              </h2>
            </div>
            <span className="text-[11px] text-[#92400E]">
              اضغط على أي تنبيه للانتقال المباشر للطلب
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {smartAlerts.slice(0, 6).map((alert) => (
              <button
                key={`${alert.orderId}-${alert.reasonAr}`}
                type="button"
                onClick={() => {
                  handleResetAllFilters();
                  setSelectedOrderId(alert.orderId);
                }}
                className="text-right p-2.5 rounded-lg bg-white border border-[#F59E0B]/30 hover:border-[#B45309] transition-colors flex flex-col gap-0.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono-code font-bold text-[#154035]" dir="ltr">
                    {alert.orderId}
                  </span>
                  <span
                    className={`font-semibold ${
                      alert.severity === 'high' ? 'text-[#B45309]' : 'text-[#5D6B67]'
                    }`}
                  >
                    منذ {alert.ageLabel}
                  </span>
                </div>
                <p className="text-xs font-bold text-[#1A2421] truncate">
                  {alert.customerLabel}
                </p>
                <p className="text-[11px] text-[#92400E] truncate">{alert.reasonAr}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Filter & Search Toolbar */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-4 space-y-3.5">
        {/* Row 1: Status Tabs + Type Toggle + Search */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'الكل'],
                ['new', 'جديد'],
                ['pricing', 'قيد التسعير'],
                ['awaiting_approval', 'بانتظار الموافقة'],
                ['revision_requested', 'طلب تعديل'],
                ['accepted', 'مقبول'],
                ['in_delivery', 'قيد التوصيل'],
                ['completed', 'مكتمل'],
                ['rejected', 'مرفوض'],
              ] as [FilterStatus, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-[#154035] text-white'
                    : 'text-[#4B5B55] hover:bg-[#F3F5F4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-[#EEF1F0] rounded-lg">
              {(
                [
                  ['all', 'كل الأنواع'],
                  ['wholesale', 'جملة'],
                  ['emergency', 'فوري (سريع)'],
                ] as [FilterType, string][]
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    typeFilter === k
                      ? 'bg-white text-[#154035] shadow-xs'
                      : 'text-[#5D6B67]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-[#5D6B67] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم التتبع أو العميل أو المدينة..."
                className="w-full pr-9 pl-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Advanced Filters (Sales Rep, Fuel Type, Requested Delivery Date) */}
        <div className="pt-3 border-t border-[#EEF1F0] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <div>
              <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                المندوب المسؤول
              </label>
              <select
                value={repFilter}
                onChange={(e) => setRepFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="all">كل المندوبين</option>
                <option value="unassigned">غير مسند لمندوب</option>
                {filterRepOptions.map((repName) => (
                  <option key={repName} value={repName}>
                    {repName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                نوع الوقود
              </label>
              <select
                value={fuelFilter}
                onChange={(e) => setFuelFilter(e.target.value as 'all' | FuelType)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="all">كل أنواع الوقود</option>
                <option value="mazot">مازوت</option>
                <option value="gas90">بنزين ٩٠</option>
                <option value="gas95">بنزين ٩٥</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                موعد التوريد المطلوب
              </label>
              <select
                value={deliveryPreset}
                onChange={(e) => {
                  const val = e.target.value as 'all' | 'immediate' | 'today' | 'tomorrow' | 'custom';
                  setDeliveryPreset(val);
                  if (val !== 'custom') {
                    setDeliveryDateFilter('');
                  }
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="all">كل المواعيد</option>
                <option value="immediate">فوري / خلال ساعات</option>
                <option value="today">اليوم</option>
                <option value="tomorrow">غداً</option>
                <option value="custom">تاريخ محدد</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                تصفية بتاريخ توريد محدد
              </label>
              <input
                type="date"
                dir="ltr"
                value={deliveryDateFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setDeliveryDateFilter(val);
                  setDeliveryPreset(val ? 'custom' : 'all');
                }}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#5D6B67] tabular-nums">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#154035]" />
              <span>
                عرض <strong className="text-[#1A2421]">{filteredOrders.length}</strong> من{' '}
                <strong className="text-[#1A2421]">{orders.length}</strong> طلب
              </span>
            </span>

            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="px-3 py-1.5 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>مسح الفلاتر ({activeFiltersCount})</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Split Workspace: Orders Queue (5 cols) + Order Action Workbench (7 cols) */}
      {filteredOrders.length === 0 ? (
        <section className="bg-white border border-[#DDE5E1] rounded-xl p-12 text-center space-y-3">
          <p className="font-display font-bold text-base text-[#1A2421]">
            لا توجد طلبات مطابقة حالياً
          </p>
          <p className="text-xs text-[#5D6B67]">
            يمكنك تغيير الفلاتر أو استقبال طلب جديد من «بوابة الجملة والسريع»، أو تهيئة طلبات تجريبية إذا كنت مشرفاً.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Orders List */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredOrders.map((order) => {
              const isSelected = selectedOrder?.trackingNumber === order.trackingNumber;
              const meta = ORDER_STATUS_META[order.status];
              const orderRemCount = reminders.filter(
                (r) => r.orderId === order.trackingNumber && !r.done
              ).length;
              return (
                <button
                  key={order.trackingNumber}
                  type="button"
                  onClick={() => setSelectedOrderId(order.trackingNumber)}
                  className={`w-full text-right p-4 rounded-xl border transition-all ${
                    isSelected
                      ? 'bg-white border-[#154035] ring-1 ring-[#154035]'
                      : 'bg-white border-[#DDE5E1] hover:border-[#154035]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className="font-mono-code font-bold text-[#154035]"
                        dir="ltr"
                      >
                        {order.trackingNumber}
                      </span>
                      {order.orderType === 'emergency' && (
                        <span className="text-[11px] font-bold text-[#B45309] flex items-center gap-1">
                          <Zap className="w-3 h-3" />
                          فوري
                        </span>
                      )}
                      {orderRemCount > 0 && (
                        <span className="text-[11px] font-bold text-[#154035] flex items-center gap-0.5 tabular-nums">
                          <Bell className="w-3 h-3 text-[#D97706]" />
                          {orderRemCount}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        meta.tone === 'green'
                          ? 'bg-[#ECFDF5] text-[#065F46]'
                          : meta.tone === 'amber'
                          ? 'bg-[#FFFBEB] text-[#92400E]'
                          : meta.tone === 'red'
                          ? 'bg-[#FEF2F2] text-[#991B1B]'
                          : 'bg-[#F0F4F2] text-[#154035]'
                      }`}
                    >
                      {meta.labelAr}
                    </span>
                  </div>

                  <p className="font-display font-bold text-sm text-[#1A2421] truncate">
                    {order.customerCompany || order.customerName}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5D6B67] mt-1">
                    <span>{order.fuelNameAr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-medium text-[#1A2421]">
                      {formatLiters(order.quantityLiters)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{order.city}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#5D6B67] mt-2 pt-2 border-t border-[#F3F5F4]">
                    <span>
                      المندوب: {order.assignedRepName || 'غير مسند'}
                    </span>
                    <span className="tabular-nums">
                      {order.createdAtMs
                        ? `منذ ${formatElapsedAr(order.createdAtMs)}`
                        : order.createdAtText}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Order Workbench */}
          {selectedOrder && (
            <div className="lg:col-span-7 bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#EEF1F0]">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5D6B67] mb-1">
                    <span className="font-mono-code font-bold text-[#154035]" dir="ltr">
                      {selectedOrder.trackingNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedOrder.orderType === 'emergency'
                        ? 'طلب صهريج فوري (مسار سريع)'
                        : 'طلب توريد جملة'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedOrder.createdAtMs
                        ? `مضى ${formatElapsedAr(selectedOrder.createdAtMs)}`
                        : selectedOrder.createdAtText}
                    </span>
                  </div>
                  <h2 className="font-display font-bold text-xl text-[#1A2421]">
                    {selectedOrder.customerCompany || selectedOrder.customerName}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportOrderPdf}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>تصدير أمر التوريد PDF</span>
                  </button>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      ORDER_STATUS_META[selectedOrder.status].tone === 'green'
                        ? 'bg-[#ECFDF5] text-[#065F46] border-[#16A34A]/30'
                        : ORDER_STATUS_META[selectedOrder.status].tone === 'amber'
                        ? 'bg-[#FFFBEB] text-[#92400E] border-[#F59E0B]/30'
                        : ORDER_STATUS_META[selectedOrder.status].tone === 'red'
                        ? 'bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]/30'
                        : 'bg-[#F0F4F2] text-[#154035] border-[#154035]/30'
                    }`}
                  >
                    {ORDER_STATUS_META[selectedOrder.status].labelAr}
                  </span>
                </div>
              </div>

              {crmFeedback && (
                <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#16A34A]/30 text-xs text-[#065F46]">
                  {crmFeedback}
                </div>
              )}

              {/* Customer & Logistics Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-[#FAFBFB] border border-[#EEF1F0] rounded-xl p-4">
                <div className="space-y-2">
                  <p className="flex items-center gap-2 text-[#1A2421]">
                    <Building2 className="w-4 h-4 text-[#154035] shrink-0" />
                    <span className="font-semibold">المستلم:</span>
                    <span>{selectedOrder.customerName}</span>
                  </p>
                  <p className="flex items-center gap-2 text-[#1A2421]">
                    <Phone className="w-4 h-4 text-[#154035] shrink-0" />
                    <span className="font-semibold">الهاتف:</span>
                    <span className="font-mono-code" dir="ltr">
                      {selectedOrder.customerPhone}
                    </span>
                  </p>
                  <p className="flex items-center gap-2 text-[#1A2421]">
                    <Clock className="w-4 h-4 text-[#154035] shrink-0" />
                    <span className="font-semibold">موعد التوريد:</span>
                    <span>{selectedOrder.requestedDeliveryAt}</span>
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="flex items-start gap-2 text-[#1A2421]">
                    <MapPin className="w-4 h-4 text-[#154035] shrink-0 mt-0.5" />
                    <span>
                      <strong>{selectedOrder.city}:</strong> {selectedOrder.address}
                    </span>
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-mono-code text-[11px] text-[#5D6B67]" dir="ltr">
                      {selectedOrder.lat.toFixed(4)}, {selectedOrder.lng.toFixed(4)}
                    </span>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${selectedOrder.lat}&mlon=${selectedOrder.lng}#map=15/${selectedOrder.lat}/${selectedOrder.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-[#154035] hover:underline inline-flex items-center gap-1"
                    >
                      <span>فتح موقع التفريغ على الخريطة</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {selectedOrder.customerNotes && (
                    <p className="text-[11px] text-[#4B5B55]">
                      <strong>ملاحظات العميل:</strong> {selectedOrder.customerNotes}
                    </p>
                  )}
                </div>
              </div>

              {/* Linked Automated Fuel Card & Electronic Wallet (Read-only visibility for Sales Team) */}
              {(() => {
                const orderPhoneDigits = selectedOrder.customerPhone.replace(/\D/g, '').slice(-8);
                const orderCompany = (selectedOrder.customerCompany || '').trim().toLowerCase();
                const matchedCard = customerCards.find((card) => {
                  const cardDigits = card.customerPhone.replace(/\D/g, '').slice(-8);
                  if (orderPhoneDigits && cardDigits && orderPhoneDigits === cardDigits) return true;
                  if (orderCompany && card.customerCompany.trim().toLowerCase() === orderCompany) return true;
                  return false;
                });

                if (!matchedCard) return null;

                const requiredValue =
                  selectedOrder.quoteTotalPrice > 0
                    ? selectedOrder.quoteTotalPrice
                    : selectedOrder.estimatedSubtotal;
                const spendable =
                  matchedCard.walletType === 'credit_limit'
                    ? matchedCard.balanceSyp + matchedCard.creditLimitSyp
                    : matchedCard.balanceSyp;
                const isLiterCovered =
                  matchedCard.walletType === 'liter_quota' &&
                  matchedCard.literBalance >= selectedOrder.quantityLiters;
                const isCashCovered =
                  matchedCard.walletType !== 'liter_quota' && spendable >= requiredValue;
                const isCovered = matchedCard.status === 'active' && (isLiterCovered || isCashCovered);

                return (
                  <div className="p-4 rounded-xl border border-[#154035]/25 bg-[#F0F4F2]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CreditCard className="w-4 h-4 text-[#154035] shrink-0" />
                        <span className="font-display font-bold text-[#154035]">
                          بطاقة العميل والمحفظة الإلكترونية
                        </span>
                        <span className="font-mono-code font-bold text-[#1A2421]" dir="ltr">
                          {matchedCard.cardNumber}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            CARD_STATUS_META[matchedCard.status].tone === 'green'
                              ? 'bg-[#ECFDF5] text-[#065F46]'
                              : CARD_STATUS_META[matchedCard.status].tone === 'amber'
                              ? 'bg-[#FFFBEB] text-[#92400E]'
                              : 'bg-[#FEF2F2] text-[#991B1B]'
                          }`}
                        >
                          {CARD_STATUS_META[matchedCard.status].labelAr}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#4B5B55] tabular-nums">
                        {WALLET_TYPE_META[matchedCard.walletType].labelAr} · المتاح:{' '}
                        <strong className="text-[#154035]">
                          {matchedCard.walletType === 'liter_quota'
                            ? formatLiters(matchedCard.literBalance)
                            : formatSyp(matchedCard.balanceSyp)}
                        </strong>
                        {matchedCard.reservedSyp > 0 && (
                          <>
                            {' '}
                            · المحجوز:{' '}
                            <strong className="text-[#B45309]">
                              {formatSyp(matchedCard.reservedSyp)}
                            </strong>
                          </>
                        )}
                        {' · '}
                        <strong className={isCovered ? 'text-[#065F46]' : 'text-[#991B1B]'}>
                          {matchedCard.status !== 'active'
                            ? 'البطاقة غير نشطة'
                            : isCovered
                            ? 'تغطي قيمة الطلب بالكامل'
                            : 'الرصيد أقل من قيمة الطلب'}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToCard(matchedCard.cardNumber)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg whitespace-nowrap self-start sm:self-center"
                    >
                      فتح المحفظة / الحجز
                    </button>
                  </div>
                );
              })()}

              {/* Client Approval/Revision Banner if present */}
              {selectedOrder.clientActionType && (
                <div
                  className={`p-4 rounded-xl border text-xs ${
                    selectedOrder.clientActionType === 'accepted'
                      ? 'bg-[#ECFDF5] border-[#16A34A]/30 text-[#065F46]'
                      : 'bg-[#FFFBEB] border-[#F59E0B]/40 text-[#92400E]'
                  }`}
                >
                  <p className="font-bold">
                    {selectedOrder.clientActionType === 'accepted'
                      ? 'وافق العميل رقمياً على عرض السعر'
                      : 'طلب العميل تعديل عرض السعر'}
                    <span className="font-normal mx-2">({selectedOrder.clientActionAt})</span>
                  </p>
                  {selectedOrder.clientActionNote && (
                    <p className="mt-1">ملاحظة العميل: {selectedOrder.clientActionNote}</p>
                  )}
                </div>
              )}

              {/* Step 1: Assign to Sales Rep */}
              <div className="pt-2 border-t border-[#EEF1F0] space-y-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#154035]" />
                  <h3 className="font-display font-bold text-sm text-[#1A2421]">
                    إسناد الطلب لمندوب مبيعات
                  </h3>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <select
                    value={selectedRepKey}
                    disabled={Boolean(isTerminalForRep)}
                    onChange={(e) => setSelectedRepKey(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                  >
                    {assignableReps.map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        {rep.name} ({rep.roleLabel})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={assigning || Boolean(isTerminalForRep)}
                    onClick={handleAssignRep}
                    className="px-4 py-2 text-xs font-semibold text-[#154035] border border-[#154035] hover:bg-[#154035]/5 disabled:opacity-50 rounded-lg whitespace-nowrap"
                  >
                    {assigning ? 'جاري الإسناد...' : 'تعيين المندوب'}
                  </button>
                </div>
              </div>

              {/* Step 2: Official Quotation Form with Live Ops Price Calculator */}
              <form
                onSubmit={handleSendQuote}
                className="pt-4 border-t border-[#EEF1F0] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#154035]" />
                    <h3 className="font-display font-bold text-sm text-[#1A2421]">
                      إعداد وإرسال عرض السعر الرسمي للعميل
                    </h3>
                  </div>

                  {liveCalculator && (
                    <button
                      type="button"
                      disabled={Boolean(isTerminalForRep)}
                      onClick={handleApplyLiveCalculator}
                      className="px-3 py-1.5 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] rounded-lg inline-flex items-center gap-1.5"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>تطبيق تسعيرة التشغيل الحالية</span>
                    </button>
                  )}
                </div>

                {liveCalculator && (
                  <div className="text-[11px] text-[#4B5B55] bg-[#F6F8F7] px-3 py-2 rounded-lg flex flex-wrap items-center gap-3 tabular-nums">
                    <span>
                      سعر اللتر الحالي ({selectedOrder.fuelNameAr}):{' '}
                      <strong className="text-[#154035]">
                        {formatSyp(liveCalculator.pricePerLiter)}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      قيمة الكمية: <strong>{formatSyp(liveCalculator.fuelOnly)}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      رسم التوصيل القياسي:{' '}
                      <strong>{formatSyp(liveCalculator.deliveryFee)}</strong>
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                      السعر الإجمالي الرسمي (ل.س)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      disabled={Boolean(isTerminalForRep)}
                      value={quoteTotalPrice}
                      onChange={(e) => setQuoteTotalPrice(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                      كلفة التوصيل (ل.س)
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      disabled={Boolean(isTerminalForRep)}
                      value={quoteDeliveryCost}
                      onChange={(e) => setQuoteDeliveryCost(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                      صالح حتى (مدة الصلاحية)
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.quoteValidUntilMax}
                      disabled={Boolean(isTerminalForRep)}
                      value={quoteValidUntil}
                      onChange={(e) => setQuoteValidUntil(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                    ملاحظات وشروط عرض السعر الرسمي
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.quoteNotesMax}
                    disabled={Boolean(isTerminalForRep)}
                    value={quoteNotes}
                    onChange={(e) => setQuoteNotes(e.target.value)}
                    placeholder="شامل أجور التفريغ، شروط الدفع، ومواصفة الصهريج..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={sendingQuote || Boolean(isTerminalForRep)}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-50 rounded-lg inline-flex items-center gap-2 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {sendingQuote
                        ? 'جاري إرسال العرض...'
                        : selectedOrder.quoteSentAt
                        ? 'تحديث وإعادة إرسال عرض السعر'
                        : 'إرسال عرض السعر الرسمي للعميل'}
                    </span>
                  </button>

                  {selectedOrder.status === 'accepted' && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() =>
                        handleStatusStep(
                          'in_delivery',
                          'خروج الصهريج للتوصيل',
                          'تم تأكيد موافقة العميل وانطلاق الصهريج نحو موقع التفريغ.'
                        )
                      }
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg inline-flex items-center gap-1.5"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>بدء التوصيل (قيد التوصيل)</span>
                    </button>
                  )}

                  {selectedOrder.status === 'in_delivery' && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() =>
                        handleStatusStep(
                          'completed',
                          'إتمام التفريغ وإغلاق الطلب',
                          'تم تفريغ الكمية المتفق عليها واستلام إشعار التسليم النهائي.'
                        )
                      }
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تأكيد التسليم (مكتمل)</span>
                    </button>
                  )}

                  {!['completed', 'rejected'].includes(selectedOrder.status) && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() =>
                        handleStatusStep(
                          'rejected',
                          'إغلاق / رفض الطلب',
                          'تم إغلاق الطلب من قبل فريق المبيعات.'
                        )
                      }
                      className="px-4 py-2.5 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/30 hover:bg-[#FEE2E2] rounded-lg inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>رفض الطلب</span>
                    </button>
                  )}
                </div>
              </form>

              {/* Shared Follow-Up Reminders for this Order */}
              <div className="pt-4 border-t border-[#EEF1F0] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#154035]" />
                    <h3 className="font-display font-bold text-sm text-[#1A2421]">
                      تذكيرات المتابعة لهذا الطلب
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#5D6B67]">
                    مشتركة مع فريق المبيعات
                  </span>
                </div>

                <form
                  onSubmit={handleAddReminder}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-[#FAFBFB] border border-[#EEF1F0] rounded-xl p-3"
                >
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.reminderNoteMax}
                      value={remNote}
                      onChange={(e) => setRemNote(e.target.value)}
                      placeholder="مثال: متابعة تأكيد الدفعة أو تنسيق السائق..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="datetime-local"
                      required
                      value={remDueAt}
                      onChange={(e) => setRemDueAt(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                      dir="ltr"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={remPriority}
                      onChange={(e) => setRemPriority(e.target.value as 'high' | 'normal')}
                      className="w-full px-2 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                    >
                      <option value="normal">عادية</option>
                      <option value="high">عاجلة</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={savingReminder}
                      className="w-full px-3 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </form>

                {selectedOrderReminders.length > 0 && (
                  <div className="space-y-2">
                    {selectedOrderReminders.map((rem) => {
                      const canDelete =
                        currentUser.role === 'supervisor' ||
                        rem.createdByUid === currentUser.uid;
                      return (
                        <div
                          key={rem.id}
                          className={`flex items-start justify-between gap-3 p-3 rounded-lg border text-xs ${
                            rem.done
                              ? 'bg-[#F6F8F7] border-[#EEF1F0] text-[#5D6B67]'
                              : rem.priority === 'high'
                              ? 'bg-[#FFFBEB] border-[#F59E0B]/35 text-[#1A2421]'
                              : 'bg-white border-[#DDE5E1] text-[#1A2421]'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleToggleReminder(rem)}
                              aria-label={rem.done ? 'إعادة فتح التذكير' : 'تحديد كمكتمل'}
                              className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                rem.done
                                  ? 'bg-[#16A34A] border-[#16A34A] text-white'
                                  : 'border-[#154035]/40 hover:border-[#154035]'
                              }`}
                            >
                              {rem.done && <Check className="w-3 h-3" />}
                            </button>
                            <div className="min-w-0">
                              <p
                                className={`font-semibold ${
                                  rem.done ? 'line-through text-[#5D6B67]' : ''
                                }`}
                              >
                                {rem.note}
                              </p>
                              <p className="text-[11px] text-[#5D6B67] mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                                <span>
                                  الموعد: {rem.dueAt} · بواسطة {rem.createdByName}
                                </span>
                                {rem.priority === 'high' && !rem.done && (
                                  <span className="font-semibold text-[#B45309]">
                                    · أولوية عاجلة
                                  </span>
                                )}
                                {!rem.done && (() => {
                                  const ms = parseReminderDueMs(rem.dueAt);
                                  if (ms !== null && ms <= Date.now()) {
                                    return (
                                      <span className="font-bold text-[#991B1B]">
                                        · {formatDueDeltaAr(ms)}
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </p>
                            </div>
                          </div>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteReminder(rem.id)}
                              aria-label="حذف التذكير"
                              className="p-1 text-[#991B1B] hover:bg-[#FEF2F2] rounded-md shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Internal Timeline */}
              <div className="pt-4 border-t border-[#EEF1F0] space-y-3">
                <h3 className="font-display font-bold text-sm text-[#1A2421]">
                  سجل متابعة الطلب الكامل (من الإنشاء إلى الإغلاق)
                </h3>
                {timelineEvents.length === 0 ? (
                  <p className="text-xs text-[#5D6B67]">لا توجد أحداث مسجلة.</p>
                ) : (
                  <div className="space-y-2">
                    {timelineEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs py-2 border-b border-[#F3F5F4] last:border-b-0"
                      >
                        <div>
                          <span className="font-semibold text-[#1A2421]">{ev.titleAr}</span>
                          <p className="text-[#5D6B67] text-[11px]">{ev.detailsAr}</p>
                        </div>
                        <span className="text-[11px] text-[#5D6B67] shrink-0 tabular-nums">
                          {ev.actorName} · {ev.createdAtText}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

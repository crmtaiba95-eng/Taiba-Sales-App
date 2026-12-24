import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Download,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  ALLOWED_FUEL_LABELS,
  CARD_STATUS_META,
  formatLiters,
  formatSyp,
  PAYMENT_METHOD_LABELS,
  SYRIAN_CITIES,
  WALLET_TX_META,
  WALLET_TYPE_META,
} from '../data/taibaDefaults';
import {
  createCustomerCard,
  executeWalletOperation,
  seedSampleCustomerCards,
  setCustomerCardStatus,
} from '../services/taibaDb';
import {
  AllowedFuelScope,
  CustomerCard,
  FIELD_LIMITS,
  SalesUser,
  WalletTransaction,
  WalletType,
  WholesaleOrder,
} from '../types/taiba';
import { downloadWalletTransactionsCsv } from '../utils/exportCsv';
import { PrintableDocumentContent } from './PrintableDocumentModal';

interface CardsWalletViewProps {
  currentUser: SalesUser;
  cards: CustomerCard[];
  transactions: WalletTransaction[];
  orders: WholesaleOrder[];
  onOpenPrint: (doc: PrintableDocumentContent) => void;
  initialSelectedCardNumber?: string | null;
}

type OpMode = 'topup' | 'hold' | 'settle' | 'release' | 'refund';

export const CardsWalletView: React.FC<CardsWalletViewProps> = ({
  currentUser,
  cards,
  transactions,
  orders,
  onOpenPrint,
  initialSelectedCardNumber,
}) => {
  const isSupervisor = currentUser.role === 'supervisor';

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'frozen' | 'suspended'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | WalletType>('all');
  const [selectedCardNum, setSelectedCardNum] = useState<string | null>(
    initialSelectedCardNumber || null
  );

  // Create new card modal state
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [newName, setNewName] = useState<string>('');
  const [newCompany, setNewCompany] = useState<string>('');
  const [newPhone, setNewPhone] = useState<string>('');
  const [newCity, setNewCity] = useState<string>(SYRIAN_CITIES[0].name);
  const [newWalletType, setNewWalletType] = useState<WalletType>('prepaid_cash');
  const [newAllowedFuel, setNewAllowedFuel] = useState<AllowedFuelScope>('all');
  const [newInitBalance, setNewInitBalance] = useState<number>(0);
  const [newCreditLimit, setNewCreditLimit] = useState<number>(0);
  const [newInitLiters, setNewInitLiters] = useState<number>(0);
  const [newPaymentMethod, setNewPaymentMethod] = useState<string>('bank_transfer');
  const [newInvoiceRef, setNewInvoiceRef] = useState<string>('');
  const [newNotes, setNewNotes] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);

  // Wallet operation state
  const [opMode, setOpMode] = useState<OpMode>('topup');
  const [opAmount, setOpAmount] = useState<number>(0);
  const [opHeldBase, setOpHeldBase] = useState<number>(0);
  const [opLiters, setOpLiters] = useState<number>(0);
  const [opOrderRef, setOpOrderRef] = useState<string>('');
  const [opInvoiceRef, setOpInvoiceRef] = useState<string>('');
  const [opPaymentMethod, setOpPaymentMethod] = useState<string>('bank_transfer');
  const [opNote, setOpNote] = useState<string>('');
  const [busyOp, setBusyOp] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialSelectedCardNumber) {
      setSelectedCardNum(initialSelectedCardNumber);
    }
  }, [initialSelectedCardNumber]);

  const kpis = useMemo(() => {
    return {
      activeCount: cards.filter((c) => c.status === 'active').length,
      frozenCount: cards.filter((c) => c.status !== 'active').length,
      totalBalance: cards.reduce((s, c) => s + c.balanceSyp, 0),
      totalReserved: cards.reduce((s, c) => s + c.reservedSyp, 0),
      totalCredit: cards.reduce((s, c) => s + c.creditLimitSyp, 0),
      totalLiters: cards.reduce((s, c) => s + c.literBalance, 0),
    };
  }, [cards]);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (typeFilter !== 'all' && c.walletType !== typeFilter) return false;
      if (!q) return true;
      return [c.cardNumber, c.customerName, c.customerCompany, c.customerPhone, c.city]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [cards, searchQuery, statusFilter, typeFilter]);

  const selectedCard = useMemo(() => {
    if (selectedCardNum) {
      const found = cards.find((c) => c.cardNumber === selectedCardNum);
      if (found) return found;
    }
    return filteredCards[0] || null;
  }, [cards, filteredCards, selectedCardNum]);

  const selectedCardTxs = useMemo(() => {
    if (!selectedCard) return [];
    return transactions.filter((t) => t.cardNumber === selectedCard.cardNumber);
  }, [transactions, selectedCard?.cardNumber]);

  const openOrders = useMemo(
    () => orders.filter((o) => !['completed', 'rejected'].includes(o.status)),
    [orders]
  );

  const handleSeedCards = async () => {
    setSeeding(true);
    setFeedback(null);
    try {
      await seedSampleCustomerCards(currentUser);
      setFeedback({
        kind: 'ok',
        text: 'تمت تهيئة ٣ بطاقات عملاء تجريبية مع حركاتها الافتتاحية بنجاح.',
      });
    } catch {
      setFeedback({ kind: 'err', text: 'تعذر تهيئة البطاقات التجريبية.' });
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupervisor) return;
    setCreating(true);
    setFeedback(null);
    try {
      const newCardNumber = await createCustomerCard(
        {
          customerName: newName,
          customerCompany: newCompany,
          customerPhone: newPhone,
          city: newCity,
          walletType: newWalletType,
          allowedFuelTypes: newAllowedFuel,
          initialBalanceSyp: newInitBalance,
          creditLimitSyp: newCreditLimit,
          initialLiters: newInitLiters,
          notes: newNotes,
          invoiceRef: newInvoiceRef,
          paymentMethod: newPaymentMethod,
        },
        currentUser
      );
      setSelectedCardNum(newCardNumber);
      setShowCreateForm(false);
      setNewName('');
      setNewCompany('');
      setNewPhone('');
      setNewInitBalance(0);
      setNewCreditLimit(0);
      setNewInitLiters(0);
      setNewInvoiceRef('');
      setNewNotes('');
      setFeedback({
        kind: 'ok',
        text: `تم إصدار البطاقة المؤتمتة بنجاح برقم: ${newCardNumber}`,
      });
    } catch {
      setFeedback({ kind: 'err', text: 'تعذر إصدار البطاقة. تأكد من الحقول المطلوبة.' });
    } finally {
      setCreating(false);
    }
  };

  const handleExecuteOp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard || !isSupervisor) return;
    setBusyOp(true);
    setFeedback(null);
    try {
      await executeWalletOperation(
        {
          card: selectedCard,
          txType: opMode,
          amountSyp: opAmount,
          liters: opLiters,
          orderRef: opOrderRef,
          invoiceRef: opInvoiceRef,
          paymentMethod: opPaymentMethod,
          note: opNote,
          heldAmountForOrder: opMode === 'settle' ? opHeldBase || opAmount : undefined,
        },
        currentUser
      );
      setOpAmount(0);
      setOpHeldBase(0);
      setOpLiters(0);
      setOpOrderRef('');
      setOpInvoiceRef('');
      setOpNote('');
      setFeedback({
        kind: 'ok',
        text: `تم تسجيل حركة «${WALLET_TX_META[opMode].labelAr}» في سجل المحفظة غير القابل للتعديل.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر تنفيذ العملية المالية.',
      });
    } finally {
      setBusyOp(false);
    }
  };

  const handleToggleCardStatus = async (target: 'active' | 'frozen' | 'suspended') => {
    if (!selectedCard || !isSupervisor) return;
    setBusyOp(true);
    setFeedback(null);
    try {
      await setCustomerCardStatus(
        selectedCard,
        target,
        `تحديث حالة من قسم البطاقات والمحافظ`,
        currentUser
      );
      setFeedback({
        kind: 'ok',
        text: `تم تحديث حالة البطاقة إلى: ${CARD_STATUS_META[target].labelAr}.`,
      });
    } catch {
      setFeedback({ kind: 'err', text: 'تعذر تحديث حالة البطاقة.' });
    } finally {
      setBusyOp(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedCard) return;
    downloadWalletTransactionsCsv(
      selectedCardTxs.map((t) => ({
        id: t.id,
        cardNumber: t.cardNumber,
        customerLabel: t.customerLabel,
        txType: t.txType,
        txTypeLabel: WALLET_TX_META[t.txType].labelAr,
        amountSyp: t.amountSyp,
        liters: t.liters,
        balanceBeforeSyp: t.balanceBeforeSyp,
        balanceAfterSyp: t.balanceAfterSyp,
        reservedAfterSyp: t.reservedAfterSyp,
        orderRef: t.orderRef,
        invoiceRef: t.invoiceRef,
        paymentMethodLabel: PAYMENT_METHOD_LABELS[t.paymentMethod] || t.paymentMethod,
        note: t.note,
        createdByName: t.createdByName,
        createdAtText: t.createdAtText,
      })),
      `كشف_بطاقة_${selectedCard.cardNumber}.csv`
    );
  };

  const handleSelectOrderForOp = (trackingNumber: string) => {
    setOpOrderRef(trackingNumber);
    const ord = orders.find((o) => o.trackingNumber === trackingNumber);
    if (ord) {
      const value = ord.quoteTotalPrice > 0 ? ord.quoteTotalPrice : ord.estimatedSubtotal;
      setOpAmount(value);
      setOpLiters(ord.quantityLiters);
      if (opMode === 'settle') setOpHeldBase(value);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & KPI Strip */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#EEF1F0]">
          <div>
            <p className="text-xs font-semibold text-[#154035] mb-1">
              قسم البطاقات المؤتمتة والمحافظ الإلكترونية ·{' '}
              {isSupervisor
                ? 'صلاحية مشرف (إصدار وشحن وحجز وتسوية)'
                : 'صلاحية مندوب مبيعات (اطّلاع على الأرصدة فقط)'}
            </p>
            <h1 className="font-display font-bold text-2xl text-[#1A2421]">
              بطاقات العملاء والمحافظ المالية وسجل الحركات
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            {isSupervisor && cards.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedCards}
                className="px-4 py-2 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] rounded-lg transition-colors whitespace-nowrap"
              >
                {seeding ? 'جاري التهيئة...' : 'تهيئة بطاقات تجريبية'}
              </button>
            )}
            {isSupervisor && (
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {showCreateForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{showCreateForm ? 'إلغاء الإصدار' : 'إصدار بطاقة عميل جديدة'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">البطاقات النشطة</p>
            <p className="font-display font-bold text-2xl text-[#154035] tabular-nums">
              {kpis.activeCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">إجمالي الرصيد المتاح</p>
            <p className="font-display font-bold text-xl text-[#1A2421] tabular-nums">
              {formatSyp(kpis.totalBalance)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">الرصيد المحجوز للطلبات</p>
            <p className="font-display font-bold text-xl text-[#D97706] tabular-nums">
              {formatSyp(kpis.totalReserved)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">إجمالي السقوف الائتمانية</p>
            <p className="font-display font-bold text-xl text-[#0F766E] tabular-nums">
              {formatSyp(kpis.totalCredit)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#5D6B67] mb-1">حصص اللترات المتاحة</p>
            <p className="font-display font-bold text-xl text-[#1A2421] tabular-nums">
              {formatLiters(kpis.totalLiters)}
            </p>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            feedback.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#16A34A]/30 text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#991B1B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* New Card Issuance Form (Supervisor only) */}
      {isSupervisor && showCreateForm && (
        <form
          onSubmit={handleCreateCard}
          className="bg-white border-2 border-[#154035]/25 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-[#EEF1F0]">
            <CreditCard className="w-4 h-4 text-[#154035]" />
            <h2 className="font-display font-bold text-base text-[#1A2421]">
              إصدار بطاقة مؤتمتة ومحفظة إلكترونية جديدة
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                اسم الشركة / المنشأة
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.customerCompanyMax}
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                placeholder="مثال: معمل أو مستشفى أو شركة نقل"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                اسم المسؤول *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.customerNameMax}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="الاسم الثلاثي"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                رقم الهاتف *
              </label>
              <input
                type="text"
                required
                dir="ltr"
                maxLength={FIELD_LIMITS.customerPhoneMax}
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="+9639XXXXXXXX"
                className="w-full px-3 py-2 text-xs font-mono-code rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                المدينة / المنطقة *
              </label>
              <select
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              >
                {SYRIAN_CITIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                نوع المحفظة
              </label>
              <select
                value={newWalletType}
                onChange={(e) => setNewWalletType(e.target.value as WalletType)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="prepaid_cash">محفظة مسبقة الدفع (ل.س)</option>
                <option value="liter_quota">محفظة حصص لترات</option>
                <option value="credit_limit">سقف ائتماني (آجل)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                المواد المسموحة
              </label>
              <select
                value={newAllowedFuel}
                onChange={(e) => setNewAllowedFuel(e.target.value as AllowedFuelScope)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="all">جميع أنواع الوقود</option>
                <option value="mazot">مازوت فقط</option>
                <option value="gas90">بنزين ٩٠ فقط</option>
                <option value="gas95">بنزين ٩٥ فقط</option>
              </select>
            </div>
            {newWalletType !== 'liter_quota' && (
              <div>
                <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                  الرصيد الافتتاحي (ل.س)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newInitBalance}
                  onChange={(e) => setNewInitBalance(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                />
              </div>
            )}
            {newWalletType === 'liter_quota' && (
              <div>
                <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                  الحصة الافتتاحية (لتر)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newInitLiters}
                  onChange={(e) => setNewInitLiters(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                />
              </div>
            )}
            {newWalletType === 'credit_limit' && (
              <div>
                <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                  السقف الائتماني المعتمد (ل.س)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCreditLimit}
                  onChange={(e) => setNewCreditLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                طريقة التغطية الافتتاحية
              </label>
              <select
                value={newPaymentMethod}
                onChange={(e) => setNewPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              >
                <option value="bank_transfer">تحويل بنكي</option>
                <option value="cash">نقدي / صندوق</option>
                <option value="cheque">شيك مصدق</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                رقم الإشعار / الفاتورة
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.invoiceRefMax}
                value={newInvoiceRef}
                onChange={(e) => setNewInvoiceRef(e.target.value)}
                placeholder="مثال: INV-2026-0501"
                className="w-full px-3 py-2 text-xs font-mono-code rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1A2421] mb-1">
                ملاحظات داخلية للبطاقة
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.cardNotesMax}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="شروط الاستخدام أو رقم العقد..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs font-medium text-[#5D6B67] hover:bg-[#F3F5F4] rounded-lg"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-50 rounded-lg"
            >
              {creating ? 'جاري الإصدار...' : 'إصدار البطاقة وتوثيق الرصيد'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#EEF1F0] rounded-lg">
            {(
              [
                ['all', 'كل الحالات'],
                ['active', 'نشطة'],
                ['frozen', 'مجمدة'],
                ['suspended', 'موقوفة'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  statusFilter === k ? 'bg-white text-[#154035] shadow-xs' : 'text-[#5D6B67]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | WalletType)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
          >
            <option value="all">كل أنواع المحافظ</option>
            <option value="prepaid_cash">مسبقة الدفع (ل.س)</option>
            <option value="liter_quota">حصص لترات</option>
            <option value="credit_limit">سقف ائتماني</option>
          </select>
        </div>

        <div className="relative flex-1 lg:max-w-sm">
          <Search className="w-4 h-4 text-[#5D6B67] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث برقم البطاقة TC أو الشركة أو الهاتف..."
            className="w-full pr-9 pl-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB] focus:bg-white focus:outline-none focus:border-[#154035]"
          />
        </div>
      </section>

      {/* Main Split View: Cards List (4 cols) + Card Workbench & Ledger (8 cols) */}
      {filteredCards.length === 0 ? (
        <section className="bg-white border border-[#DDE5E1] rounded-xl p-12 text-center space-y-3">
          <Wallet className="w-8 h-8 text-[#154035]/40 mx-auto" />
          <p className="font-display font-bold text-base text-[#1A2421]">
            لا توجد بطاقات مطابقة حالياً
          </p>
          <p className="text-xs text-[#5D6B67]">
            {isSupervisor
              ? 'يمكنك إصدار بطاقة عميل جديدة أو تهيئة بطاقات تجريبية لاستعراض النظام.'
              : 'سيظهر هنا رصيد وحالة بطاقات العملاء فور إصدارها من قبل المشرف.'}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Cards Directory */}
          <div className="lg:col-span-4 space-y-2.5">
            {filteredCards.map((card) => {
              const selected = selectedCard?.cardNumber === card.cardNumber;
              const meta = CARD_STATUS_META[card.status];
              return (
                <button
                  key={card.cardNumber}
                  type="button"
                  onClick={() => setSelectedCardNum(card.cardNumber)}
                  className={`w-full text-right p-4 rounded-xl border transition-all ${
                    selected
                      ? 'bg-white border-[#154035] ring-1 ring-[#154035]'
                      : 'bg-white border-[#DDE5E1] hover:border-[#154035]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono-code font-bold text-xs text-[#154035]" dir="ltr">
                      {card.cardNumber}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        meta.tone === 'green'
                          ? 'bg-[#ECFDF5] text-[#065F46]'
                          : meta.tone === 'amber'
                          ? 'bg-[#FFFBEB] text-[#92400E]'
                          : 'bg-[#FEF2F2] text-[#991B1B]'
                      }`}
                    >
                      {meta.labelAr}
                    </span>
                  </div>
                  <p className="font-display font-bold text-sm text-[#1A2421] truncate">
                    {card.customerCompany || card.customerName}
                  </p>
                  <p className="text-[11px] text-[#5D6B67] mt-0.5">
                    {WALLET_TYPE_META[card.walletType].labelAr} · {card.city}
                  </p>
                  <div className="flex items-center justify-between text-xs mt-2.5 pt-2 border-t border-[#F3F5F4] tabular-nums">
                    <span className="font-bold text-[#154035]">
                      {card.walletType === 'liter_quota'
                        ? formatLiters(card.literBalance)
                        : formatSyp(card.balanceSyp)}
                    </span>
                    {card.reservedSyp > 0 && (
                      <span className="text-[11px] text-[#B45309] font-semibold">
                        محجوز: {formatSyp(card.reservedSyp)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Card Workbench */}
          {selectedCard && (
            <div className="lg:col-span-8 space-y-5">
              {/* Visual Taiba Card Preview + Export Actions */}
              <div className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                  {/* Branded Automated Card Graphic */}
                  <div className="md:col-span-7 bg-[#154035] text-white rounded-2xl p-5 flex flex-col justify-between min-h-[185px] shadow-md">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] text-white/75 font-medium">
                          شركة طيبة للمحروقات · بطاقة مؤتمتة
                        </p>
                        <p className="font-display font-bold text-lg mt-0.5">
                          {selectedCard.customerCompany || selectedCard.customerName}
                        </p>
                      </div>
                      <CreditCard className="w-6 h-6 text-[#FBBF24] shrink-0" />
                    </div>

                    <div className="my-4">
                      <p
                        className="font-mono-code font-semibold text-lg tracking-wider text-white/95"
                        dir="ltr"
                      >
                        {selectedCard.cardNumber}
                      </p>
                      <p className="text-[11px] text-white/75 mt-0.5">
                        {WALLET_TYPE_META[selectedCard.walletType].labelAr} ·{' '}
                        {ALLOWED_FUEL_LABELS[selectedCard.allowedFuelTypes]}
                      </p>
                    </div>

                    <div className="flex items-end justify-between gap-3 pt-2 border-t border-white/15">
                      <div>
                        <p className="text-[10px] text-white/70">الرصيد المتاح</p>
                        <p className="font-display font-bold text-lg tabular-nums">
                          {selectedCard.walletType === 'liter_quota'
                            ? formatLiters(selectedCard.literBalance)
                            : formatSyp(selectedCard.balanceSyp)}
                        </p>
                      </div>
                      <div className="text-left">
                        <p className="text-[10px] text-white/70">الحالة</p>
                        <p className="text-xs font-bold text-[#FBBF24]">
                          {CARD_STATUS_META[selectedCard.status].labelAr}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card Details & Export Actions */}
                  <div className="md:col-span-5 space-y-3 text-xs">
                    <div className="space-y-1.5 pb-3 border-b border-[#EEF1F0]">
                      <p>
                        <span className="text-[#5D6B67]">المسؤول:</span>{' '}
                        <strong className="text-[#1A2421]">{selectedCard.customerName}</strong>
                      </p>
                      <p>
                        <span className="text-[#5D6B67]">الهاتف:</span>{' '}
                        <span className="font-mono-code font-semibold text-[#1A2421]" dir="ltr">
                          {selectedCard.customerPhone}
                        </span>
                      </p>
                      <p>
                        <span className="text-[#5D6B67]">المدينة:</span>{' '}
                        <strong className="text-[#1A2421]">{selectedCard.city}</strong>
                      </p>
                      <p className="tabular-nums">
                        <span className="text-[#5D6B67]">الرصيد المحجوز:</span>{' '}
                        <strong className="text-[#B45309]">
                          {formatSyp(selectedCard.reservedSyp)}
                        </strong>
                      </p>
                      {selectedCard.creditLimitSyp > 0 && (
                        <p className="tabular-nums">
                          <span className="text-[#5D6B67]">السقف الائتماني:</span>{' '}
                          <strong className="text-[#0F766E]">
                            {formatSyp(selectedCard.creditLimitSyp)}
                          </strong>
                        </p>
                      )}
                      {selectedCard.notes && (
                        <p className="text-[11px] text-[#4B5B55] pt-1">{selectedCard.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPrint({
                            kind: 'card_statement',
                            card: selectedCard,
                            transactions: selectedCardTxs,
                            generatedBy: currentUser.displayName,
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>كشف حساب PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="px-3 py-1.5 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تصدير Excel</span>
                      </button>
                    </div>

                    {isSupervisor && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {selectedCard.status === 'active' ? (
                          <button
                            type="button"
                            disabled={busyOp}
                            onClick={() => handleToggleCardStatus('frozen')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B]/35 rounded-md inline-flex items-center gap-1"
                          >
                            <Lock className="w-3 h-3" />
                            <span>تجميد مؤقت</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyOp}
                            onClick={() => handleToggleCardStatus('active')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#065F46] bg-[#ECFDF5] border border-[#16A34A]/30 rounded-md inline-flex items-center gap-1"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>إعادة تفعيل</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Supervisor Wallet Operation Panel */}
                {isSupervisor ? (
                  <form
                    onSubmit={handleExecuteOp}
                    className="pt-5 border-t border-[#EEF1F0] space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#154035]" />
                        <h3 className="font-display font-bold text-sm text-[#1A2421]">
                          تنفيذ عملية مالية موثقة على المحفظة
                        </h3>
                      </div>

                      <div className="flex flex-wrap gap-1 p-1 bg-[#EEF1F0] rounded-lg">
                        {(
                          [
                            ['topup', 'شحن رصيد'],
                            ['hold', 'حجز لطلب'],
                            ['settle', 'تسوية تنفيذ'],
                            ['release', 'تحرير حجز'],
                            ['refund', 'استرداد'],
                          ] as [OpMode, string][]
                        ).map(([mode, lbl]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setOpMode(mode)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap ${
                              opMode === mode
                                ? 'bg-white text-[#154035] shadow-xs'
                                : 'text-[#5D6B67]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {['hold', 'settle', 'release'].includes(opMode) && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                            ربط برقم طلب (اختياري)
                          </label>
                          <select
                            value={opOrderRef}
                            onChange={(e) => handleSelectOrderForOp(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                          >
                            <option value="">— اختيار طلب مفتوح —</option>
                            {openOrders.map((o) => (
                              <option key={o.trackingNumber} value={o.trackingNumber}>
                                {o.trackingNumber} · {o.customerCompany || o.customerName}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {opMode === 'settle' && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                            المبلغ المحجوز سابقاً (ل.س)
                          </label>
                          <input
                            type="number"
                            min={0}
                            required
                            value={opHeldBase}
                            onChange={(e) => setOpHeldBase(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                          {opMode === 'settle' ? 'المبلغ الفعلي المُسلَّم (ل.س)' : 'المبلغ (ل.س)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={opAmount}
                          onChange={(e) => setOpAmount(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                        />
                      </div>

                      {(selectedCard.walletType === 'liter_quota' || opMode === 'settle') && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                            الكمية (لتر)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={opLiters}
                            onChange={(e) => setOpLiters(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                          />
                        </div>
                      )}

                      {(opMode === 'topup' || opMode === 'refund') && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                            طريقة الدفع
                          </label>
                          <select
                            value={opPaymentMethod}
                            onChange={(e) => setOpPaymentMethod(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                          >
                            <option value="bank_transfer">تحويل بنكي</option>
                            <option value="cash">نقدي / صندوق</option>
                            <option value="cheque">شيك مصدق</option>
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-[#5D6B67] mb-1">
                          رقم الإشعار / الفاتورة
                        </label>
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.invoiceRefMax}
                          value={opInvoiceRef}
                          onChange={(e) => setOpInvoiceRef(e.target.value)}
                          placeholder="INV- / سند تسليم"
                          className="w-full px-3 py-2 text-xs font-mono-code rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.txNoteMax}
                        value={opNote}
                        onChange={(e) => setOpNote(e.target.value)}
                        placeholder="بيان الحركة المحاسبية (يُحفظ نهائياً في السجل)..."
                        className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                      />
                      <button
                        type="submit"
                        disabled={busyOp}
                        className="px-5 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{busyOp ? 'جاري التنفيذ...' : `اعتماد ${WALLET_TX_META[opMode].labelAr}`}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="pt-4 border-t border-[#EEF1F0] flex items-center gap-2 text-xs text-[#5D6B67]">
                    <Lock className="w-4 h-4 text-[#154035]" />
                    <span>
                      عمليات الشحن والحجز والتسوية مخصّصة لصلاحية المشرف وقسم البطاقات والمالية لحماية الأرصدة.
                    </span>
                  </div>
                )}
              </div>

              {/* Immutable Ledger Table */}
              <div className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-sm text-[#1A2421]">
                    دفتر الحركات المالية غير القابل للتعديل ({selectedCardTxs.length})
                  </h3>
                  <span className="text-[11px] text-[#5D6B67]">
                    كل حركة موثقة بالرصيد قبل وبعد ومنفذ العملية
                  </span>
                </div>

                {selectedCardTxs.length === 0 ? (
                  <p className="text-xs text-[#5D6B67] py-4 text-center">
                    لا توجد حركات مسجلة لهذه البطاقة بعد.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#DDE5E1] text-[#5D6B67]">
                          <th className="py-2 pl-3 font-semibold">الحركة</th>
                          <th className="py-2 px-3 font-semibold">القيمة</th>
                          <th className="py-2 px-3 font-semibold">الرصيد المتاح بعد</th>
                          <th className="py-2 px-3 font-semibold">المحجوز بعد</th>
                          <th className="py-2 px-3 font-semibold">الطلب / الفاتورة</th>
                          <th className="py-2 pr-3 font-semibold">البيان والمسؤول</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedCardTxs.map((tx) => {
                          const meta = WALLET_TX_META[tx.txType];
                          return (
                            <tr
                              key={tx.id}
                              className="border-b border-[#F3F5F4] last:border-b-0 align-top"
                            >
                              <td className="py-2.5 pl-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 font-bold ${
                                    meta.tone === 'green'
                                      ? 'text-[#065F46]'
                                      : meta.tone === 'amber'
                                      ? 'text-[#92400E]'
                                      : meta.tone === 'teal'
                                      ? 'text-[#0F766E]'
                                      : 'text-[#991B1B]'
                                  }`}
                                >
                                  {meta.sign === '+' ? (
                                    <ArrowDownLeft className="w-3.5 h-3.5" />
                                  ) : (
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  )}
                                  {meta.labelAr}
                                </span>
                                <p className="text-[10px] text-[#5D6B67] tabular-nums mt-0.5">
                                  {tx.createdAtText}
                                </p>
                              </td>
                              <td className="py-2.5 px-3 font-mono-code tabular-nums whitespace-nowrap">
                                {tx.amountSyp > 0 ? formatSyp(tx.amountSyp) : ''}
                                {tx.liters > 0
                                  ? `${tx.amountSyp > 0 ? ' · ' : ''}${formatLiters(tx.liters)}`
                                  : ''}
                                {tx.amountSyp === 0 && tx.liters === 0 ? '—' : ''}
                              </td>
                              <td className="py-2.5 px-3 font-mono-code tabular-nums font-semibold text-[#154035] whitespace-nowrap">
                                {formatSyp(tx.balanceAfterSyp)}
                              </td>
                              <td className="py-2.5 px-3 font-mono-code tabular-nums text-[#B45309] whitespace-nowrap">
                                {formatSyp(tx.reservedAfterSyp)}
                              </td>
                              <td className="py-2.5 px-3 font-mono-code text-[11px] whitespace-nowrap">
                                {[tx.orderRef, tx.invoiceRef].filter(Boolean).join(' · ') || '—'}
                              </td>
                              <td className="py-2.5 pr-3">
                                <p className="text-[#1A2421]">{tx.note}</p>
                                <p className="text-[10px] text-[#5D6B67] mt-0.5">
                                  {tx.createdByName} ·{' '}
                                  {PAYMENT_METHOD_LABELS[tx.paymentMethod] || tx.paymentMethod}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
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

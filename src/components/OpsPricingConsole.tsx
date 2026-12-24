import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  History,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatSyp } from '../data/taibaDefaults';
import {
  inviteSalesMember,
  removeSalesInvite,
  toggleSalesUserActive,
  updateFuelPriceWithAudit,
} from '../services/taibaDb';
import {
  FIELD_LIMITS,
  FuelPrice,
  FuelType,
  PriceAuditLog,
  SalesInvite,
  SalesRole,
  SalesUser,
} from '../types/taiba';

interface OpsPricingConsoleProps {
  currentUser: SalesUser;
  fuelPrices: Record<FuelType, FuelPrice>;
  hasLiveFuelDocs: boolean;
  auditLogs: PriceAuditLog[];
  salesUsers: SalesUser[];
  salesInvites: SalesInvite[];
  onSeedSampleData: () => Promise<void>;
  seeding: boolean;
}

const FUEL_KEYS: FuelType[] = ['mazot', 'gas90', 'gas95'];

export const OpsPricingConsole: React.FC<OpsPricingConsoleProps> = ({
  currentUser,
  fuelPrices,
  hasLiveFuelDocs,
  auditLogs,
  salesUsers,
  salesInvites,
  onSeedSampleData,
  seeding,
}) => {
  const isSupervisor = currentUser.role === 'supervisor';

  const [drafts, setDrafts] = useState<
    Record<
      FuelType,
      {
        basePricePerLiter: number;
        minWholesaleLiters: number;
        deliveryBaseFeeSyp: number;
        emergencyFeeSyp: number;
        reason: string;
      }
    >
  >({
    mazot: {
      basePricePerLiter: fuelPrices.mazot.basePricePerLiter,
      minWholesaleLiters: fuelPrices.mazot.minWholesaleLiters,
      deliveryBaseFeeSyp: fuelPrices.mazot.deliveryBaseFeeSyp,
      emergencyFeeSyp: fuelPrices.mazot.emergencyFeeSyp,
      reason: '',
    },
    gas90: {
      basePricePerLiter: fuelPrices.gas90.basePricePerLiter,
      minWholesaleLiters: fuelPrices.gas90.minWholesaleLiters,
      deliveryBaseFeeSyp: fuelPrices.gas90.deliveryBaseFeeSyp,
      emergencyFeeSyp: fuelPrices.gas90.emergencyFeeSyp,
      reason: '',
    },
    gas95: {
      basePricePerLiter: fuelPrices.gas95.basePricePerLiter,
      minWholesaleLiters: fuelPrices.gas95.minWholesaleLiters,
      deliveryBaseFeeSyp: fuelPrices.gas95.deliveryBaseFeeSyp,
      emergencyFeeSyp: fuelPrices.gas95.emergencyFeeSyp,
      reason: '',
    },
  });

  useEffect(() => {
    setDrafts((prev) => ({
      mazot: {
        basePricePerLiter: fuelPrices.mazot.basePricePerLiter,
        minWholesaleLiters: fuelPrices.mazot.minWholesaleLiters,
        deliveryBaseFeeSyp: fuelPrices.mazot.deliveryBaseFeeSyp,
        emergencyFeeSyp: fuelPrices.mazot.emergencyFeeSyp,
        reason: prev.mazot.reason,
      },
      gas90: {
        basePricePerLiter: fuelPrices.gas90.basePricePerLiter,
        minWholesaleLiters: fuelPrices.gas90.minWholesaleLiters,
        deliveryBaseFeeSyp: fuelPrices.gas90.deliveryBaseFeeSyp,
        emergencyFeeSyp: fuelPrices.gas90.emergencyFeeSyp,
        reason: prev.gas90.reason,
      },
      gas95: {
        basePricePerLiter: fuelPrices.gas95.basePricePerLiter,
        minWholesaleLiters: fuelPrices.gas95.minWholesaleLiters,
        deliveryBaseFeeSyp: fuelPrices.gas95.deliveryBaseFeeSyp,
        emergencyFeeSyp: fuelPrices.gas95.emergencyFeeSyp,
        reason: prev.gas95.reason,
      },
    }));
  }, [fuelPrices]);

  const [savingFuel, setSavingFuel] = useState<FuelType | null>(null);
  const [savedFuelMsg, setSavedFuelMsg] = useState<string | null>(null);

  // Team invite form
  const [inviteName, setInviteName] = useState<string>('');
  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<SalesRole>('sales_rep');
  const [inviteRegion, setInviteRegion] = useState<string>('دمشق وريفها');
  const [invitePhone, setInvitePhone] = useState<string>('');
  const [inviting, setInviting] = useState<boolean>(false);
  const [teamMsg, setTeamMsg] = useState<string | null>(null);

  const handleSaveFuel = async (fKey: FuelType) => {
    if (!isSupervisor) return;
    const d = drafts[fKey];
    setSavingFuel(fKey);
    setSavedFuelMsg(null);
    try {
      await updateFuelPriceWithAudit(
        fuelPrices[fKey],
        d.basePricePerLiter,
        d.minWholesaleLiters,
        d.deliveryBaseFeeSyp,
        d.emergencyFeeSyp,
        d.reason || 'تحديث تسعيرة التشغيل الأساسية',
        currentUser
      );
      setDrafts((prev) => ({
        ...prev,
        [fKey]: { ...prev[fKey], reason: '' },
      }));
      setSavedFuelMsg(
        `تم تحديث سعر ${fuelPrices[fKey].nameAr} وانعكست التسعيرة فوراً في حاسبة العميل والمبيعات مع توثيق سجل التدقيق.`
      );
    } catch {
      setSavedFuelMsg('تعذر حفظ السعر الجديد. يرجى التحقق من صلاحيات المشرف.');
    } finally {
      setSavingFuel(null);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupervisor) return;
    if (!inviteEmail.includes('@')) {
      setTeamMsg('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    setInviting(true);
    setTeamMsg(null);
    try {
      await inviteSalesMember(
        inviteEmail,
        inviteName,
        inviteRole,
        inviteRegion,
        invitePhone,
        currentUser
      );
      setInviteName('');
      setInviteEmail('');
      setInvitePhone('');
      setTeamMsg('تمت إضافة حساب المبيعات بنجاح. يمكن للعضو الدخول مباشرة بحساب Google الخاص به.');
    } catch {
      setTeamMsg('تعذر إضافة الحساب. تأكد من صحة البريد الإلكتروني وصلاحيات المشرف.');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#154035] mb-1">
            لوحة أسعار التشغيل (Ops Pricing) · سجل التدقيق وحسابات الفريق
          </p>
          <h1 className="font-display font-bold text-2xl text-[#1A2421]">
            إدارة تسعيرة المحروقات الأساسية وسجل الرقابة
          </h1>
          <p className="text-xs text-[#4B5B55] mt-1">
            أي تعديل في الأسعار ينعكس لحظياً على حاسبة بوابة العميل ولوحة عروض الأسعار لدى المندوبين مع توثيق اسم المشرف والتوقيت.
          </p>
        </div>

        {isSupervisor && !hasLiveFuelDocs && (
          <button
            type="button"
            disabled={seeding}
            onClick={onSeedSampleData}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-2 whitespace-nowrap self-start"
          >
            <Database className="w-4 h-4" />
            <span>{seeding ? 'جاري التهيئة...' : 'تثبيت الأسعار الافتراضية في القاعدة'}</span>
          </button>
        )}
      </section>

      {!isSupervisor && (
        <div className="bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl p-4 text-xs text-[#78350F]">
          أنت تستعرض هذه الشاشة بصلاحية <strong>مندوب مبيعات</strong> (للقراءة والاطلاع فقط). تعديل أسعار التشغيل الأساسية أو إدارة حسابات الفريق متاح لحساب المشرف فقط.
        </div>
      )}

      {savedFuelMsg && (
        <div className="bg-[#ECFDF5] border border-[#16A34A]/30 rounded-xl p-4 text-xs text-[#065F46] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedFuelMsg}</span>
        </div>
      )}

      {/* Fuel Pricing Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {FUEL_KEYS.map((fKey) => {
          const item = fuelPrices[fKey];
          const draft = drafts[fKey];
          return (
            <div
              key={fKey}
              className="bg-white border border-[#DDE5E1] rounded-xl p-5 space-y-4"
            >
              <div className="pb-3 border-b border-[#EEF1F0] flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#1A2421]">
                    {item.nameAr}
                  </h2>
                  <p className="text-[11px] text-[#5D6B67] mt-0.5">
                    آخر تحديث: {item.updatedAtText || '—'} · {item.updatedByName}
                  </p>
                </div>
                <span className="font-mono-code font-bold text-base text-[#154035] tabular-nums">
                  {formatSyp(item.basePricePerLiter)}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#1A2421] mb-1">
                    السعر الأساسي للتر (ل.س)
                  </label>
                  <input
                    type="number"
                    min={1}
                    disabled={!isSupervisor}
                    value={draft.basePricePerLiter}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [fKey]: { ...prev[fKey], basePricePerLiter: Number(e.target.value) },
                      }))
                    }
                    className="w-full px-3 py-2 font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white disabled:bg-[#FAFBFB] focus:outline-none focus:border-[#154035]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#1A2421] mb-1">
                      رسوم التوصيل الأساسية
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!isSupervisor}
                      value={draft.deliveryBaseFeeSyp}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [fKey]: { ...prev[fKey], deliveryBaseFeeSyp: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-3 py-2 font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white disabled:bg-[#FAFBFB] focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#1A2421] mb-1">
                      رسوم التوريد الفوري (Express)
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!isSupervisor}
                      value={draft.emergencyFeeSyp}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [fKey]: { ...prev[fKey], emergencyFeeSyp: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-3 py-2 font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white disabled:bg-[#FAFBFB] focus:outline-none focus:border-[#154035]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#1A2421] mb-1">
                    الحد الأدنى لطلب الجملة (لتر)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={100000}
                    disabled={!isSupervisor}
                    value={draft.minWholesaleLiters}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [fKey]: { ...prev[fKey], minWholesaleLiters: Number(e.target.value) },
                      }))
                    }
                    className="w-full px-3 py-2 font-mono-code tabular-nums rounded-lg border border-[#DDE5E1] bg-white disabled:bg-[#FAFBFB] focus:outline-none focus:border-[#154035]"
                  />
                </div>

                {isSupervisor && (
                  <>
                    <div>
                      <label className="block font-semibold text-[#1A2421] mb-1">
                        سبب التعديل (يُحفظ في سجل التدقيق)
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.reasonMax}
                        value={draft.reason}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [fKey]: { ...prev[fKey], reason: e.target.value },
                          }))
                        }
                        placeholder="مثال: نشرة أسعار المصافي الصباحية..."
                        className="w-full px-3 py-2 rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={savingFuel === fKey}
                      onClick={() => handleSaveFuel(fKey)}
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-60 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingFuel === fKey
                          ? 'جاري الحفظ والتوثيق...'
                          : 'حفظ التسعيرة وتوثيق التدقيق'}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Price Audit Log Table */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[#154035]" />
            <h2 className="font-display font-bold text-lg text-[#1A2421]">
              سجل تدقيق تعديلات الأسعار (من عدّل ومتى)
            </h2>
          </div>
          <span className="text-xs text-[#5D6B67] tabular-nums">
            {auditLogs.length} عمليات مسجلة
          </span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-[#5D6B67] py-4">
            لم يتم تسجيل أي تعديل أسعار بعد. عند تحديث أي سعر أعلاه سيظهر سجل التدقيق هنا مباشرة.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DDE5E1] text-[#5D6B67]">
                  <th className="py-2.5 px-3 font-semibold">التاريخ والوقت</th>
                  <th className="py-2.5 px-3 font-semibold">نوع الوقود</th>
                  <th className="py-2.5 px-3 font-semibold">السعر السابق</th>
                  <th className="py-2.5 px-3 font-semibold">السعر الجديد</th>
                  <th className="py-2.5 px-3 font-semibold">تعديل رسوم الفوري</th>
                  <th className="py-2.5 px-3 font-semibold">المشرف المعدِّل</th>
                  <th className="py-2.5 px-3 font-semibold">السبب</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="border-b border-[#F3F5F4] hover:bg-[#FAFBFB]"
                  >
                    <td className="py-3 px-3 text-[#5D6B67] tabular-nums whitespace-nowrap">
                      {log.changedAtText}
                    </td>
                    <td className="py-3 px-3 font-semibold text-[#1A2421]">
                      {log.fuelNameAr}
                    </td>
                    <td className="py-3 px-3 font-mono-code tabular-nums text-[#5D6B67]">
                      {formatSyp(log.previousPrice)}
                    </td>
                    <td className="py-3 px-3 font-mono-code font-bold tabular-nums text-[#154035]">
                      {formatSyp(log.newPrice)}
                    </td>
                    <td className="py-3 px-3 font-mono-code tabular-nums text-[#4B5B55]">
                      {formatSyp(log.previousEmergencyFee)} ←{' '}
                      <strong>{formatSyp(log.newEmergencyFee)}</strong>
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-[#1A2421] block">
                        {log.changedByName}
                      </span>
                      <span className="text-[11px] text-[#5D6B67] font-mono-code" dir="ltr">
                        {log.changedByEmail}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#4B5B55] max-w-xs">
                      {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Sales Team Accounts & Invites */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#154035]" />
            <div>
              <h2 className="font-display font-bold text-lg text-[#1A2421]">
                حسابات فريق المبيعات وصلاحيات الوصول
              </h2>
              <p className="text-xs text-[#5D6B67]">
                إضافة مندوبي المبيعات والمشرفين المعتمدين لإسناد الطلبات وإصدار عروض الأسعار
              </p>
            </div>
          </div>
          <span className="text-xs text-[#154035] font-semibold tabular-nums">
            {salesUsers.length + salesInvites.length} حساب
          </span>
        </div>

        {teamMsg && (
          <div className="p-3 rounded-lg bg-[#F0F4F2] border border-[#154035]/20 text-xs text-[#154035]">
            {teamMsg}
          </div>
        )}

        {isSupervisor && (
          <form
            onSubmit={handleInviteSubmit}
            className="bg-[#FAFBFB] border border-[#DDE5E1] rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] font-semibold text-[#1A2421] mb-1">
                اسم المندوب / المشرف
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.displayNameMax}
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="أحمد الخطيب"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[#1A2421] mb-1">
                البريد الإلكتروني (Google)
              </label>
              <input
                type="email"
                required
                maxLength={FIELD_LIMITS.emailMax}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="rep@taiba-fuel.com"
                dir="ltr"
                className="w-full px-3 py-2 text-xs font-mono-code rounded-lg border border-[#DDE5E1] bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#1A2421] mb-1">
                الدور
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as SalesRole)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white"
              >
                <option value="sales_rep">مندوب مبيعات</option>
                <option value="supervisor">مشرف تشغيل ومبيعات</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#1A2421] mb-1">
                المنطقة / الهاتف
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.regionMax}
                value={inviteRegion}
                onChange={(e) => setInviteRegion(e.target.value)}
                placeholder="دمشق وريفها"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDE5E1] bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={inviting}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{inviting ? 'جاري الإضافة...' : 'إضافة للحسابات'}</span>
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {salesUsers.map((u) => (
            <div
              key={u.uid}
              className="p-4 rounded-xl border border-[#DDE5E1] flex items-center justify-between gap-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#154035]" />
                  <span className="font-bold text-[#1A2421]">{u.displayName}</span>
                  <span className="text-[11px] text-[#5D6B67]">
                    · {u.role === 'supervisor' ? 'مشرف' : 'مندوب مبيعات'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5D6B67] font-mono-code mt-1" dir="ltr">
                  {u.email}
                </p>
                <p className="text-[11px] text-[#4B5B55] mt-0.5">
                  النطاق: {u.region || 'عام'} · الحالة:{' '}
                  <strong className={u.active ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                    {u.active ? 'نشط' : 'معلّق'}
                  </strong>
                </p>
              </div>
              {isSupervisor && u.uid !== currentUser.uid && (
                <button
                  type="button"
                  onClick={() => toggleSalesUserActive(u)}
                  className="px-3 py-1.5 text-[11px] font-semibold border border-[#DDE5E1] hover:border-[#154035] rounded-lg"
                >
                  {u.active ? 'تعليق الحساب' : 'تفعيل الحساب'}
                </button>
              )}
            </div>
          ))}

          {salesInvites.map((inv) => (
            <div
              key={inv.email}
              className="p-4 rounded-xl border border-dashed border-[#DDE5E1] bg-[#FAFBFB] flex items-center justify-between gap-3"
            >
              <div>
                <p className="font-bold text-[#1A2421]">
                  {inv.displayName}{' '}
                  <span className="text-[11px] font-normal text-[#B45309]">
                    · بانتظار أول تسجيل دخول
                  </span>
                </p>
                <p className="text-[11px] text-[#5D6B67] font-mono-code mt-1" dir="ltr">
                  {inv.email}
                </p>
                <p className="text-[11px] text-[#4B5B55] mt-0.5">
                  الدور: {inv.role === 'supervisor' ? 'مشرف' : 'مندوب مبيعات'} · {inv.region}
                </p>
              </div>
              {isSupervisor && (
                <button
                  type="button"
                  onClick={() => removeSalesInvite(inv.email)}
                  className="p-2 text-[#991B1B] hover:bg-[#FEF2F2] rounded-lg"
                  title="إلغاء الدعوة"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

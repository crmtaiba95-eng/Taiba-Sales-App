import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { LogOut, Zap } from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import { DEFAULT_FUEL_PRICES } from './data/taibaDefaults';
import {
  ensureSalesUserProfile,
  seedInitialWorkspaceData,
  subscribeCustomerCards,
  subscribeFuelPrices,
  subscribeOrderReminders,
  subscribePriceAuditLogs,
  subscribeSalesOrders,
  subscribeSalesTeam,
  subscribeWalletTransactions,
  toggleOrderReminderDone,
} from './services/taibaDb';
import {
  CustomerCard,
  FuelPrice,
  FuelType,
  OrderReminder,
  OrderType,
  PriceAuditLog,
  SalesInvite,
  SalesUser,
  WalletTransaction,
  WholesaleOrder,
} from './types/taiba';
import { ClientOrderPortal } from './components/ClientOrderPortal';
import { OrderTrackingView } from './components/OrderTrackingView';
import { SalesCrmDashboard } from './components/SalesCrmDashboard';
import { CardsWalletView } from './components/CardsWalletView';
import { ManagementReportsView } from './components/ManagementReportsView';
import { OpsPricingConsole } from './components/OpsPricingConsole';
import { SalesAuthGate } from './components/SalesAuthGate';
import {
  PrintableDocumentContent,
  PrintableDocumentModal,
} from './components/PrintableDocumentModal';
import { ReminderAlertCenter } from './components/ReminderAlertCenter';
import {
  loadSoundPreference,
  saveSoundPreference,
} from './utils/reminderNotifications';

type ActiveTab = 'portal' | 'tracking' | 'crm' | 'cards' | 'reports' | 'ops';

const RECENT_TRACKING_KEY = 'taiba_recent_tracking_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('portal');
  const [portalOrderType, setPortalOrderType] = useState<OrderType>('wholesale');
  const [selectedTrackingNumber, setSelectedTrackingNumber] = useState<string>('');
  const [recentTrackingNumbers, setRecentTrackingNumbers] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_TRACKING_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Live fuel prices (synced to both Client Portal & Sales CRM)
  const [fuelPrices, setFuelPrices] = useState<Record<FuelType, FuelPrice>>(DEFAULT_FUEL_PRICES);
  const [hasLiveFuelDocs, setHasLiveFuelDocs] = useState<boolean>(false);

  // Firebase Auth & Sales Profile Gate
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [salesProfile, setSalesProfile] = useState<SalesUser | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);

  // CRM & Ops Live State
  const [orders, setOrders] = useState<WholesaleOrder[]>([]);
  const [reminders, setReminders] = useState<OrderReminder[]>([]);
  const [customerCards, setCustomerCards] = useState<CustomerCard[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<PriceAuditLog[]>([]);
  const [salesUsers, setSalesUsers] = useState<SalesUser[]>([]);
  const [salesInvites, setSalesInvites] = useState<SalesInvite[]>([]);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [crmInitialOrderId, setCrmInitialOrderId] = useState<string | null>(null);
  const [initialCardNumber, setInitialCardNumber] = useState<string | null>(null);
  const [printContent, setPrintContent] = useState<PrintableDocumentContent | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(loadSoundPreference);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveSoundPreference(next);
      return next;
    });
  };

  // Subscribe to live base fuel prices globally
  useEffect(() => {
    const unsub = subscribeFuelPrices((prices, hasDocs) => {
      setFuelPrices(prices);
      setHasLiveFuelDocs(hasDocs);
    });
    return unsub;
  }, []);

  // Auth readiness & sales profile provisioning
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      setUnauthorizedEmail(null);

      if (!user) {
        setSalesProfile(null);
        setAuthReady(true);
        return;
      }

      setAuthLoading(true);
      try {
        const profile = await ensureSalesUserProfile(user);
        if (profile && profile.active) {
          setSalesProfile(profile);
        } else {
          setSalesProfile(null);
          setUnauthorizedEmail(user.email || 'غير معروف');
        }
      } catch (err) {
        setSalesProfile(null);
        setAuthError(
          err instanceof Error
            ? 'تعذر التحقق من صلاحيات حساب فريق المبيعات.'
            : 'خطأ في المصادقة.'
        );
      } finally {
        setAuthLoading(false);
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  const isStaffAuthorized = Boolean(authReady && firebaseUser && salesProfile?.active);

  // Live Sales Orders & Ops Logs & Sales Team (strictly gated on verified sales auth)
  useEffect(() => {
    if (!isStaffAuthorized || !salesProfile) {
      setOrders([]);
      setReminders([]);
      setCustomerCards([]);
      setWalletTransactions([]);
      setAuditLogs([]);
      setSalesUsers([]);
      setSalesInvites([]);
      return;
    }

    const unsubOrders = subscribeSalesOrders(true, setOrders);
    const unsubReminders = subscribeOrderReminders(true, setReminders);
    const unsubCards = subscribeCustomerCards(true, setCustomerCards);
    const unsubTxs = subscribeWalletTransactions(true, setWalletTransactions);
    const unsubLogs = subscribePriceAuditLogs(true, setAuditLogs);
    const unsubTeam = subscribeSalesTeam(
      true,
      salesProfile.role === 'supervisor',
      (users, invites) => {
        setSalesUsers(users);
        setSalesInvites(invites);
      }
    );

    return () => {
      unsubOrders();
      unsubReminders();
      unsubCards();
      unsubTxs();
      unsubLogs();
      unsubTeam();
    };
  }, [isStaffAuthorized, salesProfile?.uid, salesProfile?.role]);

  const handleOrderCreated = (trackingNumber: string) => {
    setSelectedTrackingNumber(trackingNumber);
    setRecentTrackingNumbers((prev) => {
      const next = [trackingNumber, ...prev.filter((id) => id !== trackingNumber)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_TRACKING_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setActiveTab('tracking');
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error && err.message.includes('popup-closed')
          ? 'تم إغلاق نافذة تسجيل الدخول قبل الإتمام.'
          : 'تعذر تسجيل الدخول عبر Google. يرجى السماح بالنوافذ المنبثقة والمحاولة مجدداً.'
      );
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setSalesProfile(null);
    setUnauthorizedEmail(null);
  };

  const handleSeedSampleData = async () => {
    if (!salesProfile || salesProfile.role !== 'supervisor') return;
    setSeeding(true);
    try {
      await seedInitialWorkspaceData(salesProfile);
    } finally {
      setSeeding(false);
    }
  };

  const handleEmergencyShortcut = () => {
    setPortalOrderType('emergency');
    setActiveTab('portal');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isStaffTab =
    activeTab === 'crm' ||
    activeTab === 'cards' ||
    activeTab === 'reports' ||
    activeTab === 'ops';

  return (
    <>
      <div id="app-shell" className="min-h-screen flex flex-col bg-[#F6F8F7] text-[#1A2421]">
        {/* Strict 3-Zone Top Bar Contract (5 links max) */}
        <header className="no-print sticky top-0 z-30 bg-white border-b border-[#DDE5E1]">
          <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('portal');
              }}
              className="font-display font-bold text-lg text-[#154035] whitespace-nowrap shrink-0"
            >
              شركة طيبة للمحروقات
            </a>

            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:flex items-center gap-5 text-sm font-medium"
            >
              <button
                type="button"
                onClick={() => setActiveTab('portal')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'portal'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                بوابة الطلبات
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tracking')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'tracking'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                تتبع الطلب
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('crm')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'crm'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                المبيعات (CRM)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cards')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'cards'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                البطاقات والمحافظ
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'reports'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                تقارير الإدارة
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ops')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'ops'
                    ? 'border-[#154035] text-[#154035] font-semibold'
                    : 'border-transparent text-[#5D6B67] hover:text-[#1A2421]'
                }`}
              >
                أسعار التشغيل
              </button>
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              {isStaffTab && isStaffAuthorized ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-4 py-2 text-xs font-semibold text-[#1A2421] bg-[#EEF1F0] hover:bg-[#DDE5E1] rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEmergencyShortcut}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Zap className="w-3.5 h-3.5 text-[#FBBF24]" />
                  <span>طلب صهريج فوري</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile navigation row */}
          <div className="md:hidden border-t border-[#EEF1F0] px-4 py-2 flex items-center gap-2 overflow-x-auto">
            {(
              [
                ['portal', 'الطلبات'],
                ['tracking', 'التتبع'],
                ['crm', 'المبيعات CRM'],
                ['cards', 'البطاقات والمحافظ'],
                ['reports', 'التقارير'],
                ['ops', 'الأسعار'],
              ] as [ActiveTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'bg-[#154035] text-white'
                    : 'text-[#4B5B55] bg-[#F3F5F4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {!hasLiveFuelDocs && (
          <div className="no-print bg-[#FFF7E8] border-b border-[#F2D9A7] text-[#7A4D00]">
            <div className="max-w-[1440px] mx-auto px-6 py-2 text-xs font-medium text-center">
              يعمل التطبيق حاليًا بأسعار مرجعية ووضع تخزين تجريبي لأن خدمة البيانات غير متصلة.
            </div>
          </div>
        )}

        <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-7">
          {activeTab === 'portal' && (
            <ClientOrderPortal
              fuelPrices={fuelPrices}
              orderType={portalOrderType}
              onOrderTypeChange={setPortalOrderType}
              onOrderCreated={handleOrderCreated}
              onOpenPrint={setPrintContent}
            />
          )}

          {activeTab === 'tracking' && (
            <OrderTrackingView
              initialTrackingNumber={selectedTrackingNumber}
              recentTrackingNumbers={recentTrackingNumbers}
            />
          )}

          {activeTab === 'crm' &&
            (isStaffAuthorized && salesProfile ? (
              <SalesCrmDashboard
                currentUser={salesProfile}
                orders={orders}
                reminders={reminders}
                customerCards={customerCards}
                fuelPrices={fuelPrices}
                salesUsers={salesUsers}
                salesInvites={salesInvites}
                onSeedSampleData={handleSeedSampleData}
                seeding={seeding}
                onOpenPrint={setPrintContent}
                initialSelectedOrderId={crmInitialOrderId}
                soundEnabled={soundEnabled}
                onToggleSound={handleToggleSound}
                onJumpToCard={(cardNumber) => {
                  setInitialCardNumber(cardNumber);
                  setActiveTab('cards');
                }}
              />
            ) : (
              <SalesAuthGate
                firebaseUser={firebaseUser}
                authLoading={authLoading || !authReady}
                authError={authError}
                unauthorizedEmail={unauthorizedEmail}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleSignOut}
                title="تسجيل الدخول إلى لوحة فريق المبيعات (CRM)"
                subtitle="استعرض طلبات الجملة والتوريد الفوري لحظياً، أسند الطلبات للمندوبين، صدّر بطاقة الطلب PDF، وأدر تذكيرات المتابعة."
              />
            ))}

          {activeTab === 'cards' &&
            (isStaffAuthorized && salesProfile ? (
              <CardsWalletView
                currentUser={salesProfile}
                cards={customerCards}
                transactions={walletTransactions}
                orders={orders}
                onOpenPrint={setPrintContent}
                initialSelectedCardNumber={initialCardNumber}
              />
            ) : (
              <SalesAuthGate
                firebaseUser={firebaseUser}
                authLoading={authLoading || !authReady}
                authError={authError}
                unauthorizedEmail={unauthorizedEmail}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleSignOut}
                title="تسجيل الدخول إلى قسم البطاقات المؤتمتة والمحافظ الإلكترونية"
                subtitle="إدارة بطاقات العملاء والمحافظ المالية (مسبقة الدفع، حصص اللترات، والسقوف الائتمانية) مع سجل حركات غير قابل للتعديل وكشوفات PDF."
              />
            ))}

          {activeTab === 'reports' &&
            (isStaffAuthorized && salesProfile ? (
              <ManagementReportsView
                currentUser={salesProfile}
                orders={orders}
                reminders={reminders}
                onOpenPrint={setPrintContent}
                onJumpToOrderInCrm={(trackingNumber) => {
                  setCrmInitialOrderId(trackingNumber);
                  setActiveTab('crm');
                }}
              />
            ) : (
              <SalesAuthGate
                firebaseUser={firebaseUser}
                authLoading={authLoading || !authReady}
                authError={authError}
                unauthorizedEmail={unauthorizedEmail}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleSignOut}
                title="تسجيل الدخول إلى تقارير الإدارة والمنفذة والمفتوحة"
                subtitle="استعرض أداء المندوبين ومؤشرات الإيرادات والكميات وصدّر تقارير PDF و Excel للطلبات المفتوحة والمنفذة والتذكيرات."
              />
            ))}

          {activeTab === 'ops' &&
            (isStaffAuthorized && salesProfile ? (
              <OpsPricingConsole
                currentUser={salesProfile}
                fuelPrices={fuelPrices}
                hasLiveFuelDocs={hasLiveFuelDocs}
                auditLogs={auditLogs}
                salesUsers={salesUsers}
                salesInvites={salesInvites}
                onSeedSampleData={handleSeedSampleData}
                seeding={seeding}
              />
            ) : (
              <SalesAuthGate
                firebaseUser={firebaseUser}
                authLoading={authLoading || !authReady}
                authError={authError}
                unauthorizedEmail={unauthorizedEmail}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleSignOut}
                title="تسجيل الدخول إلى لوحة أسعار التشغيل (Ops Pricing)"
                subtitle="تحديث أسعار الوقود الأساسية ورسوم التوريد الفوري (Express) والتوصيل مع توثيق سجل التدقيق وإدارة حسابات فريق المبيعات."
              />
            ))}
        </main>

        <footer className="no-print border-t border-[#DDE5E1] bg-white mt-8">
          <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#5D6B67]">
            <span>
              شركة طيبة للمحروقات · منصة مبيعات الجملة والتوريد السريع وإدارة وتقارير المبيعات
            </span>
            <span>
              التسعيرة الأساسية متزامنة لحظياً بين التشغيل والمبيعات وبوابة العميل
            </span>
          </div>
        </footer>
      </div>

      {isStaffAuthorized && (
        <ReminderAlertCenter
          reminders={reminders}
          orders={orders}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onOpenOrder={(trackingNumber) => {
            setCrmInitialOrderId(trackingNumber);
            setActiveTab('crm');
          }}
          onMarkDone={toggleOrderReminderDone}
        />
      )}

      <PrintableDocumentModal
        content={printContent}
        onClose={() => setPrintContent(null)}
      />
    </>
  );
}

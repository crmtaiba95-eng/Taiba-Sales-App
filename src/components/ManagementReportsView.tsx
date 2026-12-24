import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  formatLiters,
  formatSyp,
  ORDER_STATUS_META,
} from '../data/taibaDefaults';
import {
  deleteOrderReminder,
  toggleOrderReminderDone,
} from '../services/taibaDb';
import {
  OrderReminder,
  SalesUser,
  WholesaleOrder,
} from '../types/taiba';
import {
  downloadOrdersCsv,
  downloadRepPerformanceCsv,
  RepPerformanceRow,
} from '../utils/exportCsv';
import { computeSmartOrderAlerts } from '../utils/orderAlerts';
import { PrintableDocumentContent } from './PrintableDocumentModal';

interface ManagementReportsViewProps {
  currentUser: SalesUser;
  orders: WholesaleOrder[];
  reminders: OrderReminder[];
  onOpenPrint: (doc: PrintableDocumentContent) => void;
  onJumpToOrderInCrm: (trackingNumber: string) => void;
}

type ReportTab = 'summary' | 'open' | 'completed' | 'reminders' | 'rejected';

export const ManagementReportsView: React.FC<ManagementReportsViewProps> = ({
  currentUser,
  orders,
  reminders,
  onOpenPrint,
  onJumpToOrderInCrm,
}) => {
  const [subTab, setSubTab] = useState<ReportTab>('summary');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [fuelFilter, setFuelFilter] = useState<string>('all');

  const cities = useMemo(
    () => Array.from(new Set(orders.map((o) => o.city))).sort(),
    [orders]
  );

  const filteredBase = useMemo(
    () =>
      orders.filter((o) => {
        if (cityFilter !== 'all' && o.city !== cityFilter) return false;
        if (fuelFilter !== 'all' && o.fuelType !== fuelFilter) return false;
        return true;
      }),
    [orders, cityFilter, fuelFilter]
  );

  const openOrders = useMemo(
    () => filteredBase.filter((o) => !['completed', 'rejected'].includes(o.status)),
    [filteredBase]
  );

  const completedOrders = useMemo(
    () => filteredBase.filter((o) => o.status === 'completed'),
    [filteredBase]
  );

  const rejectedOrders = useMemo(
    () => filteredBase.filter((o) => o.status === 'rejected'),
    [filteredBase]
  );

  const metrics = useMemo(() => {
    const completedRevenue = completedOrders.reduce(
      (sum, o) => sum + (o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal),
      0
    );
    const completedLiters = completedOrders.reduce((sum, o) => sum + o.quantityLiters, 0);
    const openPipelineValue = openOrders.reduce(
      (sum, o) => sum + (o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal),
      0
    );
    const fastTrackActiveCount = openOrders.filter((o) => o.orderType === 'emergency').length;
    const closedTotal = completedOrders.length + rejectedOrders.length;
    const conversionRate = closedTotal > 0 ? (completedOrders.length / closedTotal) * 100 : 0;
    const avgOrderValue = completedOrders.length > 0 ? completedRevenue / completedOrders.length : 0;
    return {
      completedRevenue,
      completedLiters,
      openPipelineValue,
      fastTrackActiveCount,
      conversionRate,
      avgOrderValue,
    };
  }, [completedOrders, openOrders, rejectedOrders]);

  const repRows: RepPerformanceRow[] = useMemo(() => {
    const map = new Map<string, RepPerformanceRow>();
    for (const o of filteredBase) {
      const name = o.assignedRepName || 'غير مسند بعد';
      if (!map.has(name)) {
        map.set(name, {
          repName: name,
          totalOrders: 0,
          completedCount: 0,
          openCount: 0,
          rejectedCount: 0,
          conversionRate: 0,
          totalLiters: 0,
          completedRevenue: 0,
        });
      }
      const row = map.get(name)!;
      row.totalOrders += 1;
      row.totalLiters += o.quantityLiters;
      if (o.status === 'completed') {
        row.completedCount += 1;
        row.completedRevenue += o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal;
      } else if (o.status === 'rejected') {
        row.rejectedCount += 1;
      } else {
        row.openCount += 1;
      }
    }
    const list = Array.from(map.values()).map((r) => ({
      ...r,
      conversionRate: r.totalOrders > 0 ? (r.completedCount / r.totalOrders) * 100 : 0,
    }));
    return list.sort((a, b) => b.completedRevenue - a.completedRevenue || b.totalOrders - a.totalOrders);
  }, [filteredBase]);

  const fuelRows = useMemo(() => {
    const map = new Map<string, { name: string; count: number; liters: number; revenue: number }>();
    for (const o of filteredBase) {
      if (!map.has(o.fuelNameAr)) {
        map.set(o.fuelNameAr, { name: o.fuelNameAr, count: 0, liters: 0, revenue: 0 });
      }
      const f = map.get(o.fuelNameAr)!;
      f.count += 1;
      f.liters += o.quantityLiters;
      f.revenue += o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal;
    }
    return Array.from(map.values()).sort((a, b) => b.liters - a.liters);
  }, [filteredBase]);

  const cityRows = useMemo(() => {
    const map = new Map<string, { name: string; count: number; liters: number }>();
    for (const o of filteredBase) {
      if (!map.has(o.city)) {
        map.set(o.city, { name: o.city, count: 0, liters: 0 });
      }
      const c = map.get(o.city)!;
      c.count += 1;
      c.liters += o.quantityLiters;
    }
    return Array.from(map.values()).sort((a, b) => b.liters - a.liters);
  }, [filteredBase]);

  const smartAlerts = useMemo(() => computeSmartOrderAlerts(orders), [orders]);
  const pendingCustomReminders = useMemo(
    () => reminders.filter((r) => !r.done),
    [reminders]
  );

  const maxFuelLiters = Math.max(1, ...fuelRows.map((f) => f.liters));
  const maxCityLiters = Math.max(1, ...cityRows.map((c) => c.liters));

  const todayStamp = new Date().toISOString().slice(0, 10);

  const openManagementPdf = () => {
    onOpenPrint({
      kind: 'management_summary',
      title: 'التقرير التنفيذي لإدارة المبيعات',
      subtitle: 'ملخص الأداء الشامل لطلبات الجملة والتوريد السريع ومندوبي المبيعات والتوزيع الجغرافي',
      generatedBy: currentUser.displayName,
      totalOrders: filteredBase.length,
      completedCount: completedOrders.length,
      openCount: openOrders.length,
      rejectedCount: rejectedOrders.length,
      fastTrackActiveCount: metrics.fastTrackActiveCount,
      completedRevenue: metrics.completedRevenue,
      completedLiters: metrics.completedLiters,
      openPipelineValue: metrics.openPipelineValue,
      repRows,
      fuelRows,
      cityRows,
    });
  };

  const openListPdf = (kind: 'open' | 'completed' | 'rejected') => {
    const list =
      kind === 'open' ? openOrders : kind === 'completed' ? completedOrders : rejectedOrders;
    const title =
      kind === 'open'
        ? 'تقرير الطلبات المفتوحة وقيد المتابعة'
        : kind === 'completed'
        ? 'تقرير الطلبات المنفذة والمغلقة'
        : 'تقرير الطلبات المرفوضة والملغاة';
    const subtitle =
      kind === 'open'
        ? 'يشمل كافة الطلبات الجارية مع بيانات التواصل والعناوين وحالات المتابعة الحالية.'
        : kind === 'completed'
        ? 'يشمل الطلبات التي تم تسليمها وإغلاقها بنجاح مع القيمة الإجمالية والكميات.'
        : 'تحليل الطلبات المغلقة بالرفض أو الإلغاء لمراجعة الأسباب وتقليل الفاقد البيعي.';

    onOpenPrint({
      kind: 'orders_report',
      title,
      subtitle,
      reportCode: `RPT-${kind.toUpperCase()}-${todayStamp}`,
      orders: list,
      generatedBy: currentUser.displayName,
    });
  };

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#EEF1F0]">
          <div>
            <p className="text-xs font-semibold text-[#154035] mb-1">
              مركز تقارير إدارة المبيعات والمتابعة · {currentUser.displayName}
            </p>
            <h1 className="font-display font-bold text-2xl text-[#1A2421]">
              تقارير الطلبات المفتوحة والمنفذة وأداء الفريق
            </h1>
            <p className="text-xs text-[#4B5B55] mt-1">
              مؤشرات تنفيذية شاملة لمدير وموظفي المبيعات مع تصدير فوري بصيغة PDF وملفات Excel (CSV) باللغة العربية.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openManagementPdf}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>تصدير التقرير التنفيذي PDF</span>
            </button>
            <button
              type="button"
              onClick={() => openListPdf('open')}
              className="px-3.5 py-2 text-xs font-semibold text-[#154035] bg-white border border-[#154035] hover:bg-[#154035]/5 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>المفتوحة PDF</span>
            </button>
            <button
              type="button"
              onClick={() => openListPdf('completed')}
              className="px-3.5 py-2 text-xs font-semibold text-[#154035] bg-white border border-[#154035] hover:bg-[#154035]/5 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>المنفذة PDF</span>
            </button>
          </div>
        </div>

        {/* Executive KPI Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">إجمالي الإيرادات المنفذة</p>
            <p className="font-display font-bold text-lg text-[#154035] tabular-nums">
              {formatSyp(metrics.completedRevenue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">اللترات المسلمة</p>
            <p className="font-display font-bold text-lg text-[#1A2421] tabular-nums">
              {formatLiters(metrics.completedLiters)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">قيمة الطلبات المفتوحة</p>
            <p className="font-display font-bold text-lg text-[#B45309] tabular-nums">
              {formatSyp(metrics.openPipelineValue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">نسبة الإغلاق الناجح</p>
            <p className="font-display font-bold text-lg text-[#16A34A] tabular-nums">
              {metrics.conversionRate.toFixed(1)}%
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">متوسط قيمة الطلب المنفذ</p>
            <p className="font-display font-bold text-lg text-[#1A2421] tabular-nums">
              {formatSyp(metrics.avgOrderValue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5D6B67] mb-1">تنبيهات وتذكيرات نشطة</p>
            <p className="font-display font-bold text-lg text-[#DC2626] tabular-nums">
              {smartAlerts.length + pendingCustomReminders.length}
            </p>
          </div>
        </div>
      </section>

      {/* Sub-navigation & Filters */}
      <section className="bg-white border border-[#DDE5E1] rounded-xl p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['summary', 'ملخص الإدارة والأداء', BarChart3],
              ['open', `الطلبات المفتوحة (${openOrders.length})`, AlertTriangle],
              ['completed', `الطلبات المنفذة (${completedOrders.length})`, CheckCircle2],
              [
                'reminders',
                `التذكيرات (${smartAlerts.length + pendingCustomReminders.length})`,
                Bell,
              ],
              ['rejected', `المرفوضة (${rejectedOrders.length})`, TrendingUp],
            ] as [ReportTab, string, React.FC<{ className?: string }>][]
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                subTab === key
                  ? 'bg-[#154035] text-white'
                  : 'text-[#4B5B55] hover:bg-[#F3F5F4]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fuelFilter}
            onChange={(e) => setFuelFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB]"
          >
            <option value="all">كل أنواع الوقود</option>
            <option value="mazot">مازوت صناعي وتدفئة</option>
            <option value="gas90">بنزين أوكتان ٩٠</option>
            <option value="gas95">بنزين أوكتان ٩٥</option>
          </select>

          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[#DDE5E1] bg-[#FAFBFB]"
          >
            <option value="all">كل المدن والمناطق</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Summary & Team Performance */}
      {subTab === 'summary' && (
        <div className="space-y-6">
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#154035]" />
                <h2 className="font-display font-bold text-lg text-[#1A2421]">
                  تقرير أداء موظفي المبيعات ومعدلات الإغلاق
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadRepPerformanceCsv(repRows, `taiba-sales-team-${todayStamp}.csv`)
                }
                className="px-3 py-1.5 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] rounded-lg inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>تصدير Excel (CSV)</span>
              </button>
            </div>

            {repRows.length === 0 ? (
              <p className="text-xs text-[#5D6B67] py-4">لا توجد طلبات مسجلة لعرض الأداء بعد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#DDE5E1] text-[#5D6B67]">
                      <th className="py-2.5 px-3 font-semibold">مندوب المبيعات</th>
                      <th className="py-2.5 px-3 font-semibold">إجمالي الطلبات</th>
                      <th className="py-2.5 px-3 font-semibold">المنفذة</th>
                      <th className="py-2.5 px-3 font-semibold">المفتوحة</th>
                      <th className="py-2.5 px-3 font-semibold">المرفوضة</th>
                      <th className="py-2.5 px-3 font-semibold">نسبة الإغلاق</th>
                      <th className="py-2.5 px-3 font-semibold">إجمالي اللترات</th>
                      <th className="py-2.5 px-3 font-semibold">الإيرادات المنفذة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {repRows.map((r) => (
                      <tr
                        key={r.repName}
                        className="border-b border-[#F3F5F4] hover:bg-[#FAFBFB]"
                      >
                        <td className="py-3 px-3 font-bold text-[#1A2421]">{r.repName}</td>
                        <td className="py-3 px-3 tabular-nums">{r.totalOrders}</td>
                        <td className="py-3 px-3 tabular-nums font-semibold text-[#16A34A]">
                          {r.completedCount}
                        </td>
                        <td className="py-3 px-3 tabular-nums text-[#B45309]">{r.openCount}</td>
                        <td className="py-3 px-3 tabular-nums text-[#991B1B]">{r.rejectedCount}</td>
                        <td className="py-3 px-3 tabular-nums font-bold text-[#154035]">
                          {r.conversionRate.toFixed(1)}%
                        </td>
                        <td className="py-3 px-3 tabular-nums">{formatLiters(r.totalLiters)}</td>
                        <td className="py-3 px-3 font-mono-code font-bold tabular-nums text-[#154035]">
                          {formatSyp(r.completedRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
              <h3 className="font-display font-bold text-base text-[#1A2421] pb-2 border-b border-[#EEF1F0]">
                توزيع المبيعات حسب نوع الوقود
              </h3>
              {fuelRows.length === 0 ? (
                <p className="text-xs text-[#5D6B67]">لا توجد بيانات بعد.</p>
              ) : (
                <div className="space-y-4">
                  {fuelRows.map((f) => (
                    <div key={f.name} className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1A2421]">
                          {f.name} ({f.count} طلب)
                        </span>
                        <span className="font-mono-code tabular-nums text-[#154035] font-bold">
                          {formatLiters(f.liters)} · {formatSyp(f.revenue)}
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#EEF1F0] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#154035] rounded-full"
                          style={{ width: `${Math.max(6, (f.liters / maxFuelLiters) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
              <h3 className="font-display font-bold text-base text-[#1A2421] pb-2 border-b border-[#EEF1F0]">
                توزيع الطلبات حسب المدينة والمنطقة الصناعية
              </h3>
              {cityRows.length === 0 ? (
                <p className="text-xs text-[#5D6B67]">لا توجد بيانات بعد.</p>
              ) : (
                <div className="space-y-3.5">
                  {cityRows.slice(0, 7).map((c) => (
                    <div key={c.name} className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1A2421]">
                          {c.name} ({c.count} طلب)
                        </span>
                        <span className="font-mono-code tabular-nums text-[#4B5B55] font-semibold">
                          {formatLiters(c.liters)}
                        </span>
                      </div>
                      <div className="h-2 bg-[#EEF1F0] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#2C6E5D] rounded-full"
                          style={{ width: `${Math.max(6, (c.liters / maxCityLiters) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Open / Completed / Rejected Tables */}
      {(subTab === 'open' || subTab === 'completed' || subTab === 'rejected') && (() => {
        const list =
          subTab === 'open'
            ? openOrders
            : subTab === 'completed'
            ? completedOrders
            : rejectedOrders;
        const heading =
          subTab === 'open'
            ? 'سجل الطلبات المفتوحة وقيد التنفيذ'
            : subTab === 'completed'
            ? 'سجل الطلبات المنفذة والمغلقة بنجاح'
            : 'سجل الطلبات المرفوضة والملغاة';

        return (
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF1F0]">
              <div>
                <h2 className="font-display font-bold text-lg text-[#1A2421]">{heading}</h2>
                <p className="text-xs text-[#5D6B67]">
                  إجمالي السجلات المعروضة: <strong className="tabular-nums">{list.length}</strong> · الكميات:{' '}
                  <strong className="tabular-nums">
                    {formatLiters(list.reduce((s, o) => s + o.quantityLiters, 0))}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={list.length === 0}
                  onClick={() => openListPdf(subTab)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>تصدير التقرير PDF</span>
                </button>
                <button
                  type="button"
                  disabled={list.length === 0}
                  onClick={() =>
                    downloadOrdersCsv(list, `taiba-${subTab}-orders-${todayStamp}.csv`)
                  }
                  className="px-3.5 py-2 text-xs font-semibold text-[#154035] bg-[#F0F4F2] hover:bg-[#DDE5E1] disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>تصدير Excel (CSV)</span>
                </button>
              </div>
            </div>

            {list.length === 0 ? (
              <p className="text-xs text-[#5D6B67] py-8 text-center">
                لا توجد طلبات ضمن هذا التقرير حسب الفلاتر المختارة.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#DDE5E1] text-[#5D6B67]">
                      <th className="py-2.5 px-3 font-semibold">رقم التتبع</th>
                      <th className="py-2.5 px-3 font-semibold">العميل والتواصل</th>
                      <th className="py-2.5 px-3 font-semibold">الوقود والكمية</th>
                      <th className="py-2.5 px-3 font-semibold">العنوان والمدينة</th>
                      <th className="py-2.5 px-3 font-semibold">المندوب</th>
                      <th className="py-2.5 px-3 font-semibold">الحالة</th>
                      <th className="py-2.5 px-3 font-semibold">القيمة (ل.س)</th>
                      <th className="py-2.5 px-3 font-semibold">إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((o) => {
                      const meta = ORDER_STATUS_META[o.status];
                      return (
                        <tr
                          key={o.trackingNumber}
                          className="border-b border-[#F3F5F4] hover:bg-[#FAFBFB]"
                        >
                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onJumpToOrderInCrm(o.trackingNumber)}
                              className="font-mono-code font-bold text-[#154035] hover:underline"
                              dir="ltr"
                            >
                              {o.trackingNumber}
                            </button>
                            {o.orderType === 'emergency' && (
                              <span className="block text-[10px] font-bold text-[#B45309]">
                                مسار سريع
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-[#1A2421]">
                              {o.customerCompany || o.customerName}
                            </p>
                            <p className="text-[11px] text-[#5D6B67] font-mono-code" dir="ltr">
                              {o.customerPhone}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <p>{o.fuelNameAr}</p>
                            <p className="font-semibold tabular-nums">
                              {formatLiters(o.quantityLiters)}
                            </p>
                          </td>
                          <td className="py-3 px-3 max-w-[220px]">
                            <p className="font-semibold text-[#1A2421]">{o.city}</p>
                            <p className="text-[11px] text-[#5D6B67] truncate">{o.address}</p>
                          </td>
                          <td className="py-3 px-3">{o.assignedRepName || 'غير مسند'}</td>
                          <td className="py-3 px-3 font-semibold text-[#154035]">
                            {meta.labelAr}
                          </td>
                          <td className="py-3 px-3 font-mono-code tabular-nums font-semibold whitespace-nowrap">
                            {formatSyp(
                              o.quoteTotalPrice > 0 ? o.quoteTotalPrice : o.estimatedSubtotal
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPrint({
                                  kind: 'order',
                                  order: {
                                    trackingNumber: o.trackingNumber,
                                    orderType: o.orderType,
                                    fuelNameAr: o.fuelNameAr,
                                    quantityLiters: o.quantityLiters,
                                    basePricePerLiter: o.basePriceSnapshot,
                                    estimatedSubtotal: o.estimatedSubtotal,
                                    city: o.city,
                                    address: o.address,
                                    lat: o.lat,
                                    lng: o.lng,
                                    requestedDeliveryAt: o.requestedDeliveryAt,
                                    customerName: o.customerName,
                                    customerCompany: o.customerCompany,
                                    customerPhone: o.customerPhone,
                                    customerNotes: o.customerNotes,
                                    status: o.status,
                                    assignedRepName: o.assignedRepName,
                                    quoteTotalPrice: o.quoteTotalPrice,
                                    quoteDeliveryCost: o.quoteDeliveryCost,
                                    quoteValidUntil: o.quoteValidUntil,
                                    quoteNotes: o.quoteNotes,
                                    quoteSentAt: o.quoteSentAt,
                                    quoteSentByName: o.quoteSentByName,
                                    clientActionType: o.clientActionType,
                                    clientActionNote: o.clientActionNote,
                                    clientActionAt: o.clientActionAt,
                                    createdAtText: o.createdAtText,
                                    updatedAtText: o.updatedAtText,
                                  },
                                })
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold text-[#154035] border border-[#DDE5E1] hover:border-[#154035] rounded-md"
                            >
                              PDF
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}

      {/* Smart + Custom Reminders Tab */}
      {subTab === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
              <h2 className="font-display font-bold text-base text-[#1A2421]">
                تنبيهات النظام التلقائية (حسب الحالة والوقت)
              </h2>
              <span className="text-xs font-semibold text-[#B45309] tabular-nums">
                {smartAlerts.length} تنبيه
              </span>
            </div>

            {smartAlerts.length === 0 ? (
              <p className="text-xs text-[#5D6B67] py-4">
                ممتاز — لا توجد طلبات متأخرة أو معلّقة تتطلب تدخلاً فورياً الآن.
              </p>
            ) : (
              <div className="space-y-2.5">
                {smartAlerts.map((alert) => (
                  <div
                    key={`${alert.orderId}-${alert.reasonAr}`}
                    className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      alert.severity === 'high'
                        ? 'bg-[#FFFBEB] border-[#F59E0B]/40'
                        : 'bg-[#FAFBFB] border-[#DDE5E1]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-code font-bold text-[#154035]" dir="ltr">
                          {alert.orderId}
                        </span>
                        <span className="font-bold text-[#1A2421]">{alert.customerLabel}</span>
                        <span className="text-[11px] text-[#5D6B67]">· منذ {alert.ageLabel}</span>
                      </div>
                      <p className="font-semibold text-[#78350F]">{alert.reasonAr}</p>
                      <p className="text-[#4B5B55]">{alert.actionHintAr}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToOrderInCrm(alert.orderId)}
                      className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg whitespace-nowrap shrink-0"
                    >
                      فتح الطلب
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF1F0]">
              <h2 className="font-display font-bold text-base text-[#1A2421]">
                تذكيرات فريق المبيعات المخصصة
              </h2>
              <span className="text-xs text-[#5D6B67] tabular-nums">
                {pendingCustomReminders.length} مفتوح
              </span>
            </div>

            {reminders.length === 0 ? (
              <p className="text-xs text-[#5D6B67] py-4">
                يمكنك إضافة تذكير متابعة مخصص (تاريخ، وقت، وملاحظة) من داخل تفاصيل أي طلب في لوحة المبيعات CRM.
              </p>
            ) : (
              <div className="space-y-2.5">
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      r.done
                        ? 'bg-[#F6F8F7] border-[#EEF1F0] opacity-70'
                        : r.priority === 'high'
                        ? 'bg-[#FEF2F2]/60 border-[#DC2626]/30'
                        : 'bg-white border-[#DDE5E1]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onJumpToOrderInCrm(r.orderId)}
                          className="font-mono-code font-bold text-[#154035] hover:underline"
                          dir="ltr"
                        >
                          {r.orderId}
                        </button>
                        <span className="font-semibold text-[#1A2421]">{r.customerLabel}</span>
                        <span className="text-[11px] text-[#5D6B67]">· موعد: {r.dueAt}</span>
                      </div>
                      <p className={r.done ? 'line-through text-[#5D6B67]' : 'text-[#1A2421]'}>
                        {r.note}
                      </p>
                      <p className="text-[11px] text-[#5D6B67]">
                        المسؤول: {r.assignedRepName} · أُضيف بواسطة {r.createdByName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleOrderReminderDone(r)}
                        className="px-2.5 py-1 text-[11px] font-semibold border border-[#DDE5E1] hover:border-[#154035] rounded-md"
                      >
                        {r.done ? 'إعادة فتح' : 'تمت المتابعة'}
                      </button>
                      {(currentUser.role === 'supervisor' || r.createdByUid === currentUser.uid) && (
                        <button
                          type="button"
                          onClick={() => deleteOrderReminder(r.id)}
                          className="p-1.5 text-[#991B1B] hover:bg-[#FEF2F2] rounded-md"
                          title="حذف التذكير"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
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

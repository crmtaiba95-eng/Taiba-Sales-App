import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Clock, ExternalLink, Volume2, VolumeX, X } from 'lucide-react';
import { OrderReminder, WholesaleOrder } from '../types/taiba';
import {
  formatDueDeltaAr,
  parseReminderDueMs,
  playGentleChime,
  SNOOZE_STORAGE_KEY,
  tryShowDesktopNotification,
  unlockReminderAudio,
} from '../utils/reminderNotifications';

interface ReminderAlertCenterProps {
  reminders: OrderReminder[];
  orders: WholesaleOrder[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenOrder: (orderId: string) => void;
  onMarkDone: (reminder: OrderReminder) => Promise<void>;
}

const SNOOZE_MS = 10 * 60 * 1000;
const CHECK_INTERVAL_MS = 10 * 1000;

function loadSnoozeMap(): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(SNOOZE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveSnoozeMap(map: Record<string, number>): void {
  try {
    sessionStorage.setItem(SNOOZE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export const ReminderAlertCenter: React.FC<ReminderAlertCenterProps> = ({
  reminders,
  orders,
  soundEnabled,
  onToggleSound,
  onOpenOrder,
  onMarkDone,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [snoozeMap, setSnoozeMap] = useState<Record<string, number>>(loadSnoozeMap);
  const [busyId, setBusyId] = useState<string | null>(null);
  const chimedIdsRef = useRef<Set<string>>(new Set());

  // Unlock browser Web Audio on first user interaction
  useEffect(() => {
    const handleUnlock = () => unlockReminderAudio();
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    window.addEventListener('keydown', handleUnlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  // Poll clock every 10 seconds to detect newly-due reminders live
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const ordersById = useMemo(() => {
    const map = new Map<string, WholesaleOrder>();
    for (const o of orders) {
      map.set(o.trackingNumber, o);
    }
    return map;
  }, [orders]);

  // Compute all due reminders belonging to open/pending orders
  const dueReminders = useMemo(() => {
    return reminders
      .filter((r) => {
        if (r.done) return false;
        const order = ordersById.get(r.orderId);
        if (order && ['completed', 'rejected'].includes(order.status)) return false;
        const dueMs = parseReminderDueMs(r.dueAt);
        if (dueMs === null || dueMs > nowMs) return false;
        const snoozeUntil = snoozeMap[r.id];
        if (snoozeUntil && snoozeUntil > nowMs) return false;
        return true;
      })
      .map((r) => ({
        reminder: r,
        dueMs: parseReminderDueMs(r.dueAt) || nowMs,
      }))
      .sort((a, b) => {
        if (a.reminder.priority !== b.reminder.priority) {
          return a.reminder.priority === 'high' ? -1 : 1;
        }
        return a.dueMs - b.dueMs;
      });
  }, [reminders, ordersById, nowMs, snoozeMap]);

  const visibleToasts = useMemo(
    () => dueReminders.filter((item) => !dismissedIds.includes(item.reminder.id)),
    [dueReminders, dismissedIds]
  );

  // Trigger gentle chime + optional browser notification for newly-due reminders
  useEffect(() => {
    const newlyDue = dueReminders.filter(
      (item) => !chimedIdsRef.current.has(item.reminder.id)
    );
    if (newlyDue.length === 0) return;

    const hasHigh = newlyDue.some((item) => item.reminder.priority === 'high');

    newlyDue.forEach((item) => {
      chimedIdsRef.current.add(item.reminder.id);
      setDismissedIds((prev) => prev.filter((id) => id !== item.reminder.id));
      tryShowDesktopNotification(
        `تذكير متابعة طلب ${item.reminder.orderId}`,
        `${item.reminder.customerLabel}: ${item.reminder.note}`,
        `taiba-rem-${item.reminder.id}`
      );
    });

    if (soundEnabled) {
      playGentleChime(hasHigh ? 'high' : 'normal');
    }
  }, [dueReminders, soundEnabled]);

  // Clean up snoozed reminders if marked done or deleted
  useEffect(() => {
    const activeIds = new Set(reminders.filter((r) => !r.done).map((r) => r.id));
    chimedIdsRef.current.forEach((id) => {
      if (!activeIds.has(id)) {
        chimedIdsRef.current.delete(id);
      }
    });
  }, [reminders]);

  const handleSnooze = (reminderId: string) => {
    const nextUntil = Date.now() + SNOOZE_MS;
    setSnoozeMap((prev) => {
      const next = { ...prev, [reminderId]: nextUntil };
      saveSnoozeMap(next);
      return next;
    });
    chimedIdsRef.current.delete(reminderId);
  };

  const handleDismiss = (reminderId: string) => {
    setDismissedIds((prev) => (prev.includes(reminderId) ? prev : [...prev, reminderId]));
  };

  const handleDone = async (reminder: OrderReminder) => {
    setBusyId(reminder.id);
    try {
      await onMarkDone(reminder);
    } finally {
      setBusyId(null);
    }
  };

  if (visibleToasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-5 left-5 z-40 w-[min(92vw,390px)] flex flex-col gap-3 pointer-events-none"
      role="region"
      aria-label="تنبيهات تذكيرات المتابعة"
    >
      {/* Header bar when multiple alerts stack */}
      {visibleToasts.length > 1 && (
        <div className="pointer-events-auto bg-[#154035] text-white px-3.5 py-2 rounded-xl shadow-lg flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Bell className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span>{visibleToasts.length} تذكيرات متابعة حان موعدها</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}
              className="p-1 rounded-md hover:bg-white/15 transition-colors"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-white/70" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setDismissedIds((prev) => [
                  ...prev,
                  ...visibleToasts
                    .map((v) => v.reminder.id)
                    .filter((id) => !prev.includes(id)),
                ])
              }
              className="px-2 py-0.5 text-[11px] font-medium bg-white/15 hover:bg-white/25 rounded-md transition-colors"
            >
              إخفاء الكل
            </button>
          </div>
        </div>
      )}

      {visibleToasts.slice(0, 3).map(({ reminder, dueMs }) => {
        const isHigh = reminder.priority === 'high';
        return (
          <div
            key={reminder.id}
            className={`pointer-events-auto bg-white rounded-xl shadow-xl border-r-4 border overflow-hidden transition-all animate-in ${
              isHigh
                ? 'border-[#F59E0B]/50 border-r-[#D97706]'
                : 'border-[#DDE5E1] border-r-[#154035]'
            }`}
          >
            <div className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      isHigh
                        ? 'bg-[#FFFBEB] text-[#B45309]'
                        : 'bg-[#F0F4F2] text-[#154035]'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="font-mono-code font-bold text-[#154035]" dir="ltr">
                        {reminder.orderId}
                      </span>
                      {isHigh && (
                        <span className="font-bold text-[#B45309]">· عاجل</span>
                      )}
                    </div>
                    <p className="font-display font-bold text-xs text-[#1A2421] truncate">
                      {reminder.customerLabel}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {visibleToasts.length === 1 && (
                    <button
                      type="button"
                      onClick={onToggleSound}
                      aria-label={soundEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}
                      className="p-1 text-[#5D6B67] hover:bg-[#F3F5F4] rounded-md"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5 text-[#154035]" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDismiss(reminder.id)}
                    aria-label="إغلاق التنبيه"
                    className="p-1 text-[#5D6B67] hover:bg-[#F3F5F4] rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-[#1A2421] leading-relaxed">{reminder.note}</p>

              <div className="flex items-center gap-1.5 text-[11px] text-[#92400E] tabular-nums">
                <Clock className="w-3 h-3 shrink-0" />
                <span>{formatDueDeltaAr(dueMs, nowMs)}</span>
                <span aria-hidden="true" className="text-[#5D6B67]">
                  ·
                </span>
                <span className="text-[#5D6B67]" dir="ltr">
                  {reminder.dueAt}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onOpenOrder(reminder.orderId);
                    handleDismiss(reminder.id);
                  }}
                  className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg inline-flex items-center gap-1 transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>فتح الطلب</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === reminder.id}
                  onClick={() => handleDone(reminder)}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-[#065F46] bg-[#ECFDF5] hover:bg-[#D1FAE5] disabled:opacity-50 rounded-lg inline-flex items-center gap-1 transition-colors"
                >
                  <Check className="w-3 h-3" />
                  <span>تم</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSnooze(reminder.id)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#4B5B55] bg-[#F3F5F4] hover:bg-[#DDE5E1] rounded-lg transition-colors"
                >
                  تأجيل ١٠ د
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

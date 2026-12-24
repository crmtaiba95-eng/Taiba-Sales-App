export function parseReminderDueMs(dueAt: string): number | null {
  if (!dueAt) return null;
  const trimmed = dueAt.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (match) {
    const [, y, m, d, hh, mm, ss] = match;
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss || 0),
      0
    );
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  }
  const fallback = Date.parse(trimmed);
  return Number.isNaN(fallback) ? null : fallback;
}

export function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function formatDueDeltaAr(dueMs: number, nowMs: number = Date.now()): string {
  const diffMins = Math.floor((nowMs - dueMs) / (1000 * 60));
  if (diffMins <= 0) return 'حان الموعد الآن';
  if (diffMins < 60) return `متأخر منذ ${diffMins} دقيقة`;
  const hours = Math.floor(diffMins / 60);
  if (hours < 24) return `متأخر منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  return `متأخر منذ ${days} يوم`;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function unlockReminderAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Browser may still block until next gesture
    });
  }
}

export function playGentleChime(priority: 'high' | 'normal' = 'normal'): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes =
      priority === 'high'
        ? [587.33, 739.99, 880.0] // D5 -> F#5 -> A5 (warm alert chord)
        : [523.25, 659.25]; // C5 -> E5 (gentle soft bell)

    const peakGain = priority === 'high' ? 0.085 : 0.065;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      const start = now + idx * 0.14;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.7);
    });

    return true;
  } catch {
    return false;
  }
}

export function tryShowDesktopNotification(
  title: string,
  body: string,
  tag: string
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag,
      dir: 'rtl',
      lang: 'ar',
    });
  } catch {
    // Ignore notification restrictions inside sandboxed frames
  }
}

export const SOUND_PREF_KEY = 'taiba_reminder_sound_enabled_v1';
export const SNOOZE_STORAGE_KEY = 'taiba_reminder_snooze_v1';

export function loadSoundPreference(): boolean {
  try {
    const saved = localStorage.getItem(SOUND_PREF_KEY);
    if (saved === null) return true;
    return saved === '1';
  } catch {
    return true;
  }
}

export function saveSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

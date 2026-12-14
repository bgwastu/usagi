export function formatResetCountdown(
  resetsAt: number | null | undefined,
  now = Date.now(),
): string {
  if (resetsAt == null) return "—";
  const delta = resetsAt - now;
  if (delta <= 0) return "resetting";

  const totalSec = Math.round(delta / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(minutes, 1)}m`;
}

export function meterFillClass(usedPercent: number): string {
  if (usedPercent >= 90) return "bg-meter-crit";
  if (usedPercent >= 75) return "bg-meter-warn";
  return "bg-meter-fill";
}

/** Whole calendar days from today to `date`; negative once it has passed. */
export function calendarDaysUntil(date: Date, now = new Date()): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(date) - day(now)) / 86_400_000);
}

/** "Dec 23", with the year only when day and month alone could mislead. */
export function formatDay(date: Date, locale: string, now = new Date()): string {
  const days = calendarDaysUntil(date, now);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(days >= 0 && days < 335 ? {} : { year: "numeric" }),
  }).format(date);
}

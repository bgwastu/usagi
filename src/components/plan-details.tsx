import { useLocale, useTranslations } from "@/i18n/client";
import { calendarDaysUntil, formatDay } from "@/lib/format";
import type { PlanPeriod, SavedResets } from "@/lib/types";

/** The plan name, plus when it renews or ends if the provider says. */
export function PlanBadge({
  plan,
  period,
}: {
  plan: string;
  period?: PlanPeriod;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-sm border border-rule px-1.5 py-0.5 font-outlier text-[0.6875rem] whitespace-nowrap tabular-nums text-muted">
      {/* On a narrow tile the plan name gives way, never the title or date. */}
      <span className="truncate tracking-[0.06em] uppercase" title={plan}>
        {plan}
      </span>
      {period ? <PlanDate period={period} /> : null}
    </span>
  );
}

function PlanDate({ period }: { period: PlanPeriod }) {
  const t = useTranslations("Plan");
  const locale = useLocale();
  const date = new Date(period.until);
  const days = calendarDaysUntil(date);
  // A date that has passed is stale; the plan name already says what's left.
  if (days < 0) return null;

  const full = new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(
    date,
  );

  return (
    <time
      dateTime={date.toLocaleDateString("en-CA")}
      title={t(period.renews ? "renewsTitle" : "endsTitle", { date: full })}
      className={`flex shrink-0 items-center gap-1 border-l border-rule pl-1.5 ${!period.renews && days <= 7 ? "text-danger" : ""}`}
    >
      {period.renews ? (
        // An icon, not a word: "renews" is too wide for a phone tile.
        <>
          <svg
            role="img"
            aria-label={t("renews")}
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10.5 6a4.5 4.5 0 1 1-1.32-3.18" />
            <path d="M10.5 1.25v3h-3" />
          </svg>
          {formatDay(date, locale)}
        </>
      ) : (
        t("ends", { date: formatDay(date, locale) })
      )}
    </time>
  );
}

/** Unspent rate-limit resets, shown beside a meter's countdown. */
export function SavedResetsNote({ resets }: { resets: SavedResets }) {
  const t = useTranslations("Plan");
  const locale = useLocale();
  const count = resets.available;
  const ready = (resets.usableNow ?? 0) > 0;
  const label = ready
    ? t(count === 1 ? "readyReset" : "readyResets", { count })
    : t(count === 1 ? "savedReset" : "savedResets", { count });
  const until =
    resets.nextExpiresAt == null
      ? ""
      : ` ${t("until", { date: formatDay(new Date(resets.nextExpiresAt), locale) })}`;

  return (
    <span
      className={`whitespace-nowrap ${ready ? "text-ok" : "text-muted"}`}
      title={
        resets.usableNow == null
          ? undefined
          : t(ready ? "usableNow" : "notUsableYet")
      }
    >
      {label}
      {until}
    </span>
  );
}

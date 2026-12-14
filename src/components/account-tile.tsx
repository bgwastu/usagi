"use client";

import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { useTranslations } from "@/i18n/client";
import { MeterBar } from "@/components/meter-bar";
import { PlanBadge, SavedResetsNote } from "@/components/plan-details";
import { ProviderIcon } from "@/components/provider-icons";
import { getAntigravityQuotaFamily } from "@/lib/antigravity-quota";
import { BOARD_DRAG_HANDLE_CLASS } from "@/lib/board-layout";
import {
  PROVIDER_META,
  type AccountCardModel,
  type UsageMeter,
} from "@/lib/types";

type AccountTileProps = {
  card: AccountCardModel;
  index: number;
  onOpen: (accountId: string) => void;
  /** Intrinsic content box (excludes tile padding) for grid height measurement. */
  measureRef?: Ref<HTMLDivElement>;
};

const CLICK_SLOP_PX = 6;

const tileClassName =
  "box-border flex h-full w-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden rounded-md border border-rule bg-paper p-4 text-left text-ink transition-colors duration-150 ease-out hover:border-ink/25 hover:bg-paper-2";

function DragHandle() {
  const t = useTranslations("Tile");
  return (
    <span
      className={`${BOARD_DRAG_HANDLE_CLASS} grid size-9 shrink-0 cursor-grab place-items-center rounded-sm text-muted transition-colors hover:bg-paper-3/60 hover:text-ink active:cursor-grabbing`}
      title={t("dragTitle")}
      aria-hidden
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
        className="pointer-events-none"
      >
        <circle cx="5" cy="3.5" r="1.15" />
        <circle cx="9" cy="3.5" r="1.15" />
        <circle cx="5" cy="7" r="1.15" />
        <circle cx="9" cy="7" r="1.15" />
        <circle cx="5" cy="10.5" r="1.15" />
        <circle cx="9" cy="10.5" r="1.15" />
      </svg>
    </span>
  );
}

function modelsForFamilyBar(
  detailMeters: UsageMeter[],
  familyMeterId: string,
): UsageMeter[] {
  const wantGemini = familyMeterId === "family_gemini";
  return detailMeters.filter((meter) => {
    const family = getAntigravityQuotaFamily(`${meter.label} ${meter.id}`);
    return wantGemini ? family === "gemini" : family !== "gemini";
  });
}

export function AccountTile({
  card,
  index,
  onOpen,
  measureRef,
}: AccountTileProps) {
  const t = useTranslations("Tile");
  const tLoading = useTranslations("Loading");
  const { account, usage } = card;
  const meta = PROVIDER_META[account.provider];
  const meters = usage?.meters ?? [];
  const detailMeters = usage?.detailMeters ?? [];
  const savedResets = usage?.savedResets;
  // Saved resets go on the longest window, which is listed last.
  const noteMeterId = meters.filter((m) => m.kind === "window").at(-1)?.id;
  const canToggleFamilies =
    detailMeters.length > 0 && meters.some((m) => m.id.startsWith("family_"));
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  const didDrag = useRef(false);
  const [entrance, setEntrance] = useState(true);
  const [entranceDelayMs] = useState(() => index * 70);
  const [expandedFamilyId, setExpandedFamilyId] = useState<string | null>(null);

  const expandedModels =
    expandedFamilyId != null
      ? modelsForFamilyBar(detailMeters, expandedFamilyId)
      : [];

  function handlePointerDown(event: PointerEvent<HTMLElement>) {
    pointerOrigin.current = { x: event.clientX, y: event.clientY };
    didDrag.current = false;
  }

  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    if (!pointerOrigin.current) return;
    const dx = event.clientX - pointerOrigin.current.x;
    const dy = event.clientY - pointerOrigin.current.y;
    if (Math.hypot(dx, dy) > CLICK_SLOP_PX) {
      didDrag.current = true;
    }
  }

  function openEdit() {
    if (didDrag.current) return;
    onOpen(account.id);
  }

  function handleHeaderKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(account.id);
    }
  }

  function toggleFamily(meterId: string) {
    setExpandedFamilyId((current) => (current === meterId ? null : meterId));
  }

  return (
    <div
      className={
        entrance
          ? `${tileClassName} motion-safe:animate-[tile-fade_420ms_var(--ease-out)_both]`
          : tileClassName
      }
      style={entrance ? { animationDelay: `${entranceDelayMs}ms` } : undefined}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        setEntrance(false);
      }}
    >
      <div ref={measureRef} className="flex w-full shrink-0 flex-col gap-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div
            role="button"
            tabIndex={0}
            className="-m-1 flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            aria-label={t("ariaLabel", {
              provider: meta.displayName,
              name: account.name,
            })}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onClick={openEdit}
            onKeyDown={handleHeaderKeyDown}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-sm border border-rule bg-paper-2 text-ink">
              <ProviderIcon provider={account.provider} size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 shrink-0 font-display text-[0.9375rem] font-semibold tracking-[-0.015em]">
                  {meta.displayName}
                </p>
                {usage?.plan ? (
                  <PlanBadge plan={usage.plan} period={usage.planPeriod} />
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-sm text-ink-2">{account.name}</p>
            </div>
          </div>
          <DragHandle />
        </div>

        {account.authStatus === "reauth_required" ? (
          <p className="m-0 text-sm text-danger">{t("reauthRequired")}</p>
        ) : null}

        {usage == null ? (
          <div
            className="flex min-h-0 min-w-0 flex-col gap-2.5"
            aria-busy="true"
            aria-label={tLoading("usage")}
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3">
                <span
                  className="block h-2.5 w-14 rounded-md bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                  aria-hidden
                />
                <span
                  className="block h-2.5 w-10 rounded-md bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                  aria-hidden
                />
              </div>
              <span
                  className="block h-2 w-full rounded-sm bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                aria-hidden
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3">
                <span
                  className="block h-2.5 w-16 rounded-md bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                  aria-hidden
                />
                <span
                  className="block h-2.5 w-10 rounded-md bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                  aria-hidden
                />
              </div>
              <span
                  className="block h-2 w-full rounded-sm bg-paper-3 motion-safe:animate-[shimmer_1.4s_var(--ease-in-out)_infinite]"
                aria-hidden
              />
            </div>
          </div>
        ) : usage.status === "error" || usage.status === "unavailable" ? (
          <button
            type="button"
            className="m-0 cursor-pointer border-0 bg-transparent p-0 text-left text-sm text-danger"
            onClick={openEdit}
          >
            {usage.error ?? t("usageUnavailable")}
          </button>
        ) : canToggleFamilies ? (
          <div className="flex min-h-0 min-w-0 flex-col gap-2">
            {meters.map((meter) => {
              const expanded = expandedFamilyId === meter.id;
              return (
                <div key={meter.id} className="flex flex-col gap-2">
                  <button
                    type="button"
                    className="-mx-1 cursor-pointer rounded-sm border-0 bg-transparent px-1 py-0.5 text-left transition-colors hover:bg-paper-3/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    aria-expanded={expanded}
                    aria-label={t("toggleMeterGroup", {
                      group: meter.label.split(" · ")[0] ?? meter.label,
                    })}
                    onClick={() => toggleFamily(meter.id)}
                  >
                    <MeterBar
                      meter={meter}
                      entranceKey={`${account.id}:${meter.id}`}
                    />
                  </button>
                  {expanded ? (
                    <div className="ml-1 flex flex-col gap-2 border-l border-rule pl-3">
                      {expandedModels.map((model) => (
                        <MeterBar
                          key={model.id}
                          meter={model}
                          compact
                          entranceKey={`${account.id}:${meter.id}:${model.id}`}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <button
            type="button"
            className="flex min-h-0 min-w-0 cursor-pointer flex-col gap-2 border-0 bg-transparent p-0 text-left"
            onClick={openEdit}
            aria-label={t("ariaLabel", {
              provider: meta.displayName,
              name: account.name,
            })}
          >
            {meters.map((meter) => (
              <MeterBar
                key={meter.id}
                meter={meter}
                entranceKey={`${account.id}:${meter.id}`}
                note={
                  savedResets && meter.id === noteMeterId ? (
                    <SavedResetsNote resets={savedResets} />
                  ) : null
                }
              />
            ))}
          </button>
        )}
      </div>
    </div>
  );
}

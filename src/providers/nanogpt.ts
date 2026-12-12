import type { Account, AccountUsage, UsageMeter } from "@/lib/types";

const API_BASE = "https://api.nano-gpt.com/api";

type JsonObject = Record<string, unknown>;

type JsonResult =
  | { ok: true; status: number; body: JsonObject }
  | { ok: false; status: number };

function asObject(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchJson(
  url: string,
  apiKey: string,
  options?: { method?: "GET" | "POST"; apiKeyHeader?: boolean },
): Promise<JsonResult> {
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(options?.apiKeyHeader
        ? { "x-api-key": apiKey }
        : { Authorization: `Bearer ${apiKey}` }),
    };
    const response = await fetch(url, {
      method: options?.method ?? "GET",
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    const body = asObject(await response.json().catch(() => null));
    return response.ok
      ? { ok: true, status: response.status, body }
      : { ok: false, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function nextUtcDay(now: number): number {
  const date = new Date(now);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
  );
}

function nextUtcWeek(now: number): number {
  const date = new Date(now);
  const daysUntilMonday = ((8 - date.getUTCDay()) % 7) || 7;
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + daysUntilMonday,
  );
}

function nextUtcMonth(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function pushLimitMeter(
  meters: UsageMeter[],
  input: {
    id: string;
    label: string;
    used: unknown;
    limit: unknown;
    unit: string;
    resetsAt: number;
  },
) {
  const used = numberOrNull(input.used);
  const limit = numberOrNull(input.limit);
  if (used == null || limit == null || limit <= 0) return;

  meters.push({
    id: input.id,
    label: input.label,
    kind: "credits",
    used,
    remaining: Math.max(0, limit - used),
    limit,
    usedPercent: Math.min(100, Math.max(0, (used / limit) * 100)),
    unit: input.unit,
    resetsAt: input.resetsAt,
  });
}

function addKeyLimitMeters(
  meters: UsageMeter[],
  keyInfo: JsonObject,
  now: number,
) {
  const limits = asObject(keyInfo.limits);
  const usage = asObject(keyInfo.usage);
  const today = asObject(usage.today);
  const thisWeek = asObject(usage.thisWeek);
  const thisMonth = asObject(usage.thisMonth);
  const dayReset = nextUtcDay(now);
  const weekReset = nextUtcWeek(now);
  const monthReset = nextUtcMonth(now);

  const configuredLimits = [
    {
      id: "key-daily-requests",
      label: "Key requests · today",
      limit: "dailyRpd",
      used: today.requests,
      unit: "requests",
      resetsAt: dayReset,
    },
    {
      id: "key-daily-spend",
      label: "Key spend · today",
      limit: "dailyUsd",
      used: today.usdSpent,
      unit: "USD",
      resetsAt: dayReset,
    },
    {
      id: "key-weekly-spend",
      label: "Key spend · week",
      limit: "weeklyUsd",
      used: thisWeek.usdSpent,
      unit: "USD",
      resetsAt: weekReset,
    },
    {
      id: "key-monthly-spend",
      label: "Key spend · month",
      limit: "monthlyUsd",
      used: thisMonth.usdSpent,
      unit: "USD",
      resetsAt: monthReset,
    },
    {
      id: "key-daily-input",
      label: "Key input · today",
      limit: "dailyInputTokens",
      used: today.inputTokens,
      unit: "tokens",
      resetsAt: dayReset,
    },
    {
      id: "key-weekly-requests",
      label: "Key requests · week",
      limit: "weeklyRequests",
      used: thisWeek.requests,
      unit: "requests",
      resetsAt: weekReset,
    },
    {
      id: "key-monthly-requests",
      label: "Key requests · month",
      limit: "monthlyRequests",
      used: thisMonth.requests,
      unit: "requests",
      resetsAt: monthReset,
    },
    {
      id: "key-weekly-input",
      label: "Key input · week",
      limit: "weeklyInputTokens",
      used: thisWeek.inputTokens,
      unit: "tokens",
      resetsAt: weekReset,
    },
    {
      id: "key-monthly-input",
      label: "Key input · month",
      limit: "monthlyInputTokens",
      used: thisMonth.inputTokens,
      unit: "tokens",
      resetsAt: monthReset,
    },
    {
      id: "key-daily-subscription-input",
      label: "Key subscription input · today",
      limit: "dailySubscriptionInputTokens",
      used: today.subscriptionInputTokens,
      unit: "tokens",
      resetsAt: dayReset,
    },
    {
      id: "key-weekly-subscription-input",
      label: "Key subscription input · week",
      limit: "weeklySubscriptionInputTokens",
      used: thisWeek.subscriptionInputTokens,
      unit: "tokens",
      resetsAt: weekReset,
    },
    {
      id: "key-monthly-subscription-input",
      label: "Key subscription input · month",
      limit: "monthlySubscriptionInputTokens",
      used: thisMonth.subscriptionInputTokens,
      unit: "tokens",
      resetsAt: monthReset,
    },
  ];

  for (const meter of configuredLimits) {
    pushLimitMeter(meters, {
      ...meter,
      limit: limits[meter.limit],
    });
  }
}

function addSubscriptionMeter(
  meters: UsageMeter[],
  subscription: JsonObject,
  id: string,
  label: string,
  quotaField: string,
) {
  const limits = asObject(subscription.limits);
  const quota = asObject(subscription[quotaField]);
  if (quota.degraded === true) return;

  const used = numberOrNull(quota.used);
  const remaining = numberOrNull(quota.remaining);
  const limit = numberOrNull(limits[quotaField]);
  if (used == null || remaining == null || limit == null || limit <= 0) return;

  const reportedPercent = numberOrNull(quota.percentUsed);
  meters.push({
    id,
    label,
    kind: "credits",
    used,
    remaining: Math.max(0, remaining),
    limit,
    usedPercent: Math.min(
      100,
      Math.max(0, reportedPercent == null ? (used / limit) * 100 : reportedPercent * 100),
    ),
    unit: quotaField === "dailyImages" ? "images" : "tokens",
    resetsAt: numberOrNull(quota.resetAt),
  });
}

function emptyUsage(
  account: Extract<Account, { provider: "nanogpt" }>,
  status: AccountUsage["status"],
  error: string,
): AccountUsage {
  return {
    accountId: account.id,
    provider: "nanogpt",
    meters: [],
    fetchedAt: Date.now(),
    status,
    error,
  };
}

/** Reads API-key usage, account balance, subscription quotas, and key limits. */
export async function fetchNanoGPTUsage(
  account: Extract<Account, { provider: "nanogpt" }>,
): Promise<AccountUsage> {
  const apiKey = account.credentials.apiKey;
  const [usageResult, balanceResult, subscriptionResult, keyResult] =
    await Promise.all([
      fetchJson(`${API_BASE}/v1/usage?group_by=day`, apiKey),
      fetchJson(`${API_BASE}/check-balance`, apiKey, {
        method: "POST",
        apiKeyHeader: true,
      }),
      fetchJson(`${API_BASE}/subscription/v1/usage`, apiKey),
      fetchJson(`${API_BASE}/v1/api-keys/current`, apiKey),
    ]);
  const results = [
    usageResult,
    balanceResult,
    subscriptionResult,
    keyResult,
  ];

  if (results.some((result) => !result.ok && [401, 403].includes(result.status))) {
    return emptyUsage(account, "error", "Invalid NanoGPT API key");
  }
  if (results.some((result) => !result.ok && result.status === 429)) {
    return emptyUsage(
      account,
      "error",
      "NanoGPT rate limit — try again shortly",
    );
  }

  const meters: UsageMeter[] = [];
  const now = Date.now();

  if (balanceResult.ok) {
    const balance =
      numberOrNull(balanceResult.body.usd_spendable_balance) ??
      numberOrNull(balanceResult.body.usd_balance);
    if (balance != null) {
      meters.push({
        id: "balance",
        label: "Spendable balance",
        kind: "balance",
        used: balance,
        unit: "USD",
      });
    }
  }

  if (usageResult.ok) {
    const totals = asObject(usageResult.body.totals);
    const netSpend = numberOrNull(totals.netCostUsd);
    const grossSpend = numberOrNull(totals.costUsd);
    const refunded = numberOrNull(totals.refundedUsd);
    const requests = numberOrNull(totals.requests);
    if (netSpend != null || grossSpend != null) {
      meters.push({
        id: "spend-30d",
        label: "Spend · 30 days",
        kind: "credits",
        used: netSpend ?? Math.max(0, grossSpend! - (refunded ?? 0)),
        unit: "USD",
      });
    }
    if (requests != null) {
      meters.push({
        id: "requests-30d",
        label: "Requests · 30 days",
        kind: "credits",
        used: requests,
        unit: "requests",
      });
    }
  }

  if (keyResult.ok) addKeyLimitMeters(meters, keyResult.body, now);

  let plan: string | undefined;
  if (subscriptionResult.ok && subscriptionResult.body.active === true) {
    plan = "Subscription";
    addSubscriptionMeter(
      meters,
      subscriptionResult.body,
      "subscription-weekly-input",
      "Subscription input · week",
      "weeklyInputTokens",
    );
    addSubscriptionMeter(
      meters,
      subscriptionResult.body,
      "subscription-daily-input",
      "Subscription input · today",
      "dailyInputTokens",
    );
    addSubscriptionMeter(
      meters,
      subscriptionResult.body,
      "subscription-daily-images",
      "Subscription images · today",
      "dailyImages",
    );
  }

  if (meters.length === 0) {
    const status = results.find((result) => !result.ok)?.status;
    return emptyUsage(
      account,
      "unavailable",
      status ? `NanoGPT usage unavailable (${status})` : "No NanoGPT usage data returned",
    );
  }

  const keyName = keyResult.ok ? keyResult.body.name : undefined;
  return {
    accountId: account.id,
    provider: "nanogpt",
    accountLabel:
      typeof keyName === "string" && keyName.trim()
        ? keyName.trim()
        : account.name,
    plan,
    meters,
    fetchedAt: Date.now(),
    status: "ok",
  };
}

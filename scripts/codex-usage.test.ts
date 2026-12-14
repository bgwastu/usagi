import { afterEach, describe, expect, test } from "bun:test";
import {
  codexPlanPeriod,
  codexSavedResets,
  fetchCodexUsage,
} from "../src/providers/codex.ts";
import { calendarDaysUntil, formatDay } from "../src/lib/format.ts";
import type { Account } from "../src/lib/types.ts";

const account = (id: string): Extract<Account, { provider: "codex" }> => ({
  id,
  provider: "codex",
  name: "Codex",
  span: "2x1",
  credentials: { accessToken: "token", refreshToken: "refresh", accountId: "chatgpt-account" },
  createdAt: 0,
  updatedAt: 0,
});

const usageBody = (available: number) => ({
  plan_type: "plus",
  rate_limit: {
    primary_window: { used_percent: 10, limit_window_seconds: 18_000, reset_at: 1_900_000_000 },
  },
  rate_limit_reset_credits: { available_count: available, applicable_available_count: 0 },
});

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockFetch(route: (url: URL) => Response) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    return route(url);
  }) as typeof fetch;
  return calls;
}

describe("codexPlanPeriod", () => {
  test("reads the end date and whether the plan renews", () => {
    expect(
      codexPlanPeriod({ active_until: "2026-12-23T01:57:32Z", will_renew: false }),
    ).toEqual({ until: Date.parse("2026-12-23T01:57:32Z"), renews: false });
  });

  test("shows nothing when either field is missing", () => {
    expect(codexPlanPeriod(null)).toBeUndefined();
    expect(codexPlanPeriod({ active_until: "2026-12-23T01:57:32Z" })).toBeUndefined();
    expect(codexPlanPeriod({ will_renew: true })).toBeUndefined();
  });
});

describe("codexSavedResets", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");

  test("picks the soonest expiry among unspent, unexpired resets", () => {
    expect(
      codexSavedResets(
        { available_count: 2, applicable_available_count: 1 },
        {
          credits: [
            { status: "available", expires_at: "2027-01-10T00:00:00Z" },
            { status: "available", expires_at: "2026-12-26T00:00:00Z" },
            { status: "redeemed", expires_at: "2026-12-15T00:00:00Z" },
            { status: "available", expires_at: "2026-12-01T00:00:00Z" },
          ],
        },
        now,
      ),
    ).toEqual({
      available: 2,
      usableNow: 1,
      nextExpiresAt: Date.parse("2026-12-26T00:00:00Z"),
    });
  });

  test("keeps the count when the list is unavailable, and hides zero", () => {
    expect(codexSavedResets({ available_count: 1 }, null, now)).toEqual({
      available: 1,
      usableNow: undefined,
      nextExpiresAt: undefined,
    });
    expect(codexSavedResets({ available_count: 0 }, null, now)).toBeUndefined();
    expect(codexSavedResets(undefined, null, now)).toBeUndefined();
  });
});

describe("fetchCodexUsage", () => {
  test("adds plan and resets with read-only calls, fetched once", async () => {
    const calls = mockFetch((url) => {
      if (url.pathname.endsWith("/wham/usage")) return Response.json(usageBody(1));
      if (url.pathname.endsWith("/subscriptions")) {
        expect(url.searchParams.get("account_id")).toBe("chatgpt-account");
        return Response.json({ active_until: "2026-12-23T01:57:32Z", will_renew: false });
      }
      return Response.json({
        credits: [{ status: "available", expires_at: "2099-01-01T00:00:00Z" }],
      });
    });

    await fetchCodexUsage(account("ok"));
    const usage = await fetchCodexUsage(account("ok"));

    expect(usage.planPeriod?.renews).toBe(false);
    expect(usage.savedResets).toEqual({
      available: 1,
      usableNow: 0,
      nextExpiresAt: Date.parse("2099-01-01T00:00:00Z"),
    });
    expect(calls.filter((c) => c.endsWith("/subscriptions"))).toHaveLength(1);
    expect(calls.filter((c) => c.endsWith("/rate-limit-reset-credits"))).toHaveLength(1);
    expect(calls.every((c) => c.startsWith("GET ") && !c.includes("consume"))).toBe(true);
  });

  test("keeps the meters when the extra calls fail", async () => {
    mockFetch((url) => {
      if (url.pathname.endsWith("/wham/usage")) return Response.json(usageBody(1));
      if (url.pathname.endsWith("/subscriptions")) throw new Error("offline");
      return new Response("<html>blocked</html>", { status: 403 });
    });

    const usage = await fetchCodexUsage(account("failing"));

    expect(usage.status).toBe("ok");
    expect(usage.meters).toHaveLength(1);
    expect(usage.planPeriod).toBeUndefined();
    expect(usage.savedResets?.available).toBe(1);
  });
});

describe("calendarDaysUntil", () => {
  test("counts calendar days, not 24-hour blocks", () => {
    const lateTonight = new Date(2026, 11, 14, 23, 59);
    expect(calendarDaysUntil(new Date(2026, 11, 15), lateTonight)).toBe(1);
    expect(calendarDaysUntil(new Date(2026, 11, 14), lateTonight)).toBe(0);
    expect(calendarDaysUntil(new Date(2026, 11, 13), lateTonight)).toBe(-1);
  });
});

describe("formatDay", () => {
  const now = new Date(2026, 11, 14);

  test("leaves out the year for dates in the coming months", () => {
    expect(formatDay(new Date(2027, 0, 5), "en", now)).toBe("Jan 5");
  });

  test("keeps the year when the date is about a year off", () => {
    expect(formatDay(new Date(2027, 11, 10), "en", now)).toBe("Dec 10, 2027");
  });
});

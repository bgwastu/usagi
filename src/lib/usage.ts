import type {
  Account,
  AccountCardModel,
  AccountUsage,
  ProviderId,
} from "@/lib/types";
import { fetchCodexUsage, refreshCodexCredentials } from "@/providers/codex";
import { fetchClaudeUsage, refreshClaudeCredentials } from "@/providers/claude";
import {
  fetchAntigravityUsage,
  refreshAntigravityCredentials,
} from "@/providers/antigravity";
import { fetchCursorUsage } from "@/providers/cursor";
import { fetchOpenCodeGoUsage } from "@/providers/opencode-go";
import { fetchTavilyUsage } from "@/providers/tavily";
import { fetchExaUsage } from "@/providers/exa";
import { fetchComposioUsage } from "@/providers/composio";
import { fetchCommandCodeUsage } from "@/providers/command-code";
import { fetchNanoGPTUsage } from "@/providers/nanogpt";
import { updateAccount } from "@/lib/db";
import { PROVIDER_META } from "@/lib/types";
import {
  clearUsageSnapshots,
  readUsageSnapshots,
  removeUsageSnapshot,
  writeUsageSnapshots,
} from "@/lib/db";

type PersistedCacheEntry = {
  usage: AccountUsage;
  fetchedAt: number;
  nextFetchAt: number;
};

type CacheEntry = PersistedCacheEntry;

export function publicAccount(account: Account): Account {
  return { ...account, credentials: undefined } as unknown as Account;
}

type GlobalUsageCache = typeof globalThis & {
  __usagiUsageCache?: Map<string, CacheEntry>;
  __usagiCredentialCooldown?: Map<string, number>;
  __usagiUsageCacheHydrated?: boolean;
  __usagiUsageInflight?: Map<
    string,
    Promise<{ account: Account; usage: AccountUsage }>
  >;
};

const globalStore = globalThis as GlobalUsageCache;

/** Survive Next.js HMR so Tavily isn't re-hit every reload. */
const usageCache =
  globalStore.__usagiUsageCache ?? new Map<string, CacheEntry>();
globalStore.__usagiUsageCache = usageCache;

/** Shared cooldown when multiple accounts share one API key / cookie. */
const credentialCooldown =
  globalStore.__usagiCredentialCooldown ?? new Map<string, number>();
globalStore.__usagiCredentialCooldown = credentialCooldown;

/** Coalesce overlapping live fetches for the same account (5s UI poll). */
const usageInflight =
  globalStore.__usagiUsageInflight ??
  new Map<string, Promise<{ account: Account; usage: AccountUsage }>>();
globalStore.__usagiUsageInflight = usageInflight;

async function hydrateUsageCacheFromDisk() {
  if (globalStore.__usagiUsageCacheHydrated) return;
  globalStore.__usagiUsageCacheHydrated = true;
  if (usageCache.size > 0) return;
  for (const [id, entry] of await readUsageSnapshots()) {
    usageCache.set(id, entry);
  }
}

async function writeCacheEntry(accountId: string, entry: CacheEntry) {
  usageCache.set(accountId, entry);
  await writeUsageSnapshots(new Map([[accountId, entry]]));
}

function credentialCooldownKey(account: Account): string {
  switch (account.provider) {
    case "tavily":
      return `tavily:${account.credentials.apiKey}`;
    case "exa":
      return `exa:${account.credentials.apiKey}:${account.credentials.keyId ?? ""}`;
    case "composio":
      return `composio:${account.credentials.apiKey}`;
    case "command-code":
      return `command-code:${account.credentials.apiKey}`;
    case "nanogpt":
      return `nanogpt:${account.credentials.apiKey}`;
    case "opencode-go":
      return `opencode-go:${account.credentials.cookie}`;
    case "cursor":
      return `cursor:${account.credentials.cookie}`;
    case "codex":
      return `codex:${account.credentials.refreshToken}`;
    case "claude":
      return `claude:${account.credentials.refreshToken}`;
    case "antigravity":
      return `antigravity:${account.credentials.refreshToken}`;
    default: {
      const _exhaustive: never = account;
      return _exhaustive;
    }
  }
}

function isRateLimitedUsage(usage: AccountUsage): boolean {
  return (
    usage.status === "error" &&
    typeof usage.error === "string" &&
    /rate limit/i.test(usage.error)
  );
}

function rateLimitedPlaceholder(account: Account): AccountUsage {
  const provider = account.provider;
  return {
    accountId: account.id,
    provider,
    meters: [],
    fetchedAt: Date.now(),
    status: "error",
    error:
      provider === "tavily"
        ? "Tavily usage rate limit (10 / 10 min) — try again shortly"
        : "Provider rate limited — try again shortly",
  };
}

/** Instant board shell: accounts + last-known usage (memory/disk), no live fetches. */
export async function buildAccountShell(
  accounts: Account[],
): Promise<AccountCardModel[]> {
  await hydrateUsageCacheFromDisk();
  return accounts.map((account) => ({
    account: publicAccount(account),
    usage: usageCache.get(account.id)?.usage ?? null,
  }));
}

export function getCachedUsage(accountId: string): AccountUsage | null {
  return usageCache.get(accountId)?.usage ?? null;
}

function needsLiveFetch(account: Account, force?: boolean): boolean {
  hydrateUsageCacheFromDisk();
  const now = Date.now();
  const cached = usageCache.get(account.id);
  const sharedCooldownUntil =
    credentialCooldown.get(credentialCooldownKey(account)) ?? 0;
  const nextFetchAt = Math.max(cached?.nextFetchAt ?? 0, sharedCooldownUntil);
  const inHardRateLimit = sharedCooldownUntil > now;

  if (inHardRateLimit) return false;
  if (force) return true;
  if (!cached) return true;
  return nextFetchAt <= now;
}

/**
 * Live-fetch usage for accounts that are past their refresh window.
 * Safe to call from a background poll — board can already show stale meters.
 */
export async function refreshAccountUsages(
  accounts: Account[],
  options?: { force?: boolean },
): Promise<AccountCardModel[]> {
  await hydrateUsageCacheFromDisk();
  const results = await Promise.all(
    accounts.map(async (account) => {
      if (!needsLiveFetch(account, options?.force)) {
        return {
          account: publicAccount(account),
          usage: usageCache.get(account.id)?.usage ?? null,
        };
      }
      return fetchUsageForAccount(account, { force: options?.force }).then((result) => ({ ...result, account: publicAccount(result.account) }));
    }),
  );
  return results;
}

function isAuthExpiredUsage(usage: AccountUsage): boolean {
  return (
    usage.status === "error" &&
    typeof usage.error === "string" &&
    /re-authenticate|session expired/i.test(usage.error)
  );
}

function preserveLastOkMeters(
  usage: AccountUsage,
  cached: CacheEntry | undefined,
): AccountUsage {
  if (usage.status === "ok" && usage.meters.length > 0) return usage;
  if (isAuthExpiredUsage(usage)) return usage;
  if (cached?.usage.status === "ok" && cached.usage.meters.length > 0) {
    return {
      ...cached.usage,
      fetchedAt: cached.usage.fetchedAt,
    };
  }
  return usage;
}

export async function fetchUsageForAccount(
  account: Account,
  options?: { force?: boolean },
): Promise<{ account: Account; usage: AccountUsage }> {
  await hydrateUsageCacheFromDisk();
  const now = Date.now();
  const minMs = PROVIDER_META[account.provider].minRefreshMs;
  const rateLimitBackoffMs =
    PROVIDER_META[account.provider].rateLimitBackoffMs ?? minMs;
  const cached = usageCache.get(account.id);
  const sharedCooldownUntil =
    credentialCooldown.get(credentialCooldownKey(account)) ?? 0;

  const nextFetchAt = Math.max(cached?.nextFetchAt ?? 0, sharedCooldownUntil);
  const inProviderCooldown = nextFetchAt > now;
  const inHardRateLimit = sharedCooldownUntil > now;

  // Serve cache while inside the provider's min refresh window.
  // Force may bypass min refresh, but never a hard rate-limit cooldown.
  if (inProviderCooldown && (!options?.force || inHardRateLimit)) {
    if (cached) return { account, usage: cached.usage };
    if (inHardRateLimit) {
      return { account, usage: rateLimitedPlaceholder(account) };
    }
  }

  const inflightKey = `${account.id}:${options?.force ? "force" : "soft"}`;
  const existing = usageInflight.get(inflightKey);
  if (existing) return existing;

  const promise = (async (): Promise<{ account: Account; usage: AccountUsage }> => {
    let working = account;

    if (working.provider === "codex") {
      const refreshed = await refreshCodexCredentials(working);
      if (refreshed.changed) {
        working = refreshed.account;
        await updateAccount(working);
      }
    }

    if (working.provider === "claude") {
      const refreshed = await refreshClaudeCredentials(working);
      if (refreshed.changed) {
        working = refreshed.account;
        await updateAccount(working);
      }
    }

    if (working.provider === "antigravity") {
      const refreshed = await refreshAntigravityCredentials(working);
      if (refreshed.changed) {
        working = refreshed.account;
        await updateAccount(working);
      }
    }

    const hasFreshMeters =
      cached?.usage.status === "ok" && cached.usage.meters.length > 0;

    let usage: AccountUsage;
    try {
      usage = await fetchProviderUsage(working, {
        // Cold / error tiles: one Exa window. Warm tiles: full 3d/7d/30d.
        exaDetail: hasFreshMeters ? "full" : "fast",
      });

      // WHAM can reject an access token before its decoded expiry. Codex CLI
      // refreshes once on 401, then retries the usage request.
      if (working.provider === "codex" && isAuthExpiredUsage(usage)) {
        const refreshed = await refreshCodexCredentials({
          ...working,
          credentials: { ...working.credentials, expiresAt: 0 },
        });
        working = refreshed.account;
        await updateAccount(working);
        if (working.authStatus === "ok") {
          usage = await fetchProviderUsage(working, {
            exaDetail: hasFreshMeters ? "full" : "fast",
          });
        }
      }

      if (working.provider === "claude" && isAuthExpiredUsage(usage)) {
        const refreshed = await refreshClaudeCredentials({
          ...working,
          credentials: { ...working.credentials, expiresAt: 0 },
        });
        working = refreshed.account;
        await updateAccount(working);
        if (working.authStatus === "ok") {
          usage = await fetchProviderUsage(working, {
            exaDetail: hasFreshMeters ? "full" : "fast",
          });
        }
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown provider error";
      usage = {
        accountId: working.id,
        provider: working.provider,
        meters: [],
        fetchedAt: Date.now(),
        status: "error",
        error: message,
      };
    }

    let entryNextFetchAt = Date.now() + minMs;

    if (isRateLimitedUsage(usage)) {
      entryNextFetchAt = Date.now() + rateLimitBackoffMs;
      credentialCooldown.set(credentialCooldownKey(working), entryNextFetchAt);
    }

    // Keep last-good meters on transient errors / empty responses so tiles
    // don't blank while a slow provider (esp. Antigravity) is recovering.
    usage = preserveLastOkMeters(usage, cached);

    await writeCacheEntry(working.id, {
      usage,
      fetchedAt: Date.now(),
      nextFetchAt: entryNextFetchAt,
    });
    return { account: working, usage };
  })().finally(() => {
    usageInflight.delete(inflightKey);
  });

  usageInflight.set(inflightKey, promise);
  return promise;
}

async function fetchProviderUsage(
  account: Account,
  options?: { exaDetail?: "fast" | "full" },
): Promise<AccountUsage> {
  switch (account.provider) {
    case "codex":
      return fetchCodexUsage(account);
    case "claude":
      return fetchClaudeUsage(account);
    case "antigravity":
      return fetchAntigravityUsage(account);
    case "opencode-go":
      return fetchOpenCodeGoUsage(account);
    case "tavily":
      return fetchTavilyUsage(account);
    case "exa":
      return fetchExaUsage(account, { detail: options?.exaDetail ?? "full" });
    case "composio":
      return fetchComposioUsage(account);
    case "command-code":
      return fetchCommandCodeUsage(account);
    case "cursor":
      return fetchCursorUsage(account);
    case "nanogpt":
      return fetchNanoGPTUsage(account);
    default: {
      const _exhaustive: never = account;
      return _exhaustive;
    }
  }
}

export function invalidateUsageCache(accountId?: string) {
  if (accountId) {
    usageCache.delete(accountId);
    void removeUsageSnapshot(accountId);
  } else {
    usageCache.clear();
    void clearUsageSnapshots();
  }
}

export function providerIds(): ProviderId[] {
  return Object.keys(PROVIDER_META) as ProviderId[];
}

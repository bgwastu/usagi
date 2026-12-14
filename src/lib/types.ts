export type ProviderId =
  | "opencode-go"
  | "codex"
  | "claude"
  | "antigravity"
  | "cursor"
  | "tavily"
  | "exa"
  | "composio"
  | "command-code"
  | "nanogpt";

export type MeterKind = "window" | "credits" | "balance";

export type UsageMeter = {
  id: string;
  label: string;
  kind: MeterKind;
  usedPercent?: number;
  windowSeconds?: number;
  resetsAt?: number | null;
  used?: number;
  remaining?: number;
  limit?: number;
  unit?: string;
};

/** When a paid plan next renews or stops, as reported by the provider. */
export type PlanPeriod = {
  /** Epoch ms. */
  until: number;
  /** False when the plan is cancelled and stops at `until`. */
  renews: boolean;
};

/** Rate-limit resets the provider granted that have not been redeemed yet. */
export type SavedResets = {
  available: number;
  /** How many the provider says can be applied right now, when it says. */
  usableNow?: number;
  /** Soonest expiry among the available resets, epoch ms. */
  nextExpiresAt?: number;
};

export type TileSpan = "1x1" | "2x1" | "1x2" | "2x2";

export type OpenCodeGoCredentials = {
  cookie: string;
  /** Optional override; when unset, the default workspace is discovered. */
  workspaceId?: string;
};

export type CodexCredentials = {
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  accountId?: string;
  email?: string;
  expiresAt?: number;
  lastRefresh?: number;
};

export type ClaudeCredentials = {
  accessToken: string;
  refreshToken: string;
  email?: string;
  expiresAt?: number;
  lastRefresh?: number;
  scope?: string;
};

export type AntigravityCredentials = {
  accessToken: string;
  refreshToken: string;
  email?: string;
  projectId?: string;
  tierId?: string;
  plan?: string;
  expiresAt?: number;
  lastRefresh?: number;
};

export type TavilyCredentials = {
  apiKey: string;
};

export type ExaCredentials = {
  /** Team Management service key (preferred) or a search API key. */
  apiKey: string;
  /** Optional search-key UUID when `apiKey` is a service key. */
  keyId?: string;
};

export type ComposioPlanId = "free" | "cheap" | "serious" | "enterprise";

export type ComposioCredentials = {
  /** Org API key (`oak_…`, preferred) or project API key (`ak_…`). */
  apiKey: string;
  /**
   * Optional plan override for monthly quota bars.
   * When unset, Usagi assumes Totally Free (or escalates if MTD usage exceeds that tier).
   */
  plan?: ComposioPlanId;
};

export type CursorCredentials = {
  /** `WorkosCursorSessionToken` value (or full Cookie header containing it). */
  cookie: string;
};

export type CommandCodeCredentials = {
  /** Studio API key (`user_…`); same key as CLI / Provider API. */
  apiKey: string;
};

export type NanoGPTCredentials = {
  apiKey: string;
};

export type AccountBase = {
  id: string;
  name: string;
  span: TileSpan;
  authStatus?: "ok" | "reauth_required";
  authError?: string;
  createdAt: number;
  updatedAt: number;
};

export type Account =
  | (AccountBase & {
      provider: "opencode-go";
      credentials: OpenCodeGoCredentials;
    })
  | (AccountBase & {
      provider: "codex";
      credentials: CodexCredentials;
    })
  | (AccountBase & {
      provider: "claude";
      credentials: ClaudeCredentials;
    })
  | (AccountBase & {
      provider: "antigravity";
      credentials: AntigravityCredentials;
    })
  | (AccountBase & {
      provider: "tavily";
      credentials: TavilyCredentials;
    })
  | (AccountBase & {
      provider: "exa";
      credentials: ExaCredentials;
    })
  | (AccountBase & {
      provider: "composio";
      credentials: ComposioCredentials;
    })
  | (AccountBase & {
      provider: "cursor";
      credentials: CursorCredentials;
    })
  | (AccountBase & {
      provider: "command-code";
      credentials: CommandCodeCredentials;
    })
  | (AccountBase & {
      provider: "nanogpt";
      credentials: NanoGPTCredentials;
    });

export type AccountUsage = {
  accountId: string;
  provider: ProviderId;
  accountLabel?: string;
  plan?: string;
  /** Compact meters shown on the tile (e.g. family aggregates). */
  meters: UsageMeter[];
  /**
   * Full meter list for expand/detail UI (e.g. every Antigravity model).
   * When set, the tile can open a detail view from the grouped meters.
   */
  detailMeters?: UsageMeter[];
  planPeriod?: PlanPeriod;
  savedResets?: SavedResets;
  fetchedAt: number;
  error?: string;
  status: "ok" | "error" | "unavailable";
};

export type AccountCardModel = {
  account: Account;
  usage: AccountUsage | null;
};

export type DatabaseSchema = {
  version: 1;
  accounts: Account[];
};

export const PROVIDER_META: Record<
  ProviderId,
  {
    displayName: string;
    credentialHint: string;
    /** Minimum gap between live provider fetches (UI may poll faster). */
    minRefreshMs: number;
    /** Extra backoff after a provider rate-limit response. */
    rateLimitBackoffMs?: number;
  }
> = {
  codex: {
    displayName: "Codex",
    credentialHint: "OAuth · auto-refresh",
    minRefreshMs: 5_000,
  },
  claude: {
    displayName: "Claude",
    credentialHint: "OAuth · auto-refresh",
    // /api/oauth/usage is rate-limited per access token. 3 minutes is the
    // interval community clients treat as safe when the claude-code user agent is set.
    minRefreshMs: 180_000,
    rateLimitBackoffMs: 5 * 60_000,
  },
  antigravity: {
    displayName: "Antigravity",
    credentialHint: "Google OAuth · auto-refresh",
    minRefreshMs: 30_000,
  },
  "opencode-go": {
    displayName: "OpenCode Go",
    credentialHint: "Session cookie · auto workspace",
    minRefreshMs: 5_000,
  },
  tavily: {
    displayName: "Tavily",
    credentialHint: "API key · monthly credits",
    // Usage endpoint: 10 req / 10 min — refresh at most every 2 minutes.
    minRefreshMs: 120_000,
    rateLimitBackoffMs: 10 * 60_000,
  },
  exa: {
    displayName: "Exa",
    credentialHint: "Service key · spend + key budget",
    minRefreshMs: 60_000,
  },
  composio: {
    displayName: "Composio",
    credentialHint: "Org API key · monthly tool-call quota",
    minRefreshMs: 60_000,
  },
  cursor: {
    displayName: "Cursor",
    credentialHint: "Session cookie · plan + on-demand",
    minRefreshMs: 60_000,
    rateLimitBackoffMs: 5 * 60_000,
  },
  "command-code": {
    displayName: "Command Code",
    credentialHint: "API key · plan credits + windows",
    minRefreshMs: 30_000,
    rateLimitBackoffMs: 5 * 60_000,
  },
  nanogpt: {
    displayName: "NanoGPT",
    credentialHint: "API key · balance + usage",
    minRefreshMs: 120_000,
    rateLimitBackoffMs: 5 * 60_000,
  },
};

export const DEFAULT_SPAN: Record<ProviderId, TileSpan> = {
  codex: "2x1",
  claude: "2x1",
  antigravity: "2x1",
  "opencode-go": "2x1",
  cursor: "2x1",
  tavily: "1x1",
  exa: "1x2",
  composio: "1x2",
  "command-code": "2x1",
  nanogpt: "2x1",
};

/**
 * Provider presentation data for the JSON API, so a client (the BB plugin,
 * a script, anything else reading `/api`) can label and illustrate a provider
 * without keeping its own copy of the names and marks.
 */
export type ProviderCatalog = Record<
  ProviderId,
  {
    name: string;
    /** Root-relative; resolve it against the Usagi origin that served the API. */
    iconPath: string;
  }
>;

/** Icons live in `public/providers/<provider id>.svg` — see `bun run icons`. */
export const PROVIDER_CATALOG: ProviderCatalog = Object.fromEntries(
  (Object.keys(PROVIDER_META) as ProviderId[]).map((provider) => [
    provider,
    {
      name: PROVIDER_META[provider].displayName,
      iconPath: `/providers/${provider}.svg`,
    },
  ]),
) as ProviderCatalog;

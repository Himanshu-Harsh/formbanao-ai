import crypto from "crypto";
import { promises as fs } from "fs";
import path from "path";

/**
 * Google OAuth for Sheets — SERVER ONLY.
 * Never import this from a client component: it reads client secrets and
 * refresh tokens. Tokens are never returned to the browser or logged.
 *
 * Scope rationale: FormBanao creates each form's linked spreadsheet itself,
 * so the narrow `drive.file` scope (access only to files this app creates
 * or the user opens with it) is sufficient and avoids the sensitive
 * `spreadsheets` / restricted full-`drive` scopes and their heavier Google
 * verification. Linking a pre-existing spreadsheet the app did not create
 * would additionally need the Google Picker (which grants drive.file access
 * to the picked file) — see README.
 */
export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export const DEFAULT_GOOGLE_REDIRECT_URI =
  "http://localhost:3000/api/sheets/oauth/callback";

export const OAUTH_STATE_COOKIE = "formbanao_google_oauth_state";

export interface StoredGoogleOAuth {
  refreshToken: string;
  email: string;
  name?: string;
  scope?: string;
  connectedAt: string;
}

export interface GoogleOAuthStatus {
  connected: boolean;
  email: string | null;
  mode: "simulate" | "google";
  configured: boolean;
  source: "env" | "file" | null;
  connectedAt: string | null;
  scopes: readonly string[];
  /** Host of the configured OAuth redirect URI only — never the secret/token. */
  redirectHost: string | null;
  /** Where a stored refresh token lives; "tmp" is ephemeral (Vercel). */
  tokenStorage: "env" | "tmp" | "file";
}

type Env = Record<string, string | undefined>;

export function googleOAuthConfig(env: Env = process.env) {
  return {
    clientId: env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: env.GOOGLE_REDIRECT_URI || DEFAULT_GOOGLE_REDIRECT_URI,
    envRefreshToken: env.GOOGLE_REFRESH_TOKEN ?? "",
    get configured() {
      return Boolean(this.clientId && this.clientSecret);
    },
  };
}

export function generateOAuthState(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function buildGoogleOAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", opts.clientId);
  url.searchParams.set("redirect_uri", opts.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  // prompt=consent forces a fresh refresh token on every connect, which is
  // what we need for background Sheets sync while the user is away.
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", opts.state);
  url.searchParams.set("include_granted_scopes", "true");
  return url.toString();
}

export function statesMatch(expected: string | undefined, actual: string | null): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Token store: a server-only file with restrictive permissions.
 * - GOOGLE_OAUTH_TOKEN_PATH overrides the location (legacy alias:
 *   GOOGLE_OAUTH_TOKEN_FILE).
 * - On Vercel (VERCEL env present) the filesystem is ephemeral/read-only
 *   except /tmp, so default to /tmp/formbanao-google-oauth.json. That
 *   survives only for the life of one serverless instance — reconnecting
 *   may be needed after cold starts/redeploys.
 * - Locally default to the gitignored .data/google-oauth.json.
 * TODO(production): move refresh tokens to an encrypted database column
 * (envelope encryption / KMS) keyed by user/workspace — never keep them
 * in a plaintext file on a shared/production host.
 */
export function oauthTokenPath(env: Env = process.env): string {
  if (env.GOOGLE_OAUTH_TOKEN_PATH) return env.GOOGLE_OAUTH_TOKEN_PATH;
  if (env.GOOGLE_OAUTH_TOKEN_FILE) return env.GOOGLE_OAUTH_TOKEN_FILE;
  if (env.VERCEL) return "/tmp/formbanao-google-oauth.json";
  return path.join(process.cwd(), ".data", "google-oauth.json");
}

/** Backwards-compatible alias. */
export function oauthTokenFile(env: Env = process.env): string {
  return oauthTokenPath(env);
}

export function tokenStorageKind(env: Env = process.env): "env" | "tmp" | "file" {
  if (env.GOOGLE_REFRESH_TOKEN) return "env";
  const file = oauthTokenPath(env);
  return file === "/tmp" || file.startsWith("/tmp/") ? "tmp" : "file";
}

export class OAuthTokenStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthTokenStorageError";
  }
}

export async function readStoredOAuth(
  env: Env = process.env
): Promise<StoredGoogleOAuth | null> {
  try {
    const raw = await fs.readFile(oauthTokenFile(env), "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredGoogleOAuth>;
    if (!parsed.refreshToken || !parsed.email) return null;
    return {
      refreshToken: parsed.refreshToken,
      email: parsed.email,
      name: parsed.name,
      scope: parsed.scope,
      connectedAt: parsed.connectedAt ?? "",
    };
  } catch {
    return null;
  }
}

export async function writeStoredOAuth(
  record: StoredGoogleOAuth,
  env: Env = process.env
): Promise<void> {
  const file = oauthTokenPath(env);
  const dir = path.dirname(file);
  const tmp = `${file}.tmp-${crypto.randomBytes(6).toString("hex")}`;
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    // Restrict our own data directory, but never chmod shared /tmp.
    if (dir !== "/tmp") await fs.chmod(dir, 0o700).catch(() => undefined);
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file); // atomic on the same filesystem
    await fs.chmod(file, 0o600).catch(() => undefined);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    const code = (err as NodeJS.ErrnoException)?.code;
    // Clear, secret-free error for read-only/ephemeral filesystems.
    throw new OAuthTokenStorageError(
      `Could not store the Google refresh token at the configured token path` +
        `${code ? ` (${code})` : ""}. On Vercel/serverless set ` +
        `GOOGLE_OAUTH_TOKEN_PATH=/tmp/formbanao-google-oauth.json (ephemeral) ` +
        `or move tokens to encrypted DB/KMS storage.`
    );
  }
}

export async function clearStoredOAuth(env: Env = process.env): Promise<void> {
  try {
    await fs.rm(oauthTokenPath(env), { force: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    throw new OAuthTokenStorageError(
      `Could not delete the stored Google refresh token${code ? ` (${code})` : ""}. ` +
        `Check GOOGLE_OAUTH_TOKEN_PATH / filesystem permissions.`
    );
  }
}

/** Env refresh token (manual/legacy setup) wins over the stored OAuth token. */
export async function resolveRefreshToken(
  env: Env = process.env
): Promise<{ refreshToken: string; source: "env" | "file"; email: string | null } | null> {
  const config = googleOAuthConfig(env);
  if (config.envRefreshToken) {
    return { refreshToken: config.envRefreshToken, source: "env", email: null };
  }
  const stored = await readStoredOAuth(env);
  if (stored) return { refreshToken: stored.refreshToken, source: "file", email: stored.email };
  return null;
}

export async function getGoogleOAuthStatus(
  env: Env = process.env
): Promise<GoogleOAuthStatus> {
  const config = googleOAuthConfig(env);
  const stored = await readStoredOAuth(env);
  const mode = env.SHEETS_MODE === "google" ? "google" : "simulate";
  let redirectHost: string | null = null;
  try {
    redirectHost = new URL(config.redirectUri).host;
  } catch {
    redirectHost = null;
  }
  const tokenStorage = tokenStorageKind(env);
  if (config.envRefreshToken) {
    return {
      connected: true,
      email: stored?.email ?? null,
      mode,
      configured: config.configured,
      source: "env",
      connectedAt: stored?.connectedAt ?? null,
      scopes: GOOGLE_OAUTH_SCOPES,
      redirectHost,
      tokenStorage,
    };
  }
  return {
    connected: Boolean(stored),
    email: stored?.email ?? null,
    mode,
    configured: config.configured,
    source: stored ? "file" : null,
    connectedAt: stored?.connectedAt ?? null,
    scopes: GOOGLE_OAUTH_SCOPES,
    redirectHost,
    tokenStorage,
  };
}

async function tokenRequest(body: URLSearchParams): Promise<Record<string, unknown>> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // Surface Google's error code/description only — never tokens or secrets.
    const code = typeof data.error === "string" ? data.error : `http_${res.status}`;
    const desc =
      typeof data.error_description === "string" ? `: ${data.error_description}` : "";
    throw new Error(`Google OAuth token request failed (${code})${desc}`);
  }
  return data;
}

export async function exchangeCodeForTokens(code: string, env: Env = process.env) {
  const config = googleOAuthConfig(env);
  if (!config.configured) {
    throw new Error(
      "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local locally or in your hosting provider env vars (see README)."
    );
  }
  const data = await tokenRequest(
    new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    })
  );
  return {
    accessToken: String(data.access_token ?? ""),
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : "",
    scope: typeof data.scope === "string" ? data.scope : undefined,
  };
}

export async function fetchGoogleUserInfo(accessToken: string) {
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.email !== "string") {
    throw new Error("Could not read the connected Google account email.");
  }
  return {
    email: data.email,
    name: typeof data.name === "string" ? data.name : undefined,
  };
}

/** Access token for Sheets API calls, from env override or stored OAuth token. */
export async function getGoogleAccessToken(env: Env = process.env): Promise<string> {
  const config = googleOAuthConfig(env);
  if (!config.configured) {
    throw new Error(
      "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local locally or in your hosting provider env vars, then connect Google Sheets in Settings (see README)."
    );
  }
  const resolved = await resolveRefreshToken(env);
  if (!resolved) {
    throw new Error(
      "Google Sheets is not connected. Open Settings → Connect Google Sheets, or set GOOGLE_REFRESH_TOKEN in the server environment."
    );
  }
  const data = await tokenRequest(
    new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: resolved.refreshToken,
      grant_type: "refresh_token",
    })
  );
  const accessToken = String(data.access_token ?? "");
  if (!accessToken) throw new Error("Google did not return an access token. Reconnect Google Sheets in Settings.");
  return accessToken;
}

/** Best-effort revoke; disconnect still clears local storage if this fails. */
export async function revokeGoogleToken(token: string): Promise<void> {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}

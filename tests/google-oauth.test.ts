import { describe, expect, it } from "vitest";
import { mkdtemp, stat, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import {
  GOOGLE_OAUTH_SCOPES,
  buildGoogleOAuthUrl,
  clearStoredOAuth,
  generateOAuthState,
  getGoogleOAuthStatus,
  googleOAuthConfig,
  oauthTokenPath,
  tokenStorageKind,
  readStoredOAuth,
  resolveRefreshToken,
  statesMatch,
  writeStoredOAuth,
} from "@/lib/googleOAuth";

describe("google oauth url and state", () => {
  it("builds consent URL with offline access and drive.file scope only", () => {
    const url = new URL(
      buildGoogleOAuthUrl({
        clientId: "client-id",
        redirectUri: "http://localhost:3000/api/sheets/oauth/callback",
        state: "state-123",
      })
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/sheets/oauth/callback"
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([...GOOGLE_OAUTH_SCOPES]);
    expect(url.searchParams.get("scope")).toContain("drive.file");
    expect(url.searchParams.get("scope")).not.toContain("auth/spreadsheets");
    expect(url.searchParams.get("scope")).not.toMatch(/auth\/drive(\s|$)/);
  });

  it("generates unique high-entropy states and compares them safely", () => {
    const a = generateOAuthState();
    const b = generateOAuthState();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(statesMatch(a, a)).toBe(true);
    expect(statesMatch(a, b)).toBe(false);
    expect(statesMatch(undefined, a)).toBe(false);
    expect(statesMatch(a, null)).toBe(false);
  });

  it("defaults redirect URI and reports unconfigured clients", () => {
    const config = googleOAuthConfig({});
    expect(config.redirectUri).toBe("http://localhost:3000/api/sheets/oauth/callback");
    expect(config.configured).toBe(false);
  });
});

describe("google oauth token storage and status", () => {
  it("stores, reads, resolves and clears tokens without exposing them in status", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "formbanao-oauth-"));
    const env = {
      GOOGLE_CLIENT_ID: "client-id",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_OAUTH_TOKEN_FILE: path.join(dir, "google-oauth.json"),
      SHEETS_MODE: "google",
    };
    expect((await getGoogleOAuthStatus(env)).connected).toBe(false);

    await writeStoredOAuth(
      {
        refreshToken: "refresh-token-value",
        email: "owner@example.com",
        connectedAt: "2026-12-17T00:00:00.000Z",
      },
      env
    );
    const mode = (await stat(env.GOOGLE_OAUTH_TOKEN_FILE)).mode & 0o777;
    // Windows reports the writable bit without POSIX owner/group distinctions.
    if (process.platform === "win32") expect(mode & 0o600).toBe(0o600);
    else expect(mode).toBe(0o600);
    expect((await readStoredOAuth(env))?.email).toBe("owner@example.com");
    expect((await resolveRefreshToken(env))?.source).toBe("file");

    const status = await getGoogleOAuthStatus(env);
    expect(status).toMatchObject({
      connected: true,
      email: "owner@example.com",
      mode: "google",
      configured: true,
      source: "file",
    });
    expect(JSON.stringify(status)).not.toContain("refresh-token-value");
    expect(JSON.stringify(status)).not.toContain("secret");

    await clearStoredOAuth(env);
    expect(await readStoredOAuth(env)).toBeNull();
  });

  it("lets GOOGLE_REFRESH_TOKEN env override the stored token", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "formbanao-oauth-"));
    const env = {
      GOOGLE_CLIENT_ID: "client-id",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_REFRESH_TOKEN: "env-refresh-token",
      GOOGLE_OAUTH_TOKEN_FILE: path.join(dir, "google-oauth.json"),
    };
    await writeStoredOAuth(
      { refreshToken: "file-token", email: "owner@example.com", connectedAt: "" },
      env
    );
    const resolved = await resolveRefreshToken(env);
    expect(resolved).toMatchObject({ refreshToken: "env-refresh-token", source: "env" });
    const status = await getGoogleOAuthStatus(env);
    expect(status.source).toBe("env");
    expect(JSON.stringify(status)).not.toContain("env-refresh-token");
  });
});

describe("vercel / serverless token path", () => {
  it("defaults local, uses /tmp on Vercel, and honours explicit path", () => {
    expect(oauthTokenPath({})).toBe(path.join(process.cwd(), ".data", "google-oauth.json"));
    expect(oauthTokenPath({ VERCEL: "1" })).toBe("/tmp/formbanao-google-oauth.json");
    expect(tokenStorageKind({ VERCEL: "1" })).toBe("tmp");
    expect(
      oauthTokenPath({ VERCEL: "1", GOOGLE_OAUTH_TOKEN_PATH: "/tmp/custom.json" })
    ).toBe("/tmp/custom.json");
    // legacy alias still works
    expect(oauthTokenPath({ GOOGLE_OAUTH_TOKEN_FILE: "/tmp/legacy.json" })).toBe(
      "/tmp/legacy.json"
    );
  });

  it("status exposes redirect host and storage kind, never secrets", async () => {
    const status = await getGoogleOAuthStatus({
      GOOGLE_CLIENT_ID: "client-id",
      GOOGLE_CLIENT_SECRET: "secret-value",
      GOOGLE_REDIRECT_URI: "https://formbanao.example.com/api/sheets/oauth/callback",
      VERCEL: "1",
      SHEETS_MODE: "google",
    });
    expect(status.redirectHost).toBe("formbanao.example.com");
    expect(status.tokenStorage).toBe("tmp");
    expect(JSON.stringify(status)).not.toContain("secret-value");
  });

  it("write failure gives a clear secret-free storage error", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "formbanao-oauth-"));
    const blocker = path.join(dir, "not-a-directory");
    await writeFile(blocker, "x");
    const env = { GOOGLE_OAUTH_TOKEN_PATH: path.join(blocker, "google-oauth.json") };
    const record = {
      refreshToken: "refresh-token-value",
      email: "o@example.com",
      connectedAt: "",
    };
    await expect(writeStoredOAuth(record, env)).rejects.toThrow(
      /GOOGLE_OAUTH_TOKEN_PATH/
    );
    await expect(writeStoredOAuth(record, env)).rejects.not.toThrow(
      /refresh-token-value/
    );
  });
});

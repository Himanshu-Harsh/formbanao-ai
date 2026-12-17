import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE,
  OAuthTokenStorageError,
  exchangeCodeForTokens,
  fetchGoogleUserInfo,
  statesMatch,
  writeStoredOAuth,
} from "@/lib/googleOAuth";

export const dynamic = "force-dynamic";

function backToSettings(req: NextRequest, google: string) {
  const url = new URL("/", req.url);
  url.searchParams.set("google", google);
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/sheets/oauth",
    maxAge: 0,
  });
  return res;
}

/** OAuth callback: validate state, exchange code server-side, store refresh token server-side only. */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return backToSettings(req, "denied");

  const code = params.get("code");
  const state = params.get("state");
  const expected = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!code || !statesMatch(expected, state)) {
    return backToSettings(req, "state-mismatch");
  }

  try {
    const tokens = await exchangeCodeForTokens(code);
    if (!tokens.refreshToken) return backToSettings(req, "no-refresh-token");
    const user = await fetchGoogleUserInfo(tokens.accessToken);
    await writeStoredOAuth({
      refreshToken: tokens.refreshToken,
      email: user.email,
      name: user.name,
      scope: tokens.scope,
      connectedAt: new Date().toISOString(),
    });
    return backToSettings(req, "connected");
  } catch (err) {
    // Storage failure (e.g. read-only serverless FS) gets its own notice;
    // everything else stays generic. Never leak token/secret details.
    if (err instanceof OAuthTokenStorageError) {
      return backToSettings(req, "storage-failed");
    }
    return backToSettings(req, "failed");
  }
}

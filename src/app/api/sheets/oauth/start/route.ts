import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE,
  buildGoogleOAuthUrl,
  generateOAuthState,
  googleOAuthConfig,
} from "@/lib/googleOAuth";

export const dynamic = "force-dynamic";

/** Start Google OAuth: redirect to Google with a CSRF state cookie. */
export async function GET(req: NextRequest) {
  const config = googleOAuthConfig();
  if (!config.configured) {
    const url = new URL("/", req.url);
    url.searchParams.set("google", "not-configured");
    return NextResponse.redirect(url);
  }
  const state = generateOAuthState();
  const res = NextResponse.redirect(
    buildGoogleOAuthUrl({
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      state,
    })
  );
  res.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/sheets/oauth",
    maxAge: 600,
    secure: config.redirectUri.startsWith("https://"),
  });
  return res;
}

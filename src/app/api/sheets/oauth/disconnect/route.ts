import { NextResponse } from "next/server";
import {
  clearStoredOAuth,
  getGoogleOAuthStatus,
  googleOAuthConfig,
  readStoredOAuth,
  revokeGoogleToken,
} from "@/lib/googleOAuth";

export const dynamic = "force-dynamic";

/** Disconnect: revoke + delete the stored refresh token (env override must be removed manually). */
export async function POST() {
  const stored = await readStoredOAuth();
  if (stored) await revokeGoogleToken(stored.refreshToken);
  await clearStoredOAuth();
  const status = await getGoogleOAuthStatus();
  const envOverride = Boolean(googleOAuthConfig().envRefreshToken);
  return NextResponse.json(
    {
      ...status,
      note: envOverride
        ? "Stored OAuth token removed, but GOOGLE_REFRESH_TOKEN is still set in .env.local and remains active. Remove it to fully disconnect."
        : "Google Sheets disconnected.",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

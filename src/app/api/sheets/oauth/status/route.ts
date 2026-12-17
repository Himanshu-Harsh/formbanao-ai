import { NextResponse } from "next/server";
import { getGoogleOAuthStatus } from "@/lib/googleOAuth";

export const dynamic = "force-dynamic";

/** Connected email/mode only — never tokens or secrets. */
export async function GET() {
  const status = await getGoogleOAuthStatus();
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}

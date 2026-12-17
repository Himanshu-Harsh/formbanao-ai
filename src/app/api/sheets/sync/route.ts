import { NextRequest, NextResponse } from "next/server";
import { validateFormSchema } from "@/lib/agent";
import { appendPaymentRow, appendResponseRow, sheetsMode, syncHeaders } from "@/lib/googleSheets";

/** Append response/payment rows to the linked sheet; sync headers on schema change. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (sheetsMode() !== "google") {
    return NextResponse.json({ synced: true, simulated: true, tab: body?.tab ?? "Responses", rowsAppended: 1, note: "Mock transport — row appended to local linked-sheet preview." });
  }
  if (typeof body?.spreadsheetId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(body.spreadsheetId))
    return NextResponse.json({ error: "Invalid spreadsheet ID" }, { status: 400 });
  if (body.kind === "headers" ? validateFormSchema(body.form).length > 0
    : !["response", "payment"].includes(body.kind) || !Array.isArray(body.row) || !body.row.length ||
      body.row.some((value: unknown) => typeof value !== "string" && !Number.isFinite(value)))
    return NextResponse.json({ error: "Invalid sheet data" }, { status: 400 });
  try {
    if (body.kind === "headers") await syncHeaders(body.spreadsheetId, body.form);
    else if (body.kind === "payment") await appendPaymentRow(body.spreadsheetId, body.row);
    else await appendResponseRow(body.spreadsheetId, body.row);
    return NextResponse.json({ synced: true, simulated: false });
  } catch (e) {
    return NextResponse.json({ synced: false, error: e instanceof Error ? e.message : "Sync failed" }, { status: 502 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { validateFormSchema } from "@/lib/agent";
import { createLinkedSpreadsheet, sheetsMode, SHEET_TABS } from "@/lib/googleSheets";

/** Create/link the form's own Google Spreadsheet (primary destination). */
export async function POST(req: NextRequest) {
  const form = (await req.json().catch(() => null))?.form;
  const errors = validateFormSchema(form);
  if (errors.length) return NextResponse.json({ error: errors[0] }, { status: 422 });
  if (sheetsMode() !== "google") {
    return NextResponse.json({
      simulated: true, mode: "mock",
      spreadsheetId: `mock_${Math.random().toString(36).slice(2, 10)}`,
      title: `${form?.title ?? "Form"} — FormBanao Responses`,
      tabs: SHEET_TABS,
      note: "Local mock transport — NOT a real Google Sheet. Set SHEETS_MODE=google + OAuth env vars for real creation.",
    });
  }
  try {
    const result = await createLinkedSpreadsheet(form);
    return NextResponse.json({ simulated: false, mode: "google", ...result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sheets create failed" }, { status: 502 });
  }
}

import { FormDef } from "./types";
import { getGoogleAccessToken } from "./googleOAuth";

/**
 * Real Google Sheets API adapter (server-only).
 * Primary destination architecture: each form links its own spreadsheet.
 * Local default (SHEETS_MODE=simulate) uses a mock transport in the UI;
 * set SHEETS_MODE=google and connect via Settings → Connect Google Sheets
 * (OAuth routes under /api/sheets/oauth/*, scope drive.file — see
 * src/lib/googleOAuth.ts for the rationale) to use this adapter for real.
 * A GOOGLE_REFRESH_TOKEN env var still works as a manual override.
 */

export const SHEET_TABS = ["Responses", "Summary", "Charts", "Payments", "Settings"];

export function sheetsMode(): "simulate" | "google" {
  return process.env.SHEETS_MODE === "google" ? "google" : "simulate";
}

async function accessToken(): Promise<string> {
  // Stored OAuth refresh token (Settings connect flow) or GOOGLE_REFRESH_TOKEN override.
  return getGoogleAccessToken();
}

async function api(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      (data as { error?: { message?: string } })?.error?.message ?? "request failed";
    throw new Error(`Sheets API ${path} failed (${res.status}): ${message}`);
  }
  return data;
}

export function responseHeaders(form: FormDef): string[] {
  return [
    "Response ID", "Submitted at",
    ...form.fields.filter((f) => f.type !== "payment").map((f) => f.label),
    "Payment status", "Order ID", "Payment ID", "Amount (INR)", "Status", "Notes",
  ];
}

/** Create the linked spreadsheet with all tabs, headers, formatting, validation, formulas. */
export async function createLinkedSpreadsheet(form: FormDef) {
  const created = await api("", {
    method: "POST",
    body: JSON.stringify({
      properties: { title: `${form.title} — FormBanao Responses` },
      sheets: SHEET_TABS.map((title) => ({ properties: { title } })),
    }),
  });
  const spreadsheetId: string = created.spreadsheetId;
  const sheetIds: Record<string, number> = {};
  for (const s of created.sheets ?? []) sheetIds[s.properties.title] = s.properties.sheetId;

  const headers = responseHeaders(form);
  const paymentHeaders = ["Payment ID", "Order ID", "Response ID", "Amount (INR)", "Method", "Status", "Created at"];
  const summaryRows = [
    ["Metric", "Value"],
    ["Total responses", "=COUNTA(Responses!A2:A)"],
    ["Paid payments", '=COUNTIF(Payments!F2:F,"paid")'],
    ["Payment total (INR)", '=SUMIF(Payments!F2:F,"paid",Payments!D2:D)'],
    ["Converted", '=COUNTIF(StatusRange,"Converted")'],
  ];
  await api(`/${spreadsheetId}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: [
        { range: "Responses!A1", values: [headers] },
        { range: "Payments!A1", values: [paymentHeaders] },

        { range: "Charts!A1", values: [["Chart data is generated from Responses by FormBanao; pivot-ready columns mirror Responses."]] },
        { range: "Settings!A1", values: [["Form", form.title], ["Form slug", form.slug], ["Destination", form.destination], ["Note", "Header row is protected. Edit Status/Notes only."]] },
      ],
    }),
  });

  const statusCol = headers.length - 2;
  const requests: unknown[] = [
    // Freeze + filter + protect header, column widths, header style
    { updateSheetProperties: { properties: { sheetId: sheetIds["Responses"], gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
    { setBasicFilter: { filter: { range: { sheetId: sheetIds["Responses"], startRowIndex: 0, startColumnIndex: 0, endColumnIndex: headers.length } } } },
    { addProtectedRange: { protectedRange: { range: { sheetId: sheetIds["Responses"], startRowIndex: 0, endRowIndex: 1 }, description: "FormBanao header row", warningOnly: true } } },
    { repeatCell: { range: { sheetId: sheetIds["Responses"], startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { backgroundColor: { red: 0.09, green: 0.1, blue: 0.21 }, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true } } }, fields: "userEnteredFormat(backgroundColor,textFormat)" } },
    { updateDimensionProperties: { range: { sheetId: sheetIds["Responses"], dimension: "COLUMNS", startIndex: 0, endIndex: headers.length }, properties: { pixelSize: 170 }, fields: "pixelSize" } },
    // Status data-validation dropdown
    { setDataValidation: { range: { sheetId: sheetIds["Responses"], startRowIndex: 1, startColumnIndex: statusCol, endColumnIndex: statusCol + 1 },
      rule: { condition: { type: "ONE_OF_LIST", values: ["New", "Reviewed", "Contacted", "Converted", "Rejected"].map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: true } } },
    // Conditional formatting: paid green, failed red (Payments status col F)
    { addConditionalFormatRule: { rule: { ranges: [{ sheetId: sheetIds["Payments"], startRowIndex: 1, startColumnIndex: 5, endColumnIndex: 6 }],
      booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: "paid" }] }, format: { backgroundColor: { red: 0.85, green: 0.95, blue: 0.85 } } } }, index: 0 } },
    // Currency format for Payments amount column D
    { repeatCell: { range: { sheetId: sheetIds["Payments"], startRowIndex: 1, startColumnIndex: 3, endColumnIndex: 4 },
      cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: '"₹"#,##0' } } }, fields: "userEnteredFormat.numberFormat" } },
    // Named ranges
    { addNamedRange: { namedRange: { name: "Responses_Data", range: { sheetId: sheetIds["Responses"], startRowIndex: 1, startColumnIndex: 0, endColumnIndex: headers.length } } } },
    { addNamedRange: { namedRange: { name: "StatusRange", range: { sheetId: sheetIds["Responses"], startRowIndex: 1, startColumnIndex: statusCol, endColumnIndex: statusCol + 1 } } } },
    { addNamedRange: { namedRange: { name: "Payments_Data", range: { sheetId: sheetIds["Payments"], startRowIndex: 1, startColumnIndex: 0, endColumnIndex: paymentHeaders.length } } } },
  ];
  await api(`/${spreadsheetId}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });
  await api(`/${spreadsheetId}/values/Summary!A1?valueInputOption=USER_ENTERED`, {
    method: "PUT", body: JSON.stringify({ values: summaryRows }),
  });
  return { spreadsheetId, url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`, tabs: SHEET_TABS };
}

/** Append one response row (keep untrusted values literal). */
export async function appendResponseRow(spreadsheetId: string, row: (string | number)[]) {
  return api(`/${spreadsheetId}/values/Responses!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST", body: JSON.stringify({ values: [row] }),
  });
}

export async function appendPaymentRow(spreadsheetId: string, row: (string | number)[]) {
  return api(`/${spreadsheetId}/values/Payments!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST", body: JSON.stringify({ values: [row] }),
  });
}

/** Sync headers after field changes without destroying existing data (rewrites header row only). */
export async function syncHeaders(spreadsheetId: string, form: FormDef) {
  return api(`/${spreadsheetId}/values/Responses!A1?valueInputOption=RAW`, {
    method: "PUT", body: JSON.stringify({ values: [responseHeaders(form)] }),
  });
}

import { AppState, FormDef, FormResponse, Payment, SyncJob, uid } from "./types";

/**
 * Google Sheets as a second workspace alongside the dashboard.
 * - SHEETS_MODE=simulate (default): local grid, formulas, charts, sync log.
 * - SHEETS_MODE=google: server adapter (src/app/api/sheets/*) uses the
 *   Sheets API — create spreadsheet, append rows, batchUpdate formatting,
 *   freeze/filter/conditional formatting/data validation/charts/named ranges.
 */

export function responseRows(form: FormDef, responses: FormResponse[]): string[][] {
  const header = ["Response ID", "Submitted at", ...form.fields.filter((x) => x.type !== "payment").map((x) => x.label), "Status", "Notes"];
  const rows = responses.map((r) => [
    r.id, new Date(r.submittedAt).toLocaleString("en-IN"),
    ...form.fields.filter((x) => x.type !== "payment").map((x) => r.answers[x.id] ?? ""),
    r.status, r.notes,
  ]);
  return [header, ...rows];
}

export function paymentRows(payments: Payment[]): string[][] {
  return [
    ["Payment ID", "Order ID", "Amount (INR)", "Method", "Status", "Simulated", "Created at"],
    ...payments.map((p) => [p.paymentId, p.orderId, String(p.amount), p.method, p.status, p.simulated ? "Yes (local)" : "No", new Date(p.createdAt).toLocaleString("en-IN")]),
  ];
}

export interface SheetSummary {
  totalResponses: number; paidCount: number; paymentTotal: number;
  averageRating: number | null; conversionRate: number;
  byStatus: Record<string, number>;
}

/** Formula-like summary cells (=COUNTA, =SUM, =AVERAGE equivalents). */
export function summarise(form: FormDef, responses: FormResponse[], payments: Payment[]): SheetSummary {
  const paid = payments.filter((p) => p.status === "paid");
  const ratingField = form.fields.find((x) => x.type === "rating");
  const ratings = ratingField
    ? responses.map((r) => Number(r.answers[ratingField.id])).filter((n) => n >= 1 && n <= 5)
    : [];
  const byStatus: Record<string, number> = {};
  for (const r of responses) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  return {
    totalResponses: responses.length,
    paidCount: paid.length,
    paymentTotal: paid.reduce((s, p) => s + p.amount, 0),
    averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
    conversionRate: responses.length ? Math.round(((byStatus["Converted"] ?? 0) / responses.length) * 100) : 0,
    byStatus,
  };
}

/** Pivot-style breakdown for a choice field. */
export function pivot(form: FormDef, responses: FormResponse[], fieldId: string): { label: string; count: number }[] {
  const field = form.fields.find((x) => x.id === fieldId);
  if (!field) return [];
  const counts = new Map<string, number>();
  for (const r of responses) {
    const raw = r.answers[fieldId] ?? "";
    for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
      counts.set(part, (counts.get(part) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

export function toCSV(rows: string[][]): string {
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}
export function toTSV(rows: string[][]): string {
  return rows.map((r) => r.join("\t")).join("\n");
}

/** Parse pasted CSV/TSV (import questions or responses). */
export function parseDelimited(text: string): string[][] {
  const delim = text.includes("\t") ? "\t" : ",";
  return text.trim().split(/\r?\n/).filter(Boolean).map((line) =>
    line.split(delim).map((c) => c.trim().replace(/^"|"$/g, "").replace(/""/g, '"')));
}

export function makeSyncJob(formId: string, kind: SyncJob["kind"], ok = true): SyncJob {
  return {
    id: uid("sync"), formId, kind,
    status: ok ? "synced" : "failed", attempts: 1,
    createdAt: new Date().toISOString(),
    message: ok
      ? `Appended ${kind} row to Google Sheets workspace (simulated locally).`
      : "Sync failed (simulated). Use Retry.",
  };
}

export function download(filename: string, content: string, type = "text/csv") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export type { AppState };

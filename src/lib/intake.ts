import { AppState, FormDef, FormResponse, LinkedSheet, SyncJob, uid } from "./types";
import { visibleFields } from "./agent";
import { resolvePaymentAmount, simulatePayment } from "./payments";
import { makeSyncJob } from "./sheets";
import { loadState, saveState } from "./store";

export function remaining(form: FormDef, responses: FormResponse[]) {
  const field = form.quantityFieldId;
  const taken = responses.reduce((n, r) => r.formId === form.id ? n + (field ? Math.max(1, Number(r.answers[field]) || 1) : 1) : n, 0);
  return Math.max(0, (form.limit ?? Infinity) - taken);
}

export function capacityError(form: FormDef, answers: Record<string, string>, left: number) {
  if (!form.limit) return;
  const quantity = form.quantityFieldId ? Number(answers[form.quantityFieldId]) : 1;
  if (!Number.isSafeInteger(quantity) || quantity < 1) return "Choose a whole number of seats, at least 1.";
  if (quantity > left) return `Only ${left} remaining. Reduce your booking.`;
}

const columns = (form: FormDef) => form.fields.filter(f => f.type !== "payment").map(f => f.id);

export async function createSheet(form: FormDef): Promise<LinkedSheet> {
  const res = await fetch("/api/sheets/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ form }) });
  const data = await res.json();
  if (!res.ok || !data.spreadsheetId) throw Error("Could not link a sheet. Check Settings and try again.");
  return { spreadsheetId: data.spreadsheetId, title: data.title ?? form.title + " — Responses",
    url: data.url, mode: data.mode === "google" ? "google" : "mock",
    connectedAt: new Date().toISOString(), tabs: data.tabs ?? [], columns: columns(form) };
}

export type Outcome = { outcome: "paid" | "failed" | "cancelled"; method: string };

export function recordEntry(state: AppState, form: FormDef, answers: Record<string, string>, outcome?: Outcome) {
  const visible = visibleFields(form, answers);
  const fee = visible.find(f => f.type === "payment");
  const accepted = !fee || outcome?.outcome === "paid";
  const id = uid("resp");
  const amount = fee ? resolvePaymentAmount(form, answers) : 0;
  const payment = fee && outcome ? simulatePayment({ ...outcome, formId: form.id, amount, responseId: accepted ? id : undefined }) : undefined;
  const response: FormResponse = {
    id, formId: form.id, submittedAt: new Date().toISOString(), status: "New", notes: "",
    answers: Object.fromEntries(visible.filter(f => f.type !== "payment").map(f => [f.id, answers[f.id] ?? ""])),
    paymentId: payment?.paymentId,
  };
  const jobs: SyncJob[] = [];
  function queue(kind: SyncJob["kind"], recordId: string) {
    if (form.destination === "dashboard-only") return;
    const job = { ...makeSyncJob(form.id, kind), recordId };
    if (form.sheet?.mode !== "mock") Object.assign(job, { status: "queued", attempts: 0, message: "Awaiting Google Sheets confirmation." });
    jobs.push(job);
  }
  if (accepted) queue("response", id);
  if (payment) queue("payment", payment.id);
  const next = { ...state, responses: accepted ? [response, ...state.responses] : state.responses,
    payments: payment ? [payment, ...state.payments] : state.payments, syncJobs: [...jobs, ...state.syncJobs] };
  return { next, jobs, response: accepted ? response : undefined };
}

// Only acknowledge an append after Google confirms it. A lost acknowledgement needs manual review.
export async function deliver(job: SyncJob, refresh: (state: AppState) => void) {
  const state = loadState();
  const form = state.forms.find(f => f.id === job.formId);
  const sheet = form?.sheet;
  let error = "";
  try {
    if (!form || !sheet) throw Error("Link a sheet before retrying.");
    const response = state.responses.find(r => r.formId === job.formId && r.id === job.recordId);
    const pay = state.payments.find(p => p.formId === job.formId && (response ? p.paymentId === response.paymentId : p.id === job.recordId));
    if (response && sheet.mode === "google" && JSON.stringify(sheet.columns) !== JSON.stringify(columns(form)))
      throw Error("Sheet columns changed or unknown. Export CSV to reconcile.");
    const row = response ? [response.id, response.submittedAt, ...columns(form).map(id => response.answers[id] ?? ""),
      pay?.status ?? "", pay?.orderId ?? "", pay?.paymentId ?? "", pay?.amount ?? "", response.status, response.notes]
      : pay && job.kind === "payment" ? [pay.paymentId, pay.orderId, pay.responseId ?? "", pay.amount, pay.method, pay.status, pay.createdAt] : null;
    if (!row) throw Error("Original record unavailable. Check the sheet manually.");
    if (sheet.mode === "google") {
      const res = await fetch("/api/sheets/sync", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: job.kind, spreadsheetId: sheet.spreadsheetId, row }) });
      const data = await res.json();
      if (!res.ok || !data.synced || data.simulated !== false) throw Error("Append unconfirmed. Check the sheet before retrying.");
    }
  } catch (e) { error = e instanceof Error ? e.message : "Append unconfirmed."; }
  const latest = loadState();
  const current = latest.syncJobs.find(j => j.id === job.id);
  if (!current) return;
  current.status = error ? "failed" : "synced";
  current.message = error || (sheet?.mode === "mock" ? "Local preview only." : "Google Sheets confirmed the append.");
  current.attempts++;
  const linked = latest.forms.find(f => f.id === job.formId)?.sheet;
  if (!error && linked && linked.spreadsheetId === sheet?.spreadsheetId) linked.lastSyncedAt = new Date().toISOString();
  saveState(latest);
  refresh(latest);
}

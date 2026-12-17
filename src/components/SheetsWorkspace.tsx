"use client";
import ResponseGrid from "./ResponseGrid";
import { useRef, useState } from "react";
import { AppState, Destination, FormDef, RESPONSE_STATUSES, ResponseStatus, uid } from "@/lib/types";
import { download, parseDelimited, paymentRows, pivot, summarise, toCSV, toTSV } from "@/lib/sheets";
import { createSheet, deliver } from "@/lib/intake";
import { formatINR } from "@/lib/payments";

interface Props {
  state: AppState;
  refresh: (state: AppState) => void;
  form: FormDef;
  update: (fn: (s: AppState) => AppState) => void;
  toast: (msg: string) => void;
}

const TABS = ["Responses", "Summary", "Charts", "Payments", "Sync log", "Settings"] as const;

/** Google Sheets as a second workspace (simulated locally, real-API ready). */
export default function SheetsWorkspace({ state, form, update, toast, refresh }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Responses");
  const importer = useRef<HTMLDialogElement>(null);
  const [importText, setImportText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const payments = state.payments.filter((p) => p.formId === form.id);
  const summary = summarise(form, state.responses.filter((r) => r.formId === form.id), payments);
  const choiceFields = form.fields.filter((f) => ["dropdown", "radio", "checkboxes", "yesno"].includes(f.type));
  const jobs = state.syncJobs.filter((j) => j.formId === form.id);
  const visibleFields = form.fields.filter((f) => f.type !== "payment");

  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); toast(`${label} copied — paste it into Google Sheets.`); }
    catch { toast("Clipboard blocked by browser. Use Download CSV instead."); }
  };

  const importResponses = () => {
    const rows = parseDelimited(importText);
    if (rows.length < 2) return toast("Paste a header row plus at least one data row (CSV or TSV).");
    const header = rows[0].map((h) => h.toLowerCase());
    if (!visibleFields.some(f => header.includes(f.label.toLowerCase()))) return toast("No matching field names. Copy the header row from the CSV export.");
    if (rows.some(r => r.length !== header.length)) return toast("Column counts differ. Check your pasted rows.");
    const added = rows.slice(1).map((row) => {
      const answers: Record<string, string> = {};
      visibleFields.forEach((f) => {
        const idx = header.indexOf(f.label.toLowerCase());
        if (idx >= 0) answers[f.id] = row[idx] ?? "";
      });
      return { id: uid("resp"), formId: form.id, submittedAt: new Date().toISOString(), answers, status: "New" as ResponseStatus, notes: "Imported from Sheets paste" };
    });
    update((s) => ({ ...s, responses: [...added, ...s.responses] }));
    importer.current?.close();
    setImportText("");
    toast(`Imported ${added.length} response(s) from pasted sheet data.`);
  };

  const connectSheet = async () => {
    setBusy(true);
    try {
      const sheet = await createSheet(form);
      update(s => ({ ...s, forms: s.forms.map(x => x.id === form.id ? { ...x, sheet } : x) }));
      toast(sheet.mode === "mock" ? "Local sheet preview created." : "Google Sheet linked.");
    } catch { toast("Could not link a sheet. Check Google access in Settings."); }
    finally { setBusy(false); }
  };

  const all = state.responses.filter(r => r.formId === form.id);
  const maxPivot = Math.max(1, ...choiceFields.flatMap(f => pivot(form, all, f.id).map(p => p.count)));

  return (
    <section aria-label="Google Sheets workspace" className="sheet-workspace h-full flex flex-col">
      <div className="module-bar sheet-tabs overflow-x-auto" role="group" aria-label="Sheet tabs">
        {TABS.map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
        <span className="text-xs text-slate2 ml-auto whitespace-nowrap px-3">{form.sheet?.mode === "google" ? "Linked · Local data" : form.sheet ? "Local preview" : "No sheet linked"}</span>
        {form.sheet?.url ? <a className="btn-ghost" href={form.sheet.url} target="_blank" rel="noreferrer">Open Google Sheet</a>
          : <button className="btn-ghost" disabled={busy} onClick={connectSheet}>{form.sheet ? "Reconnect sheet" : "Link Google Sheet"}</button>}
      </div>
      {tab === "Responses" ? <ResponseGrid state={state} form={form} update={update} toast={toast} sheet={{ copy, importer:
        <button className="btn-ghost" onClick={() => importer.current?.showModal()}>Import rows</button>
      }}/> : <div className="overflow-auto flex-1 p-4">
      {tab === "Summary" && (
        <div className="card p-4 sm:p-5">
          <h3 className="font-extrabold text-lg">Summary (formula cells)</h3>
          <div className="mt-3 overflow-x-auto rounded-xl border border-bordergrey">
            <table className="sheet-grid w-full min-w-[520px]">
              <thead><tr><th>Metric</th><th>Value</th><th>Sheets formula equivalent</th></tr></thead>
              <tbody>
                <tr><td>Total responses</td><td><strong>{summary.totalResponses}</strong></td><td>=COUNTA(Responses!A2:A)</td></tr>
                <tr><td>Paid payments</td><td><strong>{summary.paidCount}</strong></td><td>=COUNTIF(Payments!E2:E,&quot;paid&quot;)</td></tr>
                <tr><td>Payment total</td><td><strong>{formatINR(summary.paymentTotal)}</strong></td><td>=SUMIF(Payments!E2:E,&quot;paid&quot;,Payments!C2:C)</td></tr>
                <tr><td>Average rating</td><td><strong>{summary.averageRating ?? "—"}</strong></td><td>=AVERAGE(Responses rating column)</td></tr>
                <tr><td>Converted rate</td><td><strong>{summary.conversionRate}%</strong></td><td>=COUNTIF(Status,&quot;Converted&quot;)/COUNTA(Status)</td></tr>
                {Object.entries(summary.byStatus).map(([k, v]) => (
                  <tr key={k}><td>Status: {k}</td><td><strong>{v}</strong></td><td>=COUNTIF(Responses Status,&quot;{k}&quot;)</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={() => copy("Summary TSV", `Metric\tValue\nTotal responses\t${summary.totalResponses}\nPayment total\t${summary.paymentTotal}\nAverage rating\t${summary.averageRating ?? ""}`)}>Copy summary TSV</button>
            <span className="help self-center">Named ranges in real mode: Responses_Data, Payments_Data, Summary_Metrics.</span>
          </div>
        </div>
      )}

      {tab === "Charts" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {choiceFields.length === 0 && <div className="card p-5 text-slate2">Add a dropdown / choice field to see pivot charts here.</div>}
          {choiceFields.map((f) => {
            const pivotRows = pivot(form, all, f.id);
            return (
              <div key={f.id} className="card p-4 sm:p-5">
                <h3 className="font-extrabold">{f.label}: pivot breakdown</h3>
                <div className="mt-3 space-y-2">
                  {pivotRows.map((p) => (
                    <div key={p.label}>
                      <div className="flex justify-between text-sm"><span>{p.label}</span><strong>{p.count}</strong></div>
                      <div className="h-3 rounded-full bg-lavender overflow-hidden"><div className="h-full bg-royal rounded-full" style={{ width: `${(p.count / maxPivot) * 100}%` }} /></div>
                    </div>
                  ))}
                  {pivotRows.length === 0 && <p className="text-sm text-slate2">No answers yet.</p>}
                </div>
              </div>
            );
          })}
          <div className="card p-4 sm:p-5">
            <h3 className="font-extrabold">Responses by status</h3>
            <div className="mt-3 flex items-end gap-3 h-36" aria-label="Bar chart of responses by status">
              {RESPONSE_STATUSES.map((s) => {
                const n = summary.byStatus[s] ?? 0;
                const max = Math.max(1, ...Object.values(summary.byStatus));
                return (
                  <div key={s} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                    <span className="text-xs font-bold">{n}</span>
                    <div className="w-full max-w-[44px] bg-royal rounded-t-lg" style={{ height: `${Math.max(6, (n / max) * 96)}px` }} />
                    <span className="text-[11px] text-slate2 text-center break-words">{s}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === "Payments" && (
        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-extrabold text-lg">Payments tab</h3>
            <button className="btn-ghost" onClick={() => download(`${form.slug}-payments.csv`, toCSV(paymentRows(payments)))}>Download payments CSV</button>
          </div>
          <div className="mt-3 overflow-auto max-h-[60dvh] rounded-xl border border-bordergrey">
            <table className="sheet-grid w-full min-w-[680px]">
              <thead className="sticky top-0 z-10"><tr>{paymentRows([])[0].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {paymentRows(payments).slice(1).map((row, i) => (
                  <tr key={i} className={row[4] === "paid" ? "bg-[var(--mint)]/40" : row[4] === "failed" ? "bg-[var(--pink)]/40" : ""}>
                    {row.map((c, j) => <td key={j}>{c}</td>)}
                  </tr>
                ))}
                {payments.length === 0 && <tr><td colSpan={7} className="text-slate2">No payments yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "Settings" && (
        <div className="card p-4 sm:p-5 space-y-3 text-sm">
          <h3 className="font-extrabold text-lg">Sheet settings</h3>
            <p className="text-sm text-slate2">
              {form.sheet
                ? <>{form.sheet.title} · {form.sheet.mode === "mock"
                    ? <span className="chip warning">Local preview</span>
                    : <span className="chip positive">Connected to Google Sheets</span>}
                    {form.sheet.lastSyncedAt && <> · last synced {new Date(form.sheet.lastSyncedAt).toLocaleTimeString("en-IN")}</>}</>
                : "No sheet linked. Your responses are available locally."}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="text-sm font-semibold" htmlFor="destination">Destination</label>
              <select id="destination" className="rounded-xl border border-bordergrey px-3 py-2 min-h-[44px] w-full sm:w-auto" value={form.destination}
                onChange={(e) => update((s) => ({ ...s, forms: s.forms.map((x) => x.id === form.id ? { ...x, destination: e.target.value as Destination } : x) }))}>
                <option value="sheets+dashboard">Google Sheets + Dashboard (default)</option>
                <option value="sheets-only">Google Sheets only</option>
                <option value="dashboard-only">Dashboard only</option>
              </select>
              {form.sheet?.url
                ? <a className="btn-primary" href={form.sheet.url} target="_blank" rel="noreferrer">Open Google Sheet</a>
                : <button className="btn-primary" disabled={busy} onClick={connectSheet}>{form.sheet ? "Reconnect sheet" : "Create / link Google Sheet"}</button>}
            </div>
            <p className="help">This grid shows local data. Check the sync log for confirmed appends. Changes to notes, statuses and refunds stay here.</p>
          <p>Linked destination: {form.sheet?.mode === "google" ? "Google Sheets" : "local preview"}. The preview includes all local responses, even if a sync failed.</p>
          <p><strong>Data validation:</strong> Status column only accepts {RESPONSE_STATUSES.join(", ")}.</p>
          {copied && <p className="text-[var(--green)] font-semibold">Copied: {copied}</p>}
        </div>
      )}

      {tab === "Sync log" && <div className="card p-4 sm:p-5">
        <h3 className="font-extrabold">Sync log</h3>
        {jobs.length === 0 && <p className="text-sm text-slate2 mt-1">No sync jobs yet for this form. New responses and payments will appear here.</p>}
        <ul className="mt-2 space-y-2">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-lavender px-3 py-2 text-sm">
              <span className={`chip ${j.status === "synced" ? "positive" : j.status === "failed" ? "negative" : "warning"}`}>{j.status}</span>
              <span className="font-semibold capitalize">{j.kind}</span>
              <span className="text-slate2">{j.message} · attempts {j.attempts} · {new Date(j.createdAt).toLocaleTimeString("en-IN")}</span>
              {j.status !== "synced" && j.recordId && <button className="btn-ghost" disabled={busy} onClick={async () => {
                if (!confirm("Check the sheet first. Retrying can add a duplicate row. Continue?")) return;
                setBusy(true);
                try { await deliver(j, refresh); } catch { toast("Could not update sync history."); } finally { setBusy(false); }
              }}>Retry</button>}
            </li>
          ))}
        </ul>
      </div>}
      </div>}
      <dialog ref={importer} className="popup" aria-label="Import responses">
        <h2>Import CSV or TSV</h2>
            <p className="help">Paste rows copied from Google Sheets. First row must use the same field labels as headers.</p>
            <textarea className="input mt-2" rows={4} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={"Student name\tParent mobile number\tClass\nDemo\t9876543210\tClass 10"} aria-label="Paste CSV or TSV to import" />
            <button className="btn-primary mt-2" onClick={importResponses}>Import rows</button>
        <button className="btn-ghost ml-2" onClick={() => importer.current?.close()}>Cancel</button>
      </dialog>
    </section>
  );
}

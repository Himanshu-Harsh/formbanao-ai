"use client";
import { useMemo, useState } from "react";
import { AppState, Destination, FormDef, RESPONSE_STATUSES, ResponseStatus, uid } from "@/lib/types";
import { download, parseDelimited, paymentRows, pivot, responseRows, summarise, toCSV, toTSV } from "@/lib/sheets";
import { formatINR } from "@/lib/payments";

interface Props {
  state: AppState;
  form: FormDef;
  update: (fn: (s: AppState) => AppState) => void;
  toast: (msg: string) => void;
}

const TABS = ["Responses", "Summary", "Charts", "Payments", "Settings"] as const;

/** Google Sheets as a second workspace (simulated locally, real-API ready). */
export default function SheetsWorkspace({ state, form, update, toast }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Responses");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortAsc, setSortAsc] = useState(false);
  const [importText, setImportText] = useState("");
  const [copied, setCopied] = useState("");

  const responses = useMemo(() => {
    let rows = state.responses.filter((r) => r.formId === form.id);
    if (statusFilter !== "All") rows = rows.filter((r) => r.status === statusFilter);
    if (search) rows = rows.filter((r) => JSON.stringify(r.answers).toLowerCase().includes(search.toLowerCase()));
    return [...rows].sort((a, b) => sortAsc ? a.submittedAt.localeCompare(b.submittedAt) : b.submittedAt.localeCompare(a.submittedAt));
  }, [state.responses, form.id, search, statusFilter, sortAsc]);

  const payments = state.payments.filter((p) => p.formId === form.id);
  const summary = summarise(form, state.responses.filter((r) => r.formId === form.id), payments);
  const choiceFields = form.fields.filter((f) => ["dropdown", "radio", "checkboxes", "yesno"].includes(f.type));
  const jobs = state.syncJobs.filter((j) => j.formId === form.id).slice(0, 12);
  const visibleFields = form.fields.filter((f) => f.type !== "payment");

  const setResponse = (id: string, patch: Partial<{ status: ResponseStatus; notes: string }>) =>
    update((s) => ({ ...s, responses: s.responses.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));

  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); toast(`${label} copied — paste it into Google Sheets.`); }
    catch { toast("Clipboard blocked by browser. Use Download CSV instead."); }
  };

  const importResponses = () => {
    const rows = parseDelimited(importText);
    if (rows.length < 2) return toast("Paste a header row plus at least one data row (CSV or TSV).");
    const header = rows[0].map((h) => h.toLowerCase());
    const added = rows.slice(1).map((row) => {
      const answers: Record<string, string> = {};
      visibleFields.forEach((f) => {
        const idx = header.indexOf(f.label.toLowerCase());
        if (idx >= 0) answers[f.id] = row[idx] ?? "";
      });
      return { id: uid("resp"), formId: form.id, submittedAt: new Date().toISOString(), answers, status: "New" as ResponseStatus, notes: "Imported from Sheets paste" };
    });
    update((s) => ({ ...s, responses: [...added, ...s.responses] }));
    setImportText("");
    toast(`Imported ${added.length} response(s) from pasted sheet data.`);
  };

  const retryJob = (jobId: string) =>
    update((s) => ({ ...s, syncJobs: s.syncJobs.map((j) => j.id === jobId ? { ...j, status: "synced", attempts: j.attempts + 1, message: "Retry succeeded — row appended (simulated)." } : j) }));

  const connectSheet = async () => {
    try {
      const res = await fetch("/api/sheets/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ form }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create sheet");
      update((s) => ({ ...s, forms: s.forms.map((x) => x.id === form.id ? { ...x, sheet: {
        spreadsheetId: data.spreadsheetId, title: data.title ?? `${form.title} — FormBanao Responses`,
        url: data.url, mode: data.mode === "google" ? "google" : "mock",
        connectedAt: new Date().toISOString(), lastSyncedAt: new Date().toISOString(), tabs: data.tabs ?? ["Responses", "Summary", "Charts", "Payments", "Settings"],
      } } : x) }));
      toast(data.simulated ? "Linked sheet created in local mock mode (not a real Google Sheet)." : "Google Sheet created and linked.");
    } catch (e) { toast(e instanceof Error ? e.message : "Sheet connect failed"); }
  };

  const maxPivot = Math.max(1, ...choiceFields.flatMap((f) => pivot(form, responses, f.id).map((p) => p.count)));

  return (
    <section aria-label="Google Sheets workspace" className="space-y-4">
      <div className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">Linked Google Sheet <span className="text-sm font-semibold text-slate2">(primary destination)</span></h2>
            <p className="text-sm text-slate2">
              {form.sheet
                ? <>{form.sheet.title} · {form.sheet.mode === "mock"
                    ? <span className="chip bg-amber-100 text-amber-800">LOCAL MOCK — not a real Google Sheet yet</span>
                    : <span className="chip bg-green-100 text-green-800">Connected to Google Sheets</span>}
                    {form.sheet.lastSyncedAt && <> · last synced {new Date(form.sheet.lastSyncedAt).toLocaleTimeString("en-IN")}</>}</>
                : "No sheet linked yet. Connect one and every submission will append a row in real time."}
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
                : <button className="btn-primary" onClick={connectSheet}>{form.sheet ? "Reconnect sheet" : "Create / link Google Sheet"}</button>}
            </div>
            <p className="help">Preview below mirrors the linked sheet (mock transport locally). Real mode creates the spreadsheet with tabs, frozen/filtered/protected headers, formats, validation, formulas and named ranges via the Sheets API.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={() => copy("Responses TSV", toTSV(responseRows(form, responses)))}>Copy TSV</button>
            <button className="btn-ghost" onClick={() => download(`${form.slug}-responses.csv`, toCSV(responseRows(form, responses)))}>Download CSV</button>
          </div>
        </div>
        <div className="mt-4 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Sheet tabs">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`btn whitespace-nowrap border ${tab === t ? "bg-navy text-white border-navy" : "bg-lavender border-bordergrey"}`}>{t}</button>
          ))}
        </div>
      </div>

      {tab === "Responses" && (
        <div className="card p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input className="input sm:max-w-xs" placeholder="Search sheet…" aria-label="Search responses" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input sm:max-w-[180px]" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option>All</option>{RESPONSE_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <button className="btn-ghost" onClick={() => setSortAsc(!sortAsc)}>Sort by date {sortAsc ? "↑ oldest" : "↓ newest"}</button>
            <span className="text-sm text-slate2">{responses.length} row(s) · header frozen · Status/Notes editable</span>
          </div>
          <div className="mt-3 overflow-x-auto rounded-xl border border-bordergrey">
            <table className="sheet-grid w-full min-w-[720px]">
              <thead><tr>
                <th>Submitted</th>{visibleFields.map((f) => <th key={f.id}>{f.label}</th>)}<th>Status</th><th>Notes</th>
              </tr></thead>
              <tbody>
                {responses.map((r) => (
                  <tr key={r.id} className={r.status === "Converted" ? "bg-green-50" : r.status === "Rejected" ? "bg-red-50" : ""}>
                    <td>{new Date(r.submittedAt).toLocaleDateString("en-IN")}</td>
                    {visibleFields.map((f) => <td key={f.id}>{r.answers[f.id] || "—"}</td>)}
                    <td>
                      <select aria-label="Response status" className="rounded-lg border border-bordergrey px-2 py-1.5 min-h-[40px]" value={r.status}
                        onChange={(e) => setResponse(r.id, { status: e.target.value as ResponseStatus })}>
                        {RESPONSE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td><input aria-label="Response notes" className="rounded-lg border border-bordergrey px-2 py-1.5 min-w-[140px] min-h-[40px]" value={r.notes}
                      placeholder="Add note…" onChange={(e) => setResponse(r.id, { notes: e.target.value })} /></td>
                  </tr>
                ))}
                {responses.length === 0 && <tr><td colSpan={visibleFields.length + 3} className="text-slate2">No responses yet. Publish the form and submit a test response.</td></tr>}
              </tbody>
            </table>
          </div>
          <details className="mt-4">
            <summary className="font-semibold cursor-pointer min-h-[44px] flex items-center">Import responses from CSV / TSV paste</summary>
            <p className="help">Paste rows copied from Google Sheets. First row must use the same field labels as headers.</p>
            <textarea className="input mt-2" rows={4} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={"Student name\tParent mobile number\tClass\nDemo\t9876543210\tClass 10"} aria-label="Paste CSV or TSV to import" />
            <button className="btn-primary mt-2" onClick={importResponses}>Import rows</button>
          </details>
        </div>
      )}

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
          {choiceFields.map((f) => (
            <div key={f.id} className="card p-4 sm:p-5">
              <h3 className="font-extrabold">{f.label} — pivot breakdown</h3>
              <div className="mt-3 space-y-2">
                {pivot(form, state.responses.filter((r) => r.formId === form.id), f.id).map((p) => (
                  <div key={p.label}>
                    <div className="flex justify-between text-sm"><span>{p.label}</span><strong>{p.count}</strong></div>
                    <div className="h-3 rounded-full bg-lavender overflow-hidden"><div className="h-full bg-royal rounded-full" style={{ width: `${(p.count / maxPivot) * 100}%` }} /></div>
                  </div>
                ))}
                {pivot(form, state.responses.filter((r) => r.formId === form.id), f.id).length === 0 && <p className="text-sm text-slate2">No answers yet.</p>}
              </div>
            </div>
          ))}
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
          <div className="mt-3 overflow-x-auto rounded-xl border border-bordergrey">
            <table className="sheet-grid w-full min-w-[680px]">
              <thead><tr>{paymentRows([])[0].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {paymentRows(payments).slice(1).map((row, i) => (
                  <tr key={i} className={row[4] === "paid" ? "bg-green-50" : row[4] === "failed" ? "bg-red-50" : ""}>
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
          <h3 className="font-extrabold text-lg">Settings / Instructions</h3>
          <p><strong>Mode:</strong> SHEETS_MODE=simulate — every response/payment creates a sync job below and appends to this local workbook instantly.</p>
          <p><strong>Real mode:</strong> set SHEETS_MODE=google and configure Google OAuth env vars (see README). The adapter creates a spreadsheet with Responses, Summary, Charts data, Payments and Settings tabs; appends rows with USER_ENTERED/RAW appropriately; and batch-updates freeze panes, filters, conditional formatting, status data-validation, named ranges, protected header row and charts.</p>
          <p><strong>Protected range:</strong> header row is treated as protected — edit Status/Notes only.</p>
          <p><strong>Data validation:</strong> Status column only accepts {RESPONSE_STATUSES.join(", ")}.</p>
          {copied && <p className="text-green-700 font-semibold">Copied: {copied}</p>}
        </div>
      )}

      <div className="card p-4 sm:p-5">
        <h3 className="font-extrabold">Sync log</h3>
        {jobs.length === 0 && <p className="text-sm text-slate2 mt-1">No sync jobs yet for this form. New responses and payments will appear here.</p>}
        <ul className="mt-2 space-y-2">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-lavender px-3 py-2 text-sm">
              <span className={`chip ${j.status === "synced" ? "bg-green-100 text-green-800" : j.status === "failed" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{j.status}</span>
              <span className="font-semibold capitalize">{j.kind}</span>
              <span className="text-slate2">{j.message} · attempts {j.attempts} · {new Date(j.createdAt).toLocaleTimeString("en-IN")}</span>
              {j.status === "failed" && <button className="btn-ghost !min-h-[40px]" onClick={() => retryJob(j.id)}>Retry</button>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

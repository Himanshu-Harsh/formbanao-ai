"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ArrowDownUp, Download, Search, X } from "lucide-react";
import { AppState, FormDef, FormResponse, RESPONSE_STATUSES, ResponseStatus } from "@/lib/types";
import { download, responseRows, summarise, toCSV, toTSV } from "@/lib/sheets";
import { exportFormattedXlsx } from "@/lib/xlsxExport";
import { formatINR } from "@/lib/payments";

interface Props {
  form: FormDef;
  state: AppState;
  update: (fn: (state: AppState) => AppState) => void;
  toast: (message: string) => void;
  initialId?: string | null;
  sheet?: { copy: (label: string, text: string) => void; importer: ReactNode };
}

function Detail({ children, close }: { children: ReactNode; close: () => void }) {
  const dock = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dock.current!;
    const media = window.matchMedia("(max-width: 750px)");
    function show() {
      element.close();
      if (media.matches) element.showModal();
      else element.show();
      element.querySelector("button")?.focus({preventScroll:true});
    }
    show();
    media.addEventListener("change", show);
    return () => { media.removeEventListener("change", show); element.close(); };
  }, []);
  return <dialog ref={dock} aria-label="Response details" className="detail w-[400px] max-w-full border-l border-border overflow-y-auto"
    onCancel={close}>
    <div className="module-bar justify-between"><h2>Response details</h2>
      <button className="icon-btn" aria-label="Close response" onClick={close}><X/></button>
    </div>
    <div className="p-5 space-y-5">{children}</div>
  </dialog>;
}

export default function ResponseGrid({ form, state, update, toast, initialId, sheet }: Props) {
  const origin = useRef<HTMLButtonElement | null>(null);
  const [selected, setSelected] = useState(initialId);
  useEffect(() => {
    if (initialId !== undefined) setSelected(initialId);
  }, [initialId]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [ascending, setAscending] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const all = state.responses.filter(r => r.formId === form.id);
  const fields = form.fields.filter(f => f.type !== "payment");
  const payments = state.payments.filter(p => p.formId === form.id);
  const byId = new Map(payments.map(p => [p.paymentId, p]));
  const summary = summarise(form, all, payments);
  const query = search.toLowerCase().trim();
  const rows = all.filter(r => (status === "All" || r.status === status) && (!query ||
    [...Object.values(r.answers), r.notes, r.id, r.paymentId, byId.get(r.paymentId ?? "")?.orderId].join(" ").toLowerCase().includes(query)))
    .sort((a, b) => (ascending ? 1 : -1) * a.submittedAt.localeCompare(b.submittedAt));
  const current = all.find(r => r.id === selected);
  const payment = current?.paymentId ? byId.get(current.paymentId) : undefined;
  const jobs = state.syncJobs.filter(j => j.formId === form.id && j.recordId &&
    (j.kind === "response" ? j.recordId === current?.id : j.kind === "payment" && j.recordId === payment?.id));
  function patch(id: string, edit: Partial<Pick<FormResponse, "status" | "notes">>) {
    update(s => ({ ...s, responses: s.responses.map(r => r.id === id ? {...r, ...edit} : r) }));
  }
  function statusControl(row: FormResponse) {
    return <select className="input" aria-label="Response status" value={row.status} onChange={e => patch(row.id, {status: e.target.value as ResponseStatus})}>
      {RESPONSE_STATUSES.map(value => <option key={value}>{value}</option>)}
    </select>;
  }
  function close() {
    setSelected(null);
    requestAnimationFrame(() => {
      (origin.current?.isConnected ? origin.current : grid.current)?.focus({preventScroll:true});
    });
  }
  async function workbook() {
    try { await exportFormattedXlsx(form, all, payments); toast("Workbook exported with responses, summary and payments."); }
    catch { toast("Workbook export failed. Try CSV or reload and try again."); }
  }
  return <section className="data-view flex flex-col min-h-0 flex-1 bg-white" aria-label="Responses"
    onKeyDown={e => { if (e.key === "Escape" && current) close(); }}>
    {!sheet && <div className="metrics">
      <h2>Responses</h2>
      <span><strong>{summary.totalResponses}</strong> total</span>
      <span><strong>{summary.paidCount}</strong> paid</span>
      <span><strong>{formatINR(summary.paymentTotal)}</strong> collected (simulated)</span>
      <span><strong>{summary.averageRating ?? "—"}</strong> average rating</span>
      {form.destination === "sheets-only" && <span>Sheets only · Local copy</span>}
    </div>}
    <div className="data-tools">
      <label className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate2"/>
        <input type="search" className="input !pl-9" placeholder="Name, note or payment ID…" aria-label="Search responses" value={search} onChange={e => setSearch(e.target.value)}/>
      </label>
      <select aria-label="Filter status" className="input" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="All">All statuses</option>{RESPONSE_STATUSES.map(s => <option key={s}>{s}</option>)}
      </select>
      <button className="btn-ghost" onClick={() => setAscending(!ascending)}><ArrowDownUp/>{ascending ? "Oldest first" : "Newest first"}</button>
      <span className="text-slate2 text-xs mr-auto">{rows.length} of {all.length}</span>
      {sheet ? <>{sheet.importer}<button className="btn-ghost" onClick={() => sheet.copy("Responses TSV", toTSV(responseRows(form, rows)))}>Copy TSV</button></> :
        <button className="btn-ghost" onClick={workbook}><Download/>Export .xlsx</button>}
      <button className="btn-ghost" onClick={() => download(form.slug + "-responses.csv", toCSV(responseRows(form, sheet ? rows : all)))}><Download/>Export CSV</button>
    </div>
    <div className="flex flex-1 min-h-0">
      <div ref={grid} tabIndex={0} role="region" aria-label="Response table" className="table-pane flex-1 min-w-0 overflow-auto">
        {rows.length ? <table className="sheet-grid w-full">
          <thead className="sticky top-0 z-10"><tr>
            <th>Submitted</th>{fields.map(f => <th key={f.id}>{f.label}</th>)}<th>Payment</th><th>Status</th><th>Internal notes</th>
          </tr></thead>
          <tbody>{rows.map(r => {
            const paid = byId.get(r.paymentId ?? "");
            return <tr key={r.id} data-active={r === current} onClick={e => {
              if ((e.target as Element).closest("input,select")) return;
              origin.current = e.currentTarget.querySelector("button");
              setSelected(r.id);
            }}>
              <td><button aria-expanded={current === r} title="View response details">
                {new Date(r.submittedAt).toLocaleString("en-IN", {dateStyle:"medium", timeStyle:"short"})}{r.demo && " · Demo"}
              </button></td>
              {fields.map(f => <td key={f.id}>{r.answers[f.id] || "—"}</td>)}
              <td>{paid ? <span className={paid.status === "paid" ? "chip positive" : "chip bg-lavender"}>{paid.status} · {formatINR(paid.amount)}</span> : "—"}</td>
              <td>{statusControl(r)}</td>
              <td><input className="input min-w-[160px]" aria-label="Response notes" value={r.notes} placeholder="Add note…" onChange={e => patch(r.id, {notes:e.target.value})}/></td>
            </tr>;
          })}</tbody>
        </table> : <p className="p-6 text-sm">{all.length ? <>No matching responses. <button className="underline" onClick={() => {setSearch(""); setStatus("All");}}>Clear filters</button></> : "No responses yet. Use Test form to submit a response."}</p>}
      </div>
      {current && <Detail key={current.id} close={close}>
        <div><p className="font-semibold">{new Date(current.submittedAt).toLocaleString("en-IN")}{current.demo && " · Demo"}</p>
          <p className="help">{current.id}</p></div>
        <label className="block">Status{statusControl(current)}</label>
        <dl className="answers">{Object.entries(current.answers).map(([id,value]) => <div key={id}>
          <dt>{fields.find(f => f.id === id)?.label || id}</dt><dd>{value || "—"}</dd>
        </div>)}</dl>
        <div><h3>Razorpay {payment?.simulated && "· Simulated"}</h3>
          {payment ? <><p className="my-2"><span className={payment.status === "paid" ? "chip positive" : "chip bg-lavender"}>{payment.status}</span> {formatINR(payment.amount)} · {payment.method}</p>
            <p>Payment ID · {payment.paymentId}</p><p>Order ID · {payment.orderId}</p></> :
            <p className="help">{current.paymentId ? "No local payment record for " + current.paymentId : "No payment recorded"}</p>}
        </div>
        <div><h3>Sheets sync log</h3>
          {jobs.length ? jobs.map(j => <p key={j.id} className="help"><strong className="capitalize">{j.kind} · {j.status}</strong> · {j.message} ({j.attempts} attempts)</p>) :
            <p className="help">No sync recorded for this submission.</p>}
        </div>
        <label className="block">Internal notes · Saved locally
          <textarea className="input mt-2" rows={3} value={current.notes} placeholder="Add a follow-up…" onChange={e => patch(current.id, {notes: e.target.value})}/>
        </label>
        <button className="btn-danger" onClick={() => {
          if (!confirm("Delete this response locally?")) return;
          update(s => ({ ...s, responses: s.responses.filter(r => r.id !== current.id) }));
          close();
        }}>Delete response</button>
      </Detail>}
    </div>
  </section>;
}

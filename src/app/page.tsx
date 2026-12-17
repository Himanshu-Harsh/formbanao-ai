"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import FormRenderer from "@/components/FormRenderer";
import Workspace, { View } from "@/components/Workspace";
import Dashboard from "@/components/Dashboard";
import Intake from "@/components/Intake";
import { createSheet, remaining } from "@/lib/intake";
import { Sparkles, SlidersHorizontal, Eye, ExternalLink, Send, Undo2 } from "lucide-react";
import SheetsWorkspace from "@/components/SheetsWorkspace";
import { applyChatEdit, generateFormFromPrompt, safetyCheck, validateFormSchema } from "@/lib/agent";
import { KEY, loadState, saveState } from "@/lib/store";
import { formatINR, simulateRefund } from "@/lib/payments";
import { download, responseRows, summarise, toCSV } from "@/lib/sheets";
import { exportFormattedXlsx } from "@/lib/xlsxExport";
import {
  AppState, Destination, FIELD_TYPES, FieldType, FormDef, FormField,
  RESPONSE_STATUSES, ResponseStatus, THEMES, uid,
} from "@/lib/types";

type GoogleOAuthStatus = {
  connected: boolean; email: string | null; mode: "simulate" | "google";
  configured: boolean; source: "env" | "file" | null; connectedAt: string | null;
  redirectHost?: string | null; tokenStorage?: "env" | "tmp" | "file";
};


export default function Home() {
  const [state, setState] = useState<AppState | null>(null);
  const [view, setView] = useState<View>("dashboard");
  const [selectedId, setSelectedId] = useState<string>("");
  const [chat, setChat] = useState("");
  const [chatLog, setChatLog] = useState<{ role: string; text: string }[]>([]);
  const [pendingClarify, setPendingClarify] = useState<{ originalCommand: string; question: string; options?: string[] } | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [storageError, setStorageError] = useState(false);
  const [query, setQuery] = useState("");
  const [grid, setGrid] = useState(false);
  const [sortAsc, setSortAsc] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [showJson, setShowJson] = useState(false);
  const [respSearch, setRespSearch] = useState("");
  const [respStatus, setRespStatus] = useState("All");
  const [openResponse, setOpenResponse] = useState<string | null>(null);
  const history = useRef<string[]>([]);
  const [oauth, setOauth] = useState<GoogleOAuthStatus | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);

  const refreshOAuth = async () => {
    try {
      const res = await fetch("/api/sheets/oauth/status", { cache: "no-store" });
      if (res.ok) setOauth(await res.json());
    } catch { /* status stays unknown; Settings explains setup */ }
  };

  useEffect(() => {
    function read(event?: StorageEvent) {
      if (event?.key && event.key !== KEY) return;
      try { setState(loadState()); } catch { setStorageError(true); }
    }
    read();
    window.addEventListener("storage", read);
    refreshOAuth();
    const google = new URLSearchParams(location.search).get("google");
    if (google) {
      setView("settings");
      const messages: Record<string, string> = {
        connected: "Google Sheets connected.",
        denied: "Google sign-in was cancelled or denied.",
        "not-configured": "Google OAuth is not configured yet — add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local (see README).",
        "state-mismatch": "Google connect failed a security check (state mismatch). Please try again.",
        "no-refresh-token": "Google did not return a refresh token. Disconnect FormBanao in your Google Account permissions, then reconnect.",
        failed: "Google connect failed. Check the OAuth client, redirect URI and test-user setup in README, then try again.",
        "storage-failed": "Google approved the connection, but the server could not store the refresh token (read-only/ephemeral filesystem). On Vercel this uses /tmp and may need reconnecting; production needs encrypted DB/KMS token storage (see README).",
      };
      setToastMsg(messages[google] ?? "Google Sheets status updated.");
      setTimeout(() => setToastMsg(""), 6000);
      window.history.replaceState(null, "", location.pathname);
    }
    return () => window.removeEventListener("storage", read);
  }, []);

  const update = (fn: (s: AppState) => AppState) => {
    try {
      const next = fn(loadState());
      saveState(next);
      setState(next);
      return true;
    } catch { setStorageError(true); return false; }
  };

  const toast = (msg: string) => setToastMsg(msg);
  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(""), 5500);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  const disconnectGoogle = async () => {
    setOauthBusy(true);
    try {
      const res = await fetch("/api/sheets/oauth/disconnect", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Error();
      await refreshOAuth();
      toast(data.note ?? "Google Sheets disconnected.");
    } catch {
      toast("Disconnect failed. Please try again.");
    } finally {
      setOauthBusy(false);
    }
  };

  const form = useMemo(
    () => state?.forms.find((x) => x.id === selectedId) ?? state?.forms[0],
    [state, selectedId]
  );

  useEffect(() => {
    if (!state || (selectedId && state.forms.some(x => x.id === selectedId))) return;
    if (selectedId || !form) setView("dashboard");
    setSelectedId(form?.id ?? "");
    history.current = [];
    setChat(""); setPendingClarify(null); setChatLog([]); setAnswers({});
  }, [state, selectedId, form]);

  if (storageError) return <main className="p-8" role="alert">Could not read or save this workspace. Check browser storage before reloading. Existing data has been kept.</main>;
  if (!state) return <main className="p-6">Loading FormBanao…</main>;

  const open = (id: string, page: View) => {
    if (id !== selectedId) {
      setSelectedId(id);
      history.current = [];
      setAnswers({}); setPendingClarify(null); setChatLog([]); setChat("");
      setRespStatus("All"); setRespSearch(""); setOpenResponse(null); setShowJson(false);
    }
    setView(page);
    window.scrollTo(0, 0);
  };

  const replaceForm = (next: FormDef, keepHistory = true) => {
    if (keepHistory && form) history.current.push(JSON.stringify(form));
    update((s) => ({ ...s, forms: s.forms.map((x) => (x.id === next.id ? { ...next, updatedAt: new Date().toISOString() } : x)) }));
  };

  const createFromPrompt = async (text: string) => {
    if (chatBusy || !text.trim()) return;
    const blocked = safetyCheck(text);
    if (blocked) return toast(blocked);
    setChatBusy(true);
    let created: FormDef; let mode = "local-fallback";
    try {
      const res = await fetch("/api/ai/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: text }) });
      const data = await res.json();
      if (res.status === 422) return toast(data.error);
      if (!res.ok || !data.form) throw new Error(data.error ?? "generate failed");
      created = data.form; mode = data.mode ?? mode;
    } catch {
      const local = generateFormFromPrompt(text);
      created = local.form;
    } finally { setChatBusy(false); }
    update((s) => ({ ...s, forms: [created, ...s.forms] }));
    open(created.id, "builder");
    setQuery("");
    setChatLog([{ role: "agent", text: `${mode === "gemini" ? "Gemini" : "Local parser"} created ${created.fields.length} fields. Try “Add parent email” or “Mobile optional karo”.` }]);
  };

  const sendChat = async (override?: string) => {
    const command = (override ?? chat).trim();
    if (!form || !command || chatBusy) return;
    setChatBusy(true); setChat("");
    setChatLog((log) => [...log, { role: "you", text: command }]);
    const context = pendingClarify
      ? { originalCommand: pendingClarify.originalCommand, question: pendingClarify.question, answer: command }
      : null;
    try {
      const res = await fetch("/api/ai/edit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form, command, context, history: chatLog.slice(-6) }),
      });
      const data = await res.json();
      if (res.status === 422) return toast(data.error);
      if (!res.ok) throw new Error(data.error ?? "AI edit failed");
      const label = data.mode === "gemini" ? "Gemini" : "Local fallback";
      if (data.action === "clarify") {
        setPendingClarify({ originalCommand: context?.originalCommand ?? command, question: data.question, options: data.options });
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${data.question}` }]);
      } else {
        setPendingClarify(null);
        if (data.form?.status === "published" && form.status === "draft") { await publish(data.form); return; }
        if (data.form) replaceForm(data.form);
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${data.message}` }]);
      }
    } catch {
      // Offline fallback: local parser, clearly labelled.
      const result = applyChatEdit(form, context ? `${context.originalCommand} ${command}` : command);
      if (result.changed && result.form.status === "published" && form.status === "draft") { setPendingClarify(null); await publish(result.form); return; }
      if (result.changed) { setPendingClarify(null); replaceForm(result.form); }
      else setPendingClarify({ originalCommand: context?.originalCommand ?? command, question: result.reply });
      setChatLog((log) => [...log, { role: "agent", text: `[Local fallback] ${result.reply}` }]);
    } finally { setChatBusy(false); }
  };

  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return toast("Nothing to undo.");
    replaceForm(JSON.parse(prev) as FormDef, false);
    toast("Undone.");
  };

  const publish = async (draft = form) => {
    if (!draft) return;
    const errs = validateFormSchema(draft);
    if (errs.length) return toast(errs[0]);
    setChatBusy(true);
    const next: FormDef = { ...draft, status: "published", paused: false };
    try {
      if (next.destination !== "dashboard-only" && !next.sheet) next.sheet = await createSheet(next);
      replaceForm(next);
      toast("Published in this browser. Open the local link to test it.");
    } catch { toast("Could not link a sheet. Check Settings or choose Dashboard only."); }
    finally { setChatBusy(false); }
  };

  const updateField = (fieldId: string, patch: Partial<FormField>) =>
    form && replaceForm({ ...form, fields: form.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)), updatedAt: new Date().toISOString() }, false);

  const moveField = (idx: number, dir: -1 | 1) => {
    if (!form) return;
    const fields = [...form.fields];
    const j = idx + dir;
    if (j < 0 || j >= fields.length) return;
    [fields[idx], fields[j]] = [fields[j], fields[idx]];
    replaceForm({ ...form, fields });
  };

  const formResponses = state.responses.filter(r => r.formId === form?.id);
  const formPayments = state.payments.filter(p => p.formId === form?.id);
  const summary = form && summarise(form, formResponses, formPayments);
  const byPayment = new Map(formPayments.map(p => [p.paymentId, p]));
  const matches = formResponses.filter(r => {
    const payment = byPayment.get(r.paymentId ?? "");
    return (respStatus === "All" || r.status === respStatus) &&
      [...Object.values(r.answers), r.notes, r.id, r.paymentId, payment?.orderId].join(" ").toLowerCase().includes(respSearch.toLowerCase().trim());
  }).sort((a,b) => sortAsc ? a.submittedAt.localeCompare(b.submittedAt) : b.submittedAt.localeCompare(a.submittedAt));

  return (
    <Workspace view={view} form={form} forms={state.forms} open={open} busy={chatBusy}>
      {toastMsg && <button className="toast" onClick={() => setToastMsg("")}><span role="status">{toastMsg}</span> ×</button>}
      {(view === "dashboard" || !form) && <Dashboard query={query} setQuery={setQuery} grid={grid} setGrid={setGrid} state={state} open={open} update={update} toast={toast} busy={chatBusy} generate={createFromPrompt}/>}
      {form && <>
        {view === "builder" && (
          <section className="builder-grid">
            <div className="card editor-chat p-4 sm:p-5 space-y-3">
              <h2 className="font-extrabold text-lg"><Sparkles className="inline text-royal mr-2" size={18}/>AI assistant</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto" tabIndex={0} aria-label="Conversation" aria-live="polite" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>
                {chatLog.length === 0 && <p className="text-sm text-slate2">Try: “Add parent email”, “Parents mobile number hata do”, “ईमेल निकाल दो”, “Email zaroori karo”, “Naam badlo Admission 2027”, “Rang badlo hara”.</p>}
                {chatLog.map((m, i) => (
                  <p key={i} className={`rounded-xl px-3 py-2 text-sm ${m.role === "you" ? "bg-royal text-white ml-6" : "bg-lavender mr-6"}`}>{m.text}</p>
                ))}
              </div>
              {pendingClarify?.options && pendingClarify.options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {pendingClarify.options.map((o) => (
                    <button key={o} className="btn-ghost !py-1 text-sm" disabled={chatBusy} onClick={() => sendChat(o)}>{o}</button>
                  ))}
                </div>
              )}
              {chatBusy && <p className="text-sm text-slate2" role="status">Updating your form…</p>}
              <label className="label" htmlFor="chat">{pendingClarify ? "Agent ke sawal ka jawab do" : "What should change?"}</label>
              <textarea id="chat" className="input" rows={2} value={chat} onChange={(e) => setChat(e.target.value)}
                onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } }} />
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" disabled={chatBusy || !chat.trim()} onClick={() => sendChat()}><Send size={16}/>{chatBusy ? "Working…" : "Send"}</button>
                <button className="btn-ghost" disabled={chatBusy || !history.current.length} onClick={undo}><Undo2 size={15}/>Undo</button>
                <button className="btn-ghost" onClick={() => setShowJson(!showJson)}>{showJson ? "Hide" : "Show"} JSON schema</button>
              </div>
              <a href="#fields" className="btn-ghost w-full">Edit fields and capacity</a>
              {showJson && <pre className="text-xs bg-navy text-white rounded-xl p-3 overflow-auto max-h-80">{JSON.stringify(form, null, 2)}</pre>}
            </div>

            <fieldset disabled={chatBusy} className="card editor-preview p-4 sm:p-6">
              <div className="flex items-center flex-wrap gap-2 mb-5">
                <h2 className="mr-auto"><Eye className="inline mr-2" size={18}/>Live preview</h2>
                <button className="btn-primary" onClick={() => publish()}>{form.status === "published" ? form.paused ? "Reopen form" : "Publish updates" : "Publish form"}</button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`chip ${form.status === "published" ? "positive" : "warning"}`}>{form.status} · v{form.version}</span>
                <div className="flex flex-wrap gap-1" aria-label="Theme colours">
                  {THEMES.map((c) => (
                    <button key={c} aria-label={`Theme ${c}`} aria-pressed={form.theme === c} onClick={() => replaceForm({ ...form, theme: c })}
                      className={`w-9 h-9 rounded-full border-2 ${form.theme === c ? "border-navy" : "border-white"}`} style={{ background: c }} />
                  ))}
                </div>
              </div>
              <textarea rows={1} placeholder="Form title" aria-label="Form title" className="w-full text-2xl font-bold bg-transparent border-b focus:border-royal py-2 mt-2"
                value={form.title} onChange={(e) => replaceForm({ ...form, title: e.target.value.replace(/\r?\n/g, " ") }, false)} />
              <textarea aria-label="Form description" placeholder="Add a description for respondents…" className="input mt-2" rows={2} value={form.description}
                onChange={(e) => replaceForm({ ...form, description: e.target.value }, false)} />
              <div className="mt-5 rounded-2xl border border-bordergrey p-4" style={{ borderTop: `6px solid ${form.theme}` }}>
                <FormRenderer form={form} answers={answers} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button className="btn-ghost" onClick={() => setView("respond")}>Test form</button>
                {form.status === "published" && <>
                  <a className="btn-ghost" href={`/f/${form.slug}`} target="_blank" rel="noreferrer">Open local link <ExternalLink size={15}/></a>
                  <button className="btn-ghost" onClick={() => replaceForm({ ...form, paused: !form.paused })}>{form.paused ? "Resume" : "Pause"} responses</button>
                  <button className="btn-ghost" onClick={() => replaceForm({ ...form, status: "draft" })}>Save as draft</button>
                </>}
              </div>
              <p className="help">Edits save automatically. Local links work only in this browser. Test entries count toward capacity.</p>
            </fieldset>
            <fieldset disabled={chatBusy} id="fields" className="card editor-fields p-4 sm:p-5">
              <h2><SlidersHorizontal className="inline mr-2" size={17}/>Fields ({form.fields.length})</h2>
              <details className="capacity">
                <summary>Capacity {form.limit ? " · " + remaining(form, formResponses) + " left" : " · Unlimited"}</summary>
                <label className="label mt-3">Maximum registrations or seats
                  <input type="number" min={1} step={1} placeholder="Unlimited" className="input mt-1" value={form.limit ?? ""} onChange={e => replaceForm({...form, limit: e.target.value === "" ? undefined : Number(e.target.value)}, false)}/>
                </label>
                <label className="label">Count by
                  <select className="input mt-1" value={form.quantityFieldId ?? ""} onChange={e => replaceForm({...form, quantityFieldId:e.target.value || undefined})}>
                    <option value="">One per response</option>
                    {form.fields.filter(f => f.type === "number" && !f.condition).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                  </select>
                </label>
                <p className="help">For group bookings select a number field. The fee stays per submission. Clear the limit to remove it.</p>
              </details>
              <div className="mt-3 space-y-3 max-h-[65vh] overflow-y-auto pr-1">
                {form.fields.map((f, idx) => (
                  <details key={f.id} className="rounded-xl border border-bordergrey p-3 space-y-2">
                    <summary className="text-sm font-semibold cursor-pointer">{idx + 1}. {f.label || "Untitled field"}</summary>
                    <input aria-label="Field label" className="input !py-2 font-semibold" value={f.label} onChange={(e) => updateField(f.id, { label: e.target.value })} />
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label="Field type" className="input !py-2" value={f.type} onChange={(e) => updateField(f.id, { type: e.target.value as FieldType })}>
                        {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                      <label className="flex items-center gap-2 text-sm font-semibold px-1">
                        <input type="checkbox" className="w-5 h-5 accent-royal" checked={f.required} onChange={(e) => updateField(f.id, { required: e.target.checked })} /> Required
                      </label>
                    </div>
                    {["dropdown", "radio", "checkboxes"].includes(f.type) && (
                      <input aria-label="Options, comma separated" className="input !py-2" value={(f.options ?? []).join(",")} onBlur={() => updateField(f.id, { options: [...new Set(f.options?.map(o => o.trim()).filter(Boolean))] })}
                        placeholder="Options, comma separated"
                        onChange={(e) => updateField(f.id, { options: e.target.value.split(",").map((s) => s.trimStart()) })} />
                    )}
                    {f.type === "payment" && (
                      <label className="block text-sm font-semibold">Amount (₹)
                        <input type="number" min={1} className="input !py-2 mt-1" value={f.amount ?? 0} onChange={(e) => updateField(f.id, { amount: Number(e.target.value) })} />
                      </label>
                    )}
                    <input aria-label="Placeholder or help" className="input !py-2" value={f.placeholder ?? ""} placeholder="Placeholder (optional)"
                      onChange={(e) => updateField(f.id, { placeholder: e.target.value })} />
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label="Show only if field" className="input !py-2 text-sm" value={f.condition?.fieldId ?? ""}
                        onChange={(e) => updateField(f.id, { condition: e.target.value ? { fieldId: e.target.value, equals: f.condition?.equals ?? "Yes" } : undefined })}>
                        <option value="">Always show</option>
                        {form.fields.filter((x) => x.id !== f.id).map((x) => <option key={x.id} value={x.id}>Show if: {x.label}</option>)}
                      </select>
                      <input aria-label="Condition equals" className="input !py-2 text-sm" placeholder="equals…" value={f.condition?.equals ?? ""}
                        disabled={!f.condition}
                        onChange={(e) => f.condition && updateField(f.id, { condition: { ...f.condition, equals: e.target.value } })} />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button className="btn-ghost !px-3" aria-label="Move up" onClick={() => moveField(idx, -1)}>↑</button>
                      <button className="btn-ghost !px-3" aria-label="Move down" onClick={() => moveField(idx, 1)}>↓</button>
                      <button className="btn-ghost !px-3" onClick={() => replaceForm({ ...form, fields: [...form.fields.slice(0, idx + 1), { ...f, id: uid("f"), label: `${f.label} (copy)` }, ...form.fields.slice(idx + 1)] })}>Duplicate</button>
                      <button className="btn-danger !px-3" onClick={() => replaceForm({ ...form, fields: form.fields.filter((x) => x.id !== f.id) })}>Delete</button>
                    </div>
                  </details>
                ))}
              </div>
              <button className="btn-primary w-full mt-3" onClick={() => replaceForm({ ...form, fields: [...form.fields, { id: uid("f"), label: "New question", type: "text", required: false }] })}>
                + Add field manually
              </button>
            </fieldset>
          </section>
        )}

        {view === "respond" && <Intake key={form.id} form={form} state={state} refresh={setState} navigate={setView}/>}

        {view === "responses" && summary && (
          <section className="space-y-4">
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              {[
                ["Total responses", String(summary.totalResponses)],
                ["Paid registrations", String(summary.paidCount)],
                ["Collected (simulated)", formatINR(summary.paymentTotal)],
                ["Average rating", summary.averageRating ? `${summary.averageRating} ★` : "—"],
              ].map(([label, value]) => (
                <div key={label} className="card p-4"><p className="text-xs font-semibold text-slate2">{label}</p><p className="text-2xl font-extrabold mt-1">{value}</p></div>
              ))}
            </div>
            <div className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold mr-auto">{form.title}</h2>
                <button className="btn-primary" onClick={async () => { try { await exportFormattedXlsx(form, formResponses, formPayments); toast("Workbook exported with responses, summary and payments."); } catch { toast("Workbook export failed. Try CSV or reload and try again."); } }}>Export formatted .xlsx</button>
                <button className="btn-ghost" onClick={() => download(`${form.slug}-responses.csv`, toCSV(responseRows(form, formResponses)))}>Export CSV</button>
              </div>
              {form.destination === "sheets-only" && <p className="chip warning mt-3">Google Sheets only is selected. This demo keeps a local copy.</p>}
              <div className="mt-4 flex flex-col sm:flex-row gap-2">
                <input className="input sm:max-w-xs" placeholder="Name, note or payment ID…" aria-label="Search responses" value={respSearch} onChange={(e) => setRespSearch(e.target.value)} />
                <select className="input sm:max-w-[180px]" aria-label="Filter status" value={respStatus} onChange={(e) => setRespStatus(e.target.value)}>
                  <option>All</option>{RESPONSE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
                <button className="btn-ghost" onClick={() => setSortAsc(!sortAsc)}>{sortAsc ? "Oldest first" : "Newest first"}</button>
              </div>
              {!matches.length && !!formResponses.length && <p className="mt-4">No matching responses. <button className="underline" onClick={() => { setRespSearch(""); setRespStatus("All"); }}>Clear filters</button></p>}
              <div className="mt-4 space-y-3">
                {matches.map((r) => {
                    const pay = byPayment.get(r.paymentId ?? "");
                    const first = form.fields.map((f) => r.answers[f.id]).find(Boolean) ?? r.id;
                    return (
                      <article key={r.id} className="rounded-2xl border border-bordergrey p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="mr-auto">{first}{r.demo ? " · DEMO" : ""}</strong>
                          {pay && <span className={`chip ${pay.status === "paid" ? "positive" : "negative"}`}>{pay.status} {formatINR(pay.amount)} · {pay.method}</span>}
                          <span className="text-xs text-slate2">{new Date(r.submittedAt).toLocaleString("en-IN")}</span>
                          <select aria-label="Status" className="rounded-lg border border-bordergrey px-2 py-1.5 min-h-[40px]" value={r.status}
                            onChange={(e) => update((s) => ({ ...s, responses: s.responses.map((x) => x.id === r.id ? { ...x, status: e.target.value as ResponseStatus } : x) }))}>
                            {RESPONSE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                          </select>
                          <button className="btn-ghost !min-h-[40px]" onClick={() => setOpenResponse(openResponse === r.id ? null : r.id)}>{openResponse === r.id ? "Hide" : "Details"}</button>
                          <button className="btn-danger !min-h-[40px]" onClick={() => { if (confirm("Delete this response locally?")) update((s) => ({ ...s, responses: s.responses.filter((x) => x.id !== r.id) })); }}>Delete</button>
                        </div>
                        {openResponse === r.id && (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            <p className="text-xs sm:col-span-2">{r.id} {pay && <> / {pay.orderId} / {pay.paymentId}</>}</p>
                            {form.fields.filter((f) => f.type !== "payment").map((f) => (
                              <p key={f.id} className="text-sm bg-lavender rounded-xl px-3 py-2"><span className="font-semibold block">{f.label}</span>{r.answers[f.id] || "—"}</p>
                            ))}
                            <label className="text-sm font-semibold sm:col-span-2">Notes
                              <input className="input mt-1" value={r.notes} placeholder="Follow-up notes…"
                                onChange={(e) => update((s) => ({ ...s, responses: s.responses.map((x) => x.id === r.id ? { ...x, notes: e.target.value } : x) }))} />
                            </label>
                          </div>
                        )}
                      </article>
                    );
                  })}
                {formResponses.length === 0 && <p className="text-slate2">No responses yet. Open the respondent view and submit a test response.</p>}
              </div>
            </div>
          </section>
        )}

        {view === "sheets" && <SheetsWorkspace key={form.id} refresh={setState} state={state} form={form} update={update} toast={toast} />}

        {view === "payments" && (
          <section className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold mr-auto">{form.title}</h2>
              <span className="chip warning">Razorpay simulation. No money moved.</span>
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-bordergrey">
              <table className="sheet-grid w-full min-w-[760px]">
                <thead><tr><th>Payment ID</th><th>Order ID</th><th>Amount</th><th>Method</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  {formPayments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.paymentId}{formResponses.some(r => r.paymentId === p.paymentId) && <button className="block underline text-royal py-1" onClick={() => { setRespSearch(p.paymentId); setRespStatus("All"); setOpenResponse(formResponses.find(r => r.paymentId === p.paymentId)!.id); setView("responses"); }}>View registration</button>}</td><td>{p.orderId}</td><td>{formatINR(p.amount)}</td><td>{p.method}</td>
                      <td><span className={`chip ${p.status === "paid" ? "positive" : p.status === "refunded" ? "bg-lavender text-slate2" : "negative"}`}>{p.status}</span></td>
                      <td>{new Date(p.createdAt).toLocaleString("en-IN")}</td>
                      <td>{p.status === "paid"
                        ? <button className="btn-ghost !min-h-[40px]" onClick={() => { update((s) => ({ ...s, payments: s.payments.map((x) => x.id === p.id ? simulateRefund(x) : x) })); toast("Refund simulated locally."); }}>Simulate refund</button>
                        : "—"}</td>
                    </tr>
                  ))}
                  {formPayments.length === 0 && <tr><td colSpan={7} className="text-slate2">No payments yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="help mt-3">Refunds update this local ledger. Existing registrations still count toward capacity.</p>
          </section>
        )}

        {view === "settings" && (
          <section className="grid gap-4 lg:grid-cols-3">
            {[
              { title: "AI agent", mode: "English / Hinglish", body: "Create and edit in English or Hinglish. Chat labels show whether Gemini or the local parser handled each request.", status: "Gemini-ready, local fallback" },
              { title: "Razorpay payments", mode: "Simulation", body: "Test UPI, card, netbanking or wallet payments and refunds. This checkout never moves money.", status: "Local ledger" },
              { title: "Google Sheets", mode: oauth ? `SHEETS_MODE=${oauth.mode}` : "SHEETS_MODE=simulate", body: "Check each form’s sync log for delivery. A mock sheet is a local preview.", status: oauth?.connected ? `Connected${oauth.email ? ` as ${oauth.email}` : ""}` : form.sheet ? `Linked (${form.sheet.mode})` : "Not connected" },
            ].map((c) => (
              <article key={c.title} className="card p-5">
                <h2 className="font-extrabold text-lg">{c.title}</h2>
                <p className="chip bg-lavender text-navy mt-2">{c.mode}</p>
                <p className="text-sm text-slate2 mt-3">{c.body}</p>
                <p className="mt-3 font-semibold text-sm">Status: {c.status}</p>
              </article>
            ))}
            <article className="card p-5 lg:col-span-3">
              <h2 className="font-extrabold text-lg">Connect Google Sheets</h2>
              <p className="text-sm text-slate2 mt-2">
                {oauth?.connected
                  ? <>Connected{oauth.email ? <> as <strong>{oauth.email}</strong></> : ""}{oauth.source === "env" ? " (via GOOGLE_REFRESH_TOKEN in .env.local)" : ""}. Mode: <strong>SHEETS_MODE={oauth.mode}</strong>{oauth.mode === "simulate" ? " — set SHEETS_MODE=google in .env.local and restart to sync to real Sheets." : " — new forms will create real spreadsheets."}</>
                  : oauth && !oauth.configured
                    ? "Google access needs setup. Follow the Google Cloud setup in the README, then restart the app and connect here."
                    : "Not connected yet. Connect the Google account where FormBanao should create each form’s linked spreadsheet."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a href="/api/sheets/oauth/start" className="btn-primary">
                  {oauth?.connected ? "Reconnect Google Sheets" : "Connect Google Sheets"}
                </a>
                {oauth?.connected && (
                  <button className="btn-ghost" disabled={oauthBusy} onClick={disconnectGoogle}>
                    {oauthBusy ? "Disconnecting…" : "Disconnect"}
                  </button>
                )}
              </div>
              <p className="help mt-3">
                With <code>drive.file</code>, FormBanao can only access spreadsheets it creates
                (or files you explicitly open with it), not your whole Drive. That is enough because
                FormBanao creates each linked sheet itself. Linking a pre-existing sheet would need
                the Google Picker. Refresh tokens stay on the server and are never shown here.
              </p>
              {oauth?.redirectHost && (
                <p className="help mt-2">
                  OAuth redirect host: <code>{oauth.redirectHost}</code>
                  {oauth.tokenStorage === "tmp"
                    ? " · Token storage: ephemeral /tmp on this host — reconnect may be needed after redeploys/cold starts."
                    : ""}
                </p>
              )}
              <p className="help mt-2">
                While the Google OAuth app is in <strong>Testing</strong> mode, refresh tokens expire
                after <strong>7 days</strong>. You may need to reconnect weekly until the app is
                published/verified for production.
              </p>
            </article>
            <article className="card p-5 lg:col-span-3">
              <h2 className="font-extrabold text-lg">Data destination for “{form.title}”</h2>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Destination">
                {([["sheets+dashboard", "Google Sheets + Dashboard"], ["sheets-only", "Google Sheets only"], ["dashboard-only", "Dashboard only"]] as [Destination, string][]).map(([value, label]) => (
                  <button key={value} aria-pressed={form.destination === value}
                    onClick={() => replaceForm({ ...form, destination: value })}
                    className={`btn border ${form.destination === value ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{label}</button>
                ))}
              </div>
              <p className="help mt-2">All modes keep a local copy in this browser. Changes to notes and statuses stay local.</p>
              <button className="btn-danger mt-4" onClick={() => { if (confirm("Permanently erase all forms, responses and payments in this browser, including your own?")) { localStorage.removeItem(KEY); location.reload(); } }}>Erase local workspace</button>
            </article>
          </section>
        )}
      </>}
    </Workspace>
  );
}

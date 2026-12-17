"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import FormRenderer from "@/components/FormRenderer";
import CheckoutModal from "@/components/CheckoutModal";
import SheetsWorkspace from "@/components/SheetsWorkspace";
import { applyChatEdit, generateFormFromPrompt, safetyCheck, validateAnswers, validateFormSchema } from "@/lib/agent";
import { TEMPLATES, loadState, saveState } from "@/lib/store";
import { formatINR, simulatePayment, simulateRefund } from "@/lib/payments";
import { download, makeSyncJob, responseRows, summarise, toCSV } from "@/lib/sheets";
import { exportFormattedXlsx } from "@/lib/xlsxExport";
import {
  AppState, Destination, FIELD_TYPES, FieldType, FormDef, FormField,
  RESPONSE_STATUSES, ResponseStatus, THEMES, uid,
} from "@/lib/types";

type View = "dashboard" | "builder" | "respond" | "responses" | "sheets" | "payments" | "settings";
type GoogleOAuthStatus = {
  connected: boolean; email: string | null; mode: "simulate" | "google";
  configured: boolean; source: "env" | "file" | null; connectedAt: string | null;
  redirectHost?: string | null; tokenStorage?: "env" | "tmp" | "file";
};
const NAV: { id: View; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "builder", label: "AI Builder" },
  { id: "respond", label: "Respondent view" },
  { id: "responses", label: "Responses" },
  { id: "sheets", label: "Linked Google Sheet" },
  { id: "payments", label: "Payments" },
  { id: "settings", label: "Settings" },
];

export default function Home() {
  const [state, setState] = useState<AppState | null>(null);
  const [view, setView] = useState<View>("dashboard");
  const [selectedId, setSelectedId] = useState<string>("");
  const [prompt, setPrompt] = useState(TEMPLATES[0].prompt);
  const [chat, setChat] = useState("");
  const [chatLog, setChatLog] = useState<{ role: string; text: string }[]>([]);
  const [pendingClarify, setPendingClarify] = useState<{ originalCommand: string; question: string; options?: string[] } | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkout, setCheckout] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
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
    const s = loadState();
    setState(s);
    setSelectedId(s.forms[0]?.id ?? "");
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (fn: (s: AppState) => AppState) =>
    setState((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      saveState(next);
      return next;
    });

  const toast = (msg: string) => { setToastMsg(msg); setTimeout(() => setToastMsg(""), 4200); };

  const disconnectGoogle = async () => {
    setOauthBusy(true);
    try {
      const res = await fetch("/api/sheets/oauth/disconnect", { method: "POST" });
      const data = await res.json().catch(() => ({}));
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

  if (!state || !form) return <main className="p-6"><p>Loading FormBanao AI…</p></main>;

  const formResponses = state.responses.filter((r) => r.formId === form.id);
  const formPayments = state.payments.filter((p) => p.formId === form.id);
  const summary = summarise(form, formResponses, formPayments);
  const paymentField = form.fields.find((f) => f.type === "payment");

  const replaceForm = (next: FormDef, keepHistory = true) => {
    if (keepHistory) history.current.push(JSON.stringify(form));
    update((s) => ({ ...s, forms: s.forms.map((x) => (x.id === next.id ? next : x)) }));
  };

  const createFromPrompt = async (text: string) => {
    const blocked = safetyCheck(text);
    if (blocked) return toast(blocked);
    setChatBusy(true);
    let created: FormDef; let notes: string[]; let mode = "local-fallback";
    try {
      const res = await fetch("/api/ai/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: text }) });
      const data = await res.json();
      if (!res.ok || !data.form) throw new Error(data.error ?? "generate failed");
      created = data.form; notes = data.notes ?? []; mode = data.mode ?? mode;
    } catch {
      const local = generateFormFromPrompt(text);
      created = local.form; notes = [...local.notes, "Generated with the local parser (AI unavailable)."];
    } finally { setChatBusy(false); }
    update((s) => ({ ...s, forms: [created, ...s.forms] }));
    setSelectedId(created.id);
    setAnswers({}); setSubmitted(null); setPendingClarify(null);
    setChatLog(notes.map((n) => ({ role: "agent", text: `[${mode === "gemini" ? "Gemini" : "Local fallback"}] ${n}` })));
    setView("builder");
    toast(`Form created: ${created.title} (${created.fields.length} fields).`);
  };

  const sendChat = async (override?: string) => {
    const command = (override ?? chat).trim();
    if (!command || chatBusy) return;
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
      if (!res.ok) throw new Error(data.error ?? "AI edit failed");
      const label = data.mode === "gemini" ? "Gemini" : "Local fallback";
      if (data.action === "clarify") {
        setPendingClarify({ originalCommand: context?.originalCommand ?? command, question: data.question, options: data.options });
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${data.question}` }]);
      } else {
        setPendingClarify(null);
        if (data.form) replaceForm(data.form);
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${data.message}` }]);
      }
    } catch {
      // Offline fallback: local parser, clearly labelled.
      const result = applyChatEdit(form, context ? `${context.originalCommand} ${command}` : command);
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

  const publish = async () => {
    const errs = validateFormSchema(form);
    if (errs.length) return toast(errs[0]);
    let next: FormDef = { ...form, status: "published", updatedAt: new Date().toISOString() };
    // Primary destination: ensure a linked Google Sheet exists (mock locally).
    if (next.destination !== "dashboard-only" && !next.sheet) {
      try {
        const res = await fetch("/api/sheets/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ form: next }) });
        const data = await res.json();
        next = { ...next, sheet: { spreadsheetId: data.spreadsheetId, title: data.title ?? `${next.title} — FormBanao Responses`, url: data.url, mode: data.mode === "google" ? "google" : "mock", connectedAt: new Date().toISOString(), tabs: data.tabs ?? [] } };
      } catch { /* publish still works; sheet can be connected later */ }
    }
    replaceForm(next);
    toast(`Published. Respondent link: /f/${next.slug}${next.sheet ? " · Google Sheet linked" + (next.sheet.mode === "mock" ? " (local mock)" : "") : ""}`);
  };

  const submitResponse = (paymentOutcome?: { outcome: "paid" | "failed" | "cancelled"; method: string }) => {
    const errs = validateAnswers(form, answers);
    setErrors(errs);
    if (Object.keys(errs).length) return toast("Please fix the highlighted fields.");
    if (paymentField && !paymentOutcome) { setCheckout(true); return; }

    const responseId = uid("resp");
    let payment = undefined as ReturnType<typeof simulatePayment> | undefined;
    if (paymentField && paymentOutcome) {
      payment = simulatePayment({ formId: form.id, amount: paymentField.amount ?? 0, method: paymentOutcome.method, outcome: paymentOutcome.outcome, responseId });
      if (paymentOutcome.outcome !== "paid") {
        update((s) => ({ ...s, payments: [payment!, ...s.payments],
          syncJobs: form.destination !== "dashboard-only" ? [makeSyncJob(form.id, "payment"), ...s.syncJobs] : s.syncJobs }));
        setCheckout(false);
        return toast(paymentOutcome.outcome === "failed" ? "Payment failed (simulated). Response not submitted — try again." : "Payment cancelled. Response not submitted.");
      }
    }
    const response = { id: responseId, formId: form.id, submittedAt: new Date().toISOString(), answers, status: "New" as ResponseStatus, notes: "", paymentId: payment?.paymentId };
    update((s) => ({
      ...s,
      responses: [response, ...s.responses],
      payments: payment ? [payment, ...s.payments] : s.payments,
      syncJobs: form.destination !== "dashboard-only"
        ? [makeSyncJob(form.id, "response"), ...(payment ? [makeSyncJob(form.id, "payment")] : []), ...s.syncJobs]
        : s.syncJobs,
      forms: s.forms.map((x) => x.id === form.id && x.sheet ? { ...x, sheet: { ...x.sheet, lastSyncedAt: new Date().toISOString() } } : x),
    }));
    // Fire-and-forget sync to the linked sheet API (mock transport locally).
    if (form.destination !== "dashboard-only") {
      fetch("/api/sheets/sync", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "response", spreadsheetId: form.sheet?.spreadsheetId, row: [responseId, response.submittedAt] }) }).catch(() => {});
    }
    setCheckout(false);
    setSubmitted(responseId);
    toast("Response submitted" + (payment ? ` · Payment ${payment.paymentId} (simulated)` : "") + (form.destination !== "dashboard-only" ? " · Row appended to linked Google Sheet" + (form.sheet?.mode === "mock" ? " (mock)" : "") : ""));
  };

  const updateField = (fieldId: string, patch: Partial<FormField>) =>
    replaceForm({ ...form, fields: form.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)), updatedAt: new Date().toISOString() }, false);

  const moveField = (idx: number, dir: -1 | 1) => {
    const fields = [...form.fields];
    const j = idx + dir;
    if (j < 0 || j >= fields.length) return;
    [fields[idx], fields[j]] = [fields[j], fields[idx]];
    replaceForm({ ...form, fields });
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-bordergrey">
        <div className="mx-auto max-w-7xl px-3 sm:px-5 py-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-royal text-white grid place-items-center font-extrabold text-lg shrink-0" aria-hidden>FB</div>
            <div className="min-w-0">
              <p className="font-extrabold text-lg leading-tight truncate">FormBanao AI</p>
              <p className="text-xs text-slate2">Form banao, bas bolke · by CedarStack</p>
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto w-full lg:w-auto lg:ml-auto pb-1 lg:pb-0" aria-label="Main">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => setView(n.id)} aria-current={view === n.id ? "page" : undefined}
                className={`btn whitespace-nowrap border ${view === n.id ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{n.label}</button>
            ))}
          </nav>
        </div>
      </header>

      {toastMsg && <div className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-50 card p-4 border-royal/40" role="status">{toastMsg}</div>}
      {checkout && paymentField && (
        <CheckoutModal amount={paymentField.amount ?? 0} title={form.title}
          onClose={() => setCheckout(false)}
          onOutcome={(outcome, method) => submitResponse({ outcome, method })} />
      )}

      <main className="mx-auto max-w-7xl px-3 sm:px-5 py-5 sm:py-8 space-y-5">
        {view === "dashboard" && (
          <>
            <section className="card p-5 sm:p-8 bg-gradient-to-br from-white to-lavender">
              <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight">Describe your form.<br /><span className="text-royal">AI bana dega.</span></h1>
              <p className="mt-2 text-slate2 max-w-2xl">For coaching institutes and event organisers. English ya Hinglish me bolo — fields, validation, Razorpay payment (simulated locally) aur linked Google Sheet ke saath form ready.</p>
              <label className="label mt-5" htmlFor="prompt">Your instruction</label>
              <textarea id="prompt" className="input" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-primary" onClick={() => createFromPrompt(prompt)}>✨ Create form with AI agent</button>
                <span className="chip bg-lavender text-slate2 self-center">AI agent: Gemini when configured, local fallback otherwise · Payments simulated</span>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {TEMPLATES.map((t) => (
                  <button key={t.name} onClick={() => { setPrompt(t.prompt); createFromPrompt(t.prompt); }}
                    className="text-left rounded-2xl border border-bordergrey bg-white p-4 hover:border-royal min-h-[44px]">
                    <span className="font-bold block">{t.name}</span>
                    <span className="text-xs text-slate2">{t.blurb}</span>
                  </button>
                ))}
              </div>
            </section>

            <section aria-label="Saved forms">
              <h2 className="text-xl font-extrabold mb-3">Your forms</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {state.forms.map((x) => {
                  const rc = state.responses.filter((r) => r.formId === x.id).length;
                  const pc = state.payments.filter((p) => p.formId === x.id && p.status === "paid").length;
                  return (
                    <article key={x.id} className={`card p-5 ${x.id === form.id ? "ring-2 ring-royal" : ""}`}>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-extrabold leading-snug">{x.title}</h3>
                        <span className={`chip ${x.status === "published" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{x.status}</span>
                      </div>
                      <p className="text-sm text-slate2 mt-1">{x.fields.length} fields · {rc} responses · {pc} paid</p>
                      <p className="text-xs text-slate2 mt-1 break-all">/f/{x.slug} · {x.destination}{x.sheet ? ` · Sheet linked (${x.sheet.mode})` : " · No sheet linked"}{x.demo ? " · DEMO" : ""}</p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button className="btn-primary" onClick={() => { setSelectedId(x.id); setView("builder"); }}>Open builder</button>
                        <button className="btn-ghost" onClick={() => { setSelectedId(x.id); setView("responses"); }}>Responses</button>
                        <button className="btn-ghost" onClick={() => {
                          const copy: FormDef = JSON.parse(JSON.stringify(x));
                          copy.id = uid("form"); copy.title = `${x.title} (copy)`; copy.slug = `${x.slug}-copy-${Math.random().toString(36).slice(2, 5)}`; copy.status = "draft"; copy.sheet = undefined; copy.demo = false;
                          update((s) => ({ ...s, forms: [copy, ...s.forms] })); toast("Form duplicated as draft.");
                        }}>Duplicate</button>
                        <button className="btn-danger" onClick={() => {
                          if (!confirm(`Delete “${x.title}” and its local responses?`)) return;
                          update((s) => ({ ...s, forms: s.forms.filter((y) => y.id !== x.id), responses: s.responses.filter((r) => r.formId !== x.id) }));
                          toast("Form deleted.");
                        }}>Delete</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {view === "builder" && (
          <section className="grid gap-4 xl:grid-cols-[340px_1fr_360px] lg:grid-cols-2">
            <div className="card p-4 sm:p-5 space-y-3">
              <h2 className="font-extrabold text-lg">AI agent chat</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto" aria-live="polite">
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
              {chatBusy && <p className="text-sm text-slate2" role="status">Agent soch raha hai…</p>}
              <label className="label" htmlFor="chat">{pendingClarify ? "Agent ke sawal ka jawab do" : "Tell the agent what to change"}</label>
              <textarea id="chat" className="input" rows={2} value={chat} onChange={(e) => setChat(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } }} />
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" disabled={chatBusy} onClick={() => sendChat()}>{chatBusy ? "Working…" : "Send to agent"}</button>
                <button className="btn-ghost" onClick={undo}>Undo</button>
                <button className="btn-ghost" onClick={() => setShowJson(!showJson)}>{showJson ? "Hide" : "Show"} JSON schema</button>
              </div>
              <label className="label" htmlFor="newprompt">Or generate a brand-new form</label>
              <textarea id="newprompt" className="input" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <button className="btn-ghost w-full" onClick={() => createFromPrompt(prompt)}>Generate new form</button>
              {showJson && <pre className="text-xs bg-navy text-white rounded-xl p-3 overflow-auto max-h-80">{JSON.stringify(form, null, 2)}</pre>}
            </div>

            <div className="card p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`chip ${form.status === "published" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{form.status} · v{form.version}</span>
                <div className="flex gap-1" aria-label="Theme colours">
                  {THEMES.map((c) => (
                    <button key={c} aria-label={`Theme ${c}`} onClick={() => replaceForm({ ...form, theme: c })}
                      className={`w-9 h-9 rounded-full border-2 ${form.theme === c ? "border-navy" : "border-white"}`} style={{ background: c }} />
                  ))}
                </div>
              </div>
              <input aria-label="Form title" className="w-full text-2xl font-extrabold bg-transparent border-b border-transparent focus:border-royal outline-none py-2 mt-2"
                value={form.title} onChange={(e) => replaceForm({ ...form, title: e.target.value }, false)} />
              <textarea aria-label="Form description" className="input mt-2" rows={2} value={form.description}
                onChange={(e) => replaceForm({ ...form, description: e.target.value }, false)} />
              <div className="mt-5 rounded-2xl border border-bordergrey p-4" style={{ borderTop: `6px solid ${form.theme}` }}>
                <FormRenderer form={form} answers={answers} errors={errors} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button className="btn-primary" onClick={publish}>Publish form</button>
                <button className="btn-ghost" onClick={() => replaceForm({ ...form, status: "draft" })}>Save as draft</button>
                <a className="btn-ghost" href={`/f/${form.slug}`} target="_blank" rel="noreferrer">Open /f/{form.slug}</a>
                <button className="btn-ghost" onClick={() => { setView("respond"); setSubmitted(null); }}>Test respondent view</button>
              </div>
              <p className="help mt-2">Destination: {form.destination}. Publishing links a Google Sheet first (local mock until Google is configured), then responses also appear in the dashboard.</p>
            </div>

            <div className="card p-4 sm:p-5 lg:col-span-2 xl:col-span-1">
              <h2 className="font-extrabold text-lg">Fields ({form.fields.length})</h2>
              <div className="mt-3 space-y-3 max-h-[70vh] overflow-y-auto pr-1">
                {form.fields.map((f, idx) => (
                  <div key={f.id} className="rounded-2xl border border-bordergrey p-3 space-y-2">
                    <input aria-label="Field label" className="input !py-2 font-semibold" value={f.label} onChange={(e) => updateField(f.id, { label: e.target.value })} />
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label="Field type" className="input !py-2" value={f.type} onChange={(e) => updateField(f.id, { type: e.target.value as FieldType })}>
                        {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                      <label className="flex items-center gap-2 text-sm font-semibold px-1">
                        <input type="checkbox" className="w-5 h-5 accent-[#6655D9]" checked={f.required} onChange={(e) => updateField(f.id, { required: e.target.checked })} /> Required
                      </label>
                    </div>
                    {["dropdown", "radio", "checkboxes"].includes(f.type) && (
                      <input aria-label="Options, comma separated" className="input !py-2" value={(f.options ?? []).join(", ")}
                        placeholder="Options, comma separated"
                        onChange={(e) => updateField(f.id, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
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
                  </div>
                ))}
              </div>
              <button className="btn-primary w-full mt-3" onClick={() => replaceForm({ ...form, fields: [...form.fields, { id: uid("f"), label: "New question", type: "text", required: false }] })}>
                + Add field manually
              </button>
            </div>
          </section>
        )}

        {view === "respond" && (
          <section className="mx-auto max-w-2xl card p-5 sm:p-8" style={{ borderTop: `8px solid ${form.theme}` }}>
            {submitted ? (
              <div className="text-center py-8">
                <p className="text-5xl" aria-hidden>✅</p>
                <h2 className="text-2xl font-extrabold mt-3">Response submitted!</h2>
                <p className="text-slate2 mt-1">Response ID: {submitted}</p>
                <p className="help">{form.destination !== "dashboard-only" ? "A row was appended to the linked Google Sheet" + (form.sheet?.mode === "mock" ? " (local mock preview)." : ".") : "Saved to the FormBanao dashboard."}</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button className="btn-primary" onClick={() => { setSubmitted(null); setAnswers({}); }}>Submit another</button>
                  <button className="btn-ghost" onClick={() => setView("responses")}>View dashboard</button>
                  <button className="btn-ghost" onClick={() => setView("sheets")}>View linked sheet</button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="text-2xl sm:text-3xl font-extrabold">{form.title}</h2>
                <p className="text-slate2 mt-1">{form.description}</p>
                {form.status !== "published" && <p className="chip bg-amber-100 text-amber-800 mt-3">Draft preview — publish to share /f/{form.slug}</p>}
                <div className="mt-6">
                  <FormRenderer form={form} answers={answers} errors={errors} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
                </div>
                <button className="btn-primary w-full mt-6 !py-3.5 text-base" onClick={() => submitResponse()}>
                  {paymentField ? `Submit & pay ${formatINR(paymentField.amount ?? 0)}` : "Submit"}
                </button>
                <p className="help text-center mt-2">Powered by FormBanao AI · Payments simulated locally in this build</p>
              </>
            )}
          </section>
        )}

        {view === "responses" && (
          <section className="space-y-4">
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              {[
                ["Total responses", String(summary.totalResponses)],
                ["Paid payments", String(summary.paidCount)],
                ["Collected (simulated)", formatINR(summary.paymentTotal)],
                ["Average rating", summary.averageRating ? `${summary.averageRating} ★` : "—"],
              ].map(([label, value]) => (
                <div key={label} className="card p-4"><p className="text-xs font-semibold text-slate2">{label}</p><p className="text-2xl font-extrabold mt-1">{value}</p></div>
              ))}
            </div>
            <div className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold mr-auto">Responses dashboard — {form.title}</h2>
                <button className="btn-primary" onClick={async () => { await exportFormattedXlsx(form, formResponses, formPayments); toast("Formatted .xlsx exported (Responses, Summary, Payments tabs)."); }}>Export formatted .xlsx</button>
                <button className="btn-ghost" onClick={() => download(`${form.slug}-responses.csv`, toCSV(responseRows(form, formResponses)))}>Export CSV</button>
              </div>
              {form.destination === "sheets-only" && <p className="chip bg-amber-100 text-amber-800 mt-3">Destination is Google Sheets only — dashboard shows a local mirror for this demo.</p>}
              <div className="mt-4 flex flex-col sm:flex-row gap-2">
                <input className="input sm:max-w-xs" placeholder="Search responses…" aria-label="Search responses" value={respSearch} onChange={(e) => setRespSearch(e.target.value)} />
                <select className="input sm:max-w-[180px]" aria-label="Filter status" value={respStatus} onChange={(e) => setRespStatus(e.target.value)}>
                  <option>All</option>{RESPONSE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="mt-4 space-y-3">
                {formResponses
                  .filter((r) => (respStatus === "All" || r.status === respStatus) && JSON.stringify(r.answers).toLowerCase().includes(respSearch.toLowerCase()))
                  .map((r) => {
                    const pay = formPayments.find((p) => p.paymentId === r.paymentId);
                    const first = form.fields.map((f) => r.answers[f.id]).find(Boolean) ?? r.id;
                    return (
                      <article key={r.id} className="rounded-2xl border border-bordergrey p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="mr-auto">{first}{r.demo ? " · DEMO" : ""}</strong>
                          {pay && <span className={`chip ${pay.status === "paid" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{pay.status} {formatINR(pay.amount)} · {pay.method}</span>}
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

        {view === "sheets" && <SheetsWorkspace state={state} form={form} update={update} toast={toast} />}

        {view === "payments" && (
          <section className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold mr-auto">Payment ledger — {form.title}</h2>
              <span className="chip bg-amber-100 text-amber-800">Razorpay simulated locally · no real money</span>
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-bordergrey">
              <table className="sheet-grid w-full min-w-[760px]">
                <thead><tr><th>Payment ID</th><th>Order ID</th><th>Amount</th><th>Method</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  {formPayments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.paymentId}</td><td>{p.orderId}</td><td>{formatINR(p.amount)}</td><td>{p.method}</td>
                      <td><span className={`chip ${p.status === "paid" ? "bg-green-100 text-green-800" : p.status === "refunded" ? "bg-lavender text-slate2" : "bg-red-100 text-red-800"}`}>{p.status}</span></td>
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
            <p className="help mt-3">Real mode: server creates Razorpay orders, verifies HMAC signatures, and processes webhooks — see README. Payment status also updates the linked Google Sheet row.</p>
          </section>
        )}

        {view === "settings" && (
          <section className="grid gap-4 lg:grid-cols-3">
            {[
              { title: "AI agent", mode: "AI_MODE=local", body: "Gemini structured JSON (edit or clarification question) when AI_MODE=gemini + GEMINI_API_KEY are set in server env; deterministic local English/Hinglish parser is the labelled fallback. Schema validation is the safety gate either way.", status: "Gemini-ready, local fallback" },
              { title: "Razorpay payments", mode: "PAYMENT_MODE=simulate", body: "Simulated checkout (UPI/Card/Netbanking/Wallet), order/payment IDs, ledger, refunds. Real mode needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and your KYC.", status: "Simulated" },
              { title: "Google Sheets (primary)", mode: oauth ? `SHEETS_MODE=${oauth.mode}` : "SHEETS_MODE=simulate", body: "Each form links its own spreadsheet; submissions append rows in real time. Connect Google below, then set SHEETS_MODE=google in .env.local for real Sheets sync.", status: oauth?.connected ? `Connected${oauth.email ? ` as ${oauth.email}` : ""}` : form.sheet ? `Linked (${form.sheet.mode})` : "Not connected" },
            ].map((c) => (
              <article key={c.title} className="card p-5">
                <h2 className="font-extrabold text-lg">{c.title}</h2>
                <p className="chip bg-lavender text-royal mt-2">{c.mode}</p>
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
                    ? "OAuth client not configured yet. Create the Google Cloud OAuth client (README steps), put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local (local) or hosting env vars (Vercel), restart/redeploy, then connect here."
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
                Scope used: <code>drive.file</code> — FormBanao can only access spreadsheets it creates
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
                ⚠️ While the Google OAuth app is in <strong>Testing</strong> mode, refresh tokens expire
                after <strong>7 days</strong> — you may need to reconnect weekly until the app is
                published/verified for production.
              </p>
            </article>
            <article className="card p-5 lg:col-span-3">
              <h2 className="font-extrabold text-lg">Data destination for “{form.title}”</h2>
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Destination">
                {([["sheets+dashboard", "Google Sheets + Dashboard"], ["sheets-only", "Google Sheets only"], ["dashboard-only", "Dashboard only"]] as [Destination, string][]).map(([value, label]) => (
                  <button key={value} aria-pressed={form.destination === value}
                    onClick={() => replaceForm({ ...form, destination: value })}
                    className={`btn border ${form.destination === value ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{label}</button>
                ))}
              </div>
              <p className="help mt-2">Architecture: Form → (1) directly integrated Google Sheet, and (2) FormBanao dashboard with formatted .xlsx export. Secrets are never shown here; configure them in .env.local (see .env.example).</p>
              <button className="btn-danger mt-4" onClick={() => { if (confirm("Reset all local demo data?")) { localStorage.removeItem("formbanao-ai-state-v1"); location.reload(); } }}>Reset local demo data</button>
            </article>
          </section>
        )}
      </main>

      <footer className="mx-auto max-w-7xl px-5 pb-10 text-sm text-slate2">
        FormBanao AI · Local build — AI, Razorpay and Google Sheets run in simulated/mock mode until real credentials are configured. Demo data is labelled DEMO.
      </footer>
    </div>
  );
}

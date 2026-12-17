"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Builder, { AiActivity } from "@/components/Builder";
import ResponseGrid from "@/components/ResponseGrid";
import Workspace, { View } from "@/components/Workspace";
import Dashboard from "@/components/Dashboard";
import Intake from "@/components/Intake";
import PaymentsView from "@/components/PaymentsView";
import SettingsView, { GoogleOAuthStatus } from "@/components/SettingsView";
import { createSheet, remaining } from "@/lib/intake";
import SheetsWorkspace from "@/components/SheetsWorkspace";
import { applyChatEdit, generateFormFromPrompt, safetyCheck, validateFormSchema } from "@/lib/agent";
import { KEY, loadState, saveState } from "@/lib/store";
import { simulateRefund } from "@/lib/payments";
import { AppState, FormDef } from "@/lib/types";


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
  const [toastMsg, setToastMsg] = useState("");
  const [openResponse, setOpenResponse] = useState<string | null>(null);
  const [aiActivity, setAiActivity] = useState<AiActivity | null>(null);
  const history = useRef<FormDef[]>([]);
  const lastEditRef = useRef<{ formId: string; at: number } | null>(null);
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
        "not-configured": "Google OAuth is not configured yet; add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local (see README).",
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
    lastEditRef.current = null;
    setChat(""); setPendingClarify(null); setChatLog([]); setAnswers({});
  }, [state, selectedId, form]);

  if (storageError) return <main className="p-8" role="alert">Could not read or save this workspace. Check browser storage before reloading. Existing data has been kept.</main>;
  if (!state) return <main className="p-6">Loading FormBanao…</main>;

  const open = (id: string, page: View) => {
    if (id !== selectedId) {
      setSelectedId(id);
      history.current = [];
      lastEditRef.current = null;
      setAnswers({}); setPendingClarify(null); setChatLog([]); setChat("");
    }
    setView(page);
    setOpenResponse(null);
  };

  const replaceForm = (next: FormDef, keepHistory = true) => {
    if (keepHistory && form) {
      const now = Date.now();
      const sameStructure =
        lastEditRef.current?.formId === form.id &&
        now - lastEditRef.current.at < 1200 &&
        form.status === next.status &&
        form.paused === next.paused &&
        form.theme === next.theme &&
        form.destination === next.destination &&
        form.fields.length === next.fields.length &&
        form.fields.every((f, i) => f.id === next.fields[i]?.id);
      if (!sameStructure) {
        history.current.push(form);
        if (history.current.length > 100) history.current.shift();
        next = { ...next, version: form.version + 1 };
      }
      lastEditRef.current = { formId: form.id, at: now };
    } else {
      lastEditRef.current = null;
    }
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
    setAiActivity({
      id: Date.now(),
      steps: [`Built ${created.fields.length} fields`, `Applied ${created.style?.template ?? "classic"} template`],
      fieldIds: created.fields.map((f) => f.id),
    });
    const modeLabel = mode === "gemini" ? "Gemini" : mode === "openrouter" ? "OpenRouter" : "Local parser";
    setChatLog([{ role: "agent", text: `${modeLabel} created ${created.fields.length} fields. Try “Add parent email” or “Mobile optional karo”.` }]);
  };

  const sendChat = async (override?: string) => {
    const command = (override ?? chat).trim();
    if (!form || !command || chatBusy) return;
    setChatBusy(true); setChat("");
    setChatLog((log) => [...log, { role: "you", text: command }]);
    const context = pendingClarify
      ? { originalCommand: pendingClarify.originalCommand, question: pendingClarify.question, answer: command }
      : null;

    const applyAiResult = async (action: "edit" | "create", nextForm: FormDef, message: string, label: string, steps?: string[]) => {
      setPendingClarify(null);
      if (action === "create") {
        update((s) => ({ ...s, forms: [nextForm, ...s.forms] }));
        setSelectedId(nextForm.id);
        history.current = [];
        lastEditRef.current = null;
        setAnswers({});
        setAiActivity({
          id: Date.now(),
          steps: steps?.length ? steps : [`Created ${nextForm.title}`, `Added ${nextForm.fields.length} fields`],
          fieldIds: nextForm.fields.map((f) => f.id),
        });
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${message}` }]);
        return;
      }
      if (nextForm.status === "published" && form.status === "draft") {
        await publish(nextForm);
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${message}` }]);
        return;
      }
      const prevById = new Map(form.fields.map((f) => [f.id, JSON.stringify(f)]));
      const changedIds = nextForm.fields
        .filter((f) => prevById.get(f.id) !== JSON.stringify(f))
        .map((f) => f.id);
      replaceForm(nextForm);
      setAiActivity({
        id: Date.now(),
        steps: steps?.length ? steps : ["Updated form schema"],
        fieldIds: changedIds.length ? changedIds : nextForm.fields.slice(0, 1).map((f) => f.id),
      });
      setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${message}` }]);
    };

    try {
      const res = await fetch("/api/ai/edit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form, command, context, history: chatLog.slice(-12) }),
      });
      const data = await res.json();
      if (res.status === 422) return toast(data.error);
      if (!res.ok) throw new Error(data.error ?? "AI edit failed");
      if (data.fallbackReason) console.warn("[FormBanao AI fallback]", data.fallbackReason);
      const label = data.mode === "gemini" ? "Gemini" : data.mode === "openrouter" ? "OpenRouter" : "Local fallback";
      if (data.action === "clarify") {
        setPendingClarify({ originalCommand: context?.originalCommand ?? command, question: data.question, options: data.options });
        setChatLog((log) => [...log, { role: "agent", text: `[${label}] ${data.question}` }]);
      } else if (data.form) {
        await applyAiResult(data.action === "create" ? "create" : "edit", data.form, data.message, label, data.steps);
      }
    } catch {
      const result = applyChatEdit(form, context ? `${context.originalCommand} ${command}` : command);
      if (result.changed) {
        await applyAiResult(result.created ? "create" : "edit", result.form, result.reply, "Local fallback", result.steps);
      } else {
        setPendingClarify({ originalCommand: context?.originalCommand ?? command, question: result.reply });
        setChatLog((log) => [...log, { role: "agent", text: `[Local fallback] ${result.reply}` }]);
      }
    } finally { setChatBusy(false); }
  };

  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return toast("Nothing to undo.");
    if (form && prev.id === form.id) replaceForm({ ...prev, sheet: form.sheet }, false);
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

  const deleteForm = (target: FormDef) => {
    if (!confirm(`Delete “${target.title || "Untitled form"}” and its local responses, simulated payments and sync history? This cannot be undone.`)) return false;
    const ok = update((s) => ({
      forms: s.forms.filter((f) => f.id !== target.id),
      responses: s.responses.filter((r) => r.formId !== target.id),
      payments: s.payments.filter((p) => p.formId !== target.id),
      syncJobs: s.syncJobs.filter((j) => j.formId !== target.id),
    }));
    if (!ok) return false;
    try { sessionStorage.removeItem("formbanao-draft-" + target.id); } catch { /* ignore */ }
    if (target.id === selectedId || target.id === form?.id) {
      history.current = [];
      lastEditRef.current = null;
      setAnswers({});
      setPendingClarify(null);
      setChatLog([]);
      setChat("");
      setOpenResponse(null);
      setSelectedId("");
      setView("dashboard");
    }
    toast("Form deleted.");
    return true;
  };

  const formResponses = state.responses.filter(r => r.formId === form?.id);
  const formPayments = state.payments.filter(p => p.formId === form?.id);

  return (
    <Workspace view={view} form={form} forms={state.forms} open={open} busy={chatBusy}
      canUndo={!!history.current.length} undo={undo} publish={() => publish()} replaceForm={replaceForm} deleteForm={deleteForm}>
      {toastMsg && <button className="toast" onClick={() => setToastMsg("")}><span role="status">{toastMsg}</span> ×</button>}
      {(view === "dashboard" || !form) && <Dashboard query={query} setQuery={setQuery} grid={grid} setGrid={setGrid} state={state} open={open} update={update} toast={toast} busy={chatBusy} generate={createFromPrompt} onDeleteForm={deleteForm}/>}
      {form && <>
        {view === "builder" && <Builder form={form} seats={remaining(form, formResponses)} replaceForm={replaceForm}
          busy={chatBusy} chat={chat} chatLog={chatLog} setChat={setChat} clarify={pendingClarify} sendChat={sendChat}
          aiActivity={aiActivity} toast={toast}
          answers={answers} answer={(id, value) => setAnswers(a => ({...a, [id]:value}))}/>}

        {view === "respond" && <Intake key={form.id} form={form} state={state} refresh={setState} navigate={setView}/>}

        {view === "responses" && <ResponseGrid form={form} state={state} update={update} toast={toast} initialId={openResponse}/>}

        {view === "sheets" && <SheetsWorkspace key={form.id} refresh={setState} state={state} form={form} update={update} toast={toast} />}

        {view === "payments" && (
          <PaymentsView
            form={form}
            payments={formPayments}
            responses={formResponses}
            onViewResponse={(id) => { setOpenResponse(id); setView("responses"); }}
            onRefund={(paymentId) => {
              update((s) => ({ ...s, payments: s.payments.map((x) => x.id === paymentId ? simulateRefund(x) : x) }));
              toast("Refund simulated locally.");
            }}
          />
        )}

        {view === "settings" && (
          <SettingsView
            form={form}
            oauth={oauth}
            oauthBusy={oauthBusy}
            onDisconnectGoogle={disconnectGoogle}
            onReplaceForm={replaceForm}
            onDeleteForm={() => deleteForm(form)}
            onEraseWorkspace={() => {
              if (confirm("Permanently erase all forms, responses and payments in this browser, including your own?")) {
                localStorage.removeItem(KEY);
                location.reload();
              }
            }}
          />
        )}
      </>}
    </Workspace>
  );
}

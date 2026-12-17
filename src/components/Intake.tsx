"use client";
import { useEffect, useState } from "react";
import { CircleCheck, LockKeyhole, RotateCcw } from "lucide-react";
import { validateAnswers, validateFormSchema, visibleFields } from "@/lib/agent";
import { capacityError, deliver, Outcome, recordEntry, remaining } from "@/lib/intake";
import { formatINR, resolvePaymentAmount } from "@/lib/payments";
import { accentInk, formSurfaceVars, resolveFormStyle } from "@/lib/themes";
import { loadState, saveState } from "@/lib/store";
import { AppState, FormDef } from "@/lib/types";
import FormRenderer from "./FormRenderer";
import CheckoutModal from "./CheckoutModal";

interface Props {
  state: AppState;
  form: FormDef;
  refresh: (state: AppState) => void;
  navigate?: (view: "sheets" | "responses") => void;
}

export default function Intake({ state, form, refresh, navigate }: Props) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkout, setCheckout] = useState(false);
  const [done, setDone] = useState("");
  const [notice, setNotice] = useState("");
  const [remember, setRemember] = useState(false);
  const key = "formbanao-draft-" + form.id;
  const fields = visibleFields(form, answers);
  const fee = fields.find(f => f.type === "payment");
  const questions = fields.filter(f => f.type !== "payment");
  const answered = questions.filter(f => answers[f.id]?.trim()).length;
  const left = remaining(form, state.responses);
  const closed = !navigate && form.status !== "published" ? "This form is still a draft."
    : form.paused ? "Registration is paused." : !left ? "Registration is full."
    : validateFormSchema(form).length ? "This form needs an update from its owner." : "";

  useEffect(() => {
    if (navigate) return;
    try {
      const data = sessionStorage.getItem(key);
      if (data) { setAnswers(JSON.parse(data)); setRemember(true); }
    } catch { setNotice("Could not restore this draft."); }
  }, [key, navigate]);

  useEffect(() => {
    if (closed || !fee) setCheckout(false);
  }, [closed, fee]);

  function saveDraft(values: Record<string, string>) {
    try {
      const saved = visibleFields(form, values).filter(f => !["file", "payment", "consent"].includes(f.type));
      sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(saved.map(f => [f.id, values[f.id] ?? ""]))));
      setRemember(true);
    } catch { setNotice("Draft storage is unavailable. Keep this tab open."); }
  }

  function clearDraft() {
    try { sessionStorage.removeItem(key); setRemember(false); }
    catch { setNotice("Could not clear tab storage. Close this tab after use."); }
  }

  function submit(outcome?: Outcome) {
    setCheckout(false);
    const errs = validateAnswers(form, answers);
    const capacity = capacityError(form, answers, left);
    if (capacity && form.quantityFieldId) errs[form.quantityFieldId] = capacity;
    setErrors(errs);
    if (Object.keys(errs).length) {
      setNotice("Check the highlighted answers.");
      requestAnimationFrame(() => document.getElementById("field-" + Object.keys(errs)[0])?.focus());
      return;
    }
    try {
      const latest = loadState();
      const current = latest.forms.find(f => f.id === form.id);
      if (!current || JSON.stringify(current) !== JSON.stringify(form) || closed || capacityError(form, answers, remaining(form, latest.responses))) {
        refresh(latest);
        setNotice("The form or availability changed. Review your answers before submitting.");
        return;
      }
      if (fee && !outcome) { setCheckout(true); return; }
      const { next, response, jobs } = recordEntry(latest, form, answers, outcome);
      saveState(next);
      refresh(next);
      for (const job of jobs) if (job.status === "queued")
        void deliver(job, refresh).catch(() => setNotice("Saved locally. Sheet delivery is unconfirmed."));
      if (!response) return setNotice("Payment " + outcome?.outcome + ". Your answers are here. Try again when ready.");
      setNotice("");
      if (remember) clearDraft();
      setDone(response.id); setAnswers({});
      (document.getElementById("workspace") ?? window).scrollTo(0, 0);
    } catch { setNotice("Could not save in this browser. Check available storage and try again."); }
  }

  const delivery = state.syncJobs.find(j => j.recordId === done);
  const payableAmount = resolvePaymentAmount(form, answers);
  const formStyle = resolveFormStyle(form);
  const submitInk = accentInk(form.theme);
  return <section className="form-themed card mx-auto max-w-2xl p-5 sm:p-8" style={formSurfaceVars(form)}>
    {done ? <div className="py-6 text-center space-y-3" role="status">
      <CircleCheck className="mx-auto text-emerald-700" size={46}/>
      <h2 className="text-2xl font-bold">Response saved</h2>
      <p>Saved in this browser · {done}</p>
      <p className="help">{delivery?.message} {notice}</p>
      <div className="flex flex-wrap gap-2 justify-center">
        <button className="btn-primary" onClick={() => setDone("")}>Submit another</button>
        {navigate && <><button className="btn-ghost" onClick={() => navigate("responses")}>View responses</button>
          <button className="btn-ghost" onClick={() => navigate("sheets")}>View sheet</button></>}
        {!navigate && <a className="btn-ghost" href="/">Back to FormBanao</a>}
      </div>
    </div> : closed ? <div role="status" className="text-center py-8"><LockKeyhole className="mx-auto mb-4"/>
      <h2 className="text-xl font-bold">{closed}</h2><p className="mt-2 text-slate2">{form.title}</p></div>
    : <form noValidate onSubmit={e => { e.preventDefault(); submit(); }}>
      {formStyle.header === "banner" && (
        <div className="ft-banner -mx-5 -mt-5 sm:-mx-8 sm:-mt-8 mb-6 px-5 py-5 sm:px-8">
          {formStyle.badge && <span className="ft-header-badge mb-2 inline-block">{formStyle.badge}</span>}
          <h2 className="text-2xl sm:text-3xl font-bold">{form.title}</h2>
          {form.description && <p className="ft-muted mt-1.5">{form.description}</p>}
        </div>
      )}
      {formStyle.header !== "banner" && <>
        {formStyle.badge && <span className="ft-header-badge mb-2 inline-block">{formStyle.badge}</span>}
        <h2 className="text-2xl sm:text-3xl font-bold">{form.title}</h2>
        <p className="ft-muted mt-2">{form.description}</p>
      </>}
      {navigate && <p className="help">Test submissions count towards responses and capacity.</p>}
      <div className="flex justify-between gap-2 mt-5 text-sm font-semibold">
        <span>{answered} of {questions.length} answered</span>
        {form.limit && <span>{left} {form.quantityFieldId ? left === 1 ? "seat" : "seats" : left === 1 ? "entry" : "entries"} left</span>}
      </div>
      <progress className="w-full h-2 mb-5" value={answered} max={questions.length || 1} aria-label="Questions answered"/>
      {!navigate && <div className="mb-6 text-sm bg-lavender px-3 py-2 rounded-xl flex flex-wrap items-center gap-2">
        <label className="flex gap-2 items-center cursor-pointer min-h-9"><input type="checkbox" checked={remember} onChange={() => remember ? clearDraft() : saveDraft(answers)}/> Keep answers on refresh in this tab</label>
        {remember && <button type="button" className="btn-ghost" onClick={() => { clearDraft(); setAnswers({}); setErrors({}); setNotice(""); document.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach(el => { el.value = ""; }); }}><RotateCcw size={14}/>Clear</button>}
        <p className="help">Excludes files and consent. Leave off on a shared device.</p>
      </div>}
      <FormRenderer form={form} answers={answers} errors={errors} onChange={(id, value) => {
        const next = { ...answers, [id]: value };
        setNotice("");
        if (remember) saveDraft(next);
        setAnswers(next); setErrors({ ...errors, [id]: "" });
      }}/>
      {notice && <p className="mt-4 text-red-800" role="alert">{notice}</p>}
      <button className="btn-primary ft-submit w-full mt-6" style={{ backgroundColor: form.theme, color: submitInk }} type="submit">{fee ? "Submit & pay " + formatINR(payableAmount) + " (simulation)" : "Submit response"}</button>
      <p className="help ft-muted text-center">Stored in this browser{form.sheet?.mode === "google" && form.destination !== "dashboard-only" && " and sent to the owner’s Google Sheet"}. {fee && "One simulated fee per submission."}</p>
    </form>}
    {checkout && !closed && fee && <CheckoutModal amount={payableAmount} title={form.title}
      onClose={() => setCheckout(false)} onOutcome={(outcome, method) => submit({ outcome, method })}/>}
  </section>;
}

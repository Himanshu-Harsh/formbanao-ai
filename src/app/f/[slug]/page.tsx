"use client";
import { use, useEffect, useState } from "react";
import FormRenderer from "@/components/FormRenderer";
import CheckoutModal from "@/components/CheckoutModal";
import { validateAnswers } from "@/lib/agent";
import { loadState, saveState } from "@/lib/store";
import { formatINR, simulatePayment } from "@/lib/payments";
import { makeSyncJob } from "@/lib/sheets";
import { AppState, FormDef, uid } from "@/lib/types";

/** Public respondent route: /f/<slug> (reads the locally persisted form). */
export default function RespondentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [state, setState] = useState<AppState | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkout, setCheckout] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => { setState(loadState()); }, []);
  const form: FormDef | undefined = state?.forms.find((x) => x.slug === slug);
  const paymentField = form?.fields.find((f) => f.type === "payment");

  if (!state) return <main className="p-6">Loading form…</main>;
  if (!form) return (
    <main className="mx-auto max-w-xl p-6">
      <div className="card p-6"><h1 className="text-xl font-extrabold">Form not found</h1>
      <p className="text-slate2 mt-1">This link does not match a form saved in this browser. In production, forms are loaded from the database by slug.</p>
      <a className="btn-primary mt-4" href="/">Go to FormBanao AI</a></div>
    </main>
  );

  const submit = (outcome?: { outcome: "paid" | "failed" | "cancelled"; method: string }) => {
    const errs = validateAnswers(form, answers);
    setErrors(errs);
    if (Object.keys(errs).length) return setNotice("Please fix the highlighted fields.");
    if (paymentField && !outcome) { setCheckout(true); return; }
    const responseId = uid("resp");
    let payment = undefined as ReturnType<typeof simulatePayment> | undefined;
    if (paymentField && outcome) {
      payment = simulatePayment({ formId: form.id, amount: paymentField.amount ?? 0, method: outcome.method, outcome: outcome.outcome, responseId });
      if (outcome.outcome !== "paid") {
        const next = { ...state, payments: [payment, ...state.payments] };
        saveState(next); setState(next); setCheckout(false);
        return setNotice(outcome.outcome === "failed" ? "Payment failed (simulated). Please try again." : "Payment cancelled.");
      }
    }
    const response = { id: responseId, formId: form.id, submittedAt: new Date().toISOString(), answers, status: "New" as const, notes: "", paymentId: payment?.paymentId };
    const next: AppState = {
      ...state,
      responses: [response, ...state.responses],
      payments: payment ? [payment, ...state.payments] : state.payments,
      syncJobs: form.destination !== "dashboard-only"
        ? [makeSyncJob(form.id, "response"), ...(payment ? [makeSyncJob(form.id, "payment")] : []), ...state.syncJobs]
        : state.syncJobs,
    };
    saveState(next); setState(next); setCheckout(false); setDone(responseId);
  };

  return (
    <main className="mx-auto max-w-2xl px-3 py-6 sm:py-10">
      {checkout && paymentField && (
        <CheckoutModal amount={paymentField.amount ?? 0} title={form.title} onClose={() => setCheckout(false)}
          onOutcome={(outcome, method) => submit({ outcome, method })} />
      )}
      <section className="card p-5 sm:p-8" style={{ borderTop: `8px solid ${form.theme}` }}>
        {done ? (
          <div className="text-center py-8">
            <p className="text-5xl" aria-hidden>✅</p>
            <h1 className="text-2xl font-extrabold mt-3">Thank you! Response submitted.</h1>
            <p className="text-slate2 mt-1">Response ID: {done}</p>
            <a className="btn-primary mt-5" href="/">Back to FormBanao AI</a>
          </div>
        ) : (
          <>
            <h1 className="text-2xl sm:text-3xl font-extrabold">{form.title}</h1>
            <p className="text-slate2 mt-1">{form.description}</p>
            {form.status !== "published" && <p className="chip bg-amber-100 text-amber-800 mt-3">Draft — not yet published</p>}
            {notice && <p className="mt-3 rounded-xl bg-red-50 text-red-800 px-3 py-2 text-sm" role="alert">{notice}</p>}
            <div className="mt-6">
              <FormRenderer form={form} answers={answers} errors={errors} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
            </div>
            <button className="btn-primary w-full mt-6 !py-3.5 text-base" onClick={() => submit()}>
              {paymentField ? `Submit & pay ${formatINR(paymentField.amount ?? 0)}` : "Submit"}
            </button>
            <p className="help text-center mt-2">Powered by FormBanao AI · Payments simulated locally in this build</p>
          </>
        )}
      </section>
    </main>
  );
}

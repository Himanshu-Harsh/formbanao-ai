"use client";
import { FormDef } from "@/lib/types";
import { formatINR } from "@/lib/payments";

interface Props {
  form: FormDef;
  answers: Record<string, string>;
  errors?: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  readOnly?: boolean;
}

/** Renders a form schema for preview + respondent view. */
export default function FormRenderer({ form, answers, errors = {}, onChange, readOnly }: Props) {
  const visible = form.fields.filter(
    (f) => !f.condition || answers[f.condition.fieldId] === f.condition.equals
  );
  return (
    <div className="space-y-5">
      {visible.map((f) => {
        const v = answers[f.id] ?? "";
        const err = errors[f.id];
        const id = `field-${f.id}`;
        return (
          <div key={f.id}>
            <label htmlFor={id} className="label">
              {f.label} {f.required && <span className="text-red-600" aria-hidden>*</span>}
            </label>
            {f.type === "longtext" ? (
              <textarea id={id} className="input" rows={3} value={v} disabled={readOnly}
                placeholder={f.placeholder ?? "Type here…"} onChange={(e) => onChange(f.id, e.target.value)} />
            ) : f.type === "dropdown" ? (
              <select id={id} className="input" value={v} disabled={readOnly} onChange={(e) => onChange(f.id, e.target.value)}>
                <option value="">Select…</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.type === "radio" || f.type === "yesno" ? (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={f.label}>
                {(f.type === "yesno" ? ["Yes", "No"] : f.options ?? []).map((o) => (
                  <button type="button" key={o} disabled={readOnly} aria-pressed={v === o}
                    onClick={() => onChange(f.id, o)}
                    className={`btn min-h-[44px] border ${v === o ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{o}</button>
                ))}
              </div>
            ) : f.type === "checkboxes" ? (
              <div className="flex flex-wrap gap-2">
                {(f.options ?? []).map((o) => {
                  const selected = v.split(",").map((s) => s.trim()).includes(o);
                  return (
                    <button type="button" key={o} disabled={readOnly} aria-pressed={selected}
                      onClick={() => {
                        const cur = v.split(",").map((s) => s.trim()).filter(Boolean);
                        onChange(f.id, (selected ? cur.filter((x) => x !== o) : [...cur, o]).join(", "));
                      }}
                      className={`btn min-h-[44px] border ${selected ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{o}</button>
                  );
                })}
              </div>
            ) : f.type === "rating" ? (
              <div className="flex gap-1" role="radiogroup" aria-label={f.label}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button type="button" key={n} disabled={readOnly} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={v === String(n)}
                    onClick={() => onChange(f.id, String(n))}
                    className={`w-11 h-11 rounded-xl border text-xl ${Number(v) >= n ? "bg-amber-100 border-amber-400 text-amber-600" : "bg-white border-bordergrey text-slate2"}`}>★</button>
                ))}
              </div>
            ) : f.type === "file" ? (
              <input id={id} type="file" className="input" disabled={readOnly}
                onChange={(e) => onChange(f.id, e.target.files?.[0]?.name ?? "")} />
            ) : f.type === "consent" ? (
              <label className="flex items-start gap-3 rounded-xl border border-bordergrey bg-lavender px-3 py-3 cursor-pointer">
                <input id={id} type="checkbox" className="mt-1 w-5 h-5 accent-[#6655D9]" checked={v === "Yes"} disabled={readOnly}
                  onChange={(e) => onChange(f.id, e.target.checked ? "Yes" : "")} />
                <span className="text-sm">Yes, I agree.</span>
              </label>
            ) : f.type === "payment" ? (
              <div className="rounded-xl border-2 border-dashed border-royal/50 bg-lavender px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{formatINR(f.amount ?? 0)}</span>
                <span className="chip bg-royal/10 text-royal">Razorpay · UPI / Card / Netbanking · simulated locally</span>
              </div>
            ) : (
              <input id={id} className="input" disabled={readOnly} value={v}
                type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "time" ? "time" : "text"}
                inputMode={f.type === "phone" ? "numeric" : undefined}
                placeholder={f.placeholder ?? (f.type === "phone" ? "98765 43210" : f.type === "email" ? "you@example.com" : "Type here…")}
                onChange={(e) => onChange(f.id, e.target.value)} />
            )}
            {f.help && <p className="help">{f.help}</p>}
            {f.type === "file" && v && <p className="help">Selected: {v} (metadata only in local demo)</p>}
            {err && <p className="text-sm text-red-700 mt-1" role="alert">{err}</p>}
          </div>
        );
      })}
    </div>
  );
}

"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { visibleFields } from "@/lib/agent";
import { FormDef } from "@/lib/types";
import { formatINR, resolvePaymentAmount } from "@/lib/payments";
import { accentInk } from "@/lib/themes";

interface Props {
  form: FormDef;
  answers: Record<string, string>;
  errors?: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  readOnly?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  animateFields?: boolean;
  activeAiFieldId?: string | null;
}

/** Renders a form schema for preview + respondent view with full form-theme & tiered-price support. */
export default function FormRenderer({
  form,
  answers,
  errors = {},
  onChange,
  readOnly,
  selectedId,
  onSelect,
  animateFields = false,
  activeAiFieldId,
}: Props) {
  const visible = visibleFields(form, answers);
  const reduced = useReducedMotion();
  const choiceInk = accentInk(form.theme);
  const liveFee = resolvePaymentAmount(form, answers);

  return (
    <div className="space-y-5">
      <AnimatePresence initial={false}>
        {visible.map((f) => {
          const v = answers[f.id] ?? "";
          const err = errors[f.id];
          const id = `field-${f.id}`;
          const required = f.required || Boolean(form.limit && form.quantityFieldId === f.id);
          const attrs = {
            "aria-invalid": !!err,
            "aria-describedby": err ? id + "-error" : f.help ? id + "-help" : undefined,
          };
          const isAiActive = activeAiFieldId === f.id;
          const classes = [
            selectedId === f.id ? "selected-field" : "",
            isAiActive ? "ai-editing-field" : "",
          ].filter(Boolean).join(" ") || undefined;

          const body = (
            <>
              <label htmlFor={id} className="label ft-label">
                {f.label} {required && <span className="text-[var(--rose)]" aria-label="required">*</span>}
              </label>
              {f.type === "longtext" ? (
                <textarea id={id} {...attrs} aria-required={required} className="input ft-input" rows={3} value={v} disabled={readOnly}
                  placeholder={f.placeholder ?? "Type here…"} onChange={(e) => onChange(f.id, e.target.value)} />
              ) : f.type === "dropdown" ? (
                <select id={id} {...attrs} aria-required={required} className="input ft-input" value={v} disabled={readOnly} onChange={(e) => onChange(f.id, e.target.value)}>
                  <option value="">Select…</option>
                  {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === "radio" || f.type === "yesno" ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label={f.label}>
                  {(f.type === "yesno" ? ["Yes", "No"] : f.options ?? []).map((o, i) => (
                    <button type="button" key={o} id={i === 0 ? id : undefined} {...attrs} disabled={readOnly} aria-pressed={v === o}
                      onClick={() => onChange(f.id, o)}
                      style={v === o ? { backgroundColor: form.theme, borderColor: form.theme, color: choiceInk } : undefined}
                      className={`btn ft-choice min-h-[44px] border ${v === o ? "" : "ft-choice-idle"}`}>{o}</button>
                  ))}
                </div>
              ) : f.type === "checkboxes" ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label={f.label}>
                  {(f.options ?? []).map((o, i) => {
                    const selected = v.split(",").map((s) => s.trim()).includes(o);
                    return (
                      <button type="button" key={o} id={i === 0 ? id : undefined} {...attrs} disabled={readOnly} aria-pressed={selected}
                        onClick={() => {
                          const cur = v.split(",").map((s) => s.trim()).filter(Boolean);
                          onChange(f.id, (selected ? cur.filter((x) => x !== o) : [...cur, o]).join(", "));
                        }}
                        style={selected ? { backgroundColor: form.theme, borderColor: form.theme, color: choiceInk } : undefined}
                        className={`btn ft-choice min-h-[44px] border ${selected ? "" : "ft-choice-idle"}`}>{o}</button>
                    );
                  })}
                </div>
              ) : f.type === "rating" ? (
                <div className="flex gap-1" role="group" aria-label={f.label}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button type="button" key={n} id={n === 1 ? id : undefined} {...attrs} disabled={readOnly} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={v === String(n)}
                      onClick={() => onChange(f.id, String(n))}
                      className={`w-11 min-w-0 h-11 rounded-xl border text-xl ${Number(v) >= n ? "warning border-[var(--gold)]" : "ft-choice-idle"}`}>★</button>
                  ))}
                </div>
              ) : f.type === "file" ? (
                <input id={id} {...attrs} aria-required={required} type="file" className="input ft-input" disabled={readOnly}
                  onChange={(e) => onChange(f.id, e.target.files?.[0]?.name ?? "")} />
              ) : f.type === "consent" ? (
                <label className="ft-soft-box flex items-start gap-3 rounded-xl border px-3 py-3 cursor-pointer">
                  <input id={id} {...attrs} aria-required={required} type="checkbox" className="mt-1 w-5 h-5" style={{ accentColor: form.theme }} checked={v === "Yes"} disabled={readOnly}
                    onChange={(e) => onChange(f.id, e.target.checked ? "Yes" : "")} />
                  <span className="text-sm">Yes, I agree.</span>
                </label>
              ) : f.type === "payment" ? (() => {
                const pricingField = f.priceFieldId ? visible.find((p) => p.id === f.priceFieldId) : undefined;
                const rawSelected = pricingField ? (answers[pricingField.id] ?? "").trim() : "";
                const selectedCount = pricingField?.type === "checkboxes" && rawSelected
                  ? rawSelected.split(",").map((s) => s.trim()).filter(Boolean).length
                  : 0;
                const subtext = !pricingField
                  ? null
                  : pricingField.optionPrices
                    ? (rawSelected ? `Selected: ${rawSelected}` : "Updates automatically with package choice")
                    : pricingField.type === "checkboxes"
                      ? (selectedCount > 0
                        ? `${formatINR(f.amount ?? 0)} × ${selectedCount} selected`
                        : `${formatINR(f.amount ?? 0)} per selection in ${pricingField.label}`)
                      : (rawSelected ? `${formatINR(f.amount ?? 0)} × ${rawSelected}` : `Multiplied by ${pricingField.label}`);
                return (
                  <div className="ft-soft-box rounded-xl border-2 border-dashed px-4 py-3 flex flex-wrap items-center justify-between gap-2" style={{ borderColor: form.theme }}>
                    <div>
                      <span className="font-semibold text-base">{formatINR(liveFee)}</span>
                      {subtext && <span className="block text-xs ft-muted">{subtext}</span>}
                    </div>
                    <span className="chip ft-badge">Simulated Razorpay payment</span>
                  </div>
                );
              })() : (
                <input id={id} {...attrs} aria-required={required} className="input ft-input" disabled={readOnly} value={v}
                  type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "time" ? "time" : "text"}
                  autoComplete={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.label === "Full name" ? "name" : undefined}
                  inputMode={f.type === "phone" ? "numeric" : undefined}
                  placeholder={f.placeholder ?? (f.type === "phone" ? "98765 43210" : f.type === "email" ? "you@example.com" : "Type here…")}
                  onChange={(e) => onChange(f.id, e.target.value)} />
              )}
              {f.help && <p id={id + "-help"} className="help ft-muted">{f.help}</p>}
              {f.type === "file" && <p className="help ft-muted">{v} Only the file name is saved.</p>}
              {err && <p id={id + "-error"} className="text-sm text-[var(--rose)] mt-1" role="alert">{err}</p>}
            </>
          );

          if (animateFields && !reduced) {
            return (
              <motion.div
                key={f.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
                id={onSelect ? "preview-" + f.id : undefined}
                className={classes}
                onFocus={() => onSelect?.(f.id)}
                onClick={() => onSelect?.(f.id)}
              >
                {body}
              </motion.div>
            );
          }

          return (
            <div key={f.id} id={onSelect ? "preview-" + f.id : undefined} className={classes}
              onFocus={() => onSelect?.(f.id)} onClick={() => onSelect?.(f.id)}>
              {body}
            </div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

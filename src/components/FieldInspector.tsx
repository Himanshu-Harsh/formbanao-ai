import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";
import { FIELD_TYPES, FieldType, FormDef, FormField, uid } from "@/lib/types";

interface Props {
  form: FormDef;
  field?: FormField;
  seats: number;
  replaceForm: (form: FormDef) => void;
  select: (id: string) => void;
}

export default function FieldInspector({ form, field, seats, replaceForm, select }: Props) {
  const { fields } = form;
  const index = field ? fields.indexOf(field) : -1;
  function change(patch: Partial<FormField>) {
    replaceForm({ ...form, fields: fields.map(f => f === field ? { ...f, ...patch } : f) });
  }
  function move(offset: number) {
    const next = [...fields];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    replaceForm({ ...form, fields: next });
  }
  function remove() {
    if (!field) return;
    if ((form.quantityFieldId === field.id || fields.some(f => f.condition?.fieldId === field.id)) &&
      !confirm("This also clears the capacity or visibility rules that use this field. Delete it?")) return;
    replaceForm({ ...form, quantityFieldId: form.quantityFieldId === field.id ? undefined : form.quantityFieldId,
      fields: fields.filter(f => f !== field).map(f => f.condition?.fieldId === field.id ? {...f, condition: undefined} : f) });
  }
  const counted = Boolean(form.limit != null && field && form.quantityFieldId === field.id);
  return <div className="inspector">
    {field ? <div key={field.id} className="p-4 space-y-4">
      <div className="flex items-center gap-1">
        <strong className="mr-auto">Field {index + 1} of {fields.length}</strong>
        <button className="icon-btn" aria-label="Move up" title="Move up" disabled={!index} onClick={() => move(-1)}><ArrowUp/></button>
        <button className="icon-btn" aria-label="Move down" title="Move down" disabled={index === fields.length - 1} onClick={() => move(1)}><ArrowDown/></button>
        <button className="icon-btn" aria-label="Duplicate field" title="Duplicate field" onClick={() => {
          const copy = { ...field, id: uid("f"), label: field.label + " (copy)" };
          const next = [...fields];
          next.splice(index + 1, 0, copy);
          replaceForm({ ...form, fields: next });
          select(copy.id);
        }}><Copy/></button>
        <button className="icon-btn" aria-label="Delete field" title="Delete field" onClick={remove}><Trash2/></button>
      </div>
      <label>Field label<input className="input" value={field.label} onChange={e => change({ label: e.target.value })}/></label>
      <label>Field type<select className="input" value={field.type} disabled={counted} onChange={e => {
        const nextType = e.target.value as FieldType;
        const patch: Partial<FormField> = { type: nextType };
        if (["dropdown", "radio", "checkboxes"].includes(nextType) && !field.options?.length) {
          patch.options = ["Option 1", "Option 2"];
        }
        if (nextType === "payment" && !field.amount) {
          patch.amount = 500;
        }
        change(patch);
      }}>
        {FIELD_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select></label>
      {["dropdown", "radio", "checkboxes"].includes(field.type) && <label>Options, comma separated
        <textarea rows={2} className="input" value={(field.options ?? []).join(",")}
          onChange={e => change({ options: e.target.value.split(",").map(s => s.trimStart()) })}
          onBlur={() => change({ options: [...new Set(field.options?.map(o => o.trim()).filter(Boolean))] })}/></label>}
      {field.type === "payment" && <>
        <label>Base / minimum amount (₹)<input type="number" min={1} className="input" value={field.amount ?? ""} onChange={e => change({ amount: e.target.value === "" ? undefined : Number(e.target.value) })}/></label>
        <label>Linked price / count field<select className="input" value={field.priceFieldId ?? ""} onChange={e => change({ priceFieldId: e.target.value || undefined })}>
          <option value="">Fixed amount</option>
          {fields.filter(f => ["radio", "dropdown", "checkboxes", "number"].includes(f.type)).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select></label>
      </>}
      {field.optionPrices && Object.keys(field.optionPrices).length > 0 && (
        <div className="rounded-xl bg-lavender p-3 text-xs space-y-1">
          <strong className="block">Tiered prices linked</strong>
          {Object.entries(field.optionPrices).map(([opt, price]) => (
            <div key={opt} className="flex justify-between gap-2">
              <span className="truncate">{opt}</span>
              <span className="font-semibold">₹{price}</span>
            </div>
          ))}
        </div>
      )}
      {["text", "longtext", "email", "phone", "number"].includes(field.type) && <label>Placeholder<input className="input" placeholder="Optional" value={field.placeholder ?? ""} onChange={e => change({ placeholder: e.target.value })}/></label>}
      <label>Help text<input className="input" placeholder="Optional" value={field.help ?? ""} onChange={e => change({ help: e.target.value })}/></label>
      <div className="border-y border-border py-3">
        <label className="flex items-center justify-between">Required<input type="checkbox" className="w-5 h-5" checked={field.required || counted} disabled={counted} onChange={e => change({ required: e.target.checked })}/></label>
        {field.type === "phone" && <p className="help">Indian mobile numbers need 10 digits starting with 6 to 9. The +91 prefix is optional.</p>}
        {field.type === "email" && <p className="help">Checks for a valid email address.</p>}
        {counted && <p className="help">This field counts seats. Change “Count by” under Capacity to edit its type or visibility.</p>}
      </div>
      <label>Visibility<select aria-label="Show only if field" className="input" value={field.condition?.fieldId ?? ""} disabled={counted}
        onChange={e => change({ condition: e.target.value ? {fieldId: e.target.value, equals: field.condition?.equals ?? "Yes"} : undefined })}>
        <option value="">Always show</option>
        {fields.filter(f => f !== field).map(f => <option key={f.id} value={f.id}>Show if {f.label}</option>)}
      </select></label>
      {field.condition && <label>Equals<input className="input" value={field.condition.equals}
        onChange={e => field.condition && change({ condition: {...field.condition, equals: e.target.value} })}/></label>}
    </div> : <p className="p-4">Add a field to edit its properties.</p>}
    <details className="border-t border-border p-4 space-y-3">
      <summary>Capacity · {form.limit != null ? seats + " left" : "Unlimited"}</summary>
      <label>Maximum registrations or seats
        <input type="number" min={1} step={1} placeholder="Unlimited" className="input" value={form.limit ?? ""} onChange={e => replaceForm({...form, limit: e.target.value === "" ? undefined : Number(e.target.value)})}/>
      </label>
      <label>Count by<select className="input" value={form.quantityFieldId ?? ""} onChange={e => replaceForm({...form, quantityFieldId: e.target.value || undefined})}>
        <option value="">One per response</option>
        {fields.filter(f => f.type === "number" && !f.condition).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select></label>
      <p className="help">For groups, select a number field. The fee stays per submission. Clear the limit to remove it.</p>
    </details>
  </div>;
}

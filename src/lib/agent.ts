import { FormDef, FormField, FieldType, slugify, uid } from "./types";

/**
 * Custom AI agent — local deterministic implementation.
 * Provider-ready: swap `generateFormFromPrompt` internals with a Gemini/OpenAI
 * structured-output call (AI_MODE=gemini|openai) returning the same schema;
 * `validateFormSchema` stays the safety gate either way.
 */

const BLOCKED = [
  /\bpassword\b/i, /\botp\b/i, /\bpin\b/i, /card number/i, /\bcvv\b/i,
  /bank account number/i, /net ?banking (password|login)/i, /upi pin/i,
];

export function safetyCheck(prompt: string): string | null {
  for (const re of BLOCKED) {
    if (re.test(prompt)) {
      return "Blocked for safety: forms must never collect passwords, OTPs, card PINs/CVV or banking credentials. Remove that field and try again.";
    }
  }
  return null;
}

function field(label: string, type: FieldType, required = true, extra: Partial<FormField> = {}): FormField {
  return { id: uid("f"), label, type, required, ...extra };
}

function amountFrom(prompt: string): number | null {
  const m = prompt.match(/(?:₹|rs\.?|inr|fee|fees|payment|pay|charge|amount)\D{0,12}(\d[\d,]*)/i)
    || prompt.match(/(\d[\d,]*)\s*(?:₹|rs|rupees|fee)/i);
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : null;
}

export function inferTitle(prompt: string): string {
  const p = prompt.toLowerCase();
  if (/admission|coaching|institute|class|batch/.test(p)) return "Coaching Admission Enquiry";
  if (/workshop|event|seminar|registration|ticket/.test(p)) return "Workshop Registration";
  if (/feedback|review|rating|survey/.test(p)) return "Feedback Form";
  if (/appointment|clinic|doctor|salon|booking/.test(p)) return "Appointment Booking";
  if (/job|hiring|resume|candidate|intern/.test(p)) return "Job Application";
  if (/order|shop|product/.test(p)) return "Order Form";
  if (/contact|enquiry|inquiry|lead/.test(p)) return "Contact Enquiry";
  return "My Form";
}

export function generateFormFromPrompt(prompt: string): { form: FormDef; notes: string[] } {
  const p = prompt.toLowerCase();
  const notes: string[] = [];
  const fields: FormField[] = [];
  const has = (...words: string[]) => words.some((w) => p.includes(w));

  const title = inferTitle(prompt);

  // Core identity fields (most Indian business forms need these)
  fields.push(field(has("student") ? "Student name" : "Full name", "text"));
  if (has("parent", "guardian")) fields.push(field("Parent / guardian name", "text", false));
  if (has("email", "mail") || !has("feedback")) fields.push(field("Email address", "email", has("email", "mail")));
  fields.push(field(has("parent") ? "Parent mobile number" : "Mobile number", "phone", true, { help: "10-digit Indian mobile number" }));

  if (has("class", "standard", "grade")) fields.push(field("Class", "dropdown", true, { options: ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12", "Dropper"] }));
  if (has("course", "subject", "subjects")) fields.push(field("Subjects / course", "checkboxes", true, { options: ["Maths", "Science", "English", "Social Science", "Hindi", "Computer Science"] }));
  if (has("batch", "timing", "slot")) fields.push(field("Preferred batch", "radio", true, { options: ["Morning", "Afternoon", "Evening"] }));
  if (has("school", "college")) fields.push(field("School / college name", "text", false));
  if (has("date of birth", "dob", "birth")) fields.push(field("Date of birth", "date"));
  if (has("age")) fields.push(field("Age", "number"));
  if (has("gender")) fields.push(field("Gender", "radio", false, { options: ["Female", "Male", "Other", "Prefer not to say"] }));
  if (has("address", "city", "location")) fields.push(field("Address / city", "longtext", false));
  if (has("date", "appointment", "booking", "workshop", "event")) fields.push(field("Preferred date", "date"));
  if (has("time", "appointment", "booking")) fields.push(field("Preferred time", "time"));
  if (has("rating", "feedback", "review", "experience", "satisfaction")) fields.push(field("How would you rate your experience?", "rating"));
  if (has("feedback", "suggestion", "comment", "message", "question")) fields.push(field("Your message / feedback", "longtext", false));
  if (has("resume", "cv", "document", "upload", "photo", "certificate", "marksheet")) fields.push(field(has("resume", "cv") ? "Upload resume" : "Upload document", "file", false, { help: "PDF or image, metadata stored in this local demo" }));
  if (has("experience", "job", "hiring", "intern")) fields.push(field("Years of experience", "number", false));
  if (has("company", "organisation", "organization", "business")) fields.push(field("Company / organisation", "text", false));
  if (has("quantity", "seats", "tickets", "members")) fields.push(field("Number of seats / quantity", "number"));
  if (has("hear about", "source", "reference")) fields.push(field("How did you hear about us?", "dropdown", false, { options: ["Google", "Instagram", "Friend / family", "WhatsApp", "Other"] }));

  const amount = amountFrom(prompt);
  if (amount || has("payment", "pay", "fee", "upi", "razorpay", "ticket price")) {
    fields.push(field("Registration fee", "payment", true, { amount: amount ?? 499, help: "Paid securely via Razorpay (simulated locally)" }));
    notes.push(`Added a ₹${amount ?? 499} Razorpay payment field (simulated in local mode).`);
  }
  if (has("consent", "agree", "terms", "permission")) {
    fields.push(field("I agree to be contacted about this enquiry", "consent"));
  } else if (title.includes("Admission") || title.includes("Registration")) {
    fields.push(field("I agree to be contacted about this enquiry", "consent"));
    notes.push("Added a contact-consent checkbox (good practice for admissions/registrations).");
  }

  const now = new Date().toISOString();
  const form: FormDef = {
    id: uid("form"),
    slug: `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    description: `Created by FormBanao AI from your instruction. Review the fields, then publish to start collecting responses.`,
    status: "draft",
    theme: "#6655D9",
    fields,
    createdAt: now,
    updatedAt: now,
    version: 1,
    destination: "sheets+dashboard",
  };
  notes.push(`Generated ${fields.length} fields as a validated JSON schema. Edit by chat or manually.`);
  return { form, notes };
}

export function validateFormSchema(form: FormDef): string[] {
  const errors: string[] = [];
  if (!form.title.trim()) errors.push("Title is required.");
  if (form.fields.length === 0) errors.push("Add at least one field.");
  const labels = new Set<string>();
  for (const f of form.fields) {
    if (!f.label.trim()) errors.push("Every field needs a label.");
    if (labels.has(f.label.toLowerCase())) errors.push(`Duplicate field label: ${f.label}`);
    labels.add(f.label.toLowerCase());
    if (["dropdown", "radio", "checkboxes"].includes(f.type) && (!f.options || f.options.filter(Boolean).length < 2))
      errors.push(`“${f.label}” needs at least 2 options.`);
    if (f.type === "payment" && (!f.amount || f.amount <= 0)) errors.push(`“${f.label}” needs a payment amount above ₹0.`);
    if (safetyCheck(f.label)) errors.push(`“${f.label}” looks like a credential field and is not allowed.`);
  }
  return errors;
}

const FIELD_KEYWORDS: [RegExp, string, FieldType][] = [
  [/parent.*(email|mail)/i, "Parent email", "email"],
  [/email|mail/i, "Email address", "email"],
  [/phone|mobile|whatsapp|contact number/i, "Mobile number", "phone"],
  [/date of birth|dob/i, "Date of birth", "date"],
  [/address|city/i, "Address / city", "longtext"],
  [/class/i, "Class", "dropdown"],
  [/subject|course/i, "Subjects / course", "checkboxes"],
  [/batch/i, "Preferred batch", "radio"],
  [/rating|rate/i, "Your rating", "rating"],
  [/resume|cv|document|upload|photo/i, "Upload document", "file"],
  [/age/i, "Age", "number"],
  [/date/i, "Preferred date", "date"],
  [/time/i, "Preferred time", "time"],
  [/consent|agree/i, "I agree to be contacted", "consent"],
  [/feedback|message|comment|suggestion/i, "Your message", "longtext"],
  [/name/i, "Full name", "text"],
];

export interface ChatEditResult { form: FormDef; reply: string; changed: boolean }

/** Chat editing: add/remove fields, required toggles, rename, theme. */
export function applyChatEdit(form: FormDef, instruction: string): ChatEditResult {
  const text = instruction.trim();
  const lower = text.toLowerCase();
  const blocked = safetyCheck(text);
  if (blocked) return { form, reply: blocked, changed: false };
  const next: FormDef = JSON.parse(JSON.stringify(form));
  const touch = () => { next.updatedAt = new Date().toISOString(); next.version += 1; };

  // Theme colours
  const colours: Record<string, string> = { purple: "#6655D9", navy: "#171A35", green: "#0E7C66", orange: "#B3541E", pink: "#9D2C5A", blue: "#1D6FB8" };
  if (/theme|colou?r/.test(lower)) {
    for (const [name, hex] of Object.entries(colours)) {
      if (lower.includes(name)) { next.theme = hex; touch(); return { form: next, reply: `Theme changed to ${name}.`, changed: true }; }
    }
  }
  // Rename title: rename to X / title X / call it X
  const rename = text.match(/(?:rename(?: it)? to|title(?: is)?|call it)\s+["']?(.+?)["']?$/i);
  if (rename) { next.title = rename[1].trim(); touch(); return { form: next, reply: `Title renamed to “${next.title}”.`, changed: true }; }

  // Remove field
  if (/^(remove|delete|hatao|nikalo)\b/.test(lower)) {
    const target = next.fields.find((f) => lower.includes(f.label.toLowerCase().split(" ")[0]) && f.label.length > 2)
      || next.fields.find((f) => FIELD_KEYWORDS.some(([re, label]) => re.test(lower) && f.label === label));
    if (target) {
      next.fields = next.fields.filter((f) => f.id !== target.id);
      touch();
      return { form: next, reply: `Removed “${target.label}”.`, changed: true };
    }
    return { form, reply: "I couldn't find that field. Try: “Remove address”.", changed: false };
  }

  // Required / optional
  if (/required|optional|mandatory|zaroori/.test(lower)) {
    const makeRequired = !/optional|not required/.test(lower);
    const target = next.fields.find((f) => FIELD_KEYWORDS.some(([re, label]) => re.test(lower) && f.label === label))
      || next.fields.find((f) => lower.includes(f.label.toLowerCase()));
    if (target) {
      target.required = makeRequired; touch();
      return { form: next, reply: `“${target.label}” is now ${makeRequired ? "required" : "optional"}.`, changed: true };
    }
    return { form, reply: "Which field? Try: “Make email required”.", changed: false };
  }

  // Add field (default verb, also Hinglish "add karo")
  if (/^(add|include|jodo|add karo)\b/.test(lower) || /add/.test(lower)) {
    for (const [re, label, type] of FIELD_KEYWORDS) {
      if (re.test(lower)) {
        if (next.fields.some((f) => f.label === label)) return { form, reply: `“${label}” is already on the form.`, changed: false };
        const extra: Partial<FormField> = {};
        if (type === "dropdown") extra.options = ["Class 9", "Class 10", "Class 11", "Class 12"];
        if (type === "checkboxes") extra.options = ["Maths", "Science", "English"];
        if (type === "radio") extra.options = ["Morning", "Evening"];
        next.fields.push(field(label, type, !/optional/.test(lower), extra));
        touch();
        return { form: next, reply: `Added “${label}”.`, changed: true };
      }
    }
    const custom = text.match(/add\s+(?:a\s+)?(.+?)(?:\s+field)?$/i);
    if (custom && custom[1].length > 1) {
      const label = custom[1].replace(/\bfield\b/i, "").trim().replace(/^\w/, (c) => c.toUpperCase());
      next.fields.push(field(label, "text", true));
      touch();
      return { form: next, reply: `Added “${label}” as a text field. Change its type in the builder if needed.`, changed: true };
    }
  }
  return { form, reply: "Try: “Add parent email”, “Remove address”, “Make phone required”, “Rename to Admission 2027”, or “Change theme to green”.", changed: false };
}

/** Validate one respondent submission. Returns fieldId -> error. */
export function validateAnswers(form: FormDef, answers: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of form.fields) {
    if (f.condition && answers[f.condition.fieldId] !== f.condition.equals) continue; // hidden
    const v = (answers[f.id] ?? "").trim();
    if (f.type === "payment") continue; // handled by checkout
    if (f.required && !v) { errors[f.id] = "This field is required."; continue; }
    if (!v) continue;
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.id] = "Enter a valid email address.";
    if (f.type === "phone" && !/^[6-9]\d{9}$/.test(v.replace(/[\s-]/g, "").replace(/^\+91/, "")))
      errors[f.id] = "Enter a valid 10-digit Indian mobile number.";
    if (f.type === "number" && Number.isNaN(Number(v))) errors[f.id] = "Enter a number.";
  }
  return errors;
}

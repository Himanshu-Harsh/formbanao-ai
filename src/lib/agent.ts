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

type Concept =
  | "parent" | "student" | "mobile" | "email" | "address" | "name"
  | "class" | "subject" | "fee" | "date" | "photo" | "batch"
  | "school" | "age" | "gender" | "rating" | "message" | "document"
  | "consent" | "time" | "course";

/** English + Hinglish (Roman Hindi) + Devanagari synonyms per field concept. */
const CONCEPT_PATTERNS: Record<Concept, RegExp> = {
  parent: /\b(parents?|guardians?|mata|pita|mata[-\s]?pita|abhivaavak|abhibhavak)\b|माता|पिता|अभिभावक|माता-पिता/,
  student: /\b(students?|vidyarthi|chhatra|bachcha|bachche)\b|विद्यार्थी|छात्र|बच्चा|बच्चे/,
  mobile: /\b(mobile|phone|whatsapp|contact number|cell)\b|मोबाइल|फोन|व्हाट्सएप/,
  email: /\b(e-?mail|mail)\b|ईमेल|मेल/,
  address: /\b(address|pata|city|location|shahar)\b|पता|शहर/,
  name: /\b(name|naam)\b|नाम/,
  class: /\b(class|standard|grade|kaksha)\b|कक्षा/,
  subject: /\b(subjects?|vishay)\b|विषय/,
  fee: /\b(fees?|shulk|payment|pay|amount|registration fee)\b|शुल्क|फीस|भुगतान/,
  date: /\b(date|tarikh|tareekh|dob|date of birth)\b|तारीख|जन्म/,
  photo: /\b(photo|tasveer|picture|image)\b|तस्वीर|फोटो/,
  batch: /\b(batch|timing|slot|samay)\b|बैच|समय/,
  school: /\b(school|college|vidyalaya)\b|स्कूल|कॉलेज|विद्यालय/,
  age: /\b(age|umar|umr)\b|उम्र|आयु/,
  gender: /\b(gender|ling)\b|लिंग/,
  rating: /\b(rating|rate|stars?)\b|रेटिंग/,
  message: /\b(feedback|message|comment|suggestion|sandesh|sujhav)\b|संदेश|सुझाव|प्रतिक्रिया/,
  document: /\b(resume|cv|document|upload|certificate|marksheet|dastavej)\b|दस्तावेज़|प्रमाणपत्र/,
  consent: /\b(consent|agree|terms|permission|anumati|sahmati)\b|सहमति|अनुमति/,
  time: /\b(time|samay)\b|समय/,
  course: /\b(course|pathyakram)\b|कोर्स|पाठ्यक्रम/,
};

function conceptsIn(text: string): Set<Concept> {
  const lower = text.toLowerCase();
  const found = new Set<Concept>();
  (Object.keys(CONCEPT_PATTERNS) as Concept[]).forEach((c) => {
    if (CONCEPT_PATTERNS[c].test(lower)) found.add(c);
  });
  // "number/नंबर" alone implies mobile in Indian form instructions.
  if (/\bnumber\b|नंबर|नम्बर/.test(lower) && !found.has("fee")) found.add("mobile");
  return found;
}

const FIELD_KEYWORDS: [RegExp, string, FieldType][] = [
  [/parent|guardian|mata|pita|माता|पिता|अभिभावक/i, "Parent / guardian name", "text"],
  [/email|mail|ईमेल/i, "Email address", "email"],
  [/phone|mobile|whatsapp|contact number|मोबाइल|फोन/i, "Mobile number", "phone"],
  [/date of birth|dob|जन्म/i, "Date of birth", "date"],
  [/address|city|pata|पता|शहर/i, "Address / city", "longtext"],
  [/class|kaksha|कक्षा/i, "Class", "dropdown"],
  [/subject|course|vishay|विषय|कोर्स/i, "Subjects / course", "checkboxes"],
  [/batch|बैच/i, "Preferred batch", "radio"],
  [/rating|rate|रेटिंग/i, "Your rating", "rating"],
  [/photo|tasveer|तस्वीर|फोटो/i, "Upload photo", "file"],
  [/resume|cv|document|upload|certificate|marksheet|दस्तावेज़/i, "Upload document", "file"],
  [/fee|fees|shulk|शुल्क|फीस/i, "Registration fee", "payment"],
  [/age|umar|उम्र/i, "Age", "number"],
  [/date|tarikh|तारीख/i, "Preferred date", "date"],
  [/time|samay|समय/i, "Preferred time", "time"],
  [/consent|agree|sahmati|सहमति/i, "I agree to be contacted", "consent"],
  [/feedback|message|comment|suggestion|sandesh|संदेश/i, "Your message", "longtext"],
  [/name|naam|नाम/i, "Full name", "text"],
];

/**
 * Best-matching fields for an instruction, by concept overlap.
 * "parents mobile number" -> {parent, mobile} matches "Parent mobile number"
 * exactly, not "Parent / guardian name" ({parent, name}).
 */
function matchFields(fields: FormField[], instruction: string): FormField[] {
  const wanted = conceptsIn(instruction);
  const lower = instruction.toLowerCase();
  const direct = fields.filter((f) => lower.includes(f.label.toLowerCase()));
  if (direct.length) return direct;
  if (!wanted.size) return [];
  let best = 0;
  const scored = fields.map((f) => {
    const have = conceptsIn(f.label);
    let score = 0;
    wanted.forEach((c) => { if (have.has(c)) score += 1; });
    // Penalise extra concepts: "pata" must prefer "Address / city" over
    // "Email address", and "mobile" prefers "Mobile number" over "Parent mobile number".
    const extra = [...have].filter((c) => !wanted.has(c)).length;
    score -= extra * 0.25;
    if (score > 0 && [...wanted].every((c) => have.has(c))) score += 0.5;
    best = Math.max(best, score);
    return { f, score };
  });
  if (best === 0) return [];
  return scored.filter((s) => s.score === best).map((s) => s.f);
}

const REMOVE_RE = /\b(remove|delete|hatao|hatado|hata do|hata|nikalo|nikal do|delete karo|remove karo|mitao|mita do)\b|हटा दो|हटाओ|हटा|निकाल दो|निकालो|डिलीट करो|डिलीट|मिटा दो/;
const ADD_RE = /\b(add|include|jodo|jod do|joddo|add karo|shamil karo|lagao|laga do)\b|जोड़ो|जोड़ दो|जोड़|शामिल करो|लगाओ|लगा दो/;
const SECTION_RE = /\b(section|group|hissa|wala hissa|sare|saare|sab|all|poora|pura)\b|सेक्शन|हिस्सा|सारे|सब|पूरे|पूरा/;

export interface ChatEditResult { form: FormDef; reply: string; changed: boolean }

/** Chat editing: add/remove fields, required toggles, rename, theme, publish. English + Hinglish + Hindi. */
export function applyChatEdit(form: FormDef, instruction: string): ChatEditResult {
  const text = instruction.trim();
  const lower = text.toLowerCase();
  const blocked = safetyCheck(text);
  if (blocked) return { form, reply: blocked, changed: false };
  const next: FormDef = JSON.parse(JSON.stringify(form));
  const touch = () => { next.updatedAt = new Date().toISOString(); next.version += 1; };

  // Publish / unpublish: publish karo, live karo, प्रकाशित करो / draft karo
  if (/\b(publish|live karo|publish karo)\b|प्रकाशित/.test(lower)) {
    const errors = validateFormSchema(next);
    if (errors.length) return { form, reply: `Can't publish yet: ${errors[0]}`, changed: false };
    next.status = "published"; touch();
    return { form: next, reply: "Form published. Respondent link is live.", changed: true };
  }
  if (/\b(unpublish|draft karo|draft)\b|ड्राफ्ट/.test(lower)) {
    next.status = "draft"; touch();
    return { form: next, reply: "Form moved back to draft.", changed: true };
  }

  // Theme colours: theme/rang badlo hara/neela/gulabi...
  const colours: Record<string, string> = {
    purple: "#6655D9", baingani: "#6655D9", "बैंगनी": "#6655D9",
    navy: "#171A35", green: "#0E7C66", hara: "#0E7C66", "हरा": "#0E7C66",
    orange: "#B3541E", narangi: "#B3541E", "नारंगी": "#B3541E",
    pink: "#9D2C5A", gulabi: "#9D2C5A", "गुलाबी": "#9D2C5A",
    blue: "#1D6FB8", neela: "#1D6FB8", "नीला": "#1D6FB8",
  };
  if (/theme|colou?r|rang|रंग|थीम/.test(lower)) {
    for (const [name, hex] of Object.entries(colours)) {
      if (lower.includes(name)) { next.theme = hex; touch(); return { form: next, reply: `Theme changed to ${name}.`, changed: true }; }
    }
  }
  // Rename title: rename to X / naam badlo X / नाम बदलो X / title X / call it X
  const rename = text.match(/(?:rename(?: it)?(?: karo)? to|rename karo|title(?: is)?|call it|naam badlo|naam badal do|title badlo|नाम बदलो|नाम बदल दो|शीर्षक बदलो)\s+["']?(.+?)["']?$/i);
  if (rename) { next.title = rename[1].trim(); touch(); return { form: next, reply: `Title renamed to “${next.title}”.`, changed: true }; }

  // Remove field(s) — verb may come before or after the field (Hinglish/Hindi order)
  if (REMOVE_RE.test(lower)) {
    const wanted = conceptsIn(lower);
    const isSection = SECTION_RE.test(lower);
    // Removing a parent/guardian section (or just "parents" with no specific
    // sub-field named) removes ALL parent/guardian fields.
    const specificSub = ["mobile", "email", "address", "name"].some((c) => wanted.has(c as Concept));
    if (wanted.has("parent") && (isSection || !specificSub)) {
      const targets = next.fields.filter((f) => conceptsIn(f.label).has("parent"));
      if (targets.length) {
        const ids = new Set(targets.map((f) => f.id));
        next.fields = next.fields.filter((f) => !ids.has(f.id));
        touch();
        return { form: next, reply: `Removed ${targets.map((f) => `“${f.label}”`).join(", ")}.`, changed: true };
      }
    }
    const matches = matchFields(next.fields, lower);
    if (matches.length) {
      const targets = isSection ? matches : [matches[0]];
      const ids = new Set(targets.map((f) => f.id));
      next.fields = next.fields.filter((f) => !ids.has(f.id));
      touch();
      return { form: next, reply: `Removed ${targets.map((f) => `“${f.label}”`).join(", ")}.`, changed: true };
    }
    return { form, reply: "I couldn't find that field. Try: “Remove address” or “Parents mobile number hata do”.", changed: false };
  }

  // Required / optional: required karo, zaroori karo, अनिवार्य करो, optional karo, zaroori nahi
  if (/required|optional|mandatory|zaroori|anivarya|वैकल्पिक|अनिवार्य|ज़रूरी|जरूरी/.test(lower)) {
    const makeRequired = !/optional|not required|zaroori nahi|जरूरी नहीं|ज़रूरी नहीं|वैकल्पिक/.test(lower);
    const matches = matchFields(next.fields, lower);
    if (matches.length) {
      const target = matches[0];
      target.required = makeRequired; touch();
      return { form: next, reply: `“${target.label}” is now ${makeRequired ? "required" : "optional"}.`, changed: true };
    }
    return { form, reply: "Which field? Try: “Make email required” or “Email zaroori karo”.", changed: false };
  }

  // Add field: add X / X jodo / X जोड़ो / add karo X
  if (ADD_RE.test(lower)) {
    const wanted = conceptsIn(lower);
    // Parent-specific additions keep the parent qualifier.
    const labelFor = (): [string, FieldType] | null => {
      if (wanted.has("parent") && wanted.has("email")) return ["Parent email", "email"];
      if (wanted.has("parent") && wanted.has("mobile")) return ["Parent mobile number", "phone"];
      if (wanted.has("parent")) return ["Parent / guardian name", "text"];
      if (wanted.has("student") && wanted.has("name")) return ["Student name", "text"];
      for (const [re, label, type] of FIELD_KEYWORDS) if (re.test(lower)) return [label, type];
      return null;
    };
    const found = labelFor();
    if (found) {
      const [label, type] = found;
      if (next.fields.some((f) => f.label === label)) return { form, reply: `“${label}” is already on the form.`, changed: false };
      const extra: Partial<FormField> = {};
      if (type === "dropdown") extra.options = ["Class 9", "Class 10", "Class 11", "Class 12"];
      if (type === "checkboxes") extra.options = ["Maths", "Science", "English"];
      if (type === "radio") extra.options = ["Morning", "Evening"];
      if (type === "payment") extra.amount = amountFrom(lower) ?? 499;
      next.fields.push(field(label, type, !/optional|वैकल्पिक/.test(lower), extra));
      touch();
      return { form: next, reply: `Added “${label}”.`, changed: true };
    }
    const custom = text
      .replace(/^(add|include|jodo|add karo|shamil karo)\s+(a\s+)?/i, "")
      .replace(/\s+(jodo|jod do|add karo|shamil karo|जोड़ो|जोड़ दो|शामिल करो)\s*$/i, "")
      .replace(/\bfield\b/i, "")
      .trim();
    if (custom.length > 1 && custom.toLowerCase() !== lower) {
      const label = custom.replace(/^\w/, (c) => c.toUpperCase());
      next.fields.push(field(label, "text", true));
      touch();
      return { form: next, reply: `Added “${label}” as a text field. Change its type in the builder if needed.`, changed: true };
    }
  }
  return { form, reply: "Try: “Add parent email”, “Remove address”, “Parents mobile number hata do”, “Email zaroori karo”, “Naam badlo Admission 2027”, or “Rang badlo hara”.", changed: false };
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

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
  const m = prompt.match(/(?:₹|\b(?:rs|inr|fees?|payment|pay|charge|amount)\b)\D{0,12}(\d[\d,]*)/i)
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
  if (/\bage\b/.test(p)) fields.push(field("Age", "number"));
  if (has("gender")) fields.push(field("Gender", "radio", false, { options: ["Female", "Male", "Other", "Prefer not to say"] }));
  if (has("address", "city", "location")) fields.push(field("Address / city", "longtext", false));
  if (has("date", "appointment", "booking", "workshop", "event")) fields.push(field("Preferred date", "date"));
  if (has("time", "appointment", "booking")) fields.push(field("Preferred time", "time"));
  if (has("rating", "feedback", "review", "satisfaction") || (has("experience") && !has("job", "hiring", "resume", "candidate", "years"))) fields.push(field("How would you rate your experience?", "rating"));
  if (has("feedback", "suggestion", "comment", "message", "question")) fields.push(field("Your message / feedback", "longtext", false));
  if (has("resume", "cv", "document", "upload", "photo", "certificate", "marksheet")) fields.push(field(has("resume", "cv") ? "Upload resume" : "Upload document", "file", false, { help: "PDF or image, metadata stored in this local demo" }));
  if (has("years of experience", "job", "hiring", "intern")) fields.push(field("Years of experience", "number", false));
  if (has("company", "organisation", "organization", "business")) fields.push(field("Company / organisation", "text", false));
  if (has("quantity", "seats", "tickets", "members")) fields.push(field("Number of seats / quantity", "number"));
  if (has("hear about", "source", "reference")) fields.push(field("How did you hear about us?", "dropdown", false, { options: ["Google", "Instagram", "Friend / family", "WhatsApp", "Other"] }));

  const amount = amountFrom(prompt);
  if (amount || /\b(payment|pay|fees?|upi|razorpay|ticket price)\b/.test(p)) {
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
    description: "",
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
  if (!form || typeof form.title !== "string" || !Array.isArray(form.fields) || form.fields.some(f => !f || typeof f.label !== "string" || (f.options != null && !Array.isArray(f.options)))) return ["Invalid form."];
  if (!form.title.trim()) errors.push("Title is required.");
  if (form.fields.length === 0) errors.push("Add at least one field.");
  if (form.fields.filter(f => f.type === "payment").length > 1) errors.push("Use one payment field per form.");
  if (form.limit !== undefined && (!Number.isSafeInteger(form.limit) || form.limit < 1)) errors.push("Enter a positive whole number for capacity.");
  if (form.limit && form.quantityFieldId && !form.fields.some(f => f.id === form.quantityFieldId && f.type === "number" && !f.condition))
    errors.push("Select an always-visible number field for seats.");
  const labels = new Set<string>();
  for (const f of form.fields) {
    if (f.condition && !form.fields.some(parent => parent.id === f.condition?.fieldId)) errors.push(`Check the visibility rule for “${f.label}”.`);
    if (!f.label.trim()) errors.push("Every field needs a label.");
    if (labels.has(f.label.toLowerCase())) errors.push(`Duplicate field label: ${f.label}`);
    labels.add(f.label.toLowerCase());
    if (["dropdown", "radio", "checkboxes"].includes(f.type) && (!f.options || f.options.some(o => typeof o !== "string" || !o.trim()) || new Set(f.options).size < 2))
      errors.push(`“${f.label}” needs at least 2 options.`);
    if (f.type === "payment" && (!f.amount || !Number.isFinite(f.amount) || f.amount <= 0)) errors.push(`“${f.label}” needs a payment amount above ₹0.`);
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

const CHOICE_TYPES: FieldType[] = ["dropdown", "radio", "checkboxes"];
const CHANGE_RE = /\b(change|badlo|badal do|badlao|change karo|update karo|edit karo)\b|बदलो|बदल दो|बदलाव/;
const cleanOption = (raw: string) => raw.trim().replace(/^["'“”]+|["'“”]+$/g, "").replace(/\s+/g, " ")
  .split(" ").map((w) => /^(class|maths|science|english|hindi|physics|chemistry|biology|morning|afternoon|evening|night)$/i.test(w)
    ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(" ");
const quotedText = (text: string) => text.match(/["'“](.+?)["'”]/)?.[1]?.trim() || null;
function findOption(fields: FormField[], lower: string): { field: FormField; option: string } | null {
  let best: { field: FormField; option: string } | null = null;
  for (const f of fields) for (const option of f.options ?? []) {
    if (lower.includes(option.toLowerCase()) && (!best || option.length > best.option.length)) best = { field: f, option };
  }
  return best;
}
function choiceClarify(f: FormField): string {
  const opts = (f.options ?? []).join(", ") || "koi option nahi";
  const first = f.options?.[0] ?? "Maths";
  return `“${f.label}” me kya change karna hai? Abhi options hain: ${opts}. ` +
    `Try: “${f.label.split("/")[0].trim()} me Physics jodo”, “${first} hata do”, ya “${f.label.split("/")[0].trim()} ko Maths, Physics, Chemistry kar do”.`;
}
function smartFallback(form: FormDef, instruction: string): string {
  const choice = form.fields.find((f) => CHOICE_TYPES.includes(f.type));
  const examples: string[] = [];
  if (choice) examples.push(`“${choice.label.split("/")[0].trim()} me Physics jodo”`);
  const contact = form.fields.find((f) => ["email", "phone"].includes(f.type));
  if (contact) examples.push(`“${contact.label} zaroori karo”`);
  const fee = form.fields.find((f) => f.type === "payment");
  examples.push(fee ? `“Registration fee 750 karo”` : `“Address jodo”`);
  return `Samajh nahi aaya ki “${instruction}” se kya change karun — koi change nahi kiya. ` +
    `Form me abhi ye fields hain: ${form.fields.map((f) => f.label).join(", ")}. Try: ${examples.slice(0, 3).join(", ")}.`;
}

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
    return { form: next, reply: "Form published in this browser.", changed: true };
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

  // Description: form ka description badlo ... / विवरण बदलो ...
  if (/description|vivaran|विवरण/.test(lower)) {
    const value = quotedText(text) || text.replace(/^.*?(?:description|vivaran|विवरण)\s*(?:badlo|badal do|change karo|change|karo|ko|:)?\s*/i, "").trim();
    if (!value || /^(badlo|change karo|karo)$/i.test(value))
      return { form, reply: `Description kya rakhu? Abhi hai: “${next.description}”. Try: “Description badlo Admission open hai, jaldi apply karo”.`, changed: false };
    next.description = value; touch();
    return { form: next, reply: `Description updated: “${value}”.`, changed: true };
  }

  // Placeholder / help text with quoted (or trailing) value
  if (/placeholder|help text|madad text|नीचे.*लिखो/.test(lower)) {
    const isHelp = /help text|madad|नीचे/.test(lower);
    const value = quotedText(text) || text.split(/\b(?:karo|likho|jodo)\b/i).pop()?.trim();
    const matches = matchFields(next.fields, lower.replace(/placeholder|help text/g, ""));
    if (!matches.length) return { form, reply: `Kis field ka ${isHelp ? "help text" : "placeholder"}? Try: “Student name ka placeholder 'Apna naam likho' karo”.`, changed: false };
    if (!value) return { form, reply: `“${matches[0].label}” ke liye kya likhu? Try: “${matches[0].label} ka placeholder 'Yahan likho' karo”.`, changed: false };
    if (isHelp) matches[0].help = value; else matches[0].placeholder = value;
    touch();
    return { form: next, reply: `“${matches[0].label}” ka ${isHelp ? "help text" : "placeholder"} set kiya: “${value}”.`, changed: true };
  }

  // Fee amount: registration fee 1000 karo / fee badha ke 750 kar do
  if (conceptsIn(lower).has("fee") && !ADD_RE.test(lower)) {
    const amount = amountFrom(lower) ?? (lower.match(/(\d[\d,]*)/) ? parseInt(lower.match(/(\d[\d,]*)/)![1].replace(/,/g, ""), 10) : null);
    if (amount && amount > 0) {
      let pay = next.fields.find((f) => f.type === "payment");
      if (!pay) { pay = field("Registration fee", "payment", true, { amount, help: "Paid securely via Razorpay (simulated locally)" }); next.fields.push(pay); }
      else pay.amount = amount;
      touch();
      return { form: next, reply: `“${pay.label}” ₹${amount} kar diya.`, changed: true };
    }
    if (CHANGE_RE.test(lower)) {
      const pay = next.fields.find((f) => f.type === "payment");
      return { form, reply: `Fee kitni rakhu? Abhi ${pay?.amount ? `₹${pay.amount}` : "koi fee field nahi"} hai. Try: “Registration fee 750 karo”.`, changed: false };
    }
  }

  // Duplicate field: email duplicate karo / copy karo
  if (/\b(duplicate|copy karo|copy|nakal)\b|कॉपी/.test(lower)) {
    const matches = matchFields(next.fields, lower.replace(/duplicate|copy karo|copy|nakal/g, ""));
    if (!matches.length) return { form, reply: `Kis field ko duplicate karun? Fields: ${next.fields.map((f) => f.label).join(", ")}.`, changed: false };
    const src = matches[0];
    const copy: FormField = JSON.parse(JSON.stringify(src));
    copy.id = uid("f"); copy.label = `${src.label} (copy)`;
    next.fields.splice(next.fields.indexOf(src) + 1, 0, copy); touch();
    return { form: next, reply: `“${src.label}” duplicate kiya as “${copy.label}”.`, changed: true };
  }

  // Reorder: email ko upar/neeche karo; class ko student name ke baad lao
  if (/\b(upar|neeche|niche|up|down|baad|pehle|after|before)\b|ऊपर|नीचे|बाद|पहले/.test(lower) && /\b(karo|lao|le jao|move|rakho)\b|करो|लाओ|रखो/.test(lower)) {
    const mentions = next.fields.map((f) => {
      const labelAt = lower.indexOf(f.label.toLowerCase());
      const conceptAt = [...conceptsIn(f.label)].map((c) => {
        const m = lower.match(CONCEPT_PATTERNS[c]); return m?.index ?? -1;
      }).filter((i) => i >= 0);
      return { f, at: labelAt >= 0 ? labelAt : conceptAt.length ? Math.min(...conceptAt) : -1 };
    }).filter((m) => m.at >= 0).sort((a, b) => a.at - b.at);
    const src = mentions[0]?.f;
    if (!src) return { form, reply: `Kis field ko move karun? Try: “Email ko upar karo” ya “Class ko student name ke baad lao”.`, changed: false };
    const from = next.fields.indexOf(src);
    const target = mentions.find((m) => m.f.id !== src.id)?.f;
    next.fields.splice(from, 1);
    if (target && /baad|after|बाद/.test(lower)) next.fields.splice(next.fields.indexOf(target) + 1, 0, src);
    else if (target && /pehle|before|पहले/.test(lower)) next.fields.splice(next.fields.indexOf(target), 0, src);
    else if (/upar|up|ऊपर/.test(lower)) next.fields.splice(Math.max(0, from - 1), 0, src);
    else next.fields.splice(Math.min(next.fields.length, from + 1), 0, src);
    touch();
    return { form: next, reply: `“${src.label}” move kar diya. Naya order: ${next.fields.map((f) => f.label).join(" → ")}.`, changed: true };
  }

  // Change field type: email ko short text karo, class ko radio karo
  const TYPE_WORDS: [RegExp, FieldType, string][] = [
    [/short text|chhota text|छोटा टेक्स्ट/, "text", "Short text"],
    [/long text|bada text|paragraph|लंबा टेक्स्ट/, "longtext", "Long text"],
    [/dropdown|drop down|ड्रॉपडाउन/, "dropdown", "Dropdown"],
    [/radio|single choice|ek choice|रेडियो/, "radio", "Single choice"],
    [/checkbox|multiple choice|multi choice|चेकबॉक्स/, "checkboxes", "Multiple choice"],
    [/number field|sirf number|नंबर फील्ड/, "number", "Number"],
    [/date field|tarikh field|तारीख फील्ड/, "date", "Date"],
    [/yes ?\/? ?no|haan nahi|हाँ नहीं/, "yesno", "Yes / No"],
    [/rating|star|रेटिंग/, "rating", "Rating"],
    [/file upload|upload field|फाइल/, "file", "File upload"],
  ];
  const typeHit = TYPE_WORDS.find(([re]) => re.test(lower));
  if (typeHit && /\b(karo|kar do|banao|change|badlo)\b|करो|बनाओ|बदलो/.test(lower)) {
    const cleaned = lower.replace(typeHit[0], "").replace(/\bfield\b/g, "");
    const matches = matchFields(next.fields, cleaned);
    if (!matches.length) return { form, reply: `Kis field ko ${typeHit[2]} karun? Try: “Class ko dropdown karo”.`, changed: false };
    const target = matches[0];
    target.type = typeHit[1];
    if (CHOICE_TYPES.includes(target.type) && (!target.options || target.options.length < 2))
      target.options = target.label.toLowerCase().includes("class") ? ["Class 9", "Class 10", "Class 11", "Class 12"] : ["Option 1", "Option 2"];
    touch();
    return { form: next, reply: `“${target.label}” ko ${typeHit[2]} kar diya.`, changed: true };
  }

  // Rename an option: Maths ko Mathematics karo / Maths ka naam Mathematics karo
  const optHit = findOption(next.fields, lower);
  if (optHit && /\b(karo|kar do|badlo|rename)\b|करो|बदलो/.test(lower) && !REMOVE_RE.test(lower) && !ADD_RE.test(lower)) {
    const after = text.slice(lower.indexOf(optHit.option.toLowerCase()) + optHit.option.length)
      .replace(/^\s*(ka naam|ko|se)?\s*/i, "").replace(/\s*(karo|kar do|badlo|rename karo|करो|बदलो)\s*$/i, "").trim();
    const isSetList = after.includes(",");
    if (after && !isSetList && !CHANGE_RE.test(after.toLowerCase())) {
      const newName = cleanOption(after);
      optHit.field.options = (optHit.field.options ?? []).map((o) => (o === optHit.option ? newName : o));
      touch();
      return { form: next, reply: `“${optHit.field.label}” me “${optHit.option}” ko “${newName}” kar diya. Options: ${optHit.field.options.join(", ")}.`, changed: true };
    }
  }

  // Set whole option list: subjects ko Maths, Physics, Chemistry kar do
  if (CHANGE_RE.test(lower) || /\b(kar do|set karo|set kar do)\b|कर दो/.test(lower)) {
    const matches = matchFields(next.fields, lower);
    const choice = matches.find((f) => CHOICE_TYPES.includes(f.type));
    if (choice) {
      const listPart = text.replace(/^.*?\b(?:ko|me|mein|में)\b/i, "")
        .replace(/\s*(kar do|set karo|set kar do|badlo|change karo|change|कर दो|बदलो)\s*$/i, "").trim();
      const options = listPart.split(/,| aur | and | और /i).map(cleanOption).filter((o) => o.length > 0 && !CHANGE_RE.test(o.toLowerCase()));
      if (options.length >= 2 && listPart.includes(",")) {
        choice.options = [...new Set(options)]; touch();
        return { form: next, reply: `“${choice.label}” ke options set kar diye: ${choice.options.join(", ")}.`, changed: true };
      }
      // Vague change on a choice field: clarify with current options (screenshot case)
      return { form, reply: choiceClarify(choice), changed: false };
    }
    if (matches.length) {
      const f = matches[0];
      return { form, reply: `“${f.label}” me kya change karna hai? Try: “${f.label} zaroori karo”, “${f.label} ko short text karo”, ya “${f.label} hata do”.`, changed: false };
    }
  }

  // Add an option: subjects me Physics jodo / batch me Night jodo / class me Class 9 jodo
  if (ADD_RE.test(lower)) {
    const matches = matchFields(next.fields, lower);
    const choice = matches.find((f) => CHOICE_TYPES.includes(f.type));
    if (choice && /\b(me|mein|ko)\b|में/.test(lower)) {
      let value = text
        .replace(new RegExp(choice.label.split("/")[0].trim(), "ig"), "")
        .replace(/\b(subjects?|vishay|course|batch|class|kaksha|preferred|options?|me|mein|ko|jodo|jod do|add karo|add|shamil karo|include)\b/gi, "")
        .replace(/विषय|बैच|कक्षा|में|जोड़ो|जोड़ दो|शामिल करो/g, "")
        .replace(/\s+/g, " ").trim();
      if (/^\d+$/.test(value) && /class/i.test(choice.label)) value = `Class ${value}`;
      value = cleanOption(value);
      if (!value) return { form, reply: choiceClarify(choice), changed: false };
      choice.options = choice.options ?? [];
      if (choice.options.some((o) => o.toLowerCase() === value.toLowerCase()))
        return { form, reply: `“${value}” pehle se “${choice.label}” me hai. Options: ${choice.options.join(", ")}.`, changed: false };
      choice.options.push(value); touch();
      return { form: next, reply: `“${choice.label}” me “${value}” jod diya. Options: ${choice.options.join(", ")}.`, changed: true };
    }
  }

  // Remove an option (not the field): Hindi hata do / subjects me se Hindi nikal do
  if (REMOVE_RE.test(lower) && optHit && !SECTION_RE.test(lower)) {
    const { field: f, option } = optHit;
    if ((f.options ?? []).length <= 2)
      return { form, reply: `“${f.label}” me sirf ${(f.options ?? []).length} options hain, “${option}” hatane se form invalid ho jayega. Pehle ek option jodo: “${f.label.split("/")[0].trim()} me Physics jodo”.`, changed: false };
    f.options = (f.options ?? []).filter((o) => o !== option); touch();
    return { form: next, reply: `“${f.label}” se “${option}” hata diya. Options: ${f.options.join(", ")}.`, changed: true };
  }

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
    return { form, reply: `Ye field nahi mila, koi change nahi kiya. ${smartFallback(next, text)}`, changed: false };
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
    return { form, reply: `Kis field ko ${makeRequired ? "required" : "optional"} karun? Fields: ${next.fields.map((f) => f.label).join(", ")}. Try: “Email zaroori karo”.`, changed: false };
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
  return { form, reply: smartFallback(next, text), changed: false };
}

export function visibleFields(form: FormDef, answers: Record<string, string>) {
  return form.fields.filter(field => {
    const seen = new Set<string>();
    let current = field;
    while (current.condition) {
      const { fieldId, equals } = current.condition;
      const parent = form.fields.find(f => f.id === fieldId);
      if (!parent || seen.has(fieldId) || answers[fieldId] !== equals) return false;
      seen.add(fieldId);
      current = parent;
    }
    return true;
  });
}

/** Validate one respondent submission. Returns fieldId -> error. */
export function validateAnswers(form: FormDef, answers: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of visibleFields(form, answers)) {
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

import { FormDef, FormField, FieldType, FormStyle, slugify, uid } from "./types";
import { FORM_STYLE_PRESETS, getFormPreset } from "./themes";
import { retrieveNicheContext } from "./nicheRag";

/**
 * Custom AI agent — local deterministic implementation + shared validation.
 * Gemini uses the same schema + validation gate; when offline or unconfigured,
 * this parser handles English, Hinglish, and Devanagari including spoken Hindi
 * numbers, tiered pricing, conditional logic, capacity, and theme templates.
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

const DEVANAGARI_DIGITS = "०१२३४५६७८९";
const HINDI_WORDS: Record<string, number> = {
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6,
  "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "ग्यारह": 11, "बारह": 12, "पंद्रह": 15,
  "बीस": 20, "पच्चीस": 25, "तीस": 30, "चालीस": 40, "पचास": 50, "साठ": 60,
  "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhah: 6, saat: 7,
  aath: 8, nau: 9, das: 10, bees: 20, pachaas: 50,
};

function parseHindiToken(tok: string): number | null {
  const clean = tok.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  return HINDI_WORDS[clean] ?? null;
}

/**
 * Normalizes Devanagari digits and spoken Hindi number expressions into Arabic numerals
 * (e.g. "साढ़े 700" -> "750", "साढ़े सात सौ" -> "750", "ढाई सौ" -> "250", "डेढ़ हजार" -> "1500").
 */
export function normalizeHindiNumbers(input: string): string {
  let text = input.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
  // Voice-STT restart fix: "विद विदाउट" / "with without" -> "विदाउट" / "without"
  text = text.replace(/विद\s+विदाउट/g, "विदाउट").replace(/\bwith\s+without\b/gi, "without");

  // Spoken Hindi word + scale: "सात सौ" -> 700, "दो हजार" -> 2000
  const numTok = "([\\d]+|एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ|दस|ग्यारह|बारह|पंद्रह|बीस|पच्चीस|तीस|चालीस|पचास|साठ|सत्तर|अस्सी|नब्बे|ek|do|teen|char|paanch|panch|chhah|saat|aath|nau|das|bees|pachaas)";
  const scaleMod = "(सा[धढ]़?े|sadhe|saadhe|सवा|sava|पौने|paune)";

  // 1. Fixed fractions: डेढ़ (1.5) & ढाई (2.5) with optional सौ / हजार
  text = text.replace(/(डेढ़|डेढ|dedh)\s*(सौ|sau|हजार|हज़ार|hazaar|hajar|hazar)?/gi, (_, __, sc?: string) => {
    if (!sc) return "1.5";
    return /सौ|sau/i.test(sc) ? "150" : "1500";
  });
  text = text.replace(/(ढाई|dhai)\s*(सौ|sau|हजार|हज़ार|hazaar|hajar|hazar)?/gi, (_, __, sc?: string) => {
    if (!sc) return "2.5";
    return /सौ|sau/i.test(sc) ? "250" : "2500";
  });

  // 2. Modifier + number + optional scale ("साढ़े सात सौ" -> 750, "साढ़े 700" -> 750)
  text = text.replace(
    new RegExp(`${scaleMod}\\s+${numTok}(?:\\s+(सौ|sau|हजार|हज़ार|hazaar|hajar|hazar))?`, "gi"),
    (full, mod: string, rawNum: string, scale?: string) => {
      const base = parseHindiToken(rawNum);
      if (base === null) return full;
      const delta = /सवा|sava/i.test(mod) ? 0.25 : /पौने|paune/i.test(mod) ? -0.25 : 0.5;
      if (scale) {
        const mult = /सौ|sau/i.test(scale) ? 100 : 1000;
        return String(Math.round((base + delta) * mult));
      }
      if (base >= 1000 && base % 1000 === 0) return String(Math.round(base + delta * 1000));
      if (base >= 100 && base % 100 === 0) return String(Math.round(base + delta * 100));
      return String(base + delta);
    }
  );

  // 3. Plain Hindi word + scale ("पांच सौ" -> 500, "दो हजार" / "do hazar" -> 2000)
  text = text.replace(
    new RegExp(`${numTok}\\s+(सौ|sau|हजार|हज़ार|hazaar|hajar|hazar)`, "gi"),
    (full, rawNum: string, scale: string) => {
      const base = parseHindiToken(rawNum);
      if (base === null) return full;
      return String(base * (/सौ|sau/i.test(scale) ? 100 : 1000));
    }
  );

  return text;
}

function amountFrom(prompt: string): number | null {
  const norm = normalizeHindiNumbers(prompt);
  const m = norm.match(/(?:₹|\b(?:rs|inr|fees?|payment|pay|charge|amount)\b)\D{0,12}(\d[\d,]*)/i)
    || norm.match(/(\d[\d,]*)\s*(?:₹|rs|rupees|fee|पेमेंट|रुपये|रुपए)/i);
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : null;
}

export interface TierOption { label: string; price: number; hasMerch?: boolean }

function cleanTierDescriptor(raw: string): { label: string; hasMerch: boolean } | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  if (/विदाउट\s*हुडी|without\s*hoodie|no\s*hoodie|bina\s*hoodie|बिना\s*हुडी/.test(t))
    return { label: "Without Hoodie", hasMerch: false };
  if (/विद\s*हुडी|with\s*hoodie|hoodie|हुडी/.test(t))
    return { label: "With Hoodie", hasMerch: true };
  if (/without\s*t-?shirt|no\s*t-?shirt|bina\s*t-?shirt|विदाउट\s*टी-?शर्ट|बिना\s*टी-?शर्ट/.test(t))
    return { label: "Without T-shirt", hasMerch: false };
  if (/with\s*t-?shirt|t-?shirt|tee|टी-?शर्ट/.test(t))
    return { label: "With T-shirt", hasMerch: true };
  if (/early\s*bird/.test(t)) return { label: "Early Bird", hasMerch: false };
  if (/vip|premium/.test(t)) return { label: "VIP Pass", hasMerch: false };
  if (/regular|standard|general|normal|entry\s*only|only\s*entry/.test(t)) return { label: "Standard Pass", hasMerch: false };
  if (/couple/.test(t)) return { label: "Couple Pass", hasMerch: false };
  if (/single|solo|individual/.test(t)) return { label: "Single Pass", hasMerch: false };
  if (/with\s*lunch|lunch/.test(t)) return { label: "With Lunch", hasMerch: false };
  if (/with\s*dinner|dinner/.test(t)) return { label: "With Dinner", hasMerch: false };
  const cleaned = raw
    .replace(/\b(aur|and|or|for|with|from|rs|inr|rupees|fee|payment|pay|price|lena|hai|karo|rakhna|rakho|sabse)\b/gi, " ")
    .replace(/और|या|के लिए|से|में|हम|सबसे|पेमेंट|लेना|है|रुपये|रुपए|₹/g, " ")
    .replace(/[.,:;!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 36) return null;
  return {
    label: cleaned.replace(/^\w/, (c) => c.toUpperCase()),
    hasMerch: /hoodie|t-?shirt|jersey|kit|merch|हुडी|टी-?शर्ट/i.test(cleaned),
  };
}

/**
 * Extracts multi-tier pricing pairs such as:
 * - "400 without hoodie and 750 with hoodie"
 * - "400 विदाउट हुडी और 750 विद हुडी"
 * - "₹300 early bird, ₹500 regular, ₹900 VIP"
 */
export function extractTieredPricing(prompt: string): TierOption[] {
  const norm = normalizeHindiNumbers(prompt);
  const tiers: TierOption[] = [];
  const seenLabels = new Set<string>();
  const numRe = /(?:₹|rs\.?|inr)?\s*(\d{2,6}(?:,\d{3})*)\s*(?:₹|rs\.?|inr|rupees|\/-)?/gi;
  const matches = [...norm.matchAll(numRe)].map((m) => ({
    price: parseInt(m[1].replace(/,/g, ""), 10),
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  })).filter((m) => m.price >= 10 && m.price <= 500000);

  if (matches.length < 2) return [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const prevEnd = i === 0 ? Math.max(0, cur.start - 40) : matches[i - 1].end;
    const nextStart = i === matches.length - 1 ? Math.min(norm.length, cur.end + 48) : matches[i + 1].start;
    const afterSlice = norm.slice(cur.end, nextStart);
    const beforeSlice = norm.slice(prevEnd, cur.start);
    const parsed = cleanTierDescriptor(afterSlice) ?? cleanTierDescriptor(beforeSlice);
    if (!parsed) continue;
    const formatted = `${parsed.label} (₹${cur.price})`;
    if (seenLabels.has(parsed.label.toLowerCase())) continue;
    seenLabels.add(parsed.label.toLowerCase());
    tiers.push({ label: formatted, price: cur.price, hasMerch: parsed.hasMerch });
  }
  return tiers.length >= 2 ? tiers : [];
}

export interface PerItemPricing { unit: string; price: number }

function normalizeUnitNoun(raw: string): string {
  const t = raw.toLowerCase();
  if (/subject|सब्जेक्ट|विषय/.test(t)) return "subject";
  if (/paper|पेपर/.test(t)) return "paper";
  if (/course|कोर्स/.test(t)) return "course";
  if (/seat|सीट/.test(t)) return "seat";
  if (/ticket|टिकट/.test(t)) return "ticket";
  return "item";
}

/**
 * Extracts per-unit pricing such as:
 * - "एक सब्जेक्ट का चार्ज होगा 2,000 रुपए"
 * - "har ek subject do hazar rupaye ka hai"
 * - "₹500 per ticket" / "2000 per subject"
 */
export function extractPerItemPricing(prompt: string): PerItemPricing | null {
  const norm = normalizeHindiNumbers(prompt);
  const unitPat = "(subjects?|papers?|courses?|seats?|tickets?|items?|सब्जेक्ट|पेपर|विषय|कोर्स|सीट|टिकट)";
  const quantPat = "(?:per|each|every|har\\s*ek|har|ek|1|प्रत्येक|प्रति|हर\\s*एक|हर|एक)";
  const pricePat = "(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*)\\s*(?:₹|rs\\.?|inr|rupees|rupaye|रुपये|रुपए|\\/-)?";

  const m1 = norm.match(new RegExp(`${quantPat}\\s+${unitPat}[^\\d]{0,36}${pricePat}`, "i"));
  if (m1) {
    const price = parseInt(m1[2].replace(/,/g, ""), 10);
    if (price > 0) return { unit: normalizeUnitNoun(m1[1]), price };
  }
  const m2 = norm.match(new RegExp(`${pricePat}\\s*(?:per|each|har\\s*ek|har|प्रति)\\s+${unitPat}`, "i"));
  if (m2) {
    const price = parseInt(m2[1].replace(/,/g, ""), 10);
    if (price > 0) return { unit: normalizeUnitNoun(m2[2]), price };
  }
  return null;
}

function extractInstitutionPrefix(prompt: string): string | null {
  const en = prompt.match(/\b(?:at|for|in|from)\s+([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,3}\s+(?:University|College|Institute|Academy|School|Classes))\b/);
  if (en) return en[1].trim();
  if (/शोबित\s*यूनिवर्सिटी|shobhit\s*university/i.test(prompt)) return "Shobhit University";
  const hi = prompt.match(/([\u0900-\u097F]+(?:\s+[\u0900-\u097F]+)?\s+(?:यूनिवर्सिटी|कॉलेज|इंस्टिट्यूट|स्कूल))/);
  if (hi) return hi[1].trim();
  return null;
}

export function inferTitle(prompt: string): string {
  const p = prompt.toLowerCase();
  const org = extractInstitutionPrefix(prompt);
  if (/back\s*paper|re-?exam|supplementary|backlog|reappear|carry\s*over|बैक\s*पेपर|बैक\s*सबमिशन|बैक\s*फॉर्म|बैक\s*देना|\bबैक\b/.test(p))
    return org ? `${org} Back Paper Submission` : "Back Paper Submission Form";
  if (/farewell|फेयरवेल|विदाई/.test(p)) return org ? `${org} Farewell Registration` : "College Farewell Registration";
  if (/fest|festival|cultural|annual day|utsav|उत्सव|फेस्ट/.test(p)) return org ? `${org} Fest Registration` : "College Fest Registration";
  if (/hackathon|tech|coding|quiz|competition|प्रतियोगिता/.test(p)) return org ? `${org} Event Registration` : "Tech Event Registration";
  if (/trip|picnic|tour|excursion|यात्रा/.test(p)) return "Trip Registration";
  if (/tournament|sports|cricket|football|badminton|टूर्नामेंट/.test(p)) return "Sports Tournament Registration";
  if (/admission|coaching|institute|class|batch|दाखिला/.test(p)) return "Coaching Admission Enquiry";
  if (/workshop|event|seminar|registration|ticket|रजिस्ट्रेशन/.test(p)) return "Workshop Registration";
  if (/feedback|review|rating|survey|प्रतिक्रिया/.test(p)) return "Feedback Form";
  if (/appointment|clinic|doctor|salon|booking|अपॉइंटमेंट/.test(p)) return "Appointment Booking";
  if (/job|hiring|resume|candidate|intern|नौकरी/.test(p)) return "Job Application";
  if (/order|shop|product|ऑर्डर/.test(p)) return "Order Form";
  if (/contact|enquiry|inquiry|lead|संपर्क/.test(p)) return "Contact Enquiry";
  return org ? `${org} Registration` : "My Form";
}

function inferStyleForPrompt(prompt: string): { theme: string; style: FormStyle } {
  const p = prompt.toLowerCase();
  if (/dark|midnight|night|tech|hackathon|डार्क/.test(p)) {
    const preset = getFormPreset("midnight");
    return { theme: preset.accent, style: preset.style };
  }
  if (/farewell|fest|party|cultural|hoodie|फेयरवेल|फेस्ट/.test(p)) {
    const preset = getFormPreset("fest");
    return { theme: preset.accent, style: preset.style };
  }
  if (/editorial|serif|alumni|conference|literature/.test(p)) {
    const preset = getFormPreset("editorial");
    return { theme: preset.accent, style: preset.style };
  }
  const preset = getFormPreset("classic");
  return { theme: preset.accent, style: preset.style };
}

export function generateFormFromPrompt(prompt: string): { form: FormDef; notes: string[] } {
  const norm = normalizeHindiNumbers(prompt);
  const p = norm.toLowerCase();
  const notes: string[] = [];
  const fields: FormField[] = [];
  const has = (...words: string[]) => words.some((w) => p.includes(w));

  const title = inferTitle(prompt);
  const isBackPaper = /back\s*paper|re-?exam|supplementary|backlog|reappear|carry\s*over|बैक\s*पेपर|बैक\s*सबमिशन|बैक\s*फॉर्म|बैक\s*देना|\bबैक\b/i.test(p);
  const isFarewellOrCollege = /farewell|फेयरवेल|विदाई|college|कॉलेज|university|यूनिवर्सिटी|fest|फेस्ट|hackathon/i.test(p) || isBackPaper;

  // Core identity fields
  fields.push(field(has("student", "bachch", "बच्च", "स्टूडेंट") ? "Student name" : "Full name", "text"));
  if (isBackPaper) {
    fields.push(field("Roll number / University ID", "text", true, { placeholder: "e.g. 2201040012" }));
  }
  if (has("parent", "guardian", "माता", "पिता", "अभिभावक")) fields.push(field("Parent / guardian name", "text", false));
  if (has("email", "mail", "ईमेल") || !has("feedback")) fields.push(field("Email address", "email", has("email", "mail", "ईमेल")));
  fields.push(field(has("parent", "अभिभावक") ? "Parent mobile number" : "Mobile number", "phone", true, { help: "10-digit Indian mobile number" }));

  if (isFarewellOrCollege) {
    fields.push(field("Course / department", "text", true, { placeholder: "e.g. B.Tech CSE, BBA, BCA" }));
    fields.push(field(isBackPaper ? "Semester" : "Year / semester", "dropdown", true, {
      options: isBackPaper
        ? ["Sem 1", "Sem 2", "Sem 3", "Sem 4", "Sem 5", "Sem 6", "Sem 7", "Sem 8"]
        : ["1st Year", "2nd Year", "3rd Year", "4th Year", "Final Year"],
    }));
  }

  if (has("class", "standard", "grade", "कक्षा")) fields.push(field("Class", "dropdown", true, { options: ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12", "Dropper"] }));
  if (isBackPaper) {
    fields.push(field("Back paper subjects", "checkboxes", true, {
      options: ["Engineering Mathematics", "Applied Physics", "Programming / DSA", "DBMS", "Operating Systems", "Computer Networks"],
      help: "Select all subjects for back-paper submission.",
    }));
    fields.push(field("Additional subject codes / notes", "text", false, { placeholder: "Optional: specify exact subject code(s)" }));
  } else if (has("course", "subject", "subjects", "विषय", "कोर्स", "सब्जेक्ट")) {
    fields.push(field("Subjects / course", "checkboxes", true, { options: ["Maths", "Science", "English", "Social Science", "Hindi", "Computer Science"] }));
  }
  if (has("batch", "timing", "slot", "बैच")) fields.push(field("Preferred batch", "radio", true, { options: ["Morning", "Afternoon", "Evening"] }));
  if (has("school", "स्कूल") && !isFarewellOrCollege) fields.push(field("School / college name", "text", false));
  if (has("date of birth", "dob", "birth", "जन्म")) fields.push(field("Date of birth", "date"));
  if (/\bage\b|उम्र/.test(p)) fields.push(field("Age", "number"));
  if (has("gender", "लिंग")) fields.push(field("Gender", "radio", false, { options: ["Female", "Male", "Other", "Prefer not to say"] }));
  if (has("address", "city", "location", "पता", "शहर")) fields.push(field("Address / city", "longtext", false));
  if (has("date", "appointment", "booking", "workshop", "event", "तारीख") && !isFarewellOrCollege) fields.push(field("Preferred date", "date"));
  if (has("time", "appointment", "booking", "अपॉइंटमेंट")) fields.push(field("Preferred time", "time"));
  if (has("rating", "feedback", "review", "satisfaction", "रेटिंग") || (has("experience") && !has("job", "hiring", "resume", "candidate", "years"))) fields.push(field("How would you rate your experience?", "rating"));
  if (has("feedback", "suggestion", "comment", "message", "question", "सुझाव", "संदेश")) fields.push(field("Your message / feedback", "longtext", false));
  if (has("resume", "cv", "document", "upload", "photo", "certificate", "marksheet", "फोटो", "दस्तावेज़")) fields.push(field(has("resume", "cv") ? "Upload resume" : "Upload document", "file", false, { help: "PDF or image, metadata stored in this local demo" }));
  if (has("years of experience", "job", "hiring", "intern")) fields.push(field("Years of experience", "number", false));
  if (has("company", "organisation", "organization", "business")) fields.push(field("Company / organisation", "text", false));
  if (has("quantity", "seats", "tickets", "members", "सीट")) fields.push(field("Number of seats / quantity", "number"));
  if (has("hear about", "source", "reference")) fields.push(field("How did you hear about us?", "dropdown", false, { options: ["Google", "Instagram", "Friend / family", "WhatsApp", "Other"] }));

  // Tiered pricing vs per-item pricing vs flat fee
  const tiers = extractTieredPricing(prompt);
  const perItem = !tiers.length ? extractPerItemPricing(prompt) : null;
  if (tiers.length >= 2) {
    const optionPrices = Object.fromEntries(tiers.map((t) => [t.label, t.price]));
    const passField = field("Registration package", "radio", true, {
      options: tiers.map((t) => t.label),
      optionPrices,
      help: "Select your registration tier; the payment total updates automatically.",
    });
    fields.push(passField);
    const merchTier = tiers.find((t) => t.hasMerch);
    if (merchTier) {
      const sizeLabel = /t-?shirt|टी-?शर्ट/i.test(merchTier.label) ? "T-shirt size" : "Hoodie size";
      fields.push(field(sizeLabel, "radio", true, {
        options: ["S", "M", "L", "XL", "XXL"],
        condition: { fieldId: passField.id, equals: merchTier.label },
        help: `Shown when ${merchTier.label} is selected.`,
      }));
    }
    const minPrice = Math.min(...tiers.map((t) => t.price));
    fields.push(field("Registration fee", "payment", true, {
      amount: minPrice,
      priceFieldId: passField.id,
      help: "Calculated from your selected package via Razorpay (simulated locally).",
    }));
    notes.push(`Added tiered pricing (${tiers.map((t) => t.label).join(" / ")}) linked to Razorpay checkout.`);
  } else if (perItem) {
    let linkedChoice = fields.find((f) => f.type === "checkboxes");
    if (!linkedChoice) {
      const label = perItem.unit === "subject" || perItem.unit === "paper" ? "Subjects / papers" : `Select ${perItem.unit}s`;
      linkedChoice = field(label, "checkboxes", true, { options: ["Option 1", "Option 2", "Option 3"] });
      fields.push(linkedChoice);
    }
    fields.push(field(isBackPaper ? "Back paper fee" : "Registration fee", "payment", true, {
      amount: perItem.price,
      priceFieldId: linkedChoice.id,
      help: `₹${perItem.price.toLocaleString("en-IN")} per selected ${perItem.unit} via Razorpay (simulated locally).`,
    }));
    notes.push(`Added per-${perItem.unit} pricing (₹${perItem.price.toLocaleString("en-IN")} × selected ${perItem.unit}s).`);
  } else {
    const amount = amountFrom(norm);
    if (amount || /\b(payment|pay|fees?|upi|razorpay|ticket price)\b|पेमेंट|शुल्क|फीस/.test(p)) {
      fields.push(field("Registration fee", "payment", true, { amount: amount ?? 499, help: "Paid securely via Razorpay (simulated locally)" }));
      notes.push(`Added a ₹${amount ?? 499} Razorpay payment field (simulated in local mode).`);
    }
  }

  if (has("consent", "agree", "terms", "permission", "सहमति")) {
    fields.push(field("I agree to be contacted about this enquiry", "consent"));
  } else if (title.includes("Admission") || title.includes("Registration")) {
    fields.push(field("I agree to be contacted about this enquiry", "consent"));
    notes.push("Added a contact-consent checkbox (good practice for admissions/registrations).");
  }

  const now = new Date().toISOString();
  const appearance = inferStyleForPrompt(prompt);
  const org = extractInstitutionPrefix(prompt);
  const form: FormDef = {
    id: uid("form"),
    slug: `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    description: isFarewellOrCollege
      ? `${org ? org + " — " : ""}Complete your registration details below.`
      : "",
    status: "draft",
    theme: appearance.theme,
    style: { ...appearance.style, ...(org ? { badge: org } : {}) },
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
    if (f.priceFieldId && !form.fields.some(p => p.id === f.priceFieldId)) errors.push(`Check the linked pricing field for “${f.label}”.`);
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
  subject: /\b(subjects?|vishay)\b|विषय|सब्जेक्ट/,
  fee: /\b(fees?|shulk|payment|pay|amount|registration fee)\b|शुल्क|फीस|भुगतान|पेमेंट/,
  date: /\b(date|tarikh|tareekh|dob|date of birth)\b|तारीख|जन्म/,
  photo: /\b(photo|tasveer|picture|image)\b|तस्वीर|फोटो/,
  batch: /\b(batch|timing|slot|samay)\b|बैच|समय/,
  school: /\b(school|college|vidyalaya)\b|स्कूल|कॉलेज|विद्यालय|यूनिवर्सिटी/,
  age: /\b(age|umar|umr)\b|उम्र|आयु/,
  gender: /\b(gender|ling)\b|लिंग/,
  rating: /\b(rating|rate|stars?)\b|रेटिंग/,
  message: /\b(feedback|message|comment|suggestion|sandesh|sujhav)\b|संदेश|सुझाव|प्रतिक्रिया/,
  document: /\b(resume|cv|document|upload|certificate|marksheet|dastavej)\b|दस्तावेज़|प्रमाणपत्र/,
  consent: /\b(consent|agree|terms|permission|anumati|sahmati)\b|सहमति|अनुमति/,
  time: /\b(time|samay)\b|समय/,
  course: /\b(course|pathyakram|branch|department|dept|b\.?tech|stream|program)\b|कोर्स|पाठ्यक्रम|ब्रांच|विभाग|बीटेक/,
};

function conceptsIn(text: string): Set<Concept> {
  const lower = text.toLowerCase();
  const found = new Set<Concept>();
  (Object.keys(CONCEPT_PATTERNS) as Concept[]).forEach((c) => {
    if (CONCEPT_PATTERNS[c].test(lower)) found.add(c);
  });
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
  [/fee|fees|shulk|शुल्क|फीस|पेमेंट/i, "Registration fee", "payment"],
  [/age|umar|उम्र/i, "Age", "number"],
  [/date|tarikh|तारीख/i, "Preferred date", "date"],
  [/time|samay|समय/i, "Preferred time", "time"],
  [/consent|agree|sahmati|सहमति/i, "I agree to be contacted", "consent"],
  [/feedback|message|comment|suggestion|sandesh|संदेश/i, "Your message", "longtext"],
  [/name|naam|नाम/i, "Full name", "text"],
];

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
const RESTRICTION_RE = /\b(only|exclusively|no other|just for)\b|सिर्फ|केवल|कोई और .*नहीं|ही है/i;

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

/** Detects whether a Builder chat prompt is asking to create a brand-new form rather than edit the current one. */
export function isNewFormIntent(instruction: string): boolean {
  const lower = instruction.toLowerCase();
  return /\b(create|make|build|generate)\s+(a\s+)?(new\s+)?(registration\s+|admission\s+|feedback\s+|event\s+|farewell\s+)?form\b/.test(lower)
    || /\b(naya|new)\s+form\s+(banao|banana|create|chahiye)\b/.test(lower)
    || /\bform\s+(banao|banana\s+hai|chahiye)\b/.test(lower)
    || /(?:नया\s+)?फॉर्म\s*(?:बनाना\s*है|बनाओ|बनाएं|चाहिए)/.test(instruction);
}

export interface ChatEditResult { form: FormDef; reply: string; changed: boolean; created?: boolean; steps?: string[] }

/** Chat editing: supports create-from-chat, tiered pricing, conditional logic, capacity, theme engine, and field edits. */
export function applyChatEdit(form: FormDef, instruction: string): ChatEditResult {
  const rawText = instruction.trim();
  const stripped = rawText.replace(/^(?:tumne\s+(?:ye\s+)?nahi\s+(?:add|likha|set)\s+kiya\s+(?:ki\s+)?|you\s+(?:didn't|did not|forgot to)\s+(?:add|mention|set)\s+(?:that\s+)?)/i, "").trim();
  const text = normalizeHindiNumbers(stripped || rawText);
  const lower = text.toLowerCase();
  const blocked = safetyCheck(rawText);
  if (blocked) return { form, reply: blocked, changed: false };
  const next: FormDef = JSON.parse(JSON.stringify(form));
  const touch = () => { next.updatedAt = new Date().toISOString(); next.version += 1; };

  // 0. Full-form creation intent inside Builder chat ("फ़ॉर्म बनाना है" / "make a form for...")
  if (isNewFormIntent(rawText)) {
    const { form: created, notes } = generateFormFromPrompt(rawText);
    return {
      form: created,
      created: true,
      changed: true,
      steps: [
        "Understood event & pricing requirements",
        `Generated ${created.fields.length} fields for ${created.title}`,
        `Applied ${created.style?.template ?? "classic"} style template`,
      ],
      reply: `Created “${created.title}” (${created.fields.length} fields). ${notes[0] ?? ""}`.trim(),
    };
  }

  // 1. Publish / pause / unpublish
  if (/\b(publish|live karo|publish karo)\b|प्रकाशित/.test(lower)) {
    const errors = validateFormSchema(next);
    if (errors.length) return { form, reply: `Can't publish yet: ${errors[0]}`, changed: false };
    next.status = "published"; next.paused = false; touch();
    return { form: next, reply: "Form published in this browser.", changed: true, steps: ["Validated form schema", "Published form"] };
  }
  if (/\b(pause|band karo|rok do)\b|रोक/.test(lower)) {
    next.paused = true; touch();
    return { form: next, reply: "Responses paused for this form.", changed: true, steps: ["Paused form intake"] };
  }
  if (/\b(unpublish|draft karo|draft)\b|ड्राफ्ट/.test(lower)) {
    next.status = "draft"; touch();
    return { form: next, reply: "Form moved back to draft.", changed: true, steps: ["Moved form to draft"] };
  }

  // 2. Capacity limits ("limit to 100 seats", "capacity 50 karo", "unlimited capacity")
  if (/\b(limit|capacity|max seats|maximum seats|seats limit)\b|सीट|क्षमता/.test(lower)) {
    if (/\b(unlimited|remove limit|no limit|hatao|hatado|clear)\b/.test(lower)) {
      next.limit = undefined; touch();
      return { form: next, reply: "Capacity limit removed (unlimited).", changed: true, steps: ["Removed capacity limit"] };
    }
    const n = lower.match(/\b(\d{1,6})\b/)?.[1];
    if (n && Number(n) >= 1) {
      next.limit = Number(n); touch();
      return { form: next, reply: `Capacity limit set to ${next.limit}.`, changed: true, steps: [`Set capacity to ${next.limit}`] };
    }
  }

  // 3. Form Theme Engine presets & style customization
  if (/theme|style|template|look|design|mode|radius|corners|font|colou?r|rang|रंग|थीम|स्टाइल/.test(lower)) {
    const presetHit = FORM_STYLE_PRESETS.find((p) =>
      lower.includes(p.id) || lower.includes(p.name.toLowerCase()) ||
      (p.id === "midnight" && /\bdark\b|डार्क/.test(lower)) ||
      (p.id === "editorial" && /\bserif\b/.test(lower)) ||
      (p.id === "fest" && /\bfest\b|farewell/.test(lower))
    );
    if (presetHit) {
      next.style = { ...(next.style ?? {}), ...presetHit.style };
      next.theme = presetHit.accent;
      touch();
      return {
        form: next,
        reply: `Applied “${presetHit.name}” form theme template.`,
        changed: true,
        steps: [`Applied ${presetHit.name} template`, "Updated surface, typography, and accent"],
      };
    }
    if (/\b(pill|round|rounded|sharp)\b/.test(lower)) {
      const radius = /\bpill\b/.test(lower) ? "pill" : /\bsharp\b/.test(lower) ? "sharp" : "rounded";
      next.style = { ...(next.style ?? { template: "classic", surface: "paper", font: "sans", radius: "rounded", header: "bar" }), radius };
      touch();
      return { form: next, reply: `Corner radius changed to ${radius}.`, changed: true, steps: [`Updated corners to ${radius}`] };
    }
    const colours: Record<string, string> = {
      purple: "#6655D9", baingani: "#6655D9", "बैंगनी": "#6655D9",
      navy: "#171A35", green: "#0E7C66", hara: "#0E7C66", "हरा": "#0E7C66",
      orange: "#B3541E", narangi: "#B3541E", "नारंगी": "#B3541E",
      pink: "#9D2C5A", gulabi: "#9D2C5A", "गुलाबी": "#9D2C5A",
      blue: "#1D6FB8", neela: "#1D6FB8", "नीला": "#1D6FB8",
    };
    const hexMatch = text.match(/#[0-9a-f]{6}\b/i);
    if (hexMatch) {
      next.theme = hexMatch[0]; touch();
      return { form: next, reply: `Theme colour updated to ${next.theme}.`, changed: true, steps: [`Updated accent to ${next.theme}`] };
    }
    for (const [name, hex] of Object.entries(colours)) {
      if (lower.includes(name)) {
        next.theme = hex; touch();
        return { form: next, reply: `Theme changed to ${name}.`, changed: true, steps: [`Changed accent colour to ${name}`] };
      }
    }
  }

  // 4. Tiered pricing added/updated in chat ("400 without hoodie and 750 with hoodie")
  const tiers = extractTieredPricing(rawText);
  if (tiers.length >= 2) {
    const optionPrices = Object.fromEntries(tiers.map((t) => [t.label, t.price]));
    let passField = next.fields.find((f) => f.optionPrices || /package|tier|pass|ticket|hoodie/i.test(f.label));
    if (!passField) {
      passField = field("Registration package", "radio", true, { options: tiers.map((t) => t.label), optionPrices });
      const payIdx = next.fields.findIndex((f) => f.type === "payment");
      next.fields.splice(payIdx >= 0 ? payIdx : next.fields.length, 0, passField);
    } else {
      passField.options = tiers.map((t) => t.label);
      passField.optionPrices = optionPrices;
    }
    const merchTier = tiers.find((t) => t.hasMerch);
    if (merchTier && !next.fields.some((f) => /size/i.test(f.label))) {
      const idx = next.fields.indexOf(passField);
      next.fields.splice(idx + 1, 0, field(/t-?shirt/i.test(merchTier.label) ? "T-shirt size" : "Hoodie size", "radio", true, {
        options: ["S", "M", "L", "XL", "XXL"],
        condition: { fieldId: passField.id, equals: merchTier.label },
      }));
    }
    let pay = next.fields.find((f) => f.type === "payment");
    const minPrice = Math.min(...tiers.map((t) => t.price));
    if (!pay) {
      pay = field("Registration fee", "payment", true, { amount: minPrice, priceFieldId: passField.id });
      next.fields.push(pay);
    } else {
      pay.amount = minPrice;
      pay.priceFieldId = passField.id;
    }
    touch();
    return {
      form: next,
      reply: `Updated tiered pricing: ${tiers.map((t) => t.label).join(" / ")}.`,
      changed: true,
      steps: ["Configured tiered registration options", "Linked Razorpay amount to selected tier"],
    };
  }

  // 4b. Grounded niche restriction / specialization ("only B.Tech CSE, no other branch" or "only B.Tech")
  if (RESTRICTION_RE.test(rawText)) {
    const rag = retrieveNicheContext(rawText, next);
    const specificEntity = rag.detectedEntities.find((e) => !e.options) ?? rag.detectedEntities[0];
    if (specificEntity) {
      const targetFields = matchFields(next.fields, rawText);
      const branchField = targetFields[0] ?? next.fields.find((f) => /branch|course|department|stream|exam/i.test(f.label));
      if (specificEntity.options && specificEntity.options.length >= 2) {
        if (branchField) {
          branchField.label = `${specificEntity.canonical} branch`;
          branchField.type = "dropdown";
          branchField.options = specificEntity.options;
        } else {
          next.fields.splice(Math.min(3, next.fields.length), 0, field(`${specificEntity.canonical} branch`, "dropdown", true, { options: specificEntity.options }));
        }
        touch();
        return {
          form: next,
          reply: `Updated branch options for ${specificEntity.canonical} (${specificEntity.options.join(", ")}).`,
          changed: true,
          steps: [`Matched ${specificEntity.canonical} niche pack`, `Set ${specificEntity.options.length} verified branch options`],
        };
      }
      // Single-value restriction (e.g. "only B.Tech CSE"): remove redundant selector and pin scope on header
      if (branchField && !branchField.optionPrices) {
        const removedId = branchField.id;
        next.fields = next.fields
          .filter((f) => f.id !== removedId)
          .map((f) => (f.condition?.fieldId === removedId ? { ...f, condition: undefined } : f));
      }
      next.style = {
        ...(next.style ?? { template: "classic", surface: "paper", font: "sans", radius: "rounded", header: "bar" }),
        badge: specificEntity.canonical,
      };
      if (!next.description.toLowerCase().includes(specificEntity.canonical.toLowerCase())) {
        next.description = next.description
          ? `${next.description.replace(/\s+$/, "")} (${specificEntity.canonical} only)`
          : `For ${specificEntity.canonical} only.`;
      }
      touch();
      return {
        form: next,
        reply: `${branchField ? `Removed “${branchField.label}” selector and locked` : "Locked"} form scope to ${specificEntity.canonical}.`,
        changed: true,
        steps: [
          `Detected single-program scope: ${specificEntity.canonical}`,
          branchField ? `Removed redundant ${branchField.label} field` : "Updated form badge & description",
        ],
      };
    }
  }

  // 4c. Per-item / per-subject pricing ("har ek subject do hazar rupaye ka hai", "₹2000 per subject")
  const perItem = extractPerItemPricing(stripped || rawText);
  if (perItem) {
    let targetField = next.fields.find((f) => f.type === "checkboxes" && (!perItem.unit || /subject|paper|course|item/i.test(f.label) || perItem.unit === "item"))
      ?? next.fields.find((f) => f.type === "checkboxes")
      ?? next.fields.find((f) => f.type === "number");
    if (!targetField) {
      const label = perItem.unit === "subject" || perItem.unit === "paper" ? "Back paper subjects" : `Selected ${perItem.unit}s`;
      targetField = field(label, "checkboxes", true, { options: ["Option 1", "Option 2", "Option 3"] });
      const payIdx = next.fields.findIndex((f) => f.type === "payment");
      next.fields.splice(payIdx >= 0 ? payIdx : next.fields.length, 0, targetField);
    }
    delete targetField.optionPrices;
    let pay = next.fields.find((f) => f.type === "payment");
    const help = `₹${perItem.price.toLocaleString("en-IN")} per selected ${perItem.unit} via Razorpay (simulated locally).`;
    if (!pay) {
      pay = field("Registration fee", "payment", true, { amount: perItem.price, priceFieldId: targetField.id, help });
      next.fields.push(pay);
    } else {
      pay.amount = perItem.price;
      pay.priceFieldId = targetField.id;
      pay.help = help;
    }
    touch();
    return {
      form: next,
      reply: `Linked “${pay.label}” to ₹${perItem.price.toLocaleString("en-IN")} per selected ${perItem.unit} (${targetField.label}).`,
      changed: true,
      steps: [
        `Set per-${perItem.unit} fee to ₹${perItem.price.toLocaleString("en-IN")}`,
        `Linked checkout total to ${targetField.label} selection count`,
      ],
    };
  }

  // 5. Rename title: rename to X / naam badlo X / नाम बदलो X / title X / call it X
  const rename = text.match(/(?:rename(?: it)?(?: karo)? to|rename karo|title(?: is)?|call it|naam badlo|naam badal do|title badlo|नाम बदलो|नाम बदल दो|शीर्षक बदलो)\s+["']?(.+?)["']?$/i);
  if (rename) {
    next.title = rename[1].trim(); touch();
    return { form: next, reply: `Title renamed to “${next.title}”.`, changed: true, steps: [`Renamed form to ${next.title}`] };
  }

  // 6. Description: form ka description badlo ... / विवरण बदलो ...
  if (/description|vivaran|विवरण/.test(lower)) {
    const value = quotedText(text) || text.replace(/^.*?(?:description|vivaran|विवरण)\s*(?:badlo|badal do|change karo|change|karo|ko|:)?\s*/i, "").trim();
    if (!value || /^(badlo|change karo|karo)$/i.test(value))
      return { form, reply: `Description kya rakhu? Abhi hai: “${next.description}”. Try: “Description badlo Admission open hai, jaldi apply karo”.`, changed: false };
    next.description = value; touch();
    return { form: next, reply: `Description updated: “${value}”.`, changed: true, steps: ["Updated form description"] };
  }

  // 7. Placeholder / help text
  if (/placeholder|help text|madad text|नीचे.*लिखो/.test(lower)) {
    const isHelp = /help text|madad|नीचे/.test(lower);
    const value = quotedText(text) || text.split(/\b(?:karo|likho|jodo)\b/i).pop()?.trim();
    const matches = matchFields(next.fields, lower.replace(/placeholder|help text/g, ""));
    if (!matches.length) return { form, reply: `Kis field ka ${isHelp ? "help text" : "placeholder"}? Try: “Student name ka placeholder 'Apna naam likho' karo”.`, changed: false };
    if (!value) return { form, reply: `“${matches[0].label}” ke liye kya likhu? Try: “${matches[0].label} ka placeholder 'Yahan likho' karo”.`, changed: false };
    if (isHelp) matches[0].help = value; else matches[0].placeholder = value;
    touch();
    return { form: next, reply: `“${matches[0].label}” ka ${isHelp ? "help text" : "placeholder"} set kiya: “${value}”.`, changed: true, steps: [`Updated ${matches[0].label}`] };
  }

  // 8. Fee amount: registration fee 1000 karo / fee badha ke 750 kar do
  if (conceptsIn(lower).has("fee") && !ADD_RE.test(lower)) {
    const amount = amountFrom(lower) ?? (lower.match(/(\d[\d,]*)/) ? parseInt(lower.match(/(\d[\d,]*)/)![1].replace(/,/g, ""), 10) : null);
    if (amount && amount > 0) {
      let pay = next.fields.find((f) => f.type === "payment");
      if (!pay) { pay = field("Registration fee", "payment", true, { amount, help: "Paid securely via Razorpay (simulated locally)" }); next.fields.push(pay); }
      else { pay.amount = amount; delete pay.priceFieldId; }
      touch();
      return { form: next, reply: `“${pay.label}” ₹${amount} kar diya.`, changed: true, steps: [`Set fee to ₹${amount}`] };
    }
    if (CHANGE_RE.test(lower)) {
      const pay = next.fields.find((f) => f.type === "payment");
      return { form, reply: `Fee kitni rakhu? Abhi ${pay?.amount ? `₹${pay.amount}` : "koi fee field nahi"} hai. Try: “Registration fee 750 karo”.`, changed: false };
    }
  }

  // 9. Duplicate field
  if (/\b(duplicate|copy karo|copy|nakal)\b|कॉपी/.test(lower)) {
    const matches = matchFields(next.fields, lower.replace(/duplicate|copy karo|copy|nakal/g, ""));
    if (!matches.length) return { form, reply: `Kis field ko duplicate karun? Fields: ${next.fields.map((f) => f.label).join(", ")}.`, changed: false };
    const src = matches[0];
    const copy: FormField = JSON.parse(JSON.stringify(src));
    copy.id = uid("f"); copy.label = `${src.label} (copy)`;
    next.fields.splice(next.fields.indexOf(src) + 1, 0, copy); touch();
    return { form: next, reply: `“${src.label}” duplicate kiya as “${copy.label}”.`, changed: true, steps: [`Duplicated ${src.label}`] };
  }

  // 10. Reorder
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
    return { form: next, reply: `“${src.label}” move kar diya. Naya order: ${next.fields.map((f) => f.label).join(" → ")}.`, changed: true, steps: [`Reordered ${src.label}`] };
  }

  // 11. Change field type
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
    return { form: next, reply: `“${target.label}” ko ${typeHit[2]} kar diya.`, changed: true, steps: [`Converted ${target.label} to ${typeHit[2]}`] };
  }

  // 12. Rename option
  const optHit = findOption(next.fields, lower);
  if (optHit && /\b(karo|kar do|badlo|rename)\b|करो|बदलो/.test(lower) && !REMOVE_RE.test(lower) && !ADD_RE.test(lower)) {
    const after = text.slice(lower.indexOf(optHit.option.toLowerCase()) + optHit.option.length)
      .replace(/^\s*(ka naam|ko|se)?\s*/i, "").replace(/\s*(karo|kar do|badlo|rename karo|करो|बदलो)\s*$/i, "").trim();
    const isSetList = after.includes(",");
    if (after && !isSetList && !CHANGE_RE.test(after.toLowerCase())) {
      const newName = cleanOption(after);
      optHit.field.options = (optHit.field.options ?? []).map((o) => (o === optHit.option ? newName : o));
      touch();
      return { form: next, reply: `“${optHit.field.label}” me “${optHit.option}” ko “${newName}” kar diya. Options: ${optHit.field.options.join(", ")}.`, changed: true, steps: [`Renamed option ${optHit.option} to ${newName}`] };
    }
  }

  // 13. Set whole option list
  if (CHANGE_RE.test(lower) || /\b(kar do|set karo|set kar do)\b|कर दो/.test(lower)) {
    const matches = matchFields(next.fields, lower);
    const choice = matches.find((f) => CHOICE_TYPES.includes(f.type));
    if (choice) {
      const listPart = text.replace(/^.*?\b(?:ko|me|mein|में)\b/i, "")
        .replace(/\s*(kar do|set karo|set kar do|badlo|change karo|change|कर दो|बदलो)\s*$/i, "").trim();
      const options = listPart.split(/,| aur | and | और /i).map(cleanOption).filter((o) => o.length > 0 && !CHANGE_RE.test(o.toLowerCase()));
      if (options.length >= 2 && listPart.includes(",")) {
        choice.options = [...new Set(options)]; touch();
        return { form: next, reply: `“${choice.label}” ke options set kar diye: ${choice.options.join(", ")}.`, changed: true, steps: [`Updated options for ${choice.label}`] };
      }
      return { form, reply: choiceClarify(choice), changed: false };
    }
    if (matches.length) {
      const f = matches[0];
      return { form, reply: `“${f.label}” me kya change karna hai? Try: “${f.label} zaroori karo”, “${f.label} ko short text karo”, ya “${f.label} hata do”.`, changed: false };
    }
  }

  // 14. Add option to existing choice field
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
      return { form: next, reply: `“${choice.label}” me “${value}” jod diya. Options: ${choice.options.join(", ")}.`, changed: true, steps: [`Added option ${value}`] };
    }
  }

  // 15. Remove option
  if (REMOVE_RE.test(lower) && optHit && !SECTION_RE.test(lower)) {
    const { field: f, option } = optHit;
    if ((f.options ?? []).length <= 2)
      return { form, reply: `“${f.label}” me sirf ${(f.options ?? []).length} options hain, “${option}” hatane se form invalid ho jayega. Pehle ek option jodo: “${f.label.split("/")[0].trim()} me Physics jodo”.`, changed: false };
    f.options = (f.options ?? []).filter((o) => o !== option); touch();
    return { form: next, reply: `“${f.label}” se “${option}” hata diya. Options: ${f.options.join(", ")}.`, changed: true, steps: [`Removed option ${option}`] };
  }

  // 16. Remove field(s)
  if (REMOVE_RE.test(lower)) {
    const wanted = conceptsIn(lower);
    const isSection = SECTION_RE.test(lower);
    const specificSub = ["mobile", "email", "address", "name"].some((c) => wanted.has(c as Concept));
    if (wanted.has("parent") && (isSection || !specificSub)) {
      const targets = next.fields.filter((f) => conceptsIn(f.label).has("parent"));
      if (targets.length) {
        const ids = new Set(targets.map((f) => f.id));
        next.fields = next.fields.filter((f) => !ids.has(f.id));
        touch();
        return { form: next, reply: `Removed ${targets.map((f) => `“${f.label}”`).join(", ")}.`, changed: true, steps: [`Removed ${targets.length} field(s)`] };
      }
    }
    const matches = matchFields(next.fields, lower);
    if (matches.length) {
      const targets = isSection ? matches : [matches[0]];
      const ids = new Set(targets.map((f) => f.id));
      next.fields = next.fields.filter((f) => !ids.has(f.id));
      touch();
      return { form: next, reply: `Removed ${targets.map((f) => `“${f.label}”`).join(", ")}.`, changed: true, steps: [`Removed ${targets.map((f) => f.label).join(", ")}`] };
    }
    return { form, reply: `Ye field nahi mila, koi change nahi kiya. ${smartFallback(next, rawText)}`, changed: false };
  }

  // 17. Required / optional
  if (/required|optional|mandatory|zaroori|anivarya|वैकल्पिक|अनिवार्य|ज़रूरी|जरूरी/.test(lower)) {
    const makeRequired = !/optional|not required|zaroori nahi|जरूरी नहीं|ज़रूरी नहीं|वैकल्पिक/.test(lower);
    const matches = matchFields(next.fields, lower);
    if (matches.length) {
      const target = matches[0];
      target.required = makeRequired; touch();
      return { form: next, reply: `“${target.label}” is now ${makeRequired ? "required" : "optional"}.`, changed: true, steps: [`Marked ${target.label} as ${makeRequired ? "required" : "optional"}`] };
    }
    return { form, reply: `Kis field ko ${makeRequired ? "required" : "optional"} karun? Fields: ${next.fields.map((f) => f.label).join(", ")}. Try: “Email zaroori karo”.`, changed: false };
  }

  // 18. Add field (known concept or custom field)
  if (ADD_RE.test(lower)) {
    const wanted = conceptsIn(lower);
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
      return { form: next, reply: `Added “${label}”.`, changed: true, steps: [`Added ${label}`] };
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
      return { form: next, reply: `Added “${label}” as a text field. Change its type in the builder if needed.`, changed: true, steps: [`Added custom field ${label}`] };
    }
  }

  return { form, reply: smartFallback(next, rawText), changed: false };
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
    if (f.type === "payment") continue;
    if (f.required && !v) { errors[f.id] = "This field is required."; continue; }
    if (!v) continue;
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.id] = "Enter a valid email address.";
    if (f.type === "phone" && !/^[6-9]\d{9}$/.test(v.replace(/[\s-]/g, "").replace(/^\+91/, "")))
      errors[f.id] = "Enter a valid 10-digit Indian mobile number.";
    if (f.type === "number" && Number.isNaN(Number(v))) errors[f.id] = "Enter a number.";
  }
  return errors;
}

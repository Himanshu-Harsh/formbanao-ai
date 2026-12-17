import { FormDef, FormField } from "./types";

/**
 * Grounded niche knowledge base + lightweight in-process retriever (RAG) for
 * Indian coaching institutes, college events/fests, workshops, clinics, and hiring.
 *
 * Keeps both Gemini and the offline parser grounded in verified domain schemas,
 * AICTE/Indian academic branches, exam categories, and bilingual Hindi/Hinglish/English
 * terminology without inventing unverified options.
 */

export interface NichePack {
  id: string;
  title: string;
  triggers: RegExp;
  recommendedFields: { label: string; type: FormField["type"]; options?: string[] }[];
  entities: Record<string, { canonical: string; aliases: RegExp; options?: string[] }>;
  guidance: string;
}

export const BTECH_BRANCHES = [
  "B.Tech CSE",
  "B.Tech AI & ML",
  "B.Tech IT",
  "B.Tech ECE",
  "B.Tech EE",
  "B.Tech ME",
  "B.Tech CE",
];

export const COACHING_EXAMS = [
  "JEE Main & Advanced",
  "NEET-UG",
  "CUET-UG",
  "Class 11–12 Boards",
  "Class 9–10 Foundation",
  "UPSC / Govt Exams",
];

export const EDUCATION_BOARDS = ["CBSE", "ICSE", "State Board", "IB / Cambridge"];

export const NICHE_PACKS: NichePack[] = [
  {
    id: "college-back-paper",
    title: "College Back Paper, Re-exam & Supplementary Exam Forms",
    triggers: /back\s*paper|re-?exam|supplementary|backlog|reappear|carry\s*over|बैक\s*पेपर|बैक\s*सबमिशन|बैक\s*फॉर्म|बैक/i,
    recommendedFields: [
      { label: "Student name", type: "text" },
      { label: "Roll number / University ID", type: "text" },
      { label: "Mobile number", type: "phone" },
      { label: "Semester", type: "dropdown", options: ["Sem 1", "Sem 2", "Sem 3", "Sem 4", "Sem 5", "Sem 6", "Sem 7", "Sem 8"] },
      { label: "Back paper subjects", type: "checkboxes", options: ["Engineering Mathematics", "Applied Physics", "Programming / DSA", "DBMS", "Operating Systems", "Computer Networks"] },
      { label: "Back paper fee", type: "payment" },
    ],
    entities: {},
    guidance: "Back-paper / re-exam forms charge a per-subject fee: set priceFieldId on the payment field to the checkboxes subject field and set amount to the per-subject INR fee.",
  },
  {
    id: "college-events-btech",
    title: "Indian College Events, Farewells & B.Tech Programs",
    triggers: /farewell|fest|hackathon|college|university|campus|b\.?tech|branch|semester|hoodie|फेयरवेल|फेस्ट|कॉलेज|यूनिवर्सिटी|बीटेक|ब्रांच|कंप्यूटर साइंस|हुडी/i,
    recommendedFields: [
      { label: "Student name", type: "text" },
      { label: "Mobile number", type: "phone" },
      { label: "Email address", type: "email" },
      { label: "B.Tech branch", type: "dropdown", options: BTECH_BRANCHES },
      { label: "Year / semester", type: "dropdown", options: ["1st Year", "2nd Year", "3rd Year", "4th Year", "Final Year"] },
      { label: "Hoodie size", type: "radio", options: ["S", "M", "L", "XL", "XXL"] },
    ],
    entities: {
      cse: {
        canonical: "B.Tech CSE",
        aliases: /\b(cse|cs|computer\s*science(?:\s*(?:and|&)?\s*engineering)?|b\.?tech\s*cse)\b|कंप्यूटर\s*साइंस|सीएसई/i,
      },
      aiml: {
        canonical: "B.Tech AI & ML",
        aliases: /\b(ai\s*&?\s*ml|artificial\s*intelligence|machine\s*learning)\b|एआई/i,
      },
      ece: {
        canonical: "B.Tech ECE",
        aliases: /\b(ece|electronics(?:\s*(?:and|&)?\s*communication)?)\b|इलेक्ट्रॉनिक्स/i,
      },
      me: {
        canonical: "B.Tech ME",
        aliases: /\b(mechanical|mech)\b|मैकेनिकल/i,
      },
      ce: {
        canonical: "B.Tech CE",
        aliases: /\b(civil)\b|सिविल/i,
      },
      ee: {
        canonical: "B.Tech EE",
        aliases: /\b(electrical)\b|इलेक्ट्रिकल/i,
      },
      it: {
        canonical: "B.Tech IT",
        aliases: /\bIT\b|\b(?:[Bb]\.?\s*[Tt]ech\s+[Ii][Tt]|[Ii]nformation\s+[Tt]echnology)\b|आईटी/,
      },
      btech: {
        canonical: "B.Tech",
        aliases: /\b(b\.?\s*tech|btech|engineering)\b|बीटेक|बी\.?\s*टेक/i,
        options: BTECH_BRANCHES,
      },
    },
    guidance: "For single-branch college events (e.g. 'only B.Tech CSE'), remove the branch selector field instead of leaving a 1-option dropdown, and place the fixed branch in style.badge or description.",
  },
  {
    id: "coaching-admissions",
    title: "Indian Coaching Institutes & Exam Prep Admissions",
    triggers: /coaching|admission|tuition|jee|neet|cuet|upsc|class|board|parent|guardian|batch|कोचिंग|दाखिला|कक्षा|बैच|माता|पिता|अभिभावक|जेईई|नीट/i,
    recommendedFields: [
      { label: "Student name", type: "text" },
      { label: "Parent mobile number", type: "phone" },
      { label: "Class", type: "dropdown", options: ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12", "Dropper"] },
      { label: "Target exam", type: "dropdown", options: COACHING_EXAMS },
      { label: "School board", type: "dropdown", options: EDUCATION_BOARDS },
      { label: "Preferred batch", type: "radio", options: ["Morning", "Afternoon", "Evening", "Weekend"] },
    ],
    entities: {
      jee: { canonical: "JEE Main & Advanced", aliases: /\bjee\b|जेईई/i },
      neet: { canonical: "NEET-UG", aliases: /\bneet\b|नीट/i },
      cuet: { canonical: "CUET-UG", aliases: /\bcuet\b|सीयूईटी/i },
      upsc: { canonical: "UPSC CSE", aliases: /\bupsc\b|यूपीएससी/i },
    },
    guidance: "Coaching forms validate Indian 10-digit parent mobile numbers starting 6-9, avoid collecting sensitive IDs/passwords/OTPs, and keep fees in INR via a single Razorpay payment field.",
  },
  {
    id: "workshops-paid-events",
    title: "Paid Workshops, Seminars & Tiered Tickets",
    triggers: /workshop|seminar|webinar|ticket|seat|capacity|early\s*bird|vip|pass|वर्कशॉप|सेमिनार|टिकट|सीट/i,
    recommendedFields: [
      { label: "Full name", type: "text" },
      { label: "Email address", type: "email" },
      { label: "Mobile number", type: "phone" },
      { label: "Number of seats / quantity", type: "number" },
      { label: "Registration package", type: "radio" },
    ],
    entities: {},
    guidance: "Use optionPrices + priceFieldId on a single payment field for tiered pricing; link quantityFieldId to form.limit when seat caps are requested.",
  },
  {
    id: "appointments-clinic",
    title: "Appointments, Clinics & Consultations",
    triggers: /appointment|clinic|doctor|salon|booking|slot|consultation|अपॉइंटमेंट|क्लिनिक|डॉक्टर|बुकिंग/i,
    recommendedFields: [
      { label: "Full name", type: "text" },
      { label: "Mobile number", type: "phone" },
      { label: "Preferred date", type: "date" },
      { label: "Preferred time", type: "time" },
      { label: "Consultation mode", type: "radio", options: ["In-person", "Online / Video"] },
    ],
    entities: {},
    guidance: "Keep booking forms concise with date, time slot, and mobile number.",
  },
  {
    id: "hiring-feedback",
    title: "Job Applications & Feedback Surveys",
    triggers: /job|hiring|intern|resume|cv|candidate|feedback|rating|review|survey|नौकरी|प्रतिक्रिया|रेटिंग/i,
    recommendedFields: [
      { label: "Full name", type: "text" },
      { label: "Email address", type: "email" },
      { label: "Years of experience", type: "number" },
      { label: "Upload resume", type: "file" },
      { label: "How would you rate your experience?", type: "rating" },
    ],
    entities: {},
    guidance: "File uploads store filenames locally; feedback forms should prioritise rating + open text without forcing unrelated fee fields.",
  },
];

export interface RetrievedNicheContext {
  packs: NichePack[];
  detectedEntities: { key: string; canonical: string; options?: string[] }[];
  promptBlock: string;
}

/**
 * Retrieves the top grounded niche packs and domain entities matching the user query
 * and current form context so AI responses stay grounded in verified options.
 */
export function retrieveNicheContext(query: string, form?: FormDef): RetrievedNicheContext {
  const haystack = [
    query,
    form?.title ?? "",
    form?.description ?? "",
    ...(form?.fields.map((f) => `${f.label} ${(f.options ?? []).join(" ")}`) ?? []),
  ].join(" ");

  const packs = NICHE_PACKS.filter((p) => p.triggers.test(haystack));
  const selectedPacks = (packs.length ? packs : [NICHE_PACKS[0], NICHE_PACKS[1]]).slice(0, 3);

  const detectedEntities: { key: string; canonical: string; options?: string[] }[] = [];
  const seen = new Set<string>();
  for (const pack of NICHE_PACKS) {
    for (const [key, ent] of Object.entries(pack.entities)) {
      if (ent.aliases.test(query) && !seen.has(ent.canonical)) {
        seen.add(ent.canonical);
        detectedEntities.push({ key, canonical: ent.canonical, options: ent.options });
      }
    }
  }

  const promptBlock = [
    "RETRIEVED DOMAIN CONTEXT (grounded schemas & rules — do not invent unrequested fields or 1-option dropdowns):",
    ...selectedPacks.map((p) =>
      `- [${p.title}] Guidance: ${p.guidance} Common fields: ${p.recommendedFields.map((f) =>
        f.options ? `${f.label} (${f.options.join(", ")})` : f.label
      ).join("; ")}.`
    ),
    detectedEntities.length
      ? `- Entities detected in user command: ${detectedEntities.map((e) => e.options ? `${e.canonical} [branches: ${e.options.join(", ")}]` : e.canonical).join("; ")}.`
      : "",
  ].filter(Boolean).join("\n");

  return { packs: selectedPacks, detectedEntities, promptBlock };
}

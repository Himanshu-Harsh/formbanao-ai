import { AppState, FormDef, FormField, uid } from "./types";

export const KEY = "formbanao-ai-state-v1";
const f = (label: string, type: FormField["type"], required = true, extra: Partial<FormField> = {}): FormField =>
  ({ id: uid("f"), label, type, required, ...extra });

export interface Template { name: string; blurb: string; prompt: string }
export const TEMPLATES: Template[] = [
  { name: "Coaching admission", blurb: "Student, class, subjects, batch, parent mobile, ₹500 fee", prompt: "Mere coaching ke liye admission form banao — student name, class, subjects, parent mobile number, preferred batch aur ₹500 registration fee UPI se lo" },
  { name: "Workshop registration", blurb: "Name, email, mobile, date, seats, ticket payment", prompt: "Make a workshop registration form with name, email, mobile number, preferred date, number of seats and ₹999 ticket payment" },
  { name: "Feedback", blurb: "Rating, experience, suggestions", prompt: "Create a feedback form with name, rating, experience and suggestions" },
  { name: "Appointment", blurb: "Name, mobile, date, time, message", prompt: "Make an appointment booking form with name, mobile number, preferred date, preferred time and message" },
  { name: "Job application", blurb: "Name, email, mobile, experience, resume upload", prompt: "Make a job application form with name, email, mobile number, years of experience and resume upload" },
];

/** Clearly-labelled DEMO seed data so the app is explorable immediately. */
export function seedState(): AppState {
  const now = new Date().toISOString();
  const admission: FormDef = {
    id: "form_demo_admission", slug: "coaching-admission-demo", demo: true,
    title: "Coaching Admission Enquiry (Demo)",
    description: "Tell us about the student and choose a preferred batch.",
    status: "published", theme: "#6655D9", version: 1, createdAt: now, updatedAt: now, destination: "sheets+dashboard",
    sheet: { spreadsheetId: "mock_local_admission", title: "Coaching Admission Enquiry (Demo) — Responses", mode: "mock", connectedAt: now, lastSyncedAt: now, tabs: ["Responses", "Summary", "Charts", "Payments", "Settings"] },
    fields: [
      f("Student name", "text"), f("Email address", "email", false),
      f("Parent mobile number", "phone", true, { help: "10-digit Indian mobile number" }),
      f("Class", "dropdown", true, { options: ["Class 9", "Class 10", "Class 11", "Class 12"] }),
      f("Subjects / course", "checkboxes", true, { options: ["Maths", "Science", "English", "Social Science"] }),
      f("Preferred batch", "radio", true, { options: ["Morning", "Evening"] }),
      f("Registration fee", "payment", true, { amount: 500 }),
      f("I agree to be contacted about this enquiry", "consent"),
    ],
  };
  const workshop: FormDef = {
    id: "form_demo_workshop", slug: "workshop-registration-demo", demo: true,
    title: "Workshop Registration (Demo)", description: "Demo event form with simulated Razorpay ticket payment.",
    status: "published", theme: "#0E7C66", version: 1, createdAt: now, updatedAt: now, destination: "sheets+dashboard",
    fields: [
      f("Full name", "text"), f("Email address", "email"), f("Mobile number", "phone"),
      f("Number of seats / quantity", "number"),
      f("Ticket fee", "payment", true, { amount: 999 }),
    ],
  };
  const feedback: FormDef = {
    id: "form_demo_feedback", slug: "feedback-demo", demo: true,
    title: "Feedback (Demo)", description: "Draft demo feedback form.",
    status: "draft", theme: "#9D2C5A", version: 1, createdAt: now, updatedAt: now, destination: "sheets+dashboard",
    fields: [f("Full name", "text", false), f("How would you rate your experience?", "rating"), f("Your message / feedback", "longtext", false)],
  };
  const a = admission.fields;
  const mk = (formId: string, answers: Record<string, string>, status: AppState["responses"][number]["status"], daysAgo: number, paymentId?: string) => ({
    id: uid("resp"), formId, answers, status, notes: "", paymentId, demo: true,
    submittedAt: new Date(Date.now() - daysAgo * 864e5).toISOString(),
  });
  const responses = [
    mk(admission.id, { [a[0].id]: "Demo Student One", [a[1].id]: "demo1@example.com", [a[2].id]: "9876543210", [a[3].id]: "Class 10", [a[4].id]: "Maths, Science", [a[5].id]: "Evening", [a[7].id]: "Yes" }, "Contacted", 2, "pay_demo1"),
    mk(admission.id, { [a[0].id]: "Demo Student Two", [a[1].id]: "demo2@example.com", [a[2].id]: "9812345678", [a[3].id]: "Class 12", [a[4].id]: "Maths", [a[5].id]: "Morning", [a[7].id]: "Yes" }, "New", 1, "pay_demo2"),
    mk(workshop.id, { [workshop.fields[0].id]: "Demo Attendee", [workshop.fields[1].id]: "attendee@example.com", [workshop.fields[2].id]: "9000000001", [workshop.fields[3].id]: "2" }, "Reviewed", 3, "pay_demo3"),
  ];
  const payments: AppState["payments"] = [
    { id: uid("pay"), formId: admission.id, amount: 500, method: "UPI", status: "paid", orderId: "order_demo1", paymentId: "pay_demo1", createdAt: now, simulated: true, demo: true },
    { id: uid("pay"), formId: admission.id, amount: 500, method: "Card", status: "paid", orderId: "order_demo2", paymentId: "pay_demo2", createdAt: now, simulated: true, demo: true },
    { id: uid("pay"), formId: workshop.id, amount: 999, method: "UPI", status: "paid", orderId: "order_demo3", paymentId: "pay_demo3", createdAt: now, simulated: true, demo: true },
  ];
  return { forms: [admission, workshop, feedback], responses, payments, syncJobs: [] };
}

export function loadState(): AppState {
  if (typeof window === "undefined") return seedState();
  const raw = localStorage.getItem(KEY);
  if (raw === null) {
    const seed = seedState();
    saveState(seed);
    return seed;
  }
  const state = JSON.parse(raw) as AppState;
  if (![state.forms, state.responses, state.payments, state.syncJobs].every(Array.isArray)) throw Error("Invalid workspace");
  state.forms.forEach(form => { form.destination ??= "sheets+dashboard"; });
  return state;
}

export function saveState(state: AppState) {
  if (typeof window !== "undefined") localStorage.setItem(KEY, JSON.stringify(state));
}

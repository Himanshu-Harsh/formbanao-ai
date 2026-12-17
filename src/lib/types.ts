export type FieldType =
  | "text" | "longtext" | "email" | "phone" | "number" | "date" | "time"
  | "dropdown" | "radio" | "checkboxes" | "rating" | "yesno" | "file"
  | "consent" | "payment";

export interface FieldCondition { fieldId: string; equals: string }

export interface FormField {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  /** Optional INR price per choice option (tiered tickets / merchandise add-ons). */
  optionPrices?: Record<string, number>;
  placeholder?: string;
  help?: string;
  amount?: number; // INR, payment fields
  /** Links a payment field to a choice field whose optionPrices determine the checkout total. */
  priceFieldId?: string;
  multiplyByQuantity?: boolean;
  condition?: FieldCondition;
}

export type FormStatus = "draft" | "published";

/** Where responses go: (1) directly integrated Google Sheet, (2) FormBanao dashboard. */
export type Destination = "sheets+dashboard" | "sheets-only" | "dashboard-only";

export type FormTemplateId = "classic" | "fest" | "editorial" | "minimal" | "pastel" | "midnight";
export type FormSurfaceMode = "paper" | "warm" | "tinted" | "dark";
export type FormFontStyle = "sans" | "serif" | "mono";
export type FormRadiusStyle = "sharp" | "rounded" | "pill";
export type FormHeaderStyle = "bar" | "banner" | "clean";

export interface FormStyle {
  template: FormTemplateId;
  surface: FormSurfaceMode;
  font: FormFontStyle;
  radius: FormRadiusStyle;
  header: FormHeaderStyle;
  badge?: string;
}

export interface LinkedSheet {
  spreadsheetId: string;
  title: string;
  url?: string; // real Google Sheets URL when connected for real
  mode: "mock" | "google";
  connectedAt: string;
  lastSyncedAt?: string;
  tabs: string[];
  columns?: string[];
}

export interface FormDef {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: FormStatus;
  theme: string; // accent hex
  style?: FormStyle;
  fields: FormField[];
  createdAt: string;
  updatedAt: string;
  version: number;
  demo?: boolean;
  destination: Destination;
  sheet?: LinkedSheet;
  paused?: boolean;
  limit?: number;
  quantityFieldId?: string;
}

export type ResponseStatus = "New" | "Reviewed" | "Contacted" | "Converted" | "Rejected";

export interface FormResponse {
  id: string;
  formId: string;
  submittedAt: string;
  answers: Record<string, string>;
  status: ResponseStatus;
  notes: string;
  paymentId?: string;
  demo?: boolean;
}

export type PaymentStatus = "created" | "paid" | "failed" | "cancelled" | "refunded";

export interface Payment {
  id: string;
  formId: string;
  responseId?: string;
  amount: number; // INR
  method: string; // UPI | Card | Netbanking | Wallet
  status: PaymentStatus;
  orderId: string;
  paymentId: string;
  createdAt: string;
  simulated: boolean;
  demo?: boolean;
}

export interface SyncJob {
  id: string;
  formId: string;
  recordId?: string;
  kind: "response" | "payment" | "form";
  status: "queued" | "synced" | "failed";
  attempts: number;
  createdAt: string;
  message: string;
}

export interface AppState {
  forms: FormDef[];
  responses: FormResponse[];
  payments: Payment[];
  syncJobs: SyncJob[];
}

export const uid = (prefix = "id") =>
  `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;

export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "form";

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Short text" },
  { value: "longtext", label: "Long text" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Indian mobile" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "time", label: "Time" },
  { value: "dropdown", label: "Dropdown" },
  { value: "radio", label: "Single choice" },
  { value: "checkboxes", label: "Multiple choice" },
  { value: "rating", label: "Rating (1–5)" },
  { value: "yesno", label: "Yes / No" },
  { value: "file", label: "File upload" },
  { value: "consent", label: "Consent" },
  { value: "payment", label: "Payment (Razorpay)" },
];

export const THEMES = ["#6655D9", "#171A35", "#0E7C66", "#B3541E", "#9D2C5A", "#1D6FB8"];
export const RESPONSE_STATUSES: ResponseStatus[] = ["New", "Reviewed", "Contacted", "Converted", "Rejected"];

import { applyChatEdit, safetyCheck, validateFormSchema } from "./agent";
import { FIELD_TYPES, FormDef, FormField, uid } from "./types";

/**
 * Real AI provider path (server-only). Gemini understands arbitrary
 * English/Hindi/Hinglish/Devanagari commands; the local deterministic
 * parser remains the offline fallback. Every AI-returned schema passes
 * validateFormSchema + credential-field blocking before it is applied.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface ClarificationContext {
  originalCommand: string;
  question: string;
  answer?: string;
}

export type AiEditResult =
  | { action: "edit"; form: FormDef; message: string; mode: "gemini" | "local-fallback"; changed: true }
  | { action: "clarify"; question: string; options?: string[]; mode: "gemini" | "local-fallback"; changed: false };

export function geminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AI_MODE === "gemini" && Boolean(env.GEMINI_API_KEY);
}

export function buildEditPrompt(
  form: FormDef,
  command: string,
  context?: ClarificationContext | null,
  history: { role: string; text: string }[] = []
): { system: string; user: string } {
  const system = [
    "You are FormBanao AI, a form-building agent for Indian users.",
    "Understand commands in English, Hindi, Hinglish (Roman Hindi) and Devanagari.",
    "Reply with ONLY one JSON object, no markdown fences.",
    'Either {"action":"edit","form":<full updated form schema>,"message":"<short summary in the user\'s language mix>"}',
    'or {"action":"clarify","question":"<one specific follow-up question>","options":["<suggested answer>", "..."]}.',
    "Ask a clarification question whenever the command is vague or ambiguous — for example",
    '"subjects change karo" must ask which subjects/options they want and list the current options.',
    "Never guess a vague change. Preserve unrelated fields and existing field IDs exactly.",
    "Keep the form id, slug, status, destination and sheet unchanged.",
    "Field types allowed: " + FIELD_TYPES.map((t) => t.value).join(", ") + ".",
    "Choice fields (dropdown/radio/checkboxes) need at least 2 options.",
    "Never add password, OTP, PIN, CVV, card-number or banking-credential fields.",
    "Payment fields are Razorpay registration fees in INR only; never invent payment credentials.",
  ].join("\n");
  const user = [
    `Current form schema:\n${JSON.stringify(form)}`,
    history.length ? `Recent chat:\n${history.slice(-6).map((m) => `${m.role}: ${m.text}`).join("\n")}` : "",
    context
      ? `Clarification context: original command was "${context.originalCommand}", you asked "${context.question}", ` +
        `and the user answered "${context.answer ?? command}". Complete the original command using that answer.`
      : "",
    `User command: ${command}`,
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

function sanitizeForm(raw: unknown, current: FormDef): FormDef {
  if (!raw || typeof raw !== "object") throw new Error("AI returned no form schema");
  const r = raw as Record<string, unknown>;
  const allowed = new Set(FIELD_TYPES.map((t) => t.value));
  const existingIds = new Set(current.fields.map((f) => f.id));
  const rawFields = Array.isArray(r.fields) ? r.fields : [];
  const fields: FormField[] = rawFields.map((item) => {
    const f = (item ?? {}) as Record<string, unknown>;
    const type = allowed.has(f.type as never) ? (f.type as FormField["type"]) : "text";
    const options = Array.isArray(f.options)
      ? [...new Set(f.options.map((o) => String(o).trim()).filter(Boolean))]
      : undefined;
    return {
      id: typeof f.id === "string" && existingIds.has(f.id) ? f.id : uid("f"),
      label: String(f.label ?? "").trim(),
      type,
      required: Boolean(f.required),
      ...(options?.length ? { options } : {}),
      ...(typeof f.placeholder === "string" && f.placeholder ? { placeholder: f.placeholder } : {}),
      ...(typeof f.help === "string" && f.help ? { help: f.help } : {}),
      ...(type === "payment" && typeof f.amount === "number" ? { amount: f.amount } : {}),
      ...(f.condition && typeof f.condition === "object"
        ? { condition: f.condition as FormField["condition"] } : {}),
    };
  });
  // Drop conditions pointing at fields that no longer exist.
  const ids = new Set(fields.map((f) => f.id));
  fields.forEach((f) => { if (f.condition && !ids.has(f.condition.fieldId)) delete f.condition; });
  return {
    ...current,
    title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : current.title,
    description: typeof r.description === "string" ? r.description : current.description,
    theme: typeof r.theme === "string" && /^#[0-9a-f]{6}$/i.test(r.theme) ? r.theme : current.theme,
    fields,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  };
}

/** Parse + validate a Gemini structured response. Throws on anything unsafe/invalid. */
export function parseAiEditResponse(text: string, current: FormDef): AiEditResult {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let data: Record<string, unknown>;
  try { data = JSON.parse(cleaned); } catch { throw new Error("AI returned non-JSON output"); }
  if (data.action === "clarify") {
    const question = typeof data.question === "string" ? data.question.trim() : "";
    if (!question) throw new Error("AI clarification had no question");
    const options = Array.isArray(data.options)
      ? data.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 6) : undefined;
    return { action: "clarify", question, options, mode: "gemini", changed: false };
  }
  if (data.action !== "edit") throw new Error(`AI returned unknown action: ${String(data.action)}`);
  const form = sanitizeForm(data.form, current);
  const blocked = form.fields.map((f) => safetyCheck(f.label)).find(Boolean);
  if (blocked) throw new Error(blocked);
  const errors = validateFormSchema(form);
  if (errors.length) throw new Error(`AI schema invalid: ${errors.join(" ")}`);
  return {
    action: "edit", form, mode: "gemini", changed: true,
    message: typeof data.message === "string" && data.message.trim() ? data.message.trim() : "Form updated.",
  };
}

type FetchImpl = typeof fetch;

export async function callGeminiEdit(args: {
  form: FormDef; command: string; context?: ClarificationContext | null;
  history?: { role: string; text: string }[];
  apiKey?: string; model?: string; fetchImpl?: FetchImpl;
}): Promise<AiEditResult> {
  const apiKey = args.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");
  const model = args.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
  const { system, user } = buildEditPrompt(args.form, args.command, args.context, args.history);
  const doFetch = args.fetchImpl ?? fetch;
  const res = await doFetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini API failed (${res.status})`);
  const data = await res.json().catch(() => null) as
    { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text) throw new Error("Gemini returned no text");
  return parseAiEditResponse(text, args.form);
}

/** Local parser fallback, labelled; vague commands become clarifications. */
export function localFallbackEdit(
  form: FormDef, command: string, context?: ClarificationContext | null
): AiEditResult {
  const attempts = context
    ? [`${context.originalCommand} ${context.answer ?? command}`, context.answer ?? command, command]
    : [command];
  // "subjects change karo" + answer "Physics aur Chemistry" -> set option list.
  if (context) {
    const answer = (context.answer ?? command).trim();
    const choice = form.fields.find((f) => ["dropdown", "radio", "checkboxes"].includes(f.type)
      && context.originalCommand.toLowerCase().includes(f.label.split("/")[0].trim().toLowerCase().replace(/s$/, "")));
    if (choice && /,| aur | and /i.test(answer)) {
      const list = answer.replace(/ aur | and /gi, ", ");
      attempts.unshift(`${choice.label.split("/")[0].trim()} ko ${list} kar do`);
    }
  }
  for (const attempt of attempts) {
    const r = applyChatEdit(form, attempt);
    if (r.changed) return { action: "edit", form: r.form, message: r.reply, mode: "local-fallback", changed: true };
  }
  const r = applyChatEdit(form, command);
  return { action: "clarify", question: r.reply, mode: "local-fallback", changed: false };
}

/** Gemini when configured; local parser otherwise or on any API/validation failure. */
export async function resolveChatEdit(args: {
  form: FormDef; command: string; context?: ClarificationContext | null;
  history?: { role: string; text: string }[];
  env?: NodeJS.ProcessEnv; fetchImpl?: FetchImpl;
}): Promise<AiEditResult & { fallbackReason?: string }> {
  const env = args.env ?? process.env;
  if (!geminiConfigured(env)) return localFallbackEdit(args.form, args.command, args.context);
  try {
    return await callGeminiEdit({
      ...args, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, fetchImpl: args.fetchImpl,
    });
  } catch (err) {
    const fallback = localFallbackEdit(args.form, args.command, args.context);
    return { ...fallback, fallbackReason: err instanceof Error ? err.message : "Gemini unavailable" };
  }
}

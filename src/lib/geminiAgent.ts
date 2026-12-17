import { applyChatEdit, generateFormFromPrompt, safetyCheck, validateFormSchema } from "./agent";
import { FIELD_TYPES, FormDef, FormField, FormStyle, slugify, uid } from "./types";
import { FORM_STYLE_PRESETS } from "./themes";
import { retrieveNicheContext } from "./nicheRag";

/**
 * Multi-provider AI agent router:
 *   Gemini (primary) -> OpenRouter (secondary fallback) -> Local RAG Parser (offline fallback).
 *
 * Every hop receives the same ContextEnvelope (pinned form state, constraints,
 * full recent chat turns, pending clarification, and retrieved niche RAG context)
 * so switching models or falling back never loses conversation context.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash";

export type AiMode = "gemini" | "openrouter" | "local-fallback";

export interface ClarificationContext {
  originalCommand: string;
  question: string;
  answer?: string;
}

export interface ChatTurn {
  role: string;
  text: string;
}

export interface ContextEnvelope {
  form: FormDef;
  command: string;
  context: ClarificationContext | null;
  history: ChatTurn[];
  pinnedConstraints: string[];
  ragBlock: string;
}

export type AiEditResult =
  | { action: "edit"; form: FormDef; message: string; steps?: string[]; mode: AiMode; changed: true }
  | { action: "create"; form: FormDef; message: string; steps?: string[]; mode: AiMode; changed: true }
  | { action: "clarify"; question: string; options?: string[]; mode: AiMode; changed: false };

export function geminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.AI_MODE === "gemini" || !env.AI_MODE) && Boolean(env.GEMINI_API_KEY);
}

export function openRouterConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AI_MODE !== "local" && Boolean(env.OPENROUTER_API_KEY);
}

/**
 * Builds a deterministic, provider-agnostic context snapshot from the live form schema,
 * conversation history, pending clarification, and retrieved niche RAG packs.
 */
export function buildContextEnvelope(
  form: FormDef,
  command: string,
  context?: ClarificationContext | null,
  history: ChatTurn[] = []
): ContextEnvelope {
  const recentHistory = history.slice(-12);
  const pinnedConstraints: string[] = [
    `Active form: "${form.title}" (status: ${form.status}, destination: ${form.destination})`,
    form.style?.badge ? `Pinned scope badge: ${form.style.badge}` : "",
    form.description ? `Description: ${form.description}` : "",
    `Fields (${form.fields.length}): ${form.fields.map((f) => `${f.label} [${f.type}${f.required ? ", required" : ""}]`).join(", ")}`,
  ];

  const pay = form.fields.find((f) => f.type === "payment");
  if (pay) {
    const linked = pay.priceFieldId ? form.fields.find((f) => f.id === pay.priceFieldId) : undefined;
    if (linked?.optionPrices) {
      pinnedConstraints.push(`Tiered pricing on "${linked.label}": ${Object.entries(linked.optionPrices).map(([k, v]) => `${k}=₹${v}`).join(", ")}`);
    } else if (linked) {
      pinnedConstraints.push(`Per-item pricing: ₹${pay.amount ?? 0} per selection in "${linked.label}"`);
    } else {
      pinnedConstraints.push(`Fixed fee: ₹${pay.amount ?? 0}`);
    }
  }

  if (form.limit) {
    const qty = form.quantityFieldId ? form.fields.find((f) => f.id === form.quantityFieldId)?.label : "1 per response";
    pinnedConstraints.push(`Capacity limit: ${form.limit} (counted by ${qty})`);
  }

  const conds = form.fields.filter((f) => f.condition).map((f) => {
    const parent = form.fields.find((p) => p.id === f.condition?.fieldId)?.label ?? f.condition?.fieldId;
    return `"${f.label}" shown only when "${parent}" == "${f.condition?.equals}"`;
  });
  if (conds.length) pinnedConstraints.push(`Visibility rules: ${conds.join("; ")}`);

  if (context) {
    pinnedConstraints.push(`Pending clarification -> original: "${context.originalCommand}" | asked: "${context.question}" | answer: "${context.answer ?? command}"`);
  }

  const userTurns = recentHistory
    .filter((m) => m.role === "you" || m.role === "user")
    .slice(-4)
    .map((m) => m.text);
  const rag = retrieveNicheContext([command, ...userTurns].join(" "), form);

  return {
    form,
    command,
    context: context ?? null,
    history: recentHistory,
    pinnedConstraints: pinnedConstraints.filter(Boolean),
    ragBlock: rag.promptBlock,
  };
}

export function buildEditPrompt(
  form: FormDef,
  command: string,
  context?: ClarificationContext | null,
  history: ChatTurn[] = []
): { system: string; user: string; envelope: ContextEnvelope } {
  const envelope = buildContextEnvelope(form, command, context, history);
  const system = [
    "You are FormBanao AI, a complete form-building agent for Indian teams and organisers.",
    "Understand spoken or typed English, Hindi, Hinglish (Roman Hindi), and Devanagari, including Hindi numbers like 'साढ़े 700' (750), 'डेढ़ सौ' (150), 'ढाई सौ' (250), 'दो हजार' (2000), and voice-typing slips.",
    "Reply with ONLY one JSON object, no markdown fences.",
    'Choose one of three actions:',
    '1) {"action":"edit","form":<full updated form schema>,"message":"<short summary>","steps":["<step 1>","<step 2>"]}',
    '2) {"action":"create","form":<brand-new form schema>,"message":"<short summary>","steps":["<step 1>","<step 2>"]}',
    '3) {"action":"clarify","question":"<one specific follow-up question>","options":["<suggested answer>","..."]}.',
    "Use action=\"create\" ONLY when the user asks to create/build a brand-new form for a new event or purpose. Otherwise use action=\"edit\" and preserve all prior constraints, unrelated fields, and existing field IDs.",
    "Ask a clarification question ONLY when an edit command is genuinely vague (e.g. 'subjects change karo' without saying which options). Never clarify when the user already gave enough details.",
    "SINGLE-OPTION RESTRICTION RULE: Never emit a dropdown/radio/checkboxes field with fewer than 2 options. If the user says a form is ONLY for one value (e.g. 'only B.Tech CSE, no other branch'), REMOVE that selector field and record the fixed scope in form.style.badge and/or form.description.",
    "ANTI-HALLUCINATION RULE: Ground field names and dropdown options in the retrieved domain context and the user's words. Never invent unrequested fields, prices, or sensitive credential fields.",
    "Field types allowed: " + FIELD_TYPES.map((t) => t.value).join(", ") + ".",
    "Choice fields (dropdown/radio/checkboxes) need at least 2 options.",
    "TIERED & PER-ITEM PRICING RULE: Never put more than one payment field on a form! (a) For tiered packages (e.g. '₹400 without hoodie and ₹750 with hoodie'), create ONE radio/dropdown field with options + optionPrices map and ONE payment field with amount:<minPrice> and priceFieldId:<tierFieldId>. (b) For per-item pricing (e.g. '₹2,000 per selected subject'), create ONE checkboxes field of subjects/items and ONE payment field with amount:2000 and priceFieldId:<checkboxesFieldId> (without optionPrices) so checkout multiplies amount by selected count.",
    "CAPACITY & CONDITIONAL LOGIC: You may set form.limit (positive integer), form.quantityFieldId, and field.condition ({fieldId, equals}).",
    `THEME ENGINE: You may set form.theme (#RRGGBB) and form.style ({template: ${FORM_STYLE_PRESETS.map((p) => p.id).join("|")}, surface: paper|warm|tinted|dark, font: sans|serif|mono, radius: sharp|rounded|pill, header: bar|banner|clean, badge?: string}).`,
    "Never add password, OTP, PIN, CVV, card-number or banking-credential fields.",
  ].join("\n");

  const user = [
    envelope.ragBlock,
    `PINNED SESSION CONTEXT (preserve across all edits):\n- ${envelope.pinnedConstraints.join("\n- ")}`,
    `Current form schema:\n${JSON.stringify(form)}`,
    envelope.history.length
      ? `Recent conversation (full context handoff):\n${envelope.history.map((m) => `${m.role}: ${m.text}`).join("\n")}`
      : "",
    envelope.context
      ? `Clarification context: original command was "${envelope.context.originalCommand}", previously asked "${envelope.context.question}", ` +
        `and the user answered "${envelope.context.answer ?? command}". Complete the original command using that answer.`
      : "",
    `Latest user command: ${command}`,
  ].filter(Boolean).join("\n\n");

  return { system, user, envelope };
}

function sanitizeStyle(raw: unknown, current?: FormStyle): FormStyle | undefined {
  if (!raw || typeof raw !== "object") return current;
  const s = raw as Record<string, unknown>;
  const templates = new Set(["classic", "fest", "editorial", "minimal", "pastel", "midnight"]);
  const surfaces = new Set(["paper", "warm", "tinted", "dark"]);
  const fonts = new Set(["sans", "serif", "mono"]);
  const radii = new Set(["sharp", "rounded", "pill"]);
  const headers = new Set(["bar", "banner", "clean"]);
  return {
    template: templates.has(String(s.template)) ? (s.template as FormStyle["template"]) : current?.template ?? "classic",
    surface: surfaces.has(String(s.surface)) ? (s.surface as FormStyle["surface"]) : current?.surface ?? "paper",
    font: fonts.has(String(s.font)) ? (s.font as FormStyle["font"]) : current?.font ?? "sans",
    radius: radii.has(String(s.radius)) ? (s.radius as FormStyle["radius"]) : current?.radius ?? "rounded",
    header: headers.has(String(s.header)) ? (s.header as FormStyle["header"]) : current?.header ?? "bar",
    ...(typeof s.badge === "string" && s.badge.trim() ? { badge: s.badge.trim().slice(0, 48) } : {}),
  };
}

function sanitizeForm(raw: unknown, current: FormDef, isCreate = false): FormDef {
  if (!raw || typeof raw !== "object") throw new Error("AI returned no form schema");
  const r = raw as Record<string, unknown>;
  const allowed = new Set(FIELD_TYPES.map((t) => t.value));
  const existingIds = new Set(current.fields.map((f) => f.id));
  const rawFields = Array.isArray(r.fields) ? r.fields : [];

  const idMap = new Map<string, string>();
  let fields: FormField[] = rawFields.map((item) => {
    const f = (item ?? {}) as Record<string, unknown>;
    const rawId = typeof f.id === "string" ? f.id : "";
    const nextId = !isCreate && rawId && existingIds.has(rawId) ? rawId : uid("f");
    if (rawId) idMap.set(rawId, nextId);
    const type = allowed.has(f.type as never) ? (f.type as FormField["type"]) : "text";
    const options = Array.isArray(f.options)
      ? [...new Set(f.options.map((o) => String(o).trim()).filter(Boolean))]
      : undefined;
    const optionPrices = f.optionPrices && typeof f.optionPrices === "object"
      ? Object.fromEntries(
          Object.entries(f.optionPrices as Record<string, unknown>)
            .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v >= 0)
            .map(([k, v]) => [k, Number(v)])
        )
      : undefined;
    const rawCond = f.condition && typeof f.condition === "object" ? (f.condition as Record<string, unknown>) : null;
    const condition = rawCond && typeof rawCond.fieldId === "string" && typeof rawCond.equals === "string"
      ? { fieldId: rawCond.fieldId, equals: rawCond.equals }
      : undefined;
    return {
      id: nextId,
      label: String(f.label ?? "").trim(),
      type,
      required: Boolean(f.required),
      ...(options?.length ? { options } : {}),
      ...(optionPrices && Object.keys(optionPrices).length ? { optionPrices } : {}),
      ...(typeof f.placeholder === "string" && f.placeholder ? { placeholder: f.placeholder } : {}),
      ...(typeof f.help === "string" && f.help ? { help: f.help } : {}),
      ...(type === "payment" && typeof f.amount === "number" ? { amount: f.amount } : {}),
      ...(typeof f.priceFieldId === "string" && f.priceFieldId ? { priceFieldId: f.priceFieldId } : {}),
      ...(typeof f.multiplyByQuantity === "boolean" ? { multiplyByQuantity: f.multiplyByQuantity } : {}),
      ...(condition ? { condition } : {}),
    };
  });

  const paymentFields = fields.filter((f) => f.type === "payment");
  if (paymentFields.length > 1) {
    const tierOptions = paymentFields.map((p) => `${p.label || "Option"} (₹${p.amount ?? 0})`);
    const optionPrices = Object.fromEntries(paymentFields.map((p, idx) => [tierOptions[idx], p.amount ?? 0]));
    const tierField: FormField = {
      id: uid("f"),
      label: "Registration package",
      type: "radio",
      required: true,
      options: tierOptions,
      optionPrices,
    };
    const minAmount = Math.min(...paymentFields.map((p) => p.amount ?? 499).filter((n) => n > 0));
    const singlePay: FormField = {
      id: paymentFields[0].id,
      label: "Registration fee",
      type: "payment",
      required: true,
      amount: Number.isFinite(minAmount) ? minAmount : 499,
      priceFieldId: tierField.id,
    };
    fields = [...fields.filter((f) => f.type !== "payment"), tierField, singlePay];
  }

  const ids = new Set(fields.map((f) => f.id));
  fields.forEach((f) => {
    if (f.condition) {
      const mapped = idMap.get(f.condition.fieldId) ?? f.condition.fieldId;
      if (ids.has(mapped)) f.condition.fieldId = mapped;
      else delete f.condition;
    }
    if (f.priceFieldId) {
      const mapped = idMap.get(f.priceFieldId) ?? f.priceFieldId;
      if (ids.has(mapped)) f.priceFieldId = mapped;
      else delete f.priceFieldId;
    }
  });

  const title = typeof r.title === "string" && r.title.trim() ? r.title.trim() : current.title;
  const now = new Date().toISOString();
  const limit = typeof r.limit === "number" && Number.isSafeInteger(r.limit) && r.limit >= 1 ? r.limit : isCreate ? undefined : current.limit;
  const rawQty = typeof r.quantityFieldId === "string" ? (idMap.get(r.quantityFieldId) ?? r.quantityFieldId) : undefined;
  const quantityFieldId = rawQty && ids.has(rawQty) ? rawQty : (!isCreate && current.quantityFieldId && ids.has(current.quantityFieldId) ? current.quantityFieldId : undefined);

  if (isCreate) {
    return {
      id: uid("form"),
      slug: `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      description: typeof r.description === "string" ? r.description : "",
      status: "draft",
      theme: typeof r.theme === "string" && /^#[0-9a-f]{6}$/i.test(r.theme) ? r.theme : "#6655D9",
      style: sanitizeStyle(r.style),
      fields,
      createdAt: now,
      updatedAt: now,
      version: 1,
      destination: "sheets+dashboard",
      ...(limit ? { limit } : {}),
      ...(quantityFieldId ? { quantityFieldId } : {}),
    };
  }

  return {
    ...current,
    title,
    description: typeof r.description === "string" ? r.description : current.description,
    theme: typeof r.theme === "string" && /^#[0-9a-f]{6}$/i.test(r.theme) ? r.theme : current.theme,
    style: sanitizeStyle(r.style, current.style),
    fields,
    limit,
    quantityFieldId,
    version: current.version + 1,
    updatedAt: now,
  };
}

/** Parse + validate a structured AI response from any LLM provider. */
export function parseAiEditResponse(text: string, current: FormDef, mode: AiMode = "gemini"): AiEditResult {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let data: Record<string, unknown>;
  try { data = JSON.parse(cleaned); } catch { throw new Error("AI returned non-JSON output"); }
  if (data.action === "clarify") {
    const question = typeof data.question === "string" ? data.question.trim() : "";
    if (!question) throw new Error("AI clarification had no question");
    const options = Array.isArray(data.options)
      ? data.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 6) : undefined;
    return { action: "clarify", question, options, mode, changed: false };
  }
  if (data.action !== "edit" && data.action !== "create") {
    throw new Error(`AI returned unknown action: ${String(data.action)}`);
  }
  const isCreate = data.action === "create";
  const form = sanitizeForm(data.form, current, isCreate);
  const blocked = form.fields.map((f) => safetyCheck(f.label)).find(Boolean);
  if (blocked) throw new Error(blocked);
  const errors = validateFormSchema(form);
  if (errors.length) throw new Error(`AI schema invalid: ${errors.join(" ")}`);
  const steps = Array.isArray(data.steps)
    ? data.steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
    : undefined;
  return {
    action: isCreate ? "create" : "edit",
    form,
    steps,
    mode,
    changed: true,
    message: typeof data.message === "string" && data.message.trim() ? data.message.trim() : isCreate ? "New form created." : "Form updated.",
  };
}

type FetchImpl = typeof fetch;

/** Shared validation + 1-hop self-repair runner for any LLM completion callback. */
async function executeWithSelfRepair(
  requestCompletion: (promptText: string) => Promise<string>,
  basePrompt: string,
  currentForm: FormDef,
  mode: AiMode
): Promise<AiEditResult> {
  const rawText = await requestCompletion(basePrompt);
  try {
    return parseAiEditResponse(rawText, currentForm, mode);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid schema";
    if (/Blocked for safety/i.test(msg)) throw err;
    const repairedText = await requestCompletion(
      `${basePrompt}\n\nYour previous JSON failed validation: "${msg}". ` +
      `Fix that exact issue (for example, remove any 1-option choice field and move that fixed value into style.badge/description) and return valid JSON.`
    );
    return parseAiEditResponse(repairedText, currentForm, mode);
  }
}

export async function callGeminiEdit(args: {
  form: FormDef; command: string; context?: ClarificationContext | null;
  history?: ChatTurn[];
  apiKey?: string; model?: string; fetchImpl?: FetchImpl;
}): Promise<AiEditResult> {
  const apiKey = args.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");
  const model = args.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
  const { system, user } = buildEditPrompt(args.form, args.command, args.context, args.history);
  const doFetch = args.fetchImpl ?? fetch;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  async function requestGemini(promptText: string): Promise<string> {
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null) as
          { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
        const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        if (!text) throw new Error("Gemini returned no text");
        return text;
      }
      lastStatus = res.status;
      if ((res.status === 429 || res.status === 503) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      break;
    }
    throw new Error(`Gemini API failed (${lastStatus})`);
  }

  return executeWithSelfRepair(requestGemini, user, args.form, "gemini");
}

export async function callOpenRouterEdit(args: {
  form: FormDef; command: string; context?: ClarificationContext | null;
  history?: ChatTurn[];
  apiKey?: string; model?: string; siteUrl?: string; fetchImpl?: FetchImpl;
}): Promise<AiEditResult> {
  const apiKey = args.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY not configured");
  const model = args.model ?? process.env.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL;
  const { system, user } = buildEditPrompt(args.form, args.command, args.context, args.history);
  const doFetch = args.fetchImpl ?? fetch;
  const url = "https://openrouter.ai/api/v1/chat/completions";

  async function requestOpenRouter(promptText: string): Promise<string> {
    let lastStatus = 0;
    let useJsonFormat = true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await doFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey!}`,
          "HTTP-Referer": args.siteUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://formbanao-ai.vercel.app",
          "X-Title": "FormBanao AI",
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: system },
            { role: "user", content: promptText },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null) as
          { choices?: { message?: { content?: string } }[] } | null;
        const text = data?.choices?.[0]?.message?.content ?? "";
        if (!text) throw new Error("OpenRouter returned no text");
        return text;
      }
      lastStatus = res.status;
      if (res.status === 400 && useJsonFormat) {
        useJsonFormat = false;
        continue;
      }
      if ((res.status === 429 || res.status === 503) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      break;
    }
    throw new Error(`OpenRouter API failed (${lastStatus})`);
  }

  return executeWithSelfRepair(requestOpenRouter, user, args.form, "openrouter");
}

/**
 * Local RAG-backed deterministic fallback that receives the full ContextEnvelope
 * (clarifications + recent user context) so fallback never forgets prior turns.
 */
export function localFallbackEdit(
  form: FormDef, command: string, context?: ClarificationContext | null, history: ChatTurn[] = []
): AiEditResult {
  const envelope = buildContextEnvelope(form, command, context, history);
  const lastUserTurn = [...envelope.history]
    .reverse()
    .find((m) => (m.role === "you" || m.role === "user") && m.text.trim() !== command.trim())
    ?.text;

  const attempts = context
    ? [`${context.originalCommand} ${context.answer ?? command}`, context.answer ?? command, command]
    : lastUserTurn && command.split(/\s+/).length <= 6
      ? [command, `${lastUserTurn} ${command}`]
      : [command];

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
    if (r.changed) {
      return {
        action: r.created ? "create" : "edit",
        form: r.form,
        message: r.reply,
        steps: r.steps,
        mode: "local-fallback",
        changed: true,
      };
    }
  }
  const r = applyChatEdit(form, command);
  return { action: "clarify", question: r.reply, mode: "local-fallback", changed: false };
}

/**
 * Context-preserving multi-provider chain:
 *   Gemini (if configured) -> OpenRouter (if configured) -> Local RAG fallback.
 */
export async function resolveChatEdit(args: {
  form: FormDef; command: string; context?: ClarificationContext | null;
  history?: ChatTurn[];
  env?: NodeJS.ProcessEnv; fetchImpl?: FetchImpl;
}): Promise<AiEditResult & { fallbackReason?: string; attemptedProviders?: AiMode[] }> {
  const env = args.env ?? process.env;
  const reasons: string[] = [];
  const attemptedProviders: AiMode[] = [];

  if (geminiConfigured(env)) {
    attemptedProviders.push("gemini");
    try {
      return await callGeminiEdit({
        ...args, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, fetchImpl: args.fetchImpl,
      });
    } catch (err) {
      reasons.push(`gemini: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  if (openRouterConfigured(env)) {
    attemptedProviders.push("openrouter");
    try {
      const res = await callOpenRouterEdit({
        ...args, apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL, fetchImpl: args.fetchImpl,
      });
      return { ...res, attemptedProviders, ...(reasons.length ? { fallbackReason: reasons.join(" | ") } : {}) };
    } catch (err) {
      reasons.push(`openrouter: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  attemptedProviders.push("local-fallback");
  const fallback = localFallbackEdit(args.form, args.command, args.context, args.history);
  return {
    ...fallback,
    attemptedProviders,
    ...(reasons.length ? { fallbackReason: reasons.join(" | ") } : {}),
  };
}

/**
 * Multi-provider generation for initial dashboard prompts:
 *   Gemini -> OpenRouter -> deterministic local generator.
 */
export async function resolveFormGeneration(args: {
  prompt: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchImpl;
}): Promise<{ form: FormDef; notes: string[]; mode: AiMode; fallbackReason?: string }> {
  const env = args.env ?? process.env;
  const local = generateFormFromPrompt(args.prompt);
  const command = `Create a brand-new form from this instruction, replacing the draft fields/title/description as needed: ${args.prompt}`;
  const reasons: string[] = [];

  if (geminiConfigured(env)) {
    try {
      const r = await callGeminiEdit({
        form: local.form, command, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, fetchImpl: args.fetchImpl,
      });
      if ((r.action === "edit" || r.action === "create") && !validateFormSchema(r.form).length) {
        return { form: r.form, notes: [r.message], mode: "gemini" };
      }
    } catch (err) {
      reasons.push(`gemini: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  if (openRouterConfigured(env)) {
    try {
      const r = await callOpenRouterEdit({
        form: local.form, command, apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL, fetchImpl: args.fetchImpl,
      });
      if ((r.action === "edit" || r.action === "create") && !validateFormSchema(r.form).length) {
        return {
          form: r.form,
          notes: [r.message],
          mode: "openrouter",
          ...(reasons.length ? { fallbackReason: reasons.join(" | ") } : {}),
        };
      }
    } catch (err) {
      reasons.push(`openrouter: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  return {
    form: local.form,
    notes: [...local.notes, "Generated with the local RAG parser (LLM providers unavailable or unconfigured)."],
    mode: "local-fallback",
    ...(reasons.length ? { fallbackReason: reasons.join(" | ") } : {}),
  };
}

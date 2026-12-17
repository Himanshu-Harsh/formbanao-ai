import { NextRequest, NextResponse } from "next/server";
import { safetyCheck, validateFormSchema } from "@/lib/agent";
import { ClarificationContext, resolveChatEdit } from "@/lib/geminiAgent";
import { FormDef } from "@/lib/types";

/**
 * AI chat-edit boundary. AI_MODE=gemini + GEMINI_API_KEY uses Gemini
 * structured JSON (edit or clarify); otherwise the local parser runs and
 * the response is labelled mode:"local-fallback".
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as {
    form?: FormDef; command?: string;
    context?: ClarificationContext | null;
    history?: { role: string; text: string }[];
  } | null;
  if (!body?.form || typeof body.command !== "string" || !body.command.trim())
    return NextResponse.json({ error: "form and command are required" }, { status: 400 });
  const blocked = safetyCheck(body.command);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 422 });
  const formErrors = validateFormSchema(body.form);
  if (formErrors.length && body.form.fields?.length)
    return NextResponse.json({ error: `Current form invalid: ${formErrors[0]}` }, { status: 422 });
  const result = await resolveChatEdit({
    form: body.form,
    command: body.command.trim(),
    context: body.context ?? null,
    history: Array.isArray(body.history) ? body.history.slice(-12) : [],
  });
  return NextResponse.json(result);
}

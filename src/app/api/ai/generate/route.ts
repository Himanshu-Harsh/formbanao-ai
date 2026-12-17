import { NextRequest, NextResponse } from "next/server";
import { generateFormFromPrompt, safetyCheck, validateFormSchema } from "@/lib/agent";

/**
 * AI boundary. AI_MODE=local uses the deterministic local agent.
 * For AI_MODE=gemini|openai, call the provider with structured output here
 * and pass the result through validateFormSchema before returning it.
 */
export async function POST(req: NextRequest) {
  const { prompt } = await req.json().catch(() => ({ prompt: "" }));
  if (!prompt || typeof prompt !== "string") return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  const blocked = safetyCheck(prompt);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 422 });
  const { form, notes } = generateFormFromPrompt(prompt);
  const errors = validateFormSchema(form);
  if (errors.length) return NextResponse.json({ error: errors.join(" ") }, { status: 422 });
  return NextResponse.json({ form, notes, mode: process.env.AI_MODE ?? "local" });
}

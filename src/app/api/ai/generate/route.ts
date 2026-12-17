import { NextRequest, NextResponse } from "next/server";
import { safetyCheck, validateFormSchema } from "@/lib/agent";
import { resolveFormGeneration } from "@/lib/geminiAgent";

/**
 * AI generation boundary. Routes through Gemini -> OpenRouter -> local RAG
 * parser while preserving the full prompt and niche context across hops.
 */
export async function POST(req: NextRequest) {
  const { prompt } = await req.json().catch(() => ({ prompt: "" }));
  if (!prompt || typeof prompt !== "string") return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  const blocked = safetyCheck(prompt);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 422 });
  const result = await resolveFormGeneration({ prompt });
  const errors = validateFormSchema(result.form);
  if (errors.length) return NextResponse.json({ error: errors.join(" ") }, { status: 422 });
  return NextResponse.json(result);
}

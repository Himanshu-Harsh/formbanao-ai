import { NextRequest, NextResponse } from "next/server";
import { generateFormFromPrompt, safetyCheck, validateFormSchema } from "@/lib/agent";
import { callGeminiEdit, geminiConfigured } from "@/lib/geminiAgent";

/**
 * AI boundary. AI_MODE=gemini + GEMINI_API_KEY generates via Gemini
 * structured JSON; otherwise (or on API failure) the deterministic local
 * agent runs and the response is labelled mode:"local-fallback".
 * validateFormSchema is the safety gate either way.
 */
export async function POST(req: NextRequest) {
  const { prompt } = await req.json().catch(() => ({ prompt: "" }));
  if (!prompt || typeof prompt !== "string") return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  const blocked = safetyCheck(prompt);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 422 });
  const local = generateFormFromPrompt(prompt);
  if (geminiConfigured()) {
    try {
      const result = await callGeminiEdit({
        form: local.form,
        command: `Create a brand-new form from this instruction, replacing the draft fields/title/description as needed: ${prompt}`,
      });
      if (result.action === "edit" || result.action === "create") {
        const errors = validateFormSchema(result.form);
        if (!errors.length)
          return NextResponse.json({ form: result.form, notes: [result.message], mode: "gemini" });
      }
    } catch { /* fall through to local fallback */ }
  }
  const errors = validateFormSchema(local.form);
  if (errors.length) return NextResponse.json({ error: errors.join(" ") }, { status: 422 });
  return NextResponse.json({
    form: local.form,
    notes: [...local.notes, "Generated with the local parser (Gemini not configured or unavailable)."],
    mode: "local-fallback",
  });
}

import { NextRequest, NextResponse } from "next/server";
import { transcribeAudio, VoiceLanguageMode } from "@/lib/voiceTranscribe";

/**
 * Audio transcription endpoint for bilingual Hindi/English/Hinglish voice typing.
 * Routes through Gemini native audio -> OpenRouter multimodal audio.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as {
    audioBase64?: string;
    mimeType?: string;
    language?: VoiceLanguageMode;
  } | null;
  if (!body?.audioBase64 || typeof body.audioBase64 !== "string") {
    return NextResponse.json({ error: "audioBase64 is required" }, { status: 400 });
  }
  try {
    const result = await transcribeAudio({
      audioBase64: body.audioBase64,
      mimeType: body.mimeType,
      language: body.language,
    });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Transcription failed";
    const status = msg.includes("too large") ? 413 : msg.includes("required") ? 400 : 503;
    return NextResponse.json({ error: msg }, { status });
  }
}

import { BTECH_BRANCHES, COACHING_EXAMS, EDUCATION_BOARDS } from "./nicheRag";
import { AiMode, DEFAULT_GEMINI_MODEL, DEFAULT_OPENROUTER_MODEL, geminiConfigured, openRouterConfigured } from "./geminiAgent";

export type VoiceLanguageMode = "auto" | "hinglish" | "hi-IN" | "en-IN";

const MAX_AUDIO_BASE64_CHARS = 8_000_000; // ~6 MB binary audio

const DOMAIN_VOCAB = [
  "FormBanao AI",
  "Razorpay",
  "Google Sheets",
  "Hinglish",
  "back paper",
  "hoodie",
  "without hoodie",
  "with hoodie",
  "sadhe",
  "hazar",
  "rupaye",
  ...BTECH_BRANCHES,
  ...COACHING_EXAMS,
  ...EDUCATION_BOARDS,
].join(", ");

export function buildTranscribeInstruction(lang: VoiceLanguageMode = "auto"): string {
  const modeRule =
    lang === "hi-IN"
      ? "Output Hindi in Devanagari script, keeping English technical/form terms (like B.Tech, CSE, Razorpay, email, hoodie) clear."
      : lang === "en-IN"
        ? "Output natural Indian English."
        : "Automatically detect the spoken language (English, Hindi, or mixed Hinglish) from the audio. If the speaker speaks English, output English; if Hindi, output Devanagari Hindi or natural Hinglish; if mixed Hinglish, preserve natural Hinglish/English terms (such as B.Tech CSE, back paper, hoodie, Razorpay) accurately without translating.";
  return [
    "Transcribe the user's voice command verbatim for an Indian form builder.",
    modeRule,
    `Domain vocabulary hints (use exact spelling if heard): ${DOMAIN_VOCAB}.`,
    "Return ONLY the clean transcript text with proper punctuation and numerals (e.g. 400, 750, 2000). Do not add commentary or quotes.",
  ].join(" ");
}

function mimeToOpenRouterFormat(mimeType: string): "wav" | "mp3" | "ogg" | "flac" {
  const lower = mimeType.toLowerCase();
  if (lower.includes("mp3") || lower.includes("mpeg")) return "mp3";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("flac")) return "flac";
  return "wav";
}

export interface TranscribeResult {
  transcript: string;
  mode: Exclude<AiMode, "local-fallback">;
  fallbackReason?: string;
}

type FetchImpl = typeof fetch;

export async function transcribeAudio(args: {
  audioBase64: string;
  mimeType?: string;
  language?: VoiceLanguageMode;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchImpl;
}): Promise<TranscribeResult> {
  const env = args.env ?? process.env;
  const doFetch = args.fetchImpl ?? fetch;
  const mimeType = args.mimeType?.trim() || "audio/wav";
  const lang = args.language ?? "auto";
  const audioBase64 = args.audioBase64.replace(/^data:[^;]+;base64,/, "").trim();

  if (!audioBase64) throw new Error("Audio data is required");
  if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) throw new Error("Audio recording is too large");

  const prompt = buildTranscribeInstruction(lang);
  const errors: string[] = [];

  if (geminiConfigured(env)) {
    try {
      const model = env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
      const res = await doFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY! },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: audioBase64 } },
                ],
              },
            ],
            generationConfig: { temperature: 0.1 },
          }),
        }
      );
      if (!res.ok) throw new Error(`Gemini audio failed (${res.status})`);
      const data = await res.json().catch(() => null) as
        { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
      const transcript = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
      if (!transcript) throw new Error("Gemini returned empty transcript");
      return { transcript, mode: "gemini" };
    } catch (err) {
      errors.push(`gemini: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  if (openRouterConfigured(env)) {
    try {
      const model = env.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL;
      const res = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENROUTER_API_KEY!}`,
          "HTTP-Referer": env.NEXT_PUBLIC_APP_URL ?? "https://formbanao-ai.vercel.app",
          "X-Title": "FormBanao AI",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "input_audio",
                  input_audio: { data: audioBase64, format: mimeToOpenRouterFormat(mimeType) },
                },
              ],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`OpenRouter audio failed (${res.status})`);
      const data = await res.json().catch(() => null) as
        { choices?: { message?: { content?: string } }[] } | null;
      const transcript = data?.choices?.[0]?.message?.content?.trim() ?? "";
      if (!transcript) throw new Error("OpenRouter returned empty transcript");
      return {
        transcript,
        mode: "openrouter",
        ...(errors.length ? { fallbackReason: errors.join(" | ") } : {}),
      };
    } catch (err) {
      errors.push(`openrouter: ${err instanceof Error ? err.message : "unavailable"}`);
    }
  }

  throw new Error(errors.length ? errors.join(" | ") : "No server audio transcription provider configured");
}

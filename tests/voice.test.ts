import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { computeRmsLevel, dedupeFinalChunk, mergeVoiceTranscript, sampleWaveformBars, shouldAutoStopVad } from "@/lib/voice";
import { buildTranscribeInstruction, transcribeAudio } from "@/lib/voiceTranscribe";
import { POST as transcribePost } from "@/app/api/ai/transcribe/route";

describe("voice transcript helpers", () => {
  it("merges user-typed prefix, committed chunks, and interim text cleanly", () => {
    expect(mergeVoiceTranscript("", "Add parent email")).toBe("Add parent email");
    expect(mergeVoiceTranscript("Shobhit University", "farewell form", "banao")).toBe("Shobhit University farewell form banao");
    expect(mergeVoiceTranscript("Keep this ", "")).toBe("Keep this ");
  });

  it("deduplicates Android Chrome repeated final phrases", () => {
    expect(dedupeFinalChunk("", "hello world")).toBe("hello world");
    expect(dedupeFinalChunk("hello world", "hello world")).toBe("hello world");
    expect(dedupeFinalChunk("Add parent", "parent")).toBe("Add parent");
    expect(dedupeFinalChunk("Add parent", "email optional")).toBe("Add parent email optional");
  });

  it("computes live RMS waveform levels and triggers VAD auto-stop after silence", () => {
    const silence = new Uint8Array(64).fill(128);
    expect(computeRmsLevel(silence)).toBe(0);
    const loud = new Uint8Array(64).fill(200);
    expect(computeRmsLevel(loud)).toBeGreaterThan(0.5);

    const bars = sampleWaveformBars(new Uint8Array([0, 128, 255, 64, 180, 90, 210, 40]), 0.4, 8);
    expect(bars).toHaveLength(8);
    expect(bars.every((b) => b >= 0.16 && b <= 1)).toBe(true);

    // Before speech starts: never auto-stop early
    expect(shouldAutoStopVad({ now: 3000, startedAt: 0, speechStartedAt: null, lastSpeechAt: null })).toBe(false);
    // Speech started and active: do not stop
    expect(shouldAutoStopVad({ now: 2000, startedAt: 0, speechStartedAt: 300, lastSpeechAt: 1800 })).toBe(false);
    // Speech lasted >550ms and silent >= 1700ms: auto-stop & send
    expect(shouldAutoStopVad({ now: 4000, startedAt: 0, speechStartedAt: 300, lastSpeechAt: 2200 })).toBe(true);
    // Max 60s cap
    expect(shouldAutoStopVad({ now: 60000, startedAt: 0, speechStartedAt: null, lastSpeechAt: null })).toBe(true);
  });
});

describe("server audio transcription (Gemini -> OpenRouter)", () => {
  it("builds auto-detect and language-specific instructions with domain vocabulary hints", () => {
    const auto = buildTranscribeInstruction("auto");
    expect(auto).toContain("Automatically detect");
    expect(auto).toContain("B.Tech CSE");
    const hinglish = buildTranscribeInstruction("hinglish");
    expect(hinglish).toContain("Hinglish");
    expect(buildTranscribeInstruction("hi-IN")).toContain("Devanagari");
    expect(buildTranscribeInstruction("en-IN")).toContain("Indian English");
  });

  it("transcribes audio via Gemini inlineData and falls back to OpenRouter input_audio", async () => {
    const fetchGemini = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Shobhit University farewell form banao" }] } }],
      }),
    }) as Response);

    const g = await transcribeAudio({
      audioBase64: "UklGRg==",
      mimeType: "audio/wav",
      language: "hinglish",
      env: { AI_MODE: "gemini", GEMINI_API_KEY: "g-key" } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchGemini as never,
    });
    expect(g).toEqual({ transcript: "Shobhit University farewell form banao", mode: "gemini" });

    const fetchFallback = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.includes("generativelanguage.googleapis.com")) {
        return { ok: false, status: 429, json: async () => ({}) } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "Back paper form banao 2000 per subject" } }],
        }),
      } as Response;
    });

    const or = await transcribeAudio({
      audioBase64: "UklGRg==",
      mimeType: "audio/wav",
      language: "hinglish",
      env: { AI_MODE: "gemini", GEMINI_API_KEY: "g-key", OPENROUTER_API_KEY: "or-key" } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchFallback as never,
    });
    expect(or.mode).toBe("openrouter");
    expect(or.transcript).toBe("Back paper form banao 2000 per subject");
    expect(or.fallbackReason).toContain("429");
    const orCall = fetchFallback.mock.calls.find(([u]) => String(u).includes("openrouter.ai"))!;
    const payload = JSON.parse((orCall[1] as unknown as RequestInit).body as string);
    expect(payload.messages[0].content[1]).toEqual({
      type: "input_audio",
      input_audio: { data: "UklGRg==", format: "wav" },
    });
  });

  it("validates transcribe route requests cleanly", async () => {
    const empty = await transcribePost(new NextRequest("http://localhost/api/ai/transcribe", { method: "POST", body: "{}" }));
    expect(empty.status).toBe(400);

    const noProvider = await transcribePost(new NextRequest("http://localhost/api/ai/transcribe", {
      method: "POST",
      body: JSON.stringify({ audioBase64: "UklGRg==", mimeType: "audio/wav" }),
    }));
    expect(noProvider.status).toBe(503);
  });
});

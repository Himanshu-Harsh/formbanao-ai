import type { VoiceLanguageMode } from "./voiceTranscribe";

export const VOICE_LANG_STORAGE_KEY = "formbanao-voice-lang";

export const VOICE_LANGUAGES: { id: VoiceLanguageMode; label: string; speechLang: string; hint: string }[] = [
  { id: "hinglish", label: "Hinglish", speechLang: "en-IN", hint: "Mixed Hindi + English (HD audio when AI is configured)" },
  { id: "hi-IN", label: "हिन्दी", speechLang: "hi-IN", hint: "Hindi voice typing" },
  { id: "en-IN", label: "English", speechLang: "en-IN", hint: "Indian English voice typing" },
];

export interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
}

export interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isAndroidBrowser(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/** Joins existing user-typed prefix with finalized and interim speech chunks cleanly. */
export function mergeVoiceTranscript(prefix: string, committed: string, interim = ""): string {
  const spoken = [committed.trim(), interim.trim()].filter(Boolean).join(" ").trim();
  const base = prefix.trimEnd();
  if (!spoken) return prefix;
  return base ? `${base} ${spoken}` : spoken;
}

/** Prevents Android Chrome from appending an identical finalized phrase twice in a row. */
export function dedupeFinalChunk(existingCommitted: string, incomingFinal: string): string {
  const clean = incomingFinal.trim();
  if (!clean) return existingCommitted;
  const prev = existingCommitted.trim();
  if (!prev) return clean;
  if (prev === clean || prev.endsWith(` ${clean}`) || prev.endsWith(clean)) return prev;
  return `${prev} ${clean}`;
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Converts a browser-recorded MediaRecorder Blob (webm/ogg/mp4) into compact
 * 16kHz mono PCM WAV base64 so both Gemini and OpenRouter audio endpoints accept it.
 */
export async function blobToAudioPayload(blob: Blob): Promise<{ audioBase64: string; mimeType: string }> {
  const rawBuf = await blob.arrayBuffer();
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
    await ctx.close().catch(() => {});

    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const wavBuf = encodeMonoWav(rendered.getChannelData(0), targetRate);
    return { audioBase64: arrayBufferToBase64(wavBuf), mimeType: "audio/wav" };
  } catch {
    return {
      audioBase64: arrayBufferToBase64(rawBuf),
      mimeType: blob.type || "audio/webm",
    };
  }
}

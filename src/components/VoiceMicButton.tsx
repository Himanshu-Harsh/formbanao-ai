"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Mic, Square } from "lucide-react";
import {
  BrowserSpeechRecognition,
  VOICE_LANG_STORAGE_KEY,
  VOICE_LANGUAGES,
  blobToAudioPayload,
  dedupeFinalChunk,
  getSpeechRecognitionCtor,
  isAndroidBrowser,
  mergeVoiceTranscript,
} from "@/lib/voice";
import type { VoiceLanguageMode } from "@/lib/voiceTranscribe";

interface Props {
  value: string;
  onChange: (next: string) => void;
  onAutoSend?: (finalText: string) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  compact?: boolean;
}

export default function VoiceMicButton({
  value,
  onChange,
  onAutoSend,
  onError,
  disabled = false,
  compact = false,
}: Props) {
  const [lang, setLang] = useState<VoiceLanguageMode>("hinglish");
  const [state, setState] = useState<"idle" | "listening" | "recording" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [autoSend, setAutoSend] = useState(false);
  const [supported, setSupported] = useState(true);

  const activeRef = useRef(false);
  const prefixRef = useRef("");
  const committedRef = useRef("");
  const runFinalRef = useRef("");
  const latestTextRef = useRef(value);
  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  latestTextRef.current = value;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY) as VoiceLanguageMode | null;
      if (saved && VOICE_LANGUAGES.some((l) => l.id === saved)) setLang(saved);
    } catch { /* ignore storage restrictions */ }
    const hasSpeech = Boolean(getSpeechRecognitionCtor());
    const hasMedia = typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    setSupported(hasSpeech || hasMedia);
  }, []);

  const stopResources = () => {
    activeRef.current = false;
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    try { recRef.current?.stop(); } catch { /* ignore */ }
    recRef.current = null;
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      try { mediaRecRef.current.stop(); } catch { /* ignore */ }
    }
    mediaRecRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => stopResources, []);

  function changeLang(next: VoiceLanguageMode) {
    setLang(next);
    try { localStorage.setItem(VOICE_LANG_STORAGE_KEY, next); } catch { /* ignore */ }
  }

  function startSpeechRecognition(speechLang: string) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return false;
    const android = isAndroidBrowser();
    const rec = new Ctor();
    rec.lang = speechLang;
    rec.continuous = !android;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    runFinalRef.current = "";

    rec.onresult = (event) => {
      let runFinal = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript ?? "";
        if (event.results[i]?.isFinal) runFinal += `${piece} `;
        else interim += `${piece} `;
      }
      runFinalRef.current = runFinal.trim();
      const mergedCommitted = dedupeFinalChunk(committedRef.current, runFinalRef.current);
      const next = mergeVoiceTranscript(prefixRef.current, mergedCommitted, interim);
      latestTextRef.current = next;
      onChange(next);
    };

    rec.onerror = (event) => {
      const code = event.error ?? "error";
      if (code === "no-speech" && activeRef.current) return;
      if (code === "aborted" && !activeRef.current) return;
      activeRef.current = false;
      setState("idle");
      const msg = code === "not-allowed" || code === "service-not-allowed"
        ? "Microphone permission was blocked. Allow mic access in your browser settings."
        : "Voice recognition interrupted. Try speaking again or switch to Hinglish HD.";
      onError?.(msg);
    };

    rec.onend = () => {
      if (runFinalRef.current) {
        committedRef.current = dedupeFinalChunk(committedRef.current, runFinalRef.current);
        runFinalRef.current = "";
      }
      if (activeRef.current) {
        try { rec.start(); return; } catch { /* fall through to idle */ }
      }
      setState("idle");
      const finalText = latestTextRef.current.trim();
      if (autoSend && finalText) onAutoSend?.(finalText);
    };

    recRef.current = rec;
    activeRef.current = true;
    setState("listening");
    rec.start();
    return true;
  }

  async function startAudioRecorder(modeLang: VoiceLanguageMode) {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mediaRecRef.current = mr;
      activeRef.current = true;
      setSeconds(0);
      setState("recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.onstop = async () => {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        chunksRef.current = [];
        if (blob.size < 256) {
          setState("idle");
          return;
        }
        setState("transcribing");
        try {
          const payload = await blobToAudioPayload(blob);
          const res = await fetch("/api/ai/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, language: modeLang }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.transcript) {
            throw new Error(data.error ?? "Voice transcription failed");
          }
          const next = mergeVoiceTranscript(prefixRef.current, String(data.transcript));
          latestTextRef.current = next;
          onChange(next);
          setState("idle");
          if (autoSend && next.trim()) onAutoSend?.(next.trim());
        } catch (err) {
          setState("idle");
          const msg = err instanceof Error ? err.message : "Could not transcribe voice.";
          if (/No server audio transcription/i.test(msg) && getSpeechRecognitionCtor()) {
            onError?.("Server audio transcription is not configured; switch voice language to English or हिन्दी for instant browser speech.");
          } else {
            onError?.(msg);
          }
        }
      };

      mr.start();
      return true;
    } catch {
      setState("idle");
      onError?.("Microphone access denied or unavailable.");
      return false;
    }
  }

  async function toggle() {
    if (disabled || state === "transcribing") return;
    if (state === "listening" || state === "recording") {
      activeRef.current = false;
      if (recRef.current) {
        try { recRef.current.stop(); } catch { setState("idle"); }
      } else if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
        mediaRecRef.current.stop();
      }
      return;
    }

    prefixRef.current = value;
    committedRef.current = "";
    runFinalRef.current = "";

    const hasMedia = typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    const hasSpeech = Boolean(getSpeechRecognitionCtor());

    // Hinglish prefers HD multimodal audio (Gemini / OpenRouter) for clean code-switching; falls back to en-IN Web Speech.
    if (lang === "hinglish" && hasMedia) {
      const ok = await startAudioRecorder(lang);
      if (ok) return;
    }
    const speechLang = VOICE_LANGUAGES.find((l) => l.id === lang)?.speechLang ?? "en-IN";
    if (hasSpeech && startSpeechRecognition(speechLang)) return;
    if (hasMedia && (await startAudioRecorder(lang))) return;
    onError?.("Voice typing is not supported in this browser. Try Chrome, Edge or Safari.");
  }

  if (!supported) return null;
  const active = state === "listening" || state === "recording";

  return (
    <div className="voice-controls flex items-center gap-1.5 flex-wrap">
      <select
        aria-label="Voice language"
        title="Voice typing language"
        disabled={disabled || state !== "idle"}
        value={lang}
        onChange={(e) => changeLang(e.target.value as VoiceLanguageMode)}
        className={`rounded-lg border border-border bg-white text-xs font-semibold text-navy ${compact ? "px-1.5 py-1 min-h-[32px]" : "px-2 py-1.5 min-h-[36px]"}`}
      >
        {VOICE_LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>{l.label}</option>
        ))}
      </select>

      <button
        type="button"
        disabled={disabled || state === "transcribing"}
        aria-pressed={active}
        aria-label={active ? "Stop voice typing" : "Start voice typing"}
        title={active ? "Stop voice typing" : `Speak in ${VOICE_LANGUAGES.find((l) => l.id === lang)?.label ?? "Hinglish"}`}
        onClick={toggle}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border font-semibold text-xs ${
          compact ? "min-h-[34px] px-2.5" : "min-h-[42px] px-3"
        } ${
          active
            ? "bg-[var(--active)] border-royal text-royal"
            : "bg-white border-border text-navy hover:border-royal hover:text-royal"
        }`}
      >
        {state === "transcribing" ? (
          <><LoaderCircle size={15} className="animate-spin" />{!compact && <span>Transcribing…</span>}</>
        ) : active ? (
          <><Square size={14} /><span>{state === "recording" ? `Stop (${seconds}s)` : "Stop"}</span></>
        ) : (
          <><Mic size={16} />{!compact && <span>Speak</span>}</>
        )}
      </button>

      {active && onAutoSend && (
        <label className="inline-flex items-center gap-1 text-[11px] text-slate2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoSend}
            onChange={(e) => setAutoSend(e.target.checked)}
            className="w-3.5 h-3.5"
          />
          <span>Auto send</span>
        </label>
      )}

      {state !== "idle" && (
        <span role="status" className="sr-only">
          {state === "recording" ? "Recording voice instruction" : state === "listening" ? "Listening for voice input" : "Transcribing voice input"}
        </span>
      )}
    </div>
  );
}

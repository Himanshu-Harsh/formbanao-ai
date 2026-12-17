"use client";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowUp, LoaderCircle, Mic, X } from "lucide-react";
import {
  BrowserSpeechRecognition,
  WAVEFORM_BAR_COUNT,
  blobToAudioPayload,
  computeRmsLevel,
  dedupeFinalChunk,
  defaultSpeechLocale,
  getSpeechRecognitionCtor,
  isAndroidBrowser,
  mergeVoiceTranscript,
  sampleWaveformBars,
  shouldAutoStopVad,
} from "@/lib/voice";

interface Props {
  value: string;
  onChange: (next: string) => void;
  onAutoSend: (finalText: string) => void;
  onError?: (message: string) => void;
  onActiveChange?: (active: boolean) => void;
  disabled?: boolean;
  label?: string;
}

const IDLE_BARS = Array.from({ length: WAVEFORM_BAR_COUNT }, () => 0.2);

export default function VoiceMicButton({
  value,
  onChange,
  onAutoSend,
  onError,
  onActiveChange,
  disabled = false,
  label,
}: Props) {
  const [phase, setPhase] = useState<"idle" | "recording" | "listening" | "transcribing">("idle");
  const [bars, setBars] = useState<number[]>(IDLE_BARS);
  const [seconds, setSeconds] = useState(0);
  const [supported, setSupported] = useState(true);
  const reduced = useReducedMotion();

  const cancelledRef = useRef(false);
  const activeRef = useRef(false);
  const prefixRef = useRef("");
  const committedRef = useRef("");
  const runFinalRef = useRef("");
  const latestTextRef = useRef(value);
  const startedAtRef = useRef(0);
  const speechStartedAtRef = useRef<number | null>(null);
  const lastSpeechAtRef = useRef<number | null>(null);

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  latestTextRef.current = value;

  useEffect(() => {
    const hasSpeech = Boolean(getSpeechRecognitionCtor());
    const hasMedia = typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    setSupported(hasSpeech || hasMedia);
  }, []);

  useEffect(() => {
    onActiveChange?.(phase !== "idle");
  }, [phase, onActiveChange]);

  const cleanupAudio = () => {
    activeRef.current = false;
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (audioCtxRef.current) { void audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    try { recRef.current?.abort(); } catch { /* ignore */ }
    recRef.current = null;
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      try { mediaRecRef.current.stop(); } catch { /* ignore */ }
    }
    mediaRecRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => cleanupAudio, []);

  function startSpeechFallback() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return false;
    const android = isAndroidBrowser();
    const rec = new Ctor();
    rec.lang = defaultSpeechLocale();
    rec.continuous = !android;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    runFinalRef.current = "";
    committedRef.current = "";
    startedAtRef.current = Date.now();
    setSeconds(0);
    setPhase("listening");

    timerRef.current = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 500);

    // Gentle simulated wave for SpeechRecognition fallback mode
    let tick = 0;
    const stepWave = () => {
      if (!activeRef.current) return;
      tick += 0.22;
      if (!reduced) {
        setBars(
          Array.from({ length: WAVEFORM_BAR_COUNT }, (_, i) =>
            Number((0.25 + 0.45 * Math.abs(Math.sin(tick + i * 0.55))).toFixed(2))
          )
        );
      }
      rafRef.current = requestAnimationFrame(stepWave);
    };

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
      cleanupAudio();
      setBars(IDLE_BARS);
      setPhase("idle");
      onError?.(
        code === "not-allowed" || code === "service-not-allowed"
          ? "Microphone permission was blocked. Allow mic access in your browser settings."
          : "Voice recognition interrupted. Please try again."
      );
    };

    rec.onend = () => {
      if (runFinalRef.current) {
        committedRef.current = dedupeFinalChunk(committedRef.current, runFinalRef.current);
        runFinalRef.current = "";
      }
      if (activeRef.current && !cancelledRef.current) {
        try { rec.start(); return; } catch { /* fall through */ }
      }
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      setBars(IDLE_BARS);
      setPhase("idle");
      const finalText = latestTextRef.current.trim();
      if (!cancelledRef.current && finalText) onAutoSend(finalText);
    };

    recRef.current = rec;
    activeRef.current = true;
    cancelledRef.current = false;
    rec.start();
    if (!reduced) rafRef.current = requestAnimationFrame(stepWave);
    return true;
  }

  async function startAutoDetectVoice() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      if (!startSpeechFallback()) {
        onError?.("Voice typing is not supported in this browser.");
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;
      activeRef.current = true;
      startedAtRef.current = Date.now();
      speechStartedAtRef.current = null;
      lastSpeechAtRef.current = null;
      setSeconds(0);
      setPhase("recording");

      const mr = new MediaRecorder(stream);
      mediaRecRef.current = mr;

      // Live Web Audio Analyser for voice-reactive waveform + automatic silence detection (VAD)
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const monitor = () => {
          if (!activeRef.current) return;
          analyser.getByteTimeDomainData(timeData);
          analyser.getByteFrequencyData(freqData);
          const rms = computeRmsLevel(timeData);
          const now = Date.now();

          if (rms > 0.085) {
            if (speechStartedAtRef.current === null) speechStartedAtRef.current = now;
            lastSpeechAtRef.current = now;
          }

          if (!reduced) {
            setBars(sampleWaveformBars(freqData, rms, WAVEFORM_BAR_COUNT));
          }

          if (shouldAutoStopVad({
            now,
            startedAt: startedAtRef.current,
            speechStartedAt: speechStartedAtRef.current,
            lastSpeechAt: lastSpeechAtRef.current,
          })) {
            stopAndSend();
            return;
          }
          rafRef.current = requestAnimationFrame(monitor);
        };
        rafRef.current = requestAnimationFrame(monitor);
      } catch { /* proceed without waveform analyser if AudioContext blocked */ }

      timerRef.current = setInterval(() => {
        setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 400);

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.onstop = async () => {
        if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        if (audioCtxRef.current) { void audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setBars(IDLE_BARS);

        const wasCancelled = cancelledRef.current;
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        chunksRef.current = [];

        if (wasCancelled || blob.size < 256) {
          setPhase("idle");
          return;
        }

        setPhase("transcribing");
        try {
          const payload = await blobToAudioPayload(blob);
          const res = await fetch("/api/ai/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, language: "auto" }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.transcript) {
            throw new Error(data.error ?? "Transcription failed");
          }
          const next = mergeVoiceTranscript(prefixRef.current, String(data.transcript));
          latestTextRef.current = next;
          onChange(next);
          setPhase("idle");
          if (next.trim()) onAutoSend(next.trim());
        } catch (err) {
          setPhase("idle");
          const msg = err instanceof Error ? err.message : "Could not transcribe voice.";
          if (/No server audio transcription/i.test(msg) && getSpeechRecognitionCtor()) {
            onError?.("Server audio keys are not configured; switching to live browser speech.");
            startSpeechFallback();
          } else {
            onError?.(msg);
          }
        }
      };

      mr.start();
    } catch {
      cleanupAudio();
      setPhase("idle");
      onError?.("Microphone access denied or unavailable.");
    }
  }

  function start() {
    if (disabled || phase !== "idle") return;
    prefixRef.current = value;
    void startAutoDetectVoice();
  }

  function cancel() {
    cancelledRef.current = true;
    activeRef.current = false;
    if (recRef.current) {
      try { recRef.current.abort(); } catch { /* ignore */ }
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      try { mediaRecRef.current.stop(); } catch { /* ignore */ }
    } else {
      cleanupAudio();
      setBars(IDLE_BARS);
      setPhase("idle");
    }
  }

  function stopAndSend() {
    cancelledRef.current = false;
    activeRef.current = false;
    if (recRef.current) {
      try { recRef.current.stop(); } catch { /* ignore */ }
    } else if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      mediaRecRef.current.stop();
    }
  }

  if (!supported) return null;

  const formattedTime = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  if (phase === "idle") {
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label="Start voice typing"
        title="Speak in English, Hindi or Hinglish (auto-detects & sends on pause)"
        onClick={start}
        className={`inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-white font-semibold text-xs text-navy hover:border-royal hover:text-royal ${
          label ? "min-h-[42px] px-3" : "min-h-[36px] min-w-[36px] px-2"
        }`}
      >
        <Mic size={16} />
        {label && <span>{label}</span>}
      </button>
    );
  }

  if (phase === "transcribing") {
    return (
      <div role="status" className="voice-bar flex-1 flex items-center justify-between gap-2 rounded-xl border border-border bg-lavender px-3 py-2 text-xs font-semibold text-navy">
        <span className="inline-flex items-center gap-2">
          <LoaderCircle size={15} className="animate-spin text-royal" />
          Transcribing voice…
        </span>
      </div>
    );
  }

  return (
    <div role="status" className="voice-bar flex-1 flex items-center gap-2 rounded-xl border border-royal/40 bg-[var(--active)] px-2 py-1 min-h-[40px]">
      <button
        type="button"
        aria-label="Cancel voice recording"
        title="Cancel"
        onClick={cancel}
        className="icon-btn !w-8 !h-8 text-slate2 hover:text-navy"
      >
        <X size={16} />
      </button>
      <div className="waveform flex items-center gap-1 flex-1 justify-center" aria-hidden="true">
        {bars.map((level, idx) => (
          <span
            key={idx}
            className="waveform-bar"
            style={{
              transform: `scaleY(${reduced ? 0.45 : level})`,
              opacity: reduced ? 0.7 : 0.4 + level * 0.6,
            }}
          />
        ))}
      </div>
      <span className="text-[11px] font-semibold text-royal tabular-nums whitespace-nowrap">
        {formattedTime}
      </span>
      <button
        type="button"
        aria-label="Stop and send voice command"
        title="Send now"
        onClick={stopAndSend}
        className="btn-primary !min-h-[32px] !px-2.5 !py-1 text-xs"
      >
        <ArrowUp size={15} />
      </button>
    </div>
  );
}

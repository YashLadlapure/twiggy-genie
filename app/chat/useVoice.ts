"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* Minimal typings for the browser Web Speech API (not in TypeScript's DOM lib everywhere). */
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

/**
 * Voice ordering with the browser's built-in speech recognition and speech synthesis.
 * Free, nothing leaves the browser except the recognised text. en-IN handles Hinglish well.
 */
export function useVoice(onFinalText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const rec = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-IN";
    r.interimResults = false;
    r.onresult = (e) => onFinalText(e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setSupported(true);
  }, [onFinalText]);

  const listen = useCallback(() => {
    rec.current?.start();
    setListening(true);
  }, []);
  const stop = useCallback(() => rec.current?.stop(), []);
  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window) || !text.trim()) return;
    const u = new SpeechSynthesisUtterance(text.replace(/₹/g, "rupees "));
    u.lang = "en-IN";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }, []);

  return { supported, listening, listen, stop, speak, speakReplies, setSpeakReplies };
}

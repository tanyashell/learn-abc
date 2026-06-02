/**
 * Central Azure OpenAI configuration.
 * All AI features go through these helpers so credentials and API versions
 * are managed in one place.
 *
 * Env vars (set in .env.local, gitignored):
 *   EXPO_PUBLIC_AZURE_API_KEY
 *   EXPO_PUBLIC_AZURE_GPT_ENDPOINT      — gpt-4.1-nano chat completions
 *   EXPO_PUBLIC_AZURE_TTS_ENDPOINT      — gpt-4o-mini-tts audio/speech
 *   EXPO_PUBLIC_AZURE_AUDIO_ENDPOINT    — gpt-audio chat completions (STT)
 */

const API_KEY = process.env.EXPO_PUBLIC_AZURE_API_KEY ?? '';

export const AZURE_ENDPOINTS = {
  gpt:   process.env.EXPO_PUBLIC_AZURE_GPT_ENDPOINT   ?? '',
  tts:   process.env.EXPO_PUBLIC_AZURE_TTS_ENDPOINT   ?? '',
  audio: process.env.EXPO_PUBLIC_AZURE_AUDIO_ENDPOINT ?? '',
} as const;

// ─── Types ─────────────────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GPTOptions {
  maxTokens?: number;
  temperature?: number;
}

// ─── GPT text completions (gpt-4.1-nano) ──────────────────────────────────

export async function gptComplete(
  messages: ChatMessage[],
  opts: GPTOptions = {}
): Promise<string> {
  const res = await fetch(AZURE_ENDPOINTS.gpt, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': API_KEY },
    body: JSON.stringify({
      messages,
      max_tokens: opts.maxTokens ?? 10,
      temperature: opts.temperature ?? 0,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GPT ${res.status}: ${body}`);
  }
  const data = await res.json();
  return (data.choices?.[0]?.message?.content ?? '').trim();
}

// ─── Azure OpenAI TTS (gpt-4o-mini-tts) ───────────────────────────────────
// Returns the MP3 audio as an ArrayBuffer.

export async function ttsSpeak(text: string, speed = 1.0): Promise<ArrayBuffer> {
  const res = await fetch(AZURE_ENDPOINTS.tts, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': API_KEY },
    body: JSON.stringify({
      model: 'gpt-4o-mini-tts',
      input: text,
      voice: 'nova',
      speed,
      instructions: 'Speak clearly in Russian with a warm, encouraging tone suitable for children learning the alphabet.',
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`TTS ${res.status}: ${body}`);
  }
  return res.arrayBuffer();
}

// ─── WebM → 16 kHz mono WAV conversion ────────────────────────────────────
// The gpt-audio model only accepts wav/mp3/m4a — not webm.
// We decode the browser recording with Web Audio API and re-encode as PCM WAV.

async function toWav(blob: Blob): Promise<Blob> {
  const arrayBuffer = await blob.arrayBuffer();

  const decodeCtx = new AudioContext();
  const audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
  await decodeCtx.close();

  // Resample to 16 kHz mono — ideal for speech recognition
  const targetSR = 16000;
  const frames    = Math.ceil(audioBuffer.duration * targetSR);
  const offCtx    = new OfflineAudioContext(1, frames, targetSR);
  const src       = offCtx.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offCtx.destination);
  src.start();
  const resampled = await offCtx.startRendering();

  const pcm     = resampled.getChannelData(0);
  const wavBuf  = new ArrayBuffer(44 + pcm.length * 2);
  const view    = new DataView(wavBuf);
  const ws      = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };

  ws(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true);
  ws(8, 'WAVE'); ws(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);           // PCM
  view.setUint16(22, 1, true);           // mono
  view.setUint32(24, targetSR, true);    // sample rate
  view.setUint32(28, targetSR * 2, true);// byte rate
  view.setUint16(32, 2, true);           // block align
  view.setUint16(34, 16, true);          // bits/sample
  ws(36, 'data'); view.setUint32(40, pcm.length * 2, true);

  let off = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(off, s < 0 ? s * 32768 : s * 32767, true);
    off += 2;
  }

  return new Blob([wavBuf], { type: 'audio/wav' });
}

// ─── Whisper-compatible audio transcription ────────────────────────────────
// Uses the standard multipart audio/transcriptions endpoint.
// We derive the URL by replacing the chat/completions path segment so the
// same deployment is used with the Whisper-style API.

export async function audioTranscribe(
  blob: Blob,
  opts: { language?: string; prompt?: string } = {}
): Promise<string> {
  const wav = await toWav(blob);

  // e.g. .../gpt-audio/chat/completions?api-version=X
  //   →  .../gpt-audio/audio/transcriptions?api-version=X
  const transcriptionsUrl = AZURE_ENDPOINTS.audio
    .replace('/chat/completions', '/audio/transcriptions');

  const form = new FormData();
  form.append('file', wav, 'audio.wav');
  if (opts.language) form.append('language', opts.language);
  if (opts.prompt)   form.append('prompt',   opts.prompt);

  const res = await fetch(transcriptionsUrl, {
    method: 'POST',
    headers: { 'api-key': API_KEY },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`AudioTranscribe ${res.status}: ${body}`);
  }
  const data = await res.json();
  return (data.text ?? '').trim();
}

// Alias kept for backward compatibility (useWhisperRecognition imports this name)
export const whisperTranscribe = audioTranscribe;

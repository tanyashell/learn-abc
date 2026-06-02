/**
 * Central Azure OpenAI configuration.
 * All AI features in this app go through these helpers so credentials
 * and API version are managed in one place.
 *
 * Env vars (set in .env.local, gitignored):
 *   EXPO_PUBLIC_AZURE_API_KEY
 *   EXPO_PUBLIC_AZURE_WHISPER_ENDPOINT
 *   EXPO_PUBLIC_AZURE_GPT_ENDPOINT
 */

const API_KEY = process.env.EXPO_PUBLIC_AZURE_API_KEY ?? '';

export const AZURE_ENDPOINTS = {
  whisper: process.env.EXPO_PUBLIC_AZURE_WHISPER_ENDPOINT ?? '',
  gpt:     process.env.EXPO_PUBLIC_AZURE_GPT_ENDPOINT ?? '',
} as const;

export const AZURE_SPEECH = {
  key:    process.env.EXPO_PUBLIC_AZURE_SPEECH_KEY ?? '',
  region: process.env.EXPO_PUBLIC_AZURE_SPEECH_REGION ?? 'westeurope',
} as const;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GPTOptions {
  maxTokens?: number;
  temperature?: number;
}

// ─── Whisper transcription ─────────────────────────────────────────────────────

export async function whisperTranscribe(
  blob: Blob,
  opts: { language?: string; prompt?: string } = {}
): Promise<string> {
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const form = new FormData();
  form.append('file', blob, `audio.${ext}`);
  if (opts.language) form.append('language', opts.language);
  if (opts.prompt) form.append('prompt', opts.prompt);

  const res = await fetch(AZURE_ENDPOINTS.whisper, {
    method: 'POST',
    headers: { 'api-key': API_KEY },
    body: form,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Whisper ${res.status}: ${body}`);
  }

  const data = await res.json();
  return (data.text ?? '').trim();
}

// ─── GPT chat completions ──────────────────────────────────────────────────────

export async function gptComplete(
  messages: ChatMessage[],
  opts: GPTOptions = {}
): Promise<string> {
  const res = await fetch(AZURE_ENDPOINTS.gpt, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': API_KEY,
    },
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

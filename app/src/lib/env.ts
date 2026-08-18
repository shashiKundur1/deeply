export const ENV = {
  GEMINI_API_KEY: import.meta.env.VITE_GEMINI_API_KEY as string,
  DEEPGRAM_API_KEY: import.meta.env.VITE_DEEPGRAM_API_KEY as string,
  CARTESIA_API_KEY: import.meta.env.VITE_CARTESIA_API_KEY as string,
  MEM0_API_KEY: import.meta.env.VITE_MEM0_API_KEY as string,
  RIME_API_KEY: import.meta.env.VITE_RIME_API_KEY as string,
};

/** Runtime key overrides entered in Settings win over the bundled build-time keys. */
export function overrideKeys(patch: Partial<Record<keyof typeof ENV, string>>) {
  for (const [k, v] of Object.entries(patch)) {
    if (v) (ENV as Record<string, string>)[k] = v;
  }
}
export const GEMINI_MODEL = 'gemini-3.7-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash';
export const CARTESIA_VERSION = '2026-03-01';
export const RIME_MODEL = 'mistv2'; // the only model with pause + phoneme control
export const RIME_SPEAKER = 'cove';
export const RIME_VOICES = [
  { id: 'cove', name: 'Warm and empathetic' },
  { id: 'rain', name: 'Calm and easygoing' },
  { id: 'pearl', name: 'Older, wise and unhurried' },
  { id: 'marissa', name: 'Steady and clear' },
];
export type VoiceProvider = 'rime' | 'cartesia';
export const TTS_MODEL = 'sonic-3.5';
export const DEFAULT_VOICE = 'd7bf7d75-64b7-4c1e-86c0-79d647366587'; // Michelle - Empathetic Voice
export const VOICES = [
  { id: 'd7bf7d75-64b7-4c1e-86c0-79d647366587', name: 'Warm & gentle' },
  { id: '6ccbfb76-1fc6-48f7-b71d-91ac6298247b', name: 'Kind companion' },
  { id: '273f9ef7-9fc2-4def-88bb-ab108c6249ca', name: 'Soft & graceful' },
];

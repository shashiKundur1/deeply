export const ENV = {
  GEMINI_API_KEY: import.meta.env.VITE_GEMINI_API_KEY as string,
  DEEPGRAM_API_KEY: import.meta.env.VITE_DEEPGRAM_API_KEY as string,
  CARTESIA_API_KEY: import.meta.env.VITE_CARTESIA_API_KEY as string,
  MEM0_API_KEY: import.meta.env.VITE_MEM0_API_KEY as string,
};
export const GEMINI_MODEL = 'gemini-3.7-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash';
export const CARTESIA_VERSION = '2026-03-01';
export const TTS_MODEL = 'sonic-3.5';
export const DEFAULT_VOICE = 'd7bf7d75-64b7-4c1e-86c0-79d647366587'; // Michelle - Empathetic Voice
export const VOICES = [
  { id: 'd7bf7d75-64b7-4c1e-86c0-79d647366587', name: 'Warm & gentle' },
  { id: '6ccbfb76-1fc6-48f7-b71d-91ac6298247b', name: 'Kind companion' },
  { id: '273f9ef7-9fc2-4def-88bb-ab108c6249ca', name: 'Soft & graceful' },
];

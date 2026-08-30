// Single entry so tests share ONE module graph (store state visible to counselor).
export * from '../src/lib/engine';
export * from '../src/lib/activities';
export * from '../src/lib/notifyplan';
export * as store from '../src/lib/store';
export * as counselor from '../src/lib/counselor';
export * as cartesia from '../src/lib/cartesia';
export * as kb from '../src/lib/kb';
export * as knowledge from '../src/lib/knowledge';
export * as env from '../src/lib/env';
export * as voice from '../src/lib/voice';
export * as geminiVoice from '../src/lib/gemini-voice';
export * as intake from '../src/lib/intake';
export * as liveVoice from '../src/lib/live-voice';
export * as memory from '../src/lib/memory';
export * as personality from '../src/lib/personality';
export * as agent from '../src/lib/agent';
export * as ambience from '../src/lib/ambience';
export * as gemini from '../src/lib/gemini';

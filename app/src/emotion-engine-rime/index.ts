/**
 * emotion-engine-rime
 *
 * Emotionally-shaped speech for Rime TTS. Self-contained and dependency-free:
 * copy this directory into any app that needs a voice with controlled emotion.
 *
 * Quick use:
 *
 *   import { RimeVoice } from './emotion-engine-rime';
 *
 *   const voice = new RimeVoice({ apiKey: RIME_KEY, speaker: 'cove' });
 *   voice.setListener('Shashi');
 *   voice.setContext("I feel so ashamed afterwards");   // picks 'tender'
 *   await voice.begin();
 *   await voice.say('You have been carrying this alone.', false);
 *   await voice.say('What is the hardest part?', true);
 *   await voice.waitUntilDone();
 *
 * To use the shaping with a different engine, import { shape, EMOTION_MAP } and
 * map `speed`, the <ms> tags, and the [bracketed] spans onto that engine's own
 * controls. Rime's speedAlpha is inverted, which `toSpeedAlpha` handles here.
 */
export * from './emotion-map';
export * from './shaper';
export * from './tags';
export * from './tag-table';
export * from './rime-voice';

/**
 * THE EMOTION MAP
 *
 * A standalone, dependency-free description of how each emotional register should
 * be spoken. Drop this directory into any app that needs emotionally-shaped TTS.
 *
 *   client is...            register     how it should sound
 *   in crisis               firm         slow, even, no lilt, long landing pauses
 *   panicking               grounding    slowest, short units, long clean silences
 *   ashamed or grieving     tender       slow, generous pauses, key words lengthened
 *   sharing a win           warm         slight lift, fewer pauses, no solemnity
 *   exploring               curious      near neutral, extra room before the question
 *   ordinary                steady       warm baseline, predictable rhythm
 *
 * Values are derived from the acoustic literature on emotional speech: speech rate
 * relative to neutral, pause count and duration, and where emphasis falls. `speed`
 * is CONVENTIONAL here (below 1.0 is slower); engine adapters invert it if needed.
 */

export type Register = 'steady' | 'tender' | 'grounding' | 'warm' | 'curious' | 'firm';

export interface RegisterSpec {
  /** Conventional speed multiplier; below 1.0 is slower than neutral. */
  speed: number;
  /** Pause after a sentence terminator, in milliseconds. */
  sentence: number;
  /** Pause after a comma. Zero leaves commas alone. */
  clause: number;
  /** Extra room before a turn-closing question. */
  beforeQuestion: number;
  /** Room after the opening sentence, letting it land. */
  afterOpening: number;
  /** Pause before a weight word, applied only where a phrase boundary licenses it. */
  weight: number;
  /** Pause before a word echoed back from the client. */
  echo: number;
  /** Duration multiplier for a weight word's syllables. */
  lengthen: number;
  /** One line on why this register sounds the way it does. */
  why: string;
}

export const EMOTION_MAP: Record<Register, RegisterSpec> = {
  steady: {
    speed: 0.96, sentence: 340, clause: 120, beforeQuestion: 320, afterOpening: 260,
    weight: 0, echo: 90, lengthen: 1.10,
    why: 'Calm speech sits only a few percent under neutral; predictable rhythm is itself the reassurance cue.',
  },
  tender: {
    speed: 0.87, sentence: 620, clause: 200, beforeQuestion: 500, afterOpening: 520,
    weight: 140, echo: 180, lengthen: 1.25,
    why: 'Tenderness runs 15 to 25 percent slower and sadness 20 to 30; silence rather than dragged articulation carries it.',
  },
  grounding: {
    speed: 0.82, sentence: 700, clause: 260, beforeQuestion: 450, afterOpening: 560,
    weight: 110, echo: 140, lengthen: 1.25,
    why: 'Anxious speech is fast with few short pauses, so long clean regular silences are the strongest contrast available.',
  },
  warm: {
    speed: 1.02, sentence: 260, clause: 0, beforeQuestion: 240, afterOpening: 200,
    weight: 0, echo: 100, lengthen: 1.10,
    why: 'Positive affect leans faster with fewer pauses; pausing before praise makes it sound calculated.',
  },
  curious: {
    speed: 0.98, sentence: 300, clause: 110, beforeQuestion: 380, afterOpening: 240,
    weight: 0, echo: 120, lengthen: 1.10,
    why: 'Mid arousal with no lift; the pre-question pause is the anticipation device.',
  },
  firm: {
    speed: 0.90, sentence: 520, clause: 180, beforeQuestion: 340, afterOpening: 420,
    weight: 120, echo: 90, lengthen: 1.15,
    why: 'Deliberate and precise, kept less slow than tender so it reads as authority rather than sorrow.',
  },
};

/** English allows one nuclear accent per tone unit; more reads as artificial. */
export const CAPS = { echoPerSentence: 1, echoPerTurn: 2, weightPerSentence: 1 };

/**
 * What the speaker brought, in priority order. Crisis is checked first so a softer
 * cue can never mask it. Extend or replace these for a different domain.
 */
export const CUES: { register: Register; re: RegExp }[] = [
  { register: 'firm', re: /\b(crisis|emergency services|helpline|icall|aasra|call (?:them|someone) now|not the right support|kill(?:s|ed|ing)? (?:myself|himself|herself)|end(?:s|ed|ing)? (?:my life|it all)|suicid\w*|hurt(?:s|ing)? myself|harm(?:ing)? myself|better off dead|no reason to (?:live|go on)|(?:do not|don'?t|dont) want to (?:live|be here|be alive|wake up|go on)|(?:do not|don'?t|dont) see the point)\b/i },
  { register: 'grounding', re: /\b(panic\w*|racing|spiral(?:s|ed|ing|ling)?|can'?t breathe|cannot breathe|chest is tight|tight chest|heart (?:is )?pound\w*|freak(?:s|ed|ing)? out|overwhelm\w*|shak(?:es|ing|y)|dread\w*|terrified|on edge)\b/i },
  { register: 'tender', re: /\b(asham\w*|shame\w*|humiliat\w*|devastat\w*|cry(?:s|ing)?|cried|abuse[ds]?|trauma\w*|grief|griev\w*|alone|lonely|hate (?:myself|my body)|broken|worthless|disgust\w*|haunt(?:s|ed|ing)?|numb|empty|guilt(?:y)?|embarrass\w*)\b/i },
  { register: 'warm', re: /\b(that'?s a real win|proud of you|that matters|worth marking|genuinely good|glad to hear|well done|that took something|went better|actually (?:helped|worked)|it helped|did (?:the|my) (?:exercise|practice|homework)|manag(?:ed|ing) to|for the first time|breakthrough|felt easier|easier this time|stayed present|slept better)\b/i },
  { register: 'curious', re: /\b(what do you make of|i wonder|wondering|tell me more|walk me through|what was that like|where does that|curious|not sure why|how does that|why does it)\b/i },
];

/**
 * Words that carry emotional weight and deserve emphasis. Only emotional-state
 * nouns, predicative adjectives, body-sensation nouns and agency words qualify:
 * never attributive adjectives, finite verbs, or deictics, because emphasising
 * those breaks English phrase structure.
 */
export const WEIGHT_WORDS: readonly string[] = [
  // emotional state
  'shame', 'ashamed', 'humiliation', 'humiliated', 'guilt', 'grief', 'loss', 'loneliness',
  'lonely', 'fear', 'afraid', 'terrified', 'dread', 'panic', 'anxiety', 'anger', 'rage',
  'numbness', 'numb', 'emptiness', 'hollow', 'exhaustion', 'exhausted', 'despair',
  'hopeless', 'helpless', 'worthless', 'devastated', 'heartbroken', 'betrayed',
  // relational
  'trust', 'betrayal', 'intimacy', 'closeness', 'distance', 'rejection', 'rejected',
  'abandoned', 'abandonment', 'safety', 'unsafe', 'belonging', 'connection',
  'disconnection', 'loved', 'unloved', 'unwanted', 'wanted', 'seen', 'heard', 'held', 'alone',
  // agency and hope
  'choice', 'consent', 'boundary', 'boundaries', 'control', 'courage', 'brave', 'strength',
  'worthy', 'deserve', 'allowed', 'possible', 'progress', 'changed', 'healing', 'ready',
  'permission', 'decide', 'refuse',
  // body
  'body', 'chest', 'breath', 'breathing', 'throat', 'stomach', 'shoulders', 'jaw', 'skin',
  'touch', 'tension', 'tightness', 'ache', 'pain', 'arousal', 'desire', 'pleasure',
  'shaking', 'trembling',
];

/** Fixed phrases that must never be broken internally by a pause. */
export const COLLOCATIONS: readonly string[] = [
  'sensate focus', 'pelvic floor', 'panic attack', 'sex therapist', 'safe space',
  'body image', 'performance anxiety', 'mental health', 'deep breath', 'first time',
  'sexual health', 'helpline number',
];

/**
 * Left-context patterns that forbid a pause immediately after them. A pause here
 * invents a phrase boundary English does not have, which is what makes synthetic
 * speech sound broken.
 */
export const NO_PAUSE_AFTER: readonly RegExp[] = [
  /\b(a|an|the|this|that|these|those|my|your|his|her|its|their|our|no|some|any|every)\s*$/i,
  /\b(of|to|in|on|at|for|with|from|about|into|through|by|as|over|under|like|than)\s*$/i,
  /\b(is|are|was|were|am|be|been|being|have|has|had|do|does|did|will|would|can|could|should|shall|may|might|must)\s*$/i,
  /\b(and|but|or|so|because|which|who|when|while|if|although|though|since)\s*$/i,
  /\b(not|never|no|so|very|really|quite|too)\s*$/i,
  /\b(tell|told|ask|asked|give|gave|show|showed|let|help)\s*$/i,
  /n'?t\s*$/i,
];

/** Function words that carry no meaning when echoed back. */
export const STOP_WORDS = new Set(
  'a an and are as at be been but by can cant could did do does dont for from get got had has have he her him his how i im in into is it its just like me more my no not of on one or our out she should so some than that the their them then there these they this to too up very was we were what when where which who why will with would you your yours about after all always any because before being even every feel feels felt going know made make much never only over really right same say see still take tell think time want way well went'.split(' '),
);

/** Words a TTS commonly mangles, with plain-text respellings that fix them. */
export const PRONUNCIATIONS: Record<string, string> = {
  riya: 'REE-yah', nila: 'NEE-lah', aanya: 'AAN-yah', sneha: 'SNAY-ha',
  sensate: 'SEN-sayt', spectatoring: 'SPEK-tay-tor-ing', plissit: 'PLISS-it',
  anorgasmia: 'an-or-GAZ-mee-uh', dyspareunia: 'dis-puh-ROO-nee-uh',
  vaginismus: 'vaj-ih-NIZ-mus', kegel: 'KAY-gul', libido: 'lih-BEE-doh',
  icall: 'EYE-call', aasra: 'AHS-rah', vandrevala: 'vun-dray-VAA-lah',
};

export const REGISTERS = Object.keys(EMOTION_MAP) as Register[];

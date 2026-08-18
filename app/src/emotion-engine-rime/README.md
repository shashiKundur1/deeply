# emotion-engine-rime

Emotionally-shaped speech for [Rime](https://rime.ai) TTS. Self-contained and
dependency-free: copy this directory into any app that needs a voice with
controlled emotion.

Rime has no inbuilt emotion tags. This module supplies them, by translating
emotional intent into the acoustics Rime *does* expose: speech rate, pause
structure, per-word lengthening, and lead-in silence. Values come from the
acoustic literature on emotional speech, not from guesswork, and every tag the
engine cannot honestly perform is reported rather than silently ignored.

## Install

Copy `src/emotion-engine-rime/` into your project. No dependencies.

## Use

```ts
import { RimeVoice } from './emotion-engine-rime';

const voice = new RimeVoice({ apiKey: RIME_KEY, speaker: 'cove' });
voice.setListener('Shashi');

// Pick the register from what the listener just said.
voice.setContext('I feel so ashamed afterwards');   // -> tender
await voice.begin();
await voice.say('You have been carrying this alone.', false);
await voice.say('What is the hardest part?', true);
await voice.waitUntilDone();

voice.stop();   // instant barge-in: cuts audio, abandons in-flight requests
```

### Inline tags

```ts
await voice.sayTagged(
  '[sad] I have been carrying this alone. [sigh] [hopeful] But today felt lighter.',
  true,
);
```

A tag applies from where it appears until the next tag. Consecutive tags combine,
so `[sad] [whispering]` is both. Unknown and unsupported tags are returned so the
app can surface them.

### Shaping without Rime

```ts
import { shape, EMOTION_MAP } from './emotion-engine-rime';

const d = shape('You have been carrying this alone.', 'tender');
d.text        // 'You have been [carrying] this <140> alone. <620>'
d.speed       // 0.87  (conventional: below 1.0 is slower)
d.speedAlphas // [1.25] per bracketed span
```

Map `speed`, the `<ms>` tags and the `[bracketed]` spans onto any other engine's
controls to reuse the emotion map elsewhere.

## The emotion map

| Register | Speed | Sounds like |
|---|---|---|
| `steady` | 0.96 | warm baseline, predictable rhythm |
| `tender` | 0.87 | slow, generous pauses, key words lengthened |
| `grounding` | 0.82 | slowest, short units, long clean silences |
| `warm` | 1.02 | slight lift, fewer pauses, no solemnity |
| `curious` | 0.98 | near neutral, extra room before the question |
| `firm` | 0.90 | deliberate and precise, authority not sorrow |

`pickRegister(text)` selects one from cue phrases in what the listener said, with
crisis language checked first so a softer cue can never mask it.

## How emphasis works

English does not mark importance with silence *before* a word. It marks it with a
pitch accent and extra duration on the already-stressed syllable. So weight words
are **lengthened** by default, and only pre-paused where a phrase boundary already
licenses a pause.

Pauses are suppressed after determiners, prepositions, auxiliaries, conjunctions,
negators, and inside fixed phrases like *sensate focus*. Inserting a pause in
those positions invents a phrase boundary English does not have, which is the most
reliable way to make synthetic speech sound broken.

Caps: one emphasised word per sentence, one echoed word per sentence, two per turn.

## Rime specifics handled for you

- **`speedAlpha` is inverted** on Rime (below 1.0 is *faster*). `toSpeedAlpha()`
  converts from conventional speed.
- **WebSocket needs an `Authorization` header**, which browsers cannot set, so
  this uses the HTTP endpoint with incremental body reading.
- **`audio/L16`** headerless PCM feeds straight into Web Audio with no decode.
- **1000 character limit** per request; `splitForRime()` splits on sentence
  boundaries without losing words.
- **Quota exhaustion arrives as a 401** containing "subscription"; `onQuotaError`
  fires so the app can fall back to another engine.
- **`mistv2`** is the only model exposing pause and phoneme control.

## Files

| File | Contents |
|---|---|
| `emotion-map.ts` | registers, cue phrases, weight words, boundary rules, pronunciations |
| `shaper.ts` | text plus register into pause tags, lengthening and speed |
| `tags.ts` | inline `[tag]` parsing into spans |
| `tag-table.ts` | the tag vocabulary mapped onto acoustics |
| `rime-voice.ts` | the speaker: HTTP streaming into Web Audio, barge-in, quota detection |

## What it will not do

It will not fake capabilities Rime lacks. Accents and character voices belong to
speaker selection, not to tags; true loudness and pitch changes are not exposed.
Those tags are marked `supported: false`, given the nearest honest approximation,
and reported. A voice engine that silently drops half its instructions is worse
than one that tells you what it dropped.

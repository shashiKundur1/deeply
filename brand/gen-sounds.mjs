import fs from 'fs';
const key = fs.readFileSync('.env','utf8').match(/^ELEVENLABS_API_KEY=(.+)$/m)[1].trim();
const sounds = [
  ['session-start', 'Soft warm meditation bell chime, single gentle strike with warm long decay, calming spa ambience, clean studio recording', 3],
  ['session-end', 'Gentle resolving two-note chime, warm marimba-like, peaceful closure feeling, soft decay', 3],
  ['activity-done', 'Tiny delicate completion sparkle chime, single soft bright ding with warmth, subtle and pleasant, not gamey', 2],
  ['breath-cue', 'Extremely soft singing bowl tap, low warm tone, barely-there meditation cue, very gentle', 2],
];
for (const [name, text, dur] of sounds) {
  const r = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, duration_seconds: dur, prompt_influence: 0.6 }),
  });
  if (!r.ok) { console.error(name, 'FAIL', r.status, (await r.text()).slice(0,200)); continue; }
  fs.writeFileSync(`brand/sounds/${name}.mp3`, Buffer.from(await r.arrayBuffer()));
  console.log(name, 'ok', fs.statSync(`brand/sounds/${name}.mp3`).size, 'bytes');
}

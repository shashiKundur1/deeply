import fs from 'fs';
import { execSync } from 'child_process';
const icons = [
  ['breathing', 'a soft glowing orb with gentle concentric breath rings radiating outward'],
  ['grounding', 'five small smooth pebbles stacked in a calm balanced cairn'],
  ['bodyscan', 'a serene seated meditation silhouette with a soft light wave passing through it'],
  ['thought-record', 'an open journal with a thought bubble becoming a balanced scale'],
  ['desire-map', 'a small compass with a heart-shaped needle'],
  ['win-log', 'a single small star held gently in an open palm'],
  ['i-statement', 'a speech bubble containing a small warm heart'],
  ['affection-window', 'two hands gently holding each other, tender and calm'],
];
for (const [id, subject] of icons) {
  const prompt = `Minimal flat illustration icon for a calm wellness app: ${subject}. Warm apricot-to-rose gradient shapes (#F5A76C to #EF798A) with soft cream highlights, on a deep ink-plum background (#241c30) that fills the ENTIRE square canvas edge to edge. Smooth rounded vector style, generous margin, perfectly centered, no text, no letters, premium meditation-app quality, consistent minimal style.`;
  fs.writeFileSync('/tmp/icon-prompt.txt', prompt);
  try {
    execSync(`node brand/gen.mjs /tmp/icon-prompt.txt brand/icons/${id} 1:1`, { stdio: 'inherit' });
  } catch { console.error(id, 'failed'); }
}

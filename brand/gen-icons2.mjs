import fs from 'fs';
import { execSync } from 'child_process';
const icons = [
  ['appreciation-note', 'a small folded note with a tiny warm heart rising from it'],
  ['evening-winddown', 'a soft crescent moon resting above gentle layered waves'],
  ['muscle-release', 'a loosely uncoiling soft spiral ribbon, relaxed and flowing'],
  ['self-compassion-break', 'two gentle hands cradling a small glowing heart'],
  ['urge-surfing', 'a small serene figure balanced on a soft rolling wave'],
  ['worry-window', 'a small rounded window with soft clouds drifting past'],
];
for (const [id, subject] of icons) {
  const prompt = `Minimal flat illustration icon for a calm wellness app: ${subject}. Warm apricot-to-rose gradient shapes (#F5A76C to #EF798A) with soft cream highlights, on a deep ink-plum background (#241c30) that fills the ENTIRE square canvas edge to edge. Smooth rounded vector style, generous margin, perfectly centered, no text, no letters, premium meditation-app quality, consistent minimal style.`;
  fs.writeFileSync('/tmp/icon-prompt.txt', prompt);
  try { execSync(`node brand/gen.mjs /tmp/icon-prompt.txt brand/icons/${id} 1:1`, { stdio: 'inherit' }); } catch { console.error(id, 'failed'); }
}

// ponytail: single-purpose image gen script
import fs from 'fs';
const key = fs.readFileSync('.env','utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const [,,promptFile,outBase,ar] = process.argv;
const prompt = fs.readFileSync(promptFile,'utf8');
const body = {contents:[{parts:[{text:prompt}]}],generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:ar||'1:1'}}};
const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent?key=${key}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const j = await r.json();
const part = j.candidates?.[0]?.content?.parts?.find(p=>p.inlineData);
if(!part){console.error('NO IMAGE', JSON.stringify(j).slice(0,600));process.exit(1);}
const ext = part.inlineData.mimeType.includes('png')?'png':'jpg';
fs.writeFileSync(`${outBase}.${ext}`, Buffer.from(part.inlineData.data,'base64'));
console.log(`${outBase}.${ext}`, part.inlineData.mimeType);

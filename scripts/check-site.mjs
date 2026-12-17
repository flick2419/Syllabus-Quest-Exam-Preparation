import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const required = ['index.html','assets/styles.css','assets/data.js','assets/app.js','vercel.json','SECURITY.md'];
for (const file of required) if (!existsSync(file)) throw new Error('Missing '+file);
const html=readFileSync('index.html','utf8');
const css=readFileSync('assets/styles.css','utf8');
const dataSource=readFileSync('assets/data.js','utf8');
const app=readFileSync('assets/app.js','utf8');
const config=JSON.parse(readFileSync('vercel.json','utf8'));
if (!/^<!doctype html>/i.test(html.trimStart())) throw new Error('HTML doctype missing');
if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(html) || /<style\b/i.test(html)) throw new Error('Inline scripts/styles are not allowed');
if (!html.includes('/assets/data.js') || !html.includes('/assets/app.js') || !html.includes('/assets/styles.css')) throw new Error('App assets not linked');
if (!css.includes("'DM Sans'") || !css.includes("'Manrope'")) throw new Error('Typography configuration missing');
const match=dataSource.match(/window\.SQ_DATA\s*=\s*([\s\S]*?)\s*;\s*$/);
if (!match) throw new Error('Course data assignment missing');
const data=JSON.parse(match[1]), topics=data.modules.flatMap(m=>m.topics), topicIds=new Set(topics.map(t=>t.id));
if (data.modules.length!==4 || topics.length!==41 || data.questions.length!==171) throw new Error('Course counts do not match');
for (const q of data.questions) if (!topicIds.has(q.topicId) || !Array.isArray(q.correct) || !q.correct.length || q.correct.some(i=>!Number.isInteger(i)||i<0||i>=q.options.length)) throw new Error('Invalid answer data: '+q.id);
for (const file of ['assets/data.js','assets/app.js']) {
 const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
 if (result.status!==0) throw new Error(result.stderr||'Syntax error in '+file);
}
if (/\beval\s*\(|\bnew Function\s*\(|document\.write\s*\(/.test(app)) throw new Error('Unsafe dynamic-code API found');
const headers=config.headers.flatMap(x=>x.headers);
const csp=headers.find(x=>x.key==='Content-Security-Policy')?.value||'';
if (!csp.includes("script-src 'self'")) throw new Error('CSP script policy missing');
for (const name of ['X-Content-Type-Options','X-Frame-Options','Referrer-Policy','Permissions-Policy','Strict-Transport-Security']) if (!headers.some(x=>x.key===name)) throw new Error('Missing header '+name);
console.log('Syllabus Quest checks passed: 41 topics, 171 questions, syntax, CSP and security headers.');

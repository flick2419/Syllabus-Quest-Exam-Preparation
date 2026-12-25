import {readFileSync,readdirSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const patterns=[
 ['private key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
 ['GitHub token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
 ['AWS access key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['database credential',/postgres(?:ql)?:\/\/[^\s/:]+:[^\s@/]+@(?:ep-[^\s/]+|[^\s/]*neon\.tech)/i],
 ['API key',/\b(?:sk-live-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/],
 ['JWT',/\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{20,}\b/]
];
let failures=0,scanned=0;
function inspect(data,location){
 if(data.includes(0))return;
 scanned++;
 const content=data.toString('utf8');
 for(const [kind,re] of patterns)if(re.test(content)){console.error(kind+' candidate: '+location);failures++;}
}
function walk(dir){
 for(const name of readdirSync(dir)){
  if(['.git','node_modules','coverage'].includes(name))continue;
  const p=join(dir,name),s=statSync(p);
  if(s.isDirectory())walk(p);else if(s.size<=10_000_000)inspect(readFileSync(p),p);
 }
}
walk('.');
if(process.argv.includes('--history')){
 const git=(args)=>execFileSync('git',args,{maxBuffer:20_000_000});
 const objects=git(['rev-list','--objects','--all']).toString().split('\n');
 for(const line of objects){
  const space=line.indexOf(' ');if(space<0)continue;
  const sha=line.slice(0,space),path=line.slice(space+1);
  if(git(['cat-file','-t',sha]).toString().trim()!=='blob')continue;
  if(Number(git(['cat-file','-s',sha]))>10_000_000)continue;
  inspect(git(['cat-file','blob',sha]),path+' (blob '+sha.slice(0,12)+')');
 }
}
console.log('Secret pattern scan: '+scanned+' text objects, '+failures+' findings.');
if(failures)process.exitCode=1;

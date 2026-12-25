import assert from 'node:assert/strict';
import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root,'dist');
const expected = ['assets/app.js','assets/learning.js','assets/study-lab.js','assets/data.js','assets/question-selection.js','assets/styles.css','index.html','manifest.webmanifest','sw.js','assets/icon-192.png','assets/icon-512.png'].sort();
const config = JSON.parse(readFileSync(join(root,'vercel.json'),'utf8'));
assert.equal(config.outputDirectory,'dist');
assert.equal(config.buildCommand,'npm run build');
const run = spawnSync(process.execPath,[join(root,'scripts/build-public.mjs')],{cwd:root,encoding:'utf8'});
assert.equal(run.status,0,run.stderr);
function files(dir) {
  return readdirSync(dir).flatMap(name=>{
    const path=join(dir,name), stat=lstatSync(path);
    assert(!stat.isSymbolicLink(),'Unexpected symlink in public build');
    return stat.isDirectory()?files(path):[relative(output,path).replaceAll('\\','/')];
  });
}
assert.deepEqual(files(output).sort(),expected);
for (const file of expected) assert.deepEqual(readFileSync(join(output,file)),readFileSync(join(root,file)));
console.log('Public build allowlist passed: only approved frontend files.');

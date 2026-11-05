// Load pure TypeScript without adding test-runner packages or depending on Vite/SvelteKit.
import ts from 'typescript';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export async function loadRanking(){
 const dir=await mkdtemp(join(tmpdir(),'nook-memory-eval-'));
 for(const name of ['policy','ranking']){
  const source=await readFile(new URL(`../../src/lib/server/memory/${name}.ts`,import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace("'./policy'","'./policy.mjs'");
  await writeFile(join(dir,name+'.mjs'),js);
 }
 return {ranking:await import(pathToFileURL(join(dir,'ranking.mjs'))),policy:await import(pathToFileURL(join(dir,'policy.mjs')))};
}

import {execFileSync} from 'node:child_process';
const node=process.execPath;
for(const state of ['proposed','running','requests','done']){
 execFileSync(node,['scripts/t3/step3-fixture.mjs',state],{stdio:'inherit'});
 // Watches intentionally debounce; allow the authoritative state to settle before capturing.
 await new Promise(r=>setTimeout(r,2200));
 for(const size of ['desktop','phone'])execFileSync(node,['/tmp/shots/shot.mjs','http://127.0.0.1:5201',`/tmp/shots/nook-t3-${state}-${size}.png`,...(size==='desktop'?['--desktop']:[]),'--until','load','--run',new URL('./step3-browser.mjs',import.meta.url).pathname],{stdio:'inherit'});
}

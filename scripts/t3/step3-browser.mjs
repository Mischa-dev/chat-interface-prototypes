/** Used by /tmp/shots/shot.mjs --until load --run <this file>. */
import {readFileSync} from 'node:fs';
export default async function(page,{sleep}) {
 const f=JSON.parse(readFileSync('/tmp/nook-step3-browser.json','utf8'));
 await page.goto(`http://127.0.0.1:5201/?conversation=${f.cid}`,{waitUntil:'load'});
 await page.waitForSelector('.coding-card',{timeout:20000});
 await page.waitForFunction(()=>![...document.querySelectorAll('.coding-card')].some(e=>e.textContent.includes('Loading…')));
 await sleep(500);
 await page.$eval('.coding-card',e=>e.scrollIntoView({block:'center'}));
 await sleep(250);
 const bounds=await page.$eval('.coding-card',e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth};});
 if(bounds.left < -1 || bounds.right > bounds.width+1) throw new Error('Coding card is clipped outside the viewport: '+JSON.stringify(bounds));
}

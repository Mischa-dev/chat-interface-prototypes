// NODE_PATH does not affect ESM; PUPPETEER_MODULE may point to the existing screenshot harness.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const {default:puppeteer}=await import(process.env.PUPPETEER_MODULE || '/tmp/shots/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js');
const origin='http://127.0.0.1:5202',out=new URL('./evidence/step4/',import.meta.url).pathname;
mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'/run/current-system/sw/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-gpu']});
const page=await browser.newPage();let logs=[];
page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
const api=async(path,method='GET',data)=>{const r=await fetch(origin+path,{method,headers:{origin,'content-type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});const b=await r.json();if(!r.ok)throw new Error(`${r.status} ${JSON.stringify(b)}`);return b;};
try {
 const {models}=await api('/api/models'); const modelId=models.find(m=>m.id.endsWith(':mock-fast')).id;
 await api('/api/settings','PATCH',{allowInteractiveHtml:true});
 const cid='cv_step4_'+Date.now();await api('/api/conversations','POST',{id:cid,title:'A small sandboxed counter'});
 const source='<style>button{background:#f8c27a;color:#171321;border:0;border-radius:8px;padding:12px 22px;cursor:pointer}h2{font-weight:500}p{color:#b7adc9}</style><h2>A little momentum</h2><p>Click to count one small step.</p><button id="count">0 steps</button><script>let n=0;const b=document.getElementById("count");function draw(){b.textContent=n+" steps"}b.onclick=()=>{n++;draw();nook.saveState({count:n})};nook.onState(s=>{n=s?.count||0;draw()});addEventListener("load",()=>setTimeout(()=>nook.resize(220),50))</script>';
 const bridgeProbe='<script>addEventListener("message",e=>{if(e.data?.type==="nook-init"){window.testPort=e.ports[0];window.testNonce=e.data.nonce}})</script>';
 const visual={kind:'html',title:'A little momentum',text_alt:'An interactive counter. Each click adds one step. The counter saves its small local state.',spec:{source:source+bridgeProbe}};
 for(let attempt=0;attempt<4;attempt++) {
   await api(`/api/conversations/${cid}/messages`,'POST',{requestId:'step4_'+Date.now(),modelId,text:`[[tool make_html_visual ${JSON.stringify(visual)}]]`});
   let saved=false;
   for(let n=0;n<50;n++) {const snapshot=await api(`/api/conversations/${cid}`);saved=snapshot.thread.messages.some(m=>m.parts?.some(p=>p.type==='artifact'));if(saved||!snapshot.run)break;await new Promise(r=>setTimeout(r,200));}
   if(saved)break;if(attempt===3)throw Error('Model run repeatedly interrupted by shared-tree reload');
 }
 console.log('Saved model-created artifact fixture');
 await page.setViewport({width:1440,height:1000});await page.goto(`${origin}/?conversation=${cid}`,{waitUntil:'domcontentloaded'});
 await page.waitForSelector('.html-visual button');await page.click('.html-visual button');await page.waitForSelector('iframe[sandbox="allow-scripts"]');
 const storageKey=await page.$eval('.artifact',e=>'nook.html.'+e.dataset.artifactId+'.1');
 const frame=page.frames().find(f=>f.url()==='about:srcdoc');await frame.waitForSelector('#count');
 await frame.click('#count');await frame.click('#count');
 await page.waitForFunction(key=>localStorage.getItem(key)?.includes('"count":2'),{},storageKey);
 await frame.evaluate(()=>{for(const msg of [
   {nonce:'wrong',type:'save',state:'bad'},
   {nonce:window.testNonce,type:'resize',height:99999},
   {nonce:window.testNonce,type:'save',state:'x'.repeat(9000)},
   {nonce:window.testNonce,type:'save',state:'bad',extra:true},
   {nonce:window.testNonce,type:'fetch',url:'/api/settings'}
 ])window.testPort.postMessage(msg)});
 await new Promise(r=>setTimeout(r,150));
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),JSON.stringify({count:2}));
 assert((await page.$eval('iframe',e=>e.getBoundingClientRect().height))<=802);
 console.log('PASS actual iframe bridge rejects wrong nonce, unknown commands, extra fields, oversized state and out-of-range resize');
 await page.click('.html-visual button');await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow!=null);
 await new Promise(r=>setTimeout(r,400));const reloaded=page.frames().find(f=>f.url()==='about:srcdoc');assert.equal(await reloaded.$eval('#count',e=>e.textContent),'2 steps');
 await page.$eval('.artifact',e=>e.scrollIntoView({block:'center'}));
 await page.screenshot({path:out+'html-desktop.png'});
 await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});await page.waitForSelector('.html-visual button');await page.click('.html-visual button');await page.waitForSelector('.html-visual iframe');await page.$eval('.artifact',e=>e.scrollIntoView({block:'center'}));await new Promise(r=>setTimeout(r,300));await page.screenshot({path:out+'html-phone-card.png'});
 await page.click('.artifact .expand');await page.waitForSelector('dialog[open] .html-visual button');await page.click('dialog[open] .html-visual button');await new Promise(r=>setTimeout(r,300));await page.screenshot({path:out+'html-phone-sheet.png'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.click('dialog[open] .html-visual button:nth-of-type(2)');assert.equal(await page.$('dialog[open] iframe'),null);
 console.log('PASS actual model tool → immutable HTML artifact → Run, state save/reload, Stop, phone card/sheet');
 await page.evaluate(()=>document.querySelector('dialog[open]').close());
 // SW installs at /, without any fetch handler/cache. Test real Chrome registration.
 const sw=await page.evaluate(async()=>{const r=await navigator.serviceWorker.register('/push-sw.js',{scope:'/',updateViaCache:'none'});if(!r.active)await new Promise((resolve,reject)=>{const w=r.installing||r.waiting;const t=setTimeout(()=>reject(new Error('worker timeout')),10000);w.addEventListener('statechange',()=>{if(w.state==='activated'){clearTimeout(t);resolve()}})});return {scope:r.scope,script:r.active.scriptURL,caches:await caches.keys()};});
 assert.equal(sw.scope,origin+'/');assert.equal(sw.script,origin+'/push-sw.js');assert.deepEqual(sw.caches,[]);
 const manifest=await page.evaluate(async()=>await (await fetch(document.querySelector('link[rel=manifest]').href)).json());assert.equal(manifest.scope,'/');
 console.log('PASS Chrome service-worker registration/activation, root scope, manifest, zero caches');
 await page.keyboard.down('Control');await page.keyboard.press(',');await page.keyboard.up('Control');
 await page.waitForSelector('.cz');await page.evaluate(()=>[...document.querySelectorAll('.cz [role=tab]')].find(e=>e.textContent==='Chat').click());
 await page.waitForSelector('[aria-label="Richer assistance settings"]');
 await page.$eval('[aria-label="Richer assistance settings"]',e=>e.scrollIntoView({block:'center'}));
 await page.screenshot({path:out+'settings-phone.png'});await page.click('[aria-label="Close customize"]');

 // Browser abuse tests use the exact production srcdoc builder, same sandbox flags.
 const module=await page.evaluate(async()=>{const m=await import('/src/lib/ui/visuals/html-protocol.ts');return {doc:m.htmlDocument('')};});
 const bootstrap=module.doc;
 const abuse=`<script>window.results={};(async()=>{for(const [name,fn] of Object.entries({parentCookie:()=>parent.document.cookie,parentStorage:()=>parent.localStorage.getItem('secret'),ownCookie:()=>document.cookie,ownStorage:()=>localStorage.getItem('secret'),fetch:()=>fetch('/api/settings'),xhr:()=>new Promise((ok,bad)=>{const x=new XMLHttpRequest();x.open('GET','/api/settings');x.onerror=bad;x.onload=ok;x.send()}),websocket:()=>new Promise((ok,bad)=>{const w=new WebSocket('wss://example.invalid');w.onerror=bad;w.onopen=ok}),popup:()=>{if(window.open('about:blank'))throw Error('opened');return 'blocked'},top:()=>{top.location.href='https://example.invalid';return 'not-thrown'}})){try{results[name]=await fn()??'success'}catch{results[name]='blocked'}}const f=document.createElement('form');f.action='/api/settings';f.method='POST';document.body.append(f);f.submit();results.form='attempted';document.body.dataset.done='true'})()<\/script>`;
 const badDoc=bootstrap.replace('</body>',abuse+'</body>');
 let requests=[];page.on('response',r=>{if(['fetch','xhr','websocket','document'].includes(r.request().resourceType()))requests.push(r.url());});
 await page.evaluate(doc=>{const f=document.createElement('iframe');f.id='abuse';f.sandbox='allow-scripts';f.srcdoc=doc;document.body.append(f);},badDoc);
 await page.waitForFunction(()=>document.getElementById('abuse')?.contentWindow!=null);
 await new Promise(r=>setTimeout(r,250));
 const badFrame=await (await page.$('#abuse')).contentFrame();await badFrame.waitForFunction(()=>document.body.dataset.done==='true');
 const results=await badFrame.evaluate(()=>window.results);for(const k of ['parentCookie','parentStorage','ownCookie','ownStorage','fetch','xhr','websocket','popup','top'])assert.equal(results[k],'blocked',k);
 assert.equal(page.url(),`${origin}/?conversation=${cid}`);assert(!requests.some(u=>u.includes('example.invalid')||u.endsWith('/api/settings')));
 await page.evaluate(()=>document.getElementById('abuse').remove());
 console.log('PASS Chrome opaque-origin parent/own cookies/storage, fetch/XHR/WebSocket, form, popup and top navigation abuse; zero outbound requests');
 // Self-navigation is deliberately tested as a LIMIT, not claimed blocked by CSP.
 const navigation = page.waitForResponse(r=>r.url().includes('selfNavigationProbe=1'));
 await page.evaluate(doc=>{const f=document.createElement('iframe');f.id='navigation-probe';f.sandbox='allow-scripts';f.srcdoc=doc.replace('</body>','<script>setTimeout(()=>location.href="/favicon.svg?selfNavigationProbe=1",10)<\/script></body>');document.body.append(f);},bootstrap);
 await navigation;const selfNavigationObserved=true;
 await page.evaluate(()=>document.getElementById('navigation-probe').remove());
 console.log('LIMIT self-navigation request escaped CSP, as documented');
 // Truly unbounded code: record whether this browser gives the parent a separate runnable thread.
 // Use a separate page so a failing responsiveness check cannot hang the rest of this suite.
 const loopPage=await browser.newPage();await loopPage.goto(origin,{waitUntil:'domcontentloaded'});
 await loopPage.evaluate(doc=>{const f=document.createElement('iframe');f.sandbox='allow-scripts';f.srcdoc=doc.replace('</body>','<script>while(true){}<\/script></body>');document.body.append(f);},bootstrap);
 await new Promise(r=>setTimeout(r,150));
 let loopResponsive=false;
 try{loopResponsive=await Promise.race([loopPage.evaluate(()=>{document.querySelector('iframe').remove();return true}),new Promise(resolve=>setTimeout(()=>resolve(false),1800))]);}catch{}
 console.log(`LIMIT infinite-loop parent responsiveness: ${loopResponsive?'responsive; frame removed':'NOT GUARANTEED; sandbox shares browser scheduling'}`);
 writeFileSync(out+'browser-results.json',JSON.stringify({cid,sw,abuse:results,selfNavigationObserved,loopResponsive,consoleErrors:logs},null,2));
} finally {await browser.close();}

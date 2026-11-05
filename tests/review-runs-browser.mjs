// Existing Chrome harness; run against a dev/mock app. Real Composer queue-edit regression.
import assert from 'node:assert/strict';
const {default:puppeteer}=await import(process.env.PUPPETEER_MODULE||'/tmp/shots/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js');
const origin=process.env.NOOK_TEST_ORIGIN||'http://127.0.0.1:5203';
const api=async(path,body,method=body?'POST':'GET')=>{const r=await fetch(origin+path,{method,headers:{origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});assert(r.ok,await r.clone().text());return r.json();};
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'/run/current-system/sw/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-gpu']});
const page=await browser.newPage();let cid;
try{
  const modelId=(await api('/api/models')).models.find(m=>m.id.endsWith(':mock-slow')).id;
  cid='queue-edit-'+Date.now();await api('/api/conversations',{id:cid,title:'Queue edit regression'});
  const upload=await fetch(origin+'/api/uploads?name=edit.txt',{method:'POST',headers:{origin},body:'Files survive editing'});assert(upload.ok);const att=await upload.json();
  await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:'Discuss concurrency in detail',modelId});
  const q=await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:'Edit this text and file',attachmentIds:[att.id],modelId});assert.equal(q.status,'queued');
  await page.goto(origin+'/?conversation='+cid,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('[aria-label="Edit queued message"]');
  await page.click('[aria-label="Edit queued message"]');
  await page.waitForFunction(id=>document.querySelector('textarea')?.value==='Edit this text and file'&&document.body.textContent.includes('edit.txt'),{},att.id);
  const state=await page.evaluate(async()=>{const {chat}=await import('/src/lib/core/chat.svelte.ts');return JSON.parse(JSON.stringify({draft:chat.draft,pending:chat.pending,queue:chat.queue}));});
  assert.equal(state.draft,'Edit this text and file');assert.equal(state.pending[0].id,att.id);
  const resent=await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:state.draft,attachmentIds:state.pending.map(a=>a.id),modelId});assert.equal(resent.status,'queued','released upload can be reserved again');
  console.log('PASS real Composer Edit waits for atomic unqueue; restores text + pending file; immediate resend accepted');
}finally{if(cid)await api(`/api/conversations/${cid}/stop`,{});await browser.close();}

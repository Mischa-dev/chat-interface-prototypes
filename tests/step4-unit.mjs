// node tests/step4-unit.mjs — no provider calls; local fake push service only.
import assert from 'node:assert/strict';
import { createServer as viteServer } from 'vite';
import { createServer } from 'node:http';
import { createECDH, randomBytes, createPublicKey, verify } from 'node:crypto';
import webpush from 'web-push';
import ece from 'http_ece';
import { loadKeyring, open, seal } from '../src/lib/server/crypto-keyring.mjs';
const vite = await viteServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: 'custom' });
try {
  const { sanitizeHtml } = await vite.ssrLoadModule('/src/lib/server/tools/html-safety.ts');
  const { htmlDocument, parseHtmlMessage, boundedState } = await vite.ssrLoadModule('/src/lib/ui/visuals/html-protocol.ts');
  for (const source of ['<script src="https://evil.invalid/x"></script>','<style>@import "evil";</style>','x'.repeat(100001),'é'.repeat(50001)]) assert.throws(()=>sanitizeHtml(source));
  const safe = sanitizeHtml('<meta http-equiv="refresh" content="0;url=&#104;ttps:evil.invalid"><base href="/api/"><iframe srcdoc="x"></iframe><a href="&#104;ttps:evil">x</a><form action="/api/"><input></form><script>fetch("/api/settings")</script>');
  assert(!/meta|base|iframe|href|action|<form/.test(safe));
  assert(htmlDocument(safe).indexOf('Content-Security-Policy') < htmlDocument(safe).indexOf('fetch'));
  assert.equal(parseHtmlMessage({nonce:'yes',type:'resize',height:999},'yes'),null);
  assert.equal(parseHtmlMessage({nonce:'wrong',type:'resize',height:240},'yes'),null);
  assert.equal(parseHtmlMessage({nonce:'yes',type:'resize',height:240,extra:true},'yes'),null);
  assert.equal(parseHtmlMessage({nonce:'yes',type:'save',state:JSON.parse('{"__proto__":{}}')},'yes'),null);
  assert.equal(parseHtmlMessage({nonce:'yes',type:'save',state:'x'.repeat(8193)},'yes'),null);
  assert.equal(boundedState({nested:{ok:2}}),true);
  assert.deepEqual(parseHtmlMessage({nonce:'yes',type:'resize',height:240},'yes'),{type:'resize',height:240});
  console.log('PASS HTML validation, UTF-8 caps, CSP order, nonce/shape/state/resize validation');
  const k1=randomBytes(32).toString('base64'),k2=randomBytes(32).toString('base64');
  const r1=loadKeyring({NOOK_MASTER_KEY:k1}),r2=loadKeyring({NOOK_MASTER_KEY:k2,NOOK_MASTER_KEY_VERSION:'2',NOOK_OLD_MASTER_KEYS:`1:${k1}`});
  const enc=seal('secret','w:c',r1); assert.equal(open(enc.data,'w:c',1,r2),'secret');
  assert.throws(()=>open(enc.data,'other:c',1,r2)); assert.throws(()=>open(enc.data,'w:c',3,r2));
  assert.throws(()=>loadKeyring({NOOK_MASTER_KEY:k1,NOOK_OLD_MASTER_KEYS:`1:${k2}`}));
  assert.throws(()=>loadKeyring({NOOK_MASTER_KEY:'!'.repeat(44)}));
  assert.equal(seal('new','w:c',r2).version,2);
  console.log('PASS keyring old/current keys, missing/duplicate/invalid keys, workspace AAD');
  const { pushPayload, validPushEndpoint } = await vite.ssrLoadModule('/src/lib/server/notify/webpush-delivery.ts');
  for(const endpoint of ['http://127.0.0.1/x','https://localhost/x','https://fcm.googleapis.com.evil.invalid/x','https://fcm.googleapis.com:444/x','https://user@web.push.apple.com/x']) assert.equal(validPushEndpoint(endpoint),false);
  assert(validPushEndpoint('https://fcm.googleapis.com/test'));
  const receiver=createECDH('prime256v1'); receiver.generateKeys();
  const auth=randomBytes(16),keys=webpush.generateVAPIDKeys(),payload=pushPayload({title:'secret title',body:'SECRET',url:'https://secret.invalid'});
  assert(!payload.includes('SECRET')&&!payload.includes('secret.invalid'));
  let received;
  // Local transport receives the library's real RFC8291 ciphertext and VAPID JWT.
  const server=createServer(async(req,res)=>{const bytes=[];for await(const b of req)bytes.push(b);received={headers:req.headers,body:Buffer.concat(bytes)};res.writeHead(201);res.end();});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const endpoint=`https://127.0.0.1:${server.address().port}/push`;
    const details=webpush.generateRequestDetails({endpoint,keys:{p256dh:receiver.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}},payload,{vapidDetails:{subject:'mailto:test@example.com',...keys}});
    const response = await fetch(endpoint.replace('https:', 'http:'),{method:'POST',headers:details.headers,body:details.body});
    assert.equal(response.status,201);
    assert.equal(received.headers['content-encoding'],'aes128gcm');
    const decoded=ece.decrypt(received.body,{version:'aes128gcm',privateKey:receiver,authSecret:auth});
    assert.equal(decoded.toString(),payload); assert(!received.body.includes(Buffer.from('assistant')));
    const token=received.headers.authorization.match(/t=([^, ]+)/)[1],parts=token.split('.'),claim=JSON.parse(Buffer.from(parts[1],'base64url'));
    assert.equal(claim.aud,new URL(endpoint).origin);assert.equal(claim.sub,'mailto:test@example.com');assert(claim.exp*1000>Date.now());
    const pub=Buffer.from(keys.publicKey,'base64url'),publicKey=createPublicKey({key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')},format:'jwk'});
    assert(verify('sha256',Buffer.from(parts.slice(0,2).join('.')),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(parts[2],'base64url')));
    console.log('PASS local fake push service: VAPID signature/audience/expiry + decrypted aes128gcm payload; endpoint SSRF restrictions');
  } finally { await new Promise(r=>server.close(r)); }
} finally { await vite.close(); }

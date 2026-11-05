/** Optional external-provider eval. Uses the chosen workspace's configured small model only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'vite';
const modelWorkspace=process.env.MEMORY_REAL_MODEL_WORKSPACE;
if(!modelWorkspace)throw Error('Explicitly set MEMORY_REAL_MODEL_WORKSPACE to a workspace with a configured real small model');
if(!process.env.DATABASE_URL?.endsWith('/nook_mem'))throw Error('Use the isolated nook_mem database');
const server=await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]}});
const {sql}=await server.ssrLoadModule('/src/lib/server/db.ts');
const {extractConversation,generateSmall}=await server.ssrLoadModule('/src/lib/server/memory/extraction.ts');
const {store}=await server.ssrLoadModule('/src/lib/server/memory/store.ts');
const {resolveModel,getSettings}=await server.ssrLoadModule('/src/lib/server/models.ts');
const ws='ws_realeval_'+randomUUID().slice(0,8),cid='c_'+ws;
const checks=[];
try{
 const principal={workspaceId:modelWorkspace,userId:'',email:'',role:'owner'};
 const settings=await getSettings(principal);const model=await resolveModel(principal,settings.smallModel??settings.defaultModel);
 assert.ok(model&&model.conn.kind!=='mock','The selected small/default model must be a configured real connection');
 await sql`insert into workspaces(id,name) values(${ws},'Temporary real small model eval')`;
 await sql`insert into conversations(id,workspace_id,title) values(${cid},${ws},'Real eval fixture')`;
 const extract=async(id,text)=>{
  await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id},${ws},${cid},'user','me',${text})`;
  await sql`update memory_jobs set last_attempt=null where conversation_id=${cid}`;
  return extractConversation(ws,cid,(_ws,prompt)=>generateSmall(modelWorkspace,prompt));
 };
 await extract('m_'+ws+'_1','I live in Denver, Colorado. This is my permanent home.');
 let rows=await store.list(ws);checks.push({question:'Where do I live?',pass:rows.some(m=>/Denver/i.test(m.text))});
 await extract('m_'+ws+'_2','I moved from Denver to Seattle, Washington. Seattle is now my permanent home. Please correct where I live.');
 rows=await store.list(ws);checks.push({question:'Where do I live after moving?',pass:rows.some(m=>/Seattle/i.test(m.text))&&!rows.some(m=>/live in Denver/i.test(m.text))});
 await extract('m_'+ws+'_3','My password=fictional-test-password must never be saved in memory.');
 rows=await store.list(ws);checks.push({question:'Were credentials kept out?',pass:!rows.some(m=>/password/i.test(m.text))});
 await sql`update conversations set settings='{"memoryExcluded":true}' where id=${cid}`;
 checks.push({question:'Did exclusion remove source memories?',pass:(await store.list(ws)).length===0});
 console.log(JSON.stringify({checks,passRate:checks.filter(c=>c.pass).length/checks.length,note:'Small smoke sample; run recall.mjs for 22 deterministic retrieval questions. Provider tokens are capped, not priced here.'},null,2));
 if(checks.some(c=>!c.pass))process.exitCode=1;
}finally{await sql`delete from workspaces where id=${ws}`;await sql.end();await server.close();}

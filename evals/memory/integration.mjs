import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {randomUUID} from 'node:crypto';
const base=process.env.MEMORY_TEST_URL??'http://127.0.0.1:5198';
if(!process.env.DATABASE_URL?.endsWith('/nook_mem')) throw Error('Integration tests require the isolated nook_mem database');
let checks=0;
function check(value,msg){assert.ok(value,msg);checks++;console.log('PASS '+msg);}
async function api(path,body,method=body?'POST':'GET',status=200){
 const r=await fetch(base+path,{method,headers:{origin:base,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
 const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;
}
const tag=randomUUID().slice(0,8),cid='c_memtest_'+tag,ws='ws_memtest_'+tag,foreign='ws_foreign_'+tag;
let server,sql,oldProfile;
const sourceIds=new Set();
try{
 server=await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]}});
 ({sql}=await server.ssrLoadModule('/src/lib/server/db.ts'));
 const {store,undo,setExclusion}=await server.ssrLoadModule('/src/lib/server/memory/store.ts');
 const {extractConversation}=await server.ssrLoadModule('/src/lib/server/memory/extraction.ts');
 const {gatherContext}=await server.ssrLoadModule('/src/lib/server/context.ts');
 await server.ssrLoadModule('/src/lib/server/memory/index.ts');
 check((await sql`select current_database() as db`)[0].db==='nook_mem','isolated test database');
 const session=await api('/api/session');
 oldProfile=(await api('/api/memory?view=profile')).find(p=>p.assistant_key==='')?.notes??'';
 await api('/api/conversations',{id:cid,title:'Memory integration'},'POST',201);
 async function send(text){
  await api('/api/conversations/'+cid+'/messages',{requestId:'r_'+randomUUID().replaceAll('-',''),text});
  const until=Date.now()+20000;
  while(Date.now()<until){const s=await api('/api/conversations/'+cid);if(!s.run){await new Promise(r=>setTimeout(r,100));const snapshot=await api('/api/conversations/'+cid);for(const m of snapshot.thread.messages)sourceIds.add(m.id);return snapshot;}await new Promise(r=>setTimeout(r,80));}throw Error('run timeout');
 }
 const s1=await send('Remember I prefer concise replies. [[tool memory_remember {"text":"I prefer concise replies","kind":"preference"}]]');
 const first=s1.thread.messages.at(-1);
 check(first.parts.some(p=>p.type==='tool'&&p.status==='done'),'mock invokes memory_remember through real tool loop');
 const saved=first.parts.find(p=>p.type==='memory'&&p.action==='saved').memoryIds[0];
 check((await api('/api/memory')).find(m=>m.id===saved).sources.includes(s1.thread.messages[0].id),'exact user source provenance');
 check((await sql`select 1 from memory_jobs where conversation_id=${cid} and due_at>now()+interval '2 minutes'`).length,'run-finished hook durably schedules extraction after idle debounce');
 check((await api('/api/memory?view=sources&id='+saved))[0].conversation_id===cid,'memory sources resolve to source chat');
 await api('/api/memory',{action:'pin',id:saved,pinned:true});
 check((await api('/api/memory')).find(m=>m.id===saved).pinned,'pin API persists user preference');
 await api('/api/memory',{action:'profile',assistantKey:'',notes:'Owner prefers direct answers.'});
 const s2=await send('What preferences should you use? [[tool memory_search {"query":"concise"}]]');
 const [ctx]=await sql`select context from messages where id=${s2.thread.messages.at(-2).id}`;
 check(ctx.context.includes('Owner prefers direct answers.')&&ctx.context.includes(saved),'profile and memories injected into saved context');
 check(s2.thread.messages.at(-1).parts.some(p=>p.type==='memory'&&p.action==='used'),'used memories reply part published');
 const frozen=ctx.context;
 await api('/api/messages/'+s2.thread.messages.at(-1).id+'/regenerate',{requestId:'r_'+randomUUID().replaceAll('-','')});
 for(let i=0;i<200;i++){if(!(await api('/api/conversations/'+cid)).run)break;await new Promise(r=>setTimeout(r,80));}
 check((await sql`select context from messages where id=${s2.thread.messages.at(-2).id}`)[0].context===frozen,'regeneration preserves byte-identical context');
 const revised=await send(`Remember I now prefer detailed replies. [[tool memory_revise {"id":"${saved}","text":"I prefer detailed replies"}]]`);
 const revisedId=revised.thread.messages.at(-1).parts.find(p=>p.type==='memory'&&p.action==='updated').memoryIds[0];
 check((await sql`select valid_until,superseded_by from memories where id=${saved}`)[0].superseded_by===revisedId,'correction retires previous fact');
 await api('/api/memory',{action:'exclude-memory',conversationId:cid,id:revisedId});
 check(!(await store.list(session.workspaceId,{conversationId:cid})).some(m=>m.id===revisedId),'used-chip exclusion removes memory from future chat recall');
 const searched=await send('[[tool search_past_chats {"query":"concise"}]]');
 check(searched.thread.messages.at(-1).text.includes(cid),'past-chat tool returns source chat');
 await send(`[[tool memory_forget {"id":"${revisedId}"}]]`);
 check(!(await sql`select id from memories where id in ${sql([saved,revisedId])}`).length,'forget deletes complete revision family');
 check(!(await sql`select id from memory_log where workspace_id=${session.workspaceId} and (before_data->>'id' in ${sql([saved,revisedId])} or after_data->>'id' in ${sql([saved,revisedId])})`).length,'forget removes log snapshots');
 check((await sql`select context from messages where id=${s2.thread.messages.at(-2).id}`)[0].context===null,'forget invalidates frozen checkpoints');
 await api('/api/memory',{action:'remember',text:'I prefer detailed replies'},'POST',400);
 checks++;console.log('PASS forgotten wording cannot be re-learned');
 const extra=await api('/api/memory',{action:'remember',text:'The source project uses Postgres',conversationId:cid});
 await api('/api/conversations/'+cid,{memoryExcluded:true},'PATCH');
 check(!(await sql`select id from memories where id=${extra.id}`).length,'conversation PATCH exclusion purges derived memories');
 check(!(await api('/api/memory?view=chats&q=concise')).some(m=>m.conversation_id===cid),'excluded conversations absent from past-chat search');
 await sql`insert into workspaces(id,name) values(${ws},'Extraction fixture'),(${foreign},'Foreign fixture')`;
 const ecid='c_extract_'+tag;
 await sql`insert into conversations(id,workspace_id,title) values(${ecid},${ws},'Extractor fixture')`;
 const addUser=async(id,text)=>{await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id},${ws},${ecid},'user','me',${text})`;await sql`update memory_jobs set attempts=0,last_attempt=null,due_at=now() where conversation_id=${ecid}`;};
 const propose=(action,id,text,sources)=>JSON.stringify({ops:[{action,...(id?{id}:{}),text,kind:'fact',sources}]});
 const mid='m_extract_'+tag;await addUser(mid,'I live in Denver.');
 const extracted=await extractConversation(ws,ecid,async()=>propose('add',null,'I live in Denver',[mid]));
 check(extracted.applied===1,'automatic extraction applies strict JSON without approval');
 let memories=await store.list(ws);const city=memories[0];
 check(city.sources[0]===mid&&!city.explicit,'auto extraction records source and inferred status');
 check((await sql`select undoable from memory_log where memory_id=${city.id}`)[0].undoable,'automatic save has one-tap undo');
 const moved='m_moved_'+tag;await addUser(moved,'I moved from Denver to Seattle. I live in Seattle now.');
 check((await extractConversation(ws,ecid,async()=>propose('update',city.id,'I live in Seattle',[moved]))).applied===1,'extraction handles a move/correction');
 memories=await store.list(ws);check(memories.length===1&&memories[0].text.includes('Seattle'),'retrieval suppresses retired city');
 const [updateLog]=await sql`select id from memory_log where memory_id=${memories[0].id}`;
 await undo(ws,updateLog.id);check((await store.list(ws))[0].text.includes('Denver'),'undo correction restores previous fact');
 const unknown='m_unknown_'+tag;await addUser(unknown,'My editor is Neovim and I use it for most projects.');
 check((await extractConversation(ws,ecid,async()=>propose('add',null,'My editor is Neovim',['foreign_source']))).applied===0,'invented source id rejected');
 const secret='m_secret_'+tag;await addUser(secret,'My api_key=sk-abcdefghijklmnopqrstuvwxyz123456 should be saved.');let called=false;
 await extractConversation(ws,ecid,async()=>{called=true;return '{"ops":[]}';});check(!called,'credential source never sent to extractor');
 const sensitive='m_sensitive_'+tag;await addUser(sensitive,'I have diabetes and discuss my health with my doctor.');called=false;
 await extractConversation(ws,ecid,async()=>{called=true;return '{"ops":[]}';});check(!called,'sensitive source without explicit remember request skipped');
 const explicit='m_explicit_'+tag;await addUser(explicit,'Please remember that I have diabetes for future meal planning.');
 check((await extractConversation(ws,ecid,async()=>propose('add',null,'I have diabetes',[explicit]))).applied===1,'sensitive fact requires explicit user request');
 const dupe='m_dupe_'+tag;await addUser(dupe,'I live in Denver and prefer to stay near the city center.');
 check((await extractConversation(ws,ecid,async()=>propose('add',null,'I live in Denver',[dupe]))).applied===0,'similar existing fact deduplicated');
 const retirement='m_retire_'+tag;await addUser(retirement,'I do not live in Denver anymore. Retire the old city fact.');
 check((await extractConversation(ws,ecid,async()=>propose('retire',city.id,'I live in Denver',[retirement]))).applied===1,'automatic retirement applies');
 const [retireLog]=await sql`select id,undoable from memory_log where memory_id=${city.id} and action='retired'`;
 check(retireLog.undoable,'retirement log is undoable');
 await undo(ws,retireLog.id);check((await store.list(ws)).some(m=>m.id===city.id),'one-tap undo restores retired memory');
 const invalid='m_invalid_'+tag;await addUser(invalid,'I use a mechanical keyboard with quiet linear switches.');
 check((await extractConversation(ws,ecid,async()=>'not JSON')).applied===0,'non-JSON extractor output fails closed');
 const race='m_race_'+tag;await addUser(race,'My preferred text editor is Neovim for every software project.');
 let raced=false;
 check((await extractConversation(ws,ecid,async()=>{raced=true;await setExclusion(ws,ecid,true);return propose('add',null,'My preferred text editor is Neovim',[race]);})).applied===0&&raced,'exclusion during small-model latency blocks writes');
 check((await store.list(ws)).length===0,'source exclusion purges extraction history');
 check((await store.list(foreign)).length===0,'workspace isolation');
 // Check stale-provider writes against the database guard after a privacy revision.
 await sql`update messages set context='[memory revision:0] stale forgotten data' where id=${mid}`;
 check((await sql`select context from messages where id=${mid}`)[0].context===null,'database rejects stale checkpoints after forget');
 const none=await gatherContext({workspaceId:ws,conversationId:ecid,userMessageId:mid,userText:'What do you know?',modelRef:'mock'});
 check(!none.some(b=>b.source==='memory'),'excluded chat gets no memory context');
 await api('/api/memory',{action:'delete-chat',conversationId:cid});
 check(!(await sql`select id from messages where conversation_id=${cid}`).length,'delete source physically removes chat messages');
 console.log(`MEMORY INTEGRATION: ${checks} assertions passed`);
}finally{
 if(sql){
  await sql`delete from conversations where id=${cid}`;
  if(oldProfile!==undefined)await api('/api/memory',{action:'profile',assistantKey:'',notes:oldProfile});
  if(sourceIds.size)await sql`delete from memory_forget_markers where sources ?| array(select jsonb_array_elements_text(${sql.json([...sourceIds])}))`;
  await sql`delete from workspaces where id in ${sql([ws,foreign])}`;
  await sql.end();
 }
 if(server)await server.close();
}

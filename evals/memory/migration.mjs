import postgres from 'postgres';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
if(!process.env.DATABASE_URL?.endsWith('/nook_mem'))throw Error('Use isolated nook_mem database');
const sql=postgres(process.env.DATABASE_URL,{onnotice:()=>{}});
try{
 await sql.begin(async tx=>{
  await tx`create schema memory_migration_eval`;
  await tx`set local search_path to memory_migration_eval`;
  for(const name of ['001_init','002_requests_and_pause','003_message_parts','004_message_context','006_memory']){
   await tx.unsafe(await readFile(new URL(`../../src/lib/server/migrations/${name}.sql`,import.meta.url),'utf8'));
  }
  await tx`insert into workspaces(id,name) values('ws','Fixture')`;
  await tx`insert into conversations(id,workspace_id) values('c','ws')`;
  await tx`insert into messages(id,workspace_id,conversation_id,role,author,text) values('m','ws','c','user','me','A fixture fact')`;
  await tx`insert into memories(id,workspace_id,scope,kind,text,conversation_id,sources) values('mem','ws','personal','fact','A fixture fact','c','["m"]')`;
  await tx`update conversations set settings='{"systemPrompt":"test"}' where id='c'`;
  assert.equal((await tx`select * from memories`).length,1);
  await tx`update conversations set settings=settings||'{"memoryExcluded":true}' where id='c'`;
  assert.equal((await tx`select * from memories`).length,0);
  assert.equal((await tx`select * from memory_forget_markers`).length,1);
  await tx`update messages set context='[memory revision:0] stale' where id='m'`;
  assert.equal((await tx`select context from messages where id='m'`)[0].context,'');
  await tx`delete from workspaces where id='ws'`;
  assert.equal((await tx`select * from memory_forget_markers`).length,0);
  console.log('PASS fresh migration + ordinary settings update + exclusion purge + checkpoint guard + workspace cascade');
  throw Object.assign(new Error('rollback fixture schema'),{fixtureRollback:true});
 });
}catch(e){if(!e.fixtureRollback)throw e;}finally{await sql.end();}

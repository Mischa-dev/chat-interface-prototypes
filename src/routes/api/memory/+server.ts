import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { newId } from '$lib/server/crypto';
import { store, undo, setExclusion, searchPastChats, invalidate, memoryLock } from '$lib/server/memory/store';
import { assertSafe, hasSecret } from '$lib/server/memory/policy';
import { extractConversation } from '$lib/server/memory/extraction';
import { stop } from '$lib/server/runs';
import { publish } from '$lib/server/bus';

export const GET = async ({locals,url}) => {
  const ws=locals.p.workspaceId, view=url.searchParams.get('view'), cid=url.searchParams.get('conversationId');
  if(view==='log') return json(await sql`select id,action,memory_id,conversation_id,summary,undoable,undone_at,created_at from memory_log where workspace_id=${ws} order by created_at desc limit 100`);
  if(view==='profile') return json(await sql`select assistant_key,notes from memory_profiles where workspace_id=${ws} order by assistant_key`);
  if(view==='sources') return json(await sql`select msg.id,msg.conversation_id,c.title from memories m cross join lateral jsonb_array_elements_text(m.sources) s(id) join messages msg on msg.id=s.id join conversations c on c.id=msg.conversation_id where m.workspace_id=${ws} and m.id=${url.searchParams.get('id')} and msg.workspace_id=${ws} and c.deleted_at is null and c.settings->>'memoryExcluded' is distinct from 'true'`);
  if(view==='chats') return json(await searchPastChats(ws,(url.searchParams.get('q')??'').slice(0,300)));
  if(view==='conversation') {
    const [c]=await sql`select settings from conversations where workspace_id=${ws} and id=${cid} and deleted_at is null`;
    if(!c) error(404,'Conversation not found');
    return json({excluded:c.settings.memoryExcluded??false,projectKey:c.settings.projectKey??''});
  }
  const query=(url.searchParams.get('q')??'').slice(0,300);
  // Settings management includes every scope; retrieval uses the budgeted store.list().
  const rows=await sql`select m.* from memories m where m.workspace_id=${ws} and m.deleted_at is null and m.valid_until is null and m.superseded_by is null
    and (${query}='' or to_tsvector('english',m.text) @@ websearch_to_tsquery('english',${query}) or m.text ilike ${'%'+query+'%'})
    order by m.pinned desc,m.updated_at desc limit 200`;
  return json(rows);
};
const Write=z.object({text:z.string().min(1).max(1200),kind:z.enum(['fact','preference','decision']).optional(),scope:z.enum(['personal','project','conversation']).optional(),projectKey:z.string().max(100).nullable().optional(),conversationId:z.string().max(100).optional(),pinned:z.boolean().optional()});
const Action=z.discriminatedUnion('action',[
  Write.extend({action:z.literal('remember')}),
  Write.extend({action:z.literal('edit'),id:z.string()}),
  z.object({action:z.literal('pin'),id:z.string(),pinned:z.boolean()}),
  z.object({action:z.literal('forget'),id:z.string()}),
  z.object({action:z.literal('undo'),id:z.string()}),
  z.object({action:z.literal('profile'),assistantKey:z.string().max(100).default(''),notes:z.string().max(3000)}),
  z.object({action:z.literal('exclude-memory'),conversationId:z.string(),id:z.string()}),
  z.object({action:z.literal('exclude'),conversationId:z.string(),excluded:z.boolean()}),
  z.object({action:z.literal('delete-chat'),conversationId:z.string()}),
  z.object({action:z.literal('project'),conversationId:z.string(),projectKey:z.string().trim().max(100)}),
  z.object({action:z.literal('extract'),conversationId:z.string()})
]);
export const POST=async({locals,request})=>{
  const b=await body(request,Action),ws=locals.p.workspaceId;
  try {
    if(b.action==='remember') return json(await store.remember(ws,{...b,explicit:true}));
    if(b.action==='edit') return json(await store.revise(ws,b.id,{...b,explicit:true}));
    if(b.action==='forget') {await store.forget(ws,b.id);return json({ok:true});}
    if(b.action==='undo') return json(await undo(ws,b.id));
    if(b.action==='pin') {
      const r=await sql`update memories set pinned=${b.pinned},explicit=case when ${b.pinned} then true else explicit end,updated_at=now() where workspace_id=${ws} and id=${b.id} and valid_until is null returning id`;
      if(!r.length) error(404,'Memory not found');return json({ok:true});
    }
    if(b.action==='profile') {
      // Profiles are explicitly authored; still never store secrets. Validate in short chunks.
      if(hasSecret(b.notes)) error(400,'Credentials cannot be stored in profile');
      for(let i=0;i<b.notes.length;i+=1200) assertSafe(b.notes.slice(i,i+1200),true);
      await sql.begin(async tx=>{
        await memoryLock(tx,ws);
        const count=await tx`select 1 from memory_profiles where workspace_id=${ws} and assistant_key<>${b.assistantKey}`;
        if(count.length>=16) throw new Error('At most 16 assistant profiles');
        // Keep always-included profile data inside the fixed 8KB context envelope.
        const [total]=await tx<{size:number}[]>`select coalesce(sum(octet_length(to_jsonb(notes)::text)+octet_length(assistant_key)+80),0)::int as size from memory_profiles where workspace_id=${ws} and assistant_key<>${b.assistantKey}`;
        if(total.size+Buffer.byteLength(JSON.stringify(b.notes))+Buffer.byteLength(b.assistantKey)+80>6000) throw new Error('Profiles exceed the 6000-byte workspace budget');
        await tx`insert into memory_profiles(workspace_id,assistant_key,notes) values(${ws},${b.assistantKey},${b.notes}) on conflict(workspace_id,assistant_key) do update set notes=excluded.notes,updated_at=now()`;
        await invalidate(tx,ws);
      });return json({ok:true});
    }
    if(b.action==='exclude-memory') {
      const r=await sql`update conversations set settings=settings || jsonb_build_object('memoryExcludedIds',coalesce(settings->'memoryExcludedIds','[]'::jsonb) || to_jsonb(${b.id}::text)) where workspace_id=${ws} and id=${b.conversationId} and deleted_at is null returning id`;
      if(!r.length) error(404,'Conversation not found');
      await sql.begin(async tx=>{await memoryLock(tx,ws);await invalidate(tx,ws);});return json({ok:true});
    }
    if(b.action==='exclude') {await setExclusion(ws,b.conversationId,b.excluded);return json({ok:true});}
    if(b.action==='project') {
      const r=await sql`update conversations set settings=settings || jsonb_build_object('projectKey',${b.projectKey}::text) where workspace_id=${ws} and id=${b.conversationId} and deleted_at is null returning id`;
      if(!r.length) error(404,'Conversation not found');return json({ok:true});
    }
    if(b.action==='delete-chat') {
      await stop(locals.p,b.conversationId);
      const r=await sql`delete from conversations where workspace_id=${ws} and id=${b.conversationId} returning id`;
      if(!r.length) error(404,'Conversation not found');
      publish(ws,{type:'conversation.deleted',conversationId:b.conversationId});return json({ok:true});
    }
    return json(await extractConversation(ws,b.conversationId));
  }catch(e){ if(e && typeof e==='object' && 'status' in e) throw e;error(400,(e as Error).message); }
};

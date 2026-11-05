// Run with the app STOPPED. Refuses any database except the assigned throwaway nook_s4.
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadKeyring, seal, open } from '../src/lib/server/crypto-keyring.mjs';
const url=process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== '/nook_s4') throw new Error('Only nook_s4 may be used');
const db=postgres(url,{max:1,onnotice:()=>{}});
const first=readFileSync('.data/master.key','utf8').trim(),second=randomBytes(32).toString('base64');
const r1=loadKeyring({NOOK_MASTER_KEY:first}),r2=loadKeyring({NOOK_MASTER_KEY:second,NOOK_MASTER_KEY_VERSION:'2',NOOK_OLD_MASTER_KEYS:`1:${first}`});
const ws='ws_rotation_test',id='cn_rotation_test';
const run=(key,version,old)=>spawnSync(process.execPath,['scripts/rotate-master-key.mjs'],{env:{...process.env,DATABASE_URL:url,NOOK_MASTER_KEY:key,NOOK_MASTER_KEY_VERSION:String(version),NOOK_OLD_MASTER_KEYS:old},encoding:'utf8'});
try {
 await db`insert into workspaces(id,name) values (${ws},'Rotation fixture')`;
 const a=seal('provider-secret',`${ws}:${id}`,r1),b=seal('vapid-secret',`${ws}:webpush-vapid`,r1),c=seal('t3-secret',`${ws}:t3`,r1);
 await db`insert into connections(id,workspace_id,kind,label,secret_enc,key_version) values(${id},${ws},'openai','test',${a.data},1)`;
 await db`insert into webpush_vapid(workspace_id,public_key,private_enc,key_version) values(${ws},'test',${b.data},1)`;
 await db`insert into t3_settings(workspace_id,credential_id,secret_enc,key_version) values(${ws},'test',${c.data},999)`;
 const failed=run(second,2,`1:${first}`);assert.equal(failed.status,1,failed.stderr);
 assert.equal((await db`select key_version from connections where id=${id}`)[0].key_version,1);
 assert.equal((await db`select key_version from webpush_vapid where workspace_id=${ws}`)[0].key_version,1);
 console.log('PASS failed rotation rolled back provider and VAPID rows when T3 key version was missing');
 await db`update t3_settings set key_version=1 where workspace_id=${ws}`;
 const success=run(second,2,`1:${first}`);assert.equal(success.status,0,success.stderr);
 for(const [table,col,aad,expected] of [['connections','secret_enc',`${ws}:${id}`,'provider-secret'],['webpush_vapid','private_enc',`${ws}:webpush-vapid`,'vapid-secret'],['t3_settings','secret_enc',`${ws}:t3`,'t3-secret']]) {
   const [r]=await db`select * from ${db(table)} where workspace_id=${ws}`;assert.equal(r.key_version,2);assert.equal(open(r[col],aad,r.key_version,r2),expected);
 }
 const unchanged=await db`select secret_enc from connections where id=${id}`;
 const repeat=run(second,2,`1:${first}`);assert.equal(repeat.status,0,repeat.stderr);assert.match(repeat.stdout,/Rewrapped 0/);
 assert.deepEqual((await db`select secret_enc from connections where id=${id}`)[0].secret_enc,unchanged[0].secret_enc);
 console.log('PASS all three encrypted column families rewrapped/decrypted; second run changed zero ciphertexts');
} finally {
 // Restore the dev server's original key, including preexisting VAPID rows in this test DB.
 const restore=run(first,1,`2:${second}`);
 if(restore.status!==0) { console.error(restore.stderr);process.exitCode=1; }
 await db`delete from workspaces where id=${ws}`;await db.end();
}

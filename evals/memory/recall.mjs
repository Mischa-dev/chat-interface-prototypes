import assert from 'node:assert/strict';
import {loadRanking} from './load.mjs';
import {cases} from './fixtures.mjs';
const {ranking:{rankMemories},policy}=await loadRanking();
let tp=0,fp=0,fn=0,exact=0;
for(const c of cases){
 const result=rankMemories(c.rows,{query:c.question,...c.recall}).slice(0,1).map(m=>m.id);
 for(const id of result)c.expected.includes(id)?tp++:fp++;
 for(const id of c.expected)if(!result.includes(id))fn++;
 const ok=JSON.stringify(result)===JSON.stringify(c.expected);if(ok)exact++;
 console.log(`${ok?'PASS':'FAIL'} ${c.question}${ok?'':` expected ${c.expected}, got ${result}`}`);
}
for(const key of ['sk-abcdefghijklmnopqrstuvwxyz123456','password=supersecret','Bearer sometoken','-----BEGIN RSA PRIVATE KEY-----','123-45-6789'])assert.equal(policy.hasSecret(key),true);
assert.throws(()=>policy.assertSafe('I have diabetes',false));
assert.doesNotThrow(()=>policy.assertSafe('I have diabetes',true));
assert.equal(policy.rememberRequest("Don't remember my diagnosis"),false);
console.log(JSON.stringify({cases:cases.length,exact,precision:tp/(tp+fp)||0,recall:tp/(tp+fn)||0,tp,fp,fn,privacyChecks:8},null,2));
assert.equal(exact,cases.length);

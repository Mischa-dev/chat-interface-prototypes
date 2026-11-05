import {writeFileSync,readFileSync} from 'node:fs';
import postgres from 'postgres';
const db=postgres('postgres://nook@127.0.0.1:5433/nook_t3');const base='http://127.0.0.1:5201';
const api=async(path,body)=>(await fetch(base+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',origin:base}:{},body:body?JSON.stringify(body):undefined})).json();
const mode=process.argv[2]??'proposed';
let f;
if(mode==='proposed'){
 const cid='c_cards_'+Date.now();await api('/api/conversations',{id:cid,title:'A little coding help'});
 const args={project:'project-allowed',threads:[{title:'Polish the mobile conversation view',brief:'Check the chat layout on a small screen. Improve spacing and keyboard focus while keeping the existing style.'},{title:'Verify the notification settings',brief:'Check validation and empty states in notification settings. Keep secrets out of browser responses.'}]};
 await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:`[[tool t3_propose_launch ${JSON.stringify(args)}]]`});
 for(let i=0;i<200;i++){const [p]=await db`select * from t3_proposals where conversation_id=${cid}`;if(p){f={cid,proposalId:p.id,args};break;}await new Promise(r=>setTimeout(r,100));}
 writeFileSync('/tmp/nook-step3-browser.json',JSON.stringify(f));
}else{
 f=JSON.parse(readFileSync('/tmp/nook-step3-browser.json'));
 if(mode==='running')await api(`/api/t3/proposals/${f.proposalId}`,{action:'approve',arguments:f.args});
 const v=await api(`/api/t3/proposals/${f.proposalId}`);
 if(mode==='requests'||mode==='done')for(const [i,t] of v.tasks.entries())await fetch('http://127.0.0.1:5211/__test',{method:'POST',body:JSON.stringify({threadId:t.threadId,...(mode==='done'?{status:'completed'}:{kind:i===0?'question':'approval'})})});
}
console.log(JSON.stringify(f));await db.end();

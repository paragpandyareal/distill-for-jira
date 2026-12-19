// Did the AI write the same script when the same question was asked again? Needs the raw logs (evidence/transcripts).
// Run: node test-data/compare-scripts.js. 19 Dec: RETEST9 0 of 13 questions identical, same Jira search in 8 of 13.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const idx={};(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())w(p);else if(e.name.endsWith('.jsonl'))idx[e.name.replace('.jsonl','')]=p}})('evidence/transcripts');
function calls(f){const use={},out=[];for(const l of fs.readFileSync(f,'utf8').split('\n')){if(!l.trim())continue;let j;try{j=JSON.parse(l)}catch{continue}const c=j.message?.content;if(!Array.isArray(c))continue;for(const b of c){if(b.type==='tool_use'&&/distill-run/.test(b.name))use[b.id]={code:b.input?.code};if(b.type==='tool_result'&&use[b.tool_use_id]){const t=Array.isArray(b.content)?b.content.map(x=>x.text||'').join(''):String(b.content);out.push({...use[b.tool_use_id],res:t})}}}return out}
const norm=s=>String(s).replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'').replace(/['`]/g,'"').replace(/;/g,'');
const jql=s=>[...String(s).matchAll(/jql:\s*(["'`])([\s\S]*?)\1/g)].map(m=>m[2].replace(/\s+/g,' ').trim()).join(' || ');
const result=t=>{let j;try{j=JSON.parse(t)}catch{try{j=JSON.parse(JSON.parse(t).content)}catch{return null}}if(j.content&&!('result'in j))try{j=JSON.parse(j.content)}catch{}return j.result===undefined?null:JSON.stringify(j.result)};
const all={};for(const r of [5,6,7,8,9]){const f=`test-data/retest${r}-runlog.json`;if(!fs.existsSync(f))continue;for(const x of JSON.parse(fs.readFileSync(f))){if(x.side!=='distill'||!idx[x.session])continue;const c=calls(idx[x.session]);if(c.length)(all[r+' '+x.task]??=[]).push(c)}}
let T={pairs:0,script:0,jql:0,res:0,q:0,allSame:0,allRes:0};const by={};
for(const[k,runs]of Object.entries(all)){if(runs.length<2)continue;const r=k.split(' ')[0];const L=runs.map(c=>c.at(-1));const S=new Set(L.map(x=>norm(x.code))),J=new Set(L.map(x=>jql(x.code))),R=new Set(L.map(x=>result(x.res)));
 const b=by[r]??={questions:0,runs:0,identicalScript:0,sameSearch:0,identicalResult:0};b.questions++;b.runs+=runs.length;b.identicalScript+=S.size===1;b.sameSearch+=J.size===1;b.identicalResult+=R.size===1;if(r==='9')console.log(k,'runs',runs.length,'different scripts',S.size,'different searches',J.size,'different raw results',R.size)}
console.table(by);const ex=all['9 T7']||Object.values(all)[0];ex.slice(0,2).forEach((c,i)=>console.log('--- run',i+1,'\n'+c.at(-1).code.slice(0,700)));

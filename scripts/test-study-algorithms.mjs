// Independent oracle: enumerate serial executions and compare the order of every conflicting pair.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
const require=createRequire(new URL('../frontend/package.json',import.meta.url));
const source=await fs.readFile(new URL('../frontend/src/study/schedule.ts',import.meta.url),'utf8');
const {code}=await require('esbuild').transform(source,{loader:'ts',format:'esm'});
const {parseSchedule,stepEdges,graphEdges,serialOrder}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function permutations(ids) {
  if(!ids.length)return [[]];
  return ids.flatMap(id=>permutations(ids.filter(other=>other!==id)).map(rest=>[id,...rest]));
}
let total=0;
function compare(tokens) {
  if(new Set(tokens.map(t=>t[1])).size<2)return;
  const ops=parseSchedule(tokens.join(' ')),constraints=new Set();
  for(let later=0;later<ops.length;later++){
    const before=new Set();
    for(let earlier=0;earlier<later;earlier++){
      const a=ops[earlier],b=ops[later];
      if(a.tx!==b.tx && a.item===b.item && (a.write||b.write)){
        before.add(a.tx);constraints.add(a.tx+'>'+b.tx);
      }
    }
    assert.deepEqual(new Set(stepEdges(ops,later).map(e=>e.from)),before);
  }
  assert.deepEqual(new Set(graphEdges(ops,ops.length).map(e=>e.from+'>'+e.to)),constraints);
  const solutions=permutations([...new Set(ops.map(o=>o.tx))]).filter(order=>[...constraints].every(key=>{
    const [from,to]=key.split('>');return order.indexOf(from)<order.indexOf(to);
  }));
  const actual=serialOrder(ops);
  if(solutions.length)assert.ok(solutions.some(p=>p.join()===actual?.join()));else assert.equal(actual,null);
  total++;
}
function walk(tokens,alphabet,limit){
  if(tokens.length>1)compare(tokens);
  if(tokens.length<limit)for(const next of alphabet)walk([...tokens,next],alphabet,limit);
}
const alphabet=['1','2','3'].flatMap(t=>['A','B'].flatMap(item=>['R','W'].map(op=>op+t+'('+item+')')));
walk([],alphabet,4);
assert.deepEqual(parseSchedule('r1（a），W2(B)'),parseSchedule('R1(A) W2(B)'));
for(const bad of ['','R1(A)','R1(A) W1(A)','R1(A) ???','R1( ) W2(A)','R1(A) '.repeat(38)+'W2(A)'])assert.throws(()=>parseSchedule(bad));
console.log('PASS '+total+' schedules against exhaustive serial-order and conflict-pair oracles; input boundaries passed.');

const sorting=await fs.readFile(new URL('../frontend/src/study/sort.ts',import.meta.url),'utf8');
const compiled=await require('esbuild').transform(sorting,{loader:'ts',format:'esm'});
const {sortPasses,transferCount}=await import('data:text/javascript;base64,'+Buffer.from(compiled.code).toString('base64'));
let layouts=0;
for(let pages=1;pages<=128;pages++) for(let memory=3;memory<=17;memory++){
  let lengths=[];
  for(let offset=0;offset<pages;offset+=memory)lengths.push(Math.min(memory,pages-offset));
  const counts=[lengths.length];let transfers=2*pages;
  while(lengths.length>1){
    const next=[];
    for(let i=0;i<lengths.length;i+=memory-1)next.push(lengths.slice(i,i+memory-1).reduce((a,b)=>a+b,0));
    transfers+=2*next.reduce((a,b)=>a+b,0);lengths=next;counts.push(next.length);
  }
  const result=sortPasses(pages,memory);assert.deepEqual(result,counts);
  assert.equal(transferCount(pages,result,true),transfers);
  assert.equal(transferCount(pages,result,false),transfers-pages);
  layouts++;
}
for(const [b,m] of [[0,3],[1,2],[2.5,4],[4,Infinity]])assert.throws(()=>sortPasses(b,m));
console.log('PASS '+layouts+' page/buffer combinations including materialized and pipelined output.');

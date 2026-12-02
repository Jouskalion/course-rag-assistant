import type {MapTopic} from '../api/generated';
import {listMaps,readMap} from '../api/mindMaps';
import {getSheet,listSheets} from '../api/studySheets';
import {matchGoal,type Worksheet} from './evidence';

export interface Related { id:string; kind:'assignment'|'map'; title:string; label:string; path:number[] }
export async function courseActivities(course:string,signal:AbortSignal) {
  const [sheets,maps]=await Promise.all([listSheets(course,signal),listMaps(course,signal)]);
  const items:Related[]=[];
  const jobs:(()=>Promise<void>)[]=[];
  for(const entry of sheets.items.filter(s=>s.kind==='assignment' && s.knowledge_base_id===course)){
    jobs.push(async()=>{
      const sheet=await getSheet(course,entry.id,signal);
      if(sheet.knowledge_base_id!==course)return;
      const work=JSON.parse(sheet.content) as Worksheet;
      work.rows.forEach((r,i)=>items.push({id:entry.id,kind:'assignment',title:entry.title,label:r.label,path:[i]}));
    });
  }
  for(const entry of maps.items){
    jobs.push(async()=>{
      const map=await readMap(course,entry.id,signal);if(map.knowledge_base_id!==course)return;
      function add(node:MapTopic,path:number[]){
        items.push({id:entry.id,kind:'map',title:entry.title,label:node.title,path});
        node.children.forEach((c,i)=>add(c,[...path,i]));
      }
      add(map.root,[]);
    });
  }
  let next=0;
  async function run(){while(next<jobs.length){signal.throwIfAborted();await jobs[next++]();}}
  await Promise.all([run(),run(),run()]);
  return items;
}
export function relatedTo(row:string,items:Related[]) {
  return items.map(item=>({item,score:matchGoal(row,item.label)})).filter(r=>r.score>0)
    .sort((a,b)=>b.score-a.score||a.item.title.localeCompare(b.item.title)).map(r=>r.item).slice(0,8);
}

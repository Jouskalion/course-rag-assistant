import type { MapSource } from '../api/generated';
import type { PDFPageProxy } from 'pdfjs-dist';
export interface Box { x:number; y:number; w:number; h:number }
export interface TextRun extends Box { text:string; line:boolean }
export interface PageSurface { image:HTMLCanvasElement | HTMLImageElement; page:number; runs:TextRun[] }
export interface RegionNote { version:1; source:MapSource; box:Box; image:string; text:string; context:string; question:string }

export async function pdfRuns(page:PDFPageProxy):Promise<TextRun[]> {
  const viewport=page.getViewport({scale:1}), content=await page.getTextContent();
  return content.items.flatMap(item=>{
    if(!('str' in item) || !item.str.trim())return [];
    const [a,b,c,d,x,y]=item.transform, length=Math.hypot(a,b)||1, height=item.height||Math.hypot(c,d)||1;
    const points=[[x,y],[x+a/length*item.width,y+b/length*item.width],
      [x+c/(Math.hypot(c,d)||1)*height,y+d/(Math.hypot(c,d)||1)*height],
      [x+a/length*item.width+c/(Math.hypot(c,d)||1)*height,y+b/length*item.width+d/(Math.hypot(c,d)||1)*height]]
      .map(([px,py])=>viewport.convertToViewportPoint(px,py));
    const xs=points.map(p=>p[0]/viewport.width), ys=points.map(p=>p[1]/viewport.height);
    return [{x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys),text:item.str,line:item.hasEOL}];
  });
}
export function selectedText(runs:TextRun[], box:Box) {
  let text='';
  for(const run of runs){
    if(run.y+run.h*0.5<box.y || run.y+run.h*0.5>box.y+box.h || run.x+run.w<=box.x || run.x>=box.x+box.w)continue;
    const chars=Array.from(run.text), start=Math.max(0,Math.floor((box.x-run.x)/Math.max(run.w,0.0001)*chars.length)),
      end=Math.min(chars.length,Math.ceil((box.x+box.w-run.x)/Math.max(run.w,0.0001)*chars.length));
    text+=chars.slice(start,end).join('')+(run.line?'\n':' ');
  }
  return text.trim();
}
export function crop(image:PageSurface['image'], box:Box, maxSize:number) {
  const width=image instanceof HTMLImageElement?image.naturalWidth:image.width;
  const height=image instanceof HTMLImageElement?image.naturalHeight:image.height;
  const w=Math.max(1,width*box.w),h=Math.max(1,height*box.h),scale=Math.min(1,maxSize/Math.max(w,h));
  const result=document.createElement('canvas');result.width=Math.max(1,Math.round(w*scale));result.height=Math.max(1,Math.round(h*scale));
  const ctx=result.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,result.width,result.height);
  ctx.drawImage(image,box.x*width,box.y*height,w,h,0,0,result.width,result.height);
  return result;
}
export function pageContext(text:string, excerpt:string) {
  const plain=text.replace(/\s+/g,' ').trim(), marker=excerpt.trim().split(/\n/)[0]?.slice(0,32)??'';
  const at=marker?plain.indexOf(marker):-1;
  return (at<0?plain.slice(0,500):plain.slice(Math.max(0,at-170),at+Math.min(excerpt.length,200)+185)).trim();
}

export interface SortProgress {
  pages: number; buffers: number; materialize: boolean; active: boolean;
  step: number; answer: string; feedback: string;
}
export function newSort(): SortProgress {
  return {pages:100,buffers:5,materialize:true,active:false,step:0,answer:'',feedback:''};
}
export function sortPasses(pages: number, buffers: number) {
  if (!Number.isSafeInteger(pages) || pages < 1 || pages > 1_000_000 ||
      !Number.isSafeInteger(buffers) || buffers < 3 || buffers > 10_000) {
    throw Error('文件页数须为 1 至 1000000 的整数，缓冲页数须为 3 至 10000 的整数。');
  }
  const runs=[Math.ceil(pages/buffers)];
  while (runs[runs.length-1]>1) runs.push(Math.ceil(runs[runs.length-1]/(buffers-1)));
  return runs;
}
export function transferCount(pages: number, passes: number[], materialize: boolean) {
  return pages*(2*passes.length-(materialize?0:1));
}

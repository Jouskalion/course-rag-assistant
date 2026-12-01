export const isSlideName = (name: string) => /\.pptx?$/i.test(name);
export const sourceLabel = (name: string) => isSlideName(name) ? '查看幻灯片' : '查看 PDF 原文';
export const pageLabel = (name: string, page: number) => isSlideName(name) ? '第 ' + page + ' 张' : '第 ' + page + ' 页';

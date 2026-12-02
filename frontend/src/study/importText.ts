import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

async function docxText(data: ArrayBuffer) {
  const v = new DataView(data);
  const le16 = (p: number) => v.getUint16(p, true);
  const le32 = (p: number) => v.getUint32(p, true);
  let end = data.byteLength - 22;
  while (end >= Math.max(0, data.byteLength - 65557) && le32(end) !== 0x06054b50) end--;
  if (end < 0 || le32(end) !== 0x06054b50) throw Error('无法读取 Word 文档目录。');
  let pos = le32(end + 16);
  const decoder = new TextDecoder();
  for (let i = 0; i < le16(end + 10); i++) {
    if (le32(pos) !== 0x02014b50) break;
    const length = le16(pos + 28), name = decoder.decode(new Uint8Array(data, pos + 46, length));
    if (name === 'word/document.xml') {
      const local = le32(pos + 42), start = local + 30 + le16(local + 26) + le16(local + 28);
      const method = le16(pos + 10), size = le32(pos + 20);
      if (le32(pos + 24) > 12_000_000 || ![0,8].includes(method)) throw Error('文档过大或使用了不支持的压缩格式。');
      const blob = new Blob([data.slice(start, start + size)]);
      const stream = method === 8 ? blob.stream().pipeThrough(new DecompressionStream('deflate-raw')) : blob.stream();
      const reader = stream.getReader(); let xml = '', count = 0;
      while (true) {
        const part = await reader.read(); if (part.done) break;
        count += part.value.length;
        if (count > 12_000_000) { await reader.cancel(); throw Error('Word 正文过大。'); }
        xml += decoder.decode(part.value,{stream:true});
      }
      const doc = new DOMParser().parseFromString(xml + decoder.decode(), 'application/xml');
      if (doc.querySelector('parsererror')) throw Error('Word 正文格式不完整。');
      return [...doc.getElementsByTagNameNS('*','p')].map(p => [...p.getElementsByTagNameNS('*','t')].map(t => t.textContent).join('')).join('\n');
    }
    pos += 46 + length + le16(pos+30) + le16(pos+32);
  }
  throw Error('文档没有可读取的 Word 正文。');
}
export async function readStudyFile(file: File, signal: AbortSignal): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw Error('文件超过 20 MB，请按章节拆分。');
  const ext = file.name.toLowerCase().split('.').pop();
  let text: string;
  if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const task = pdfjs.getDocument({data: await file.arrayBuffer(), cMapUrl: import.meta.env.BASE_URL + 'assets/pdf-cmaps/', cMapPacked:true});
    const stop = () => { void task.destroy(); };
    signal.addEventListener('abort',stop,{once:true});
    try {
      signal.throwIfAborted();
      const pdf = await task.promise;
      const pages: string[] = [];
      for (let i=1; i<=pdf.numPages; i++) {
        signal.throwIfAborted();
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        pages.push(content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join(''));
        page.cleanup();
      }
      text = pages.join('\n');
    } finally { signal.removeEventListener('abort',stop); await task.destroy(); }
  } else if (ext === 'docx') text = await docxText(await file.arrayBuffer());
  else if (ext === 'txt' || ext === 'md') text = await file.text();
  else throw Error('请选择 PDF、DOCX、TXT 或 Markdown 文件。');
  signal.throwIfAborted();
  if (!text.trim()) throw Error('没有读到可编辑文字。可以粘贴题目或大纲，也可以先把扫描件转为带文字的 PDF。');
  if (Array.from(text).length > 32000) throw Error('文字超过 32000 字，请按章节导入。');
  return text.trim();
}

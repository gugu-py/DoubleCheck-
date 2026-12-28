import { getDocument, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw';
import { EmbeddedPDFData } from './pdf-assets.js';

// One private worker per reader or index operation, never a shared global port.
export function openPDF(data, signal) {
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const failure = Promise.withResolvers();
  const abort = () => failure.reject(signal.reason);
  const wait = promise => Promise.race([promise, failure.promise]);
  let port, worker, task;
  async function close() {
    signal.removeEventListener('abort', abort);
    URL.revokeObjectURL(url);
    try { await task?.destroy(); }
    catch (error) { console.warn('PDF 清理失败', error); }
    finally { worker?.destroy(); port?.terminate(); }
  }
  try {
    port = new Worker(url, { type: 'module' });
    port.addEventListener('error', () => failure.reject(Error('PDF 工作线程启动失败')), { once: true });
    worker = new PDFWorker({ port });
    task = getDocument({ data, worker, BinaryDataFactory: EmbeddedPDFData, useWorkerFetch: false,
      isEvalSupported: false, enableXfa: false });
    signal.addEventListener('abort', abort, { once: true });
    return { ready: wait(task.promise), wait, close };
  } catch (error) {
    close();
    throw error;
  }
}

export async function* indexPDF(data, signal) {
  const pdf = openPDF(data, signal);
  try {
    const doc = await pdf.ready;
    for (let page = 1; page <= doc.numPages; page++) {
      signal.throwIfAborted();
      const p = await pdf.wait(doc.getPage(page));
      const { items } = await pdf.wait(p.getTextContent());
      p.cleanup();
      yield { page, text: items.map(item => item.str).join('') };
    }
  } finally { await pdf.close(); }
}

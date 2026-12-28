import { getDocument, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw';
import { EmbeddedPDFData } from './pdf-assets.js';

// A search owns its worker; it must never change either viewer's port.
export async function* indexPDF(data, signal) {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  let port, worker, task;
  const failed = Promise.withResolvers();
  const stop = () => failed.reject(signal.reason);
  try {
    signal.throwIfAborted();
    port = new Worker(url, { type: 'module' });
    port.onerror = () => failed.reject(Error('PDF 工作线程启动失败'));
    worker = new PDFWorker({ port });
    task = getDocument({ data, worker, BinaryDataFactory: EmbeddedPDFData, useWorkerFetch: false,
      isEvalSupported: false, enableXfa: false });
    signal.addEventListener('abort', stop, { once: true });
    const doc = await Promise.race([task.promise, failed.promise]);
    for (let page = 1; page <= doc.numPages; page++) {
      signal.throwIfAborted();
      const p = await Promise.race([doc.getPage(page), failed.promise]);
      const { items } = await Promise.race([p.getTextContent(), failed.promise]);
      p.cleanup();
      yield { page, text: items.map(item => item.str).join('') };
    }
  } finally {
    signal.removeEventListener('abort', stop);
    URL.revokeObjectURL(url);
    try { await task?.destroy(); }
    finally { worker?.destroy(); port?.terminate(); }
  }
}

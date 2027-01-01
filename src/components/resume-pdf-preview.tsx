"use client";

import { useEffect, useRef, useState } from "react";

export function ResumePdfPreview({ snapshot, onePage }: { snapshot: string; onePage: boolean }) {
  const pages = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Preparing preview…");
  const [retry, setRetry] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;

    async function render() {
      try {
        setStatus("Updating preview…");
        const [response, pdfjs] = await Promise.all([
          fetch("/api/resumes/export", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ preview: true, onePage, resume: JSON.parse(snapshot) }),
          }),
          import("pdfjs-dist"),
        ]);
        if (!response.ok) throw new Error("Preview request failed");
        const data = await response.arrayBuffer();
        if (signal.aborted) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        task = pdfjs.getDocument({ data });
        const pdf = await task.promise;
        const fragment = document.createDocumentFragment();
        for (let i = 1; i <= pdf.numPages; i++) {
          if (signal.aborted) return;
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", "Resume page " + i + " of " + pdf.numPages);
          await page.render({ canvas, viewport }).promise;
          fragment.append(canvas);
        }
        if (signal.aborted) return;
        pages.current?.replaceChildren(fragment);
        const fit = response.headers.get("X-Resume-Fit");
        setNote(fit === "overflow" ? "Showing all pages to keep your text complete and readable." : "");
        setStatus("");
      } catch (error) {
        if (!signal.aborted) {
          console.error("PDF preview failed", error);
          pages.current?.replaceChildren();
          setStatus("Preview unavailable");
        }
      } finally {
        if (!signal.aborted) await task?.destroy();
        task = undefined;
      }
    }
    const timer = window.setTimeout(render, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      void task?.destroy();
    };
  }, [snapshot, onePage, retry]);

  return (
    <div id="resume-export" className="pdf-preview">
      {!status && note && <div role="status">{note}</div>}
      {status && <div role="status">{status} {status === "Preview unavailable" &&
        <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>}</div>}
      <div ref={pages} />
    </div>
  );
}

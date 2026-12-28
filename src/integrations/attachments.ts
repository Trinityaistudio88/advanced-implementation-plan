/** Turns a photo or PDF into what a request can carry. Files never leave the device whole. */
import { documentText, IMAGE_BASE64_LIMIT, PDF_PAGE_LIMIT, type ImageInput } from "@/domain/media";

function jpeg(canvas: HTMLCanvasElement): ImageInput {
  for (const quality of [0.8, 0.6, 0.4]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (data && data.length <= IMAGE_BASE64_LIMIT) return { mediaType: "image/jpeg", data };
  }
  throw new Error("image_too_large");
}

/** Re-encoding also drops the photo's location and camera metadata. */
export async function readImage(file: File): Promise<ImageInput> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return jpeg(canvas);
}

/** Text when the PDF has any; otherwise (a scan) a picture of its first page. */
export async function readPdf(file: File) {
  // Loaded only when someone attaches a PDF, and left out of the server bundle.
  if (import.meta.env.SSR) throw new Error("browser_only");
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, PDF_PAGE_LIMIT); n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
          .join(""),
      );
    }
    const result = documentText(pages, pdf.numPages);
    if (result.text) return { kind: "text" as const, ...result };
    const page = await pdf.getPage(1);
    const unit = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1280 / Math.max(unit.width, unit.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return { kind: "image" as const, image: jpeg(canvas), truncated: pdf.numPages > 1 };
  } finally {
    await task.destroy();
  }
}

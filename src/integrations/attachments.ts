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

/** Numbers up to four screenshots into one picture, so a sequence fits in a single request. */
export async function combineImages(frames: Blob[]): Promise<ImageInput> {
  if (frames.length === 1) return readImage(new File([frames[0]!], "screen"));
  const bitmaps = await Promise.all(frames.slice(0, 4).map((f) => createImageBitmap(f)));
  try {
    for (const cell of [640, 512, 384]) {
      const canvas = document.createElement("canvas");
      canvas.width = cell * 2;
      canvas.height = cell * Math.ceil(bitmaps.length / 2);
      const draw = canvas.getContext("2d")!;
      draw.fillStyle = "#fff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
      bitmaps.forEach((bitmap, i) => {
        const x = (i % 2) * cell;
        const y = Math.floor(i / 2) * cell;
        const scale = Math.min(cell / bitmap.width, cell / bitmap.height);
        draw.drawImage(bitmap, x, y, bitmap.width * scale, bitmap.height * scale);
        draw.fillStyle = "#000";
        draw.fillRect(x, y, 40, 40);
        draw.fillStyle = "#fff";
        draw.font = "28px sans-serif";
        draw.fillText(String(i + 1), x + 12, y + 30);
      });
      try {
        return jpeg(canvas);
      } catch {
        // Too detailed at this size; try smaller cells.
      }
    }
    throw new Error("image_too_large");
  } finally {
    bitmaps.forEach((b) => b.close());
  }
}

/** Mean brightness difference of two tiny thumbnails; small changes such as a cursor score low. */
export const screenChanged = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (!a.length || a.length !== b.length) return true;
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i]! - b[i]!);
  return total / a.length > 6;
};

async function frameOf(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  if (!video.videoWidth || !video.videoHeight) throw new Error("capture_failed");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) =>
    canvas.toBlob((b) => (b ? done(b) : fail(new Error("capture_failed"))), "image/png"),
  );
}

export const SCREEN_CAPTURE_MAX_MS = 120_000;
export const SCREEN_CAPTURE_LIMIT = 4;
export function acceptsScreenshot(file: Pick<Blob, "size" | "type">): boolean {
  return (
    file.size > 0 &&
    file.size <= 10_000_000 &&
    ["image/png", "image/jpeg", "image/webp"].includes(file.type)
  );
}

/** Watches the screen the owner chooses in the browser picker. No audio, recording or upload.
 * The display stream ends promptly on abort, track end, time limit or the frame limit. */
export async function watchScreen(options: {
  limit: number;
  onFrame: (frame: Blob) => void;
  signal: AbortSignal;
  everyMs?: number;
  mode?: "changes" | "manual";
  takeFrame?: () => boolean;
  onReady?: () => void;
}) {
  if (
    !Number.isSafeInteger(options.limit) ||
    options.limit < 1 ||
    options.limit > SCREEN_CAPTURE_LIMIT ||
    options.signal.aborted
  )
    return;
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  let stopped = false;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    finish();
  };
  const track = stream.getVideoTracks()[0];
  const timer = setTimeout(stop, SCREEN_CAPTURE_MAX_MS);
  options.signal.addEventListener("abort", stop, { once: true });
  track?.addEventListener("ended", stop, { once: true });
  let video: HTMLVideoElement | undefined;
  try {
    if (options.signal.aborted || !track || track.readyState !== "live") return;
    video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    await Promise.race([video.play(), done]);
    if (stopped || options.signal.aborted) return;
    options.onReady?.();
    const small = document.createElement("canvas");
    small.width = 32;
    small.height = 18;
    const draw = small.getContext("2d", { willReadFrequently: true })!;
    let previous: Uint8ClampedArray | null = null;
    let taken = 0;
    while (
      !stopped &&
      !options.signal.aborted &&
      track.readyState === "live" &&
      taken < options.limit
    ) {
      let capture = options.mode === "manual" && options.takeFrame?.() === true;
      if (options.mode !== "manual") {
        draw.drawImage(video, 0, 0, small.width, small.height);
        const now = draw.getImageData(0, 0, small.width, small.height).data;
        capture = !previous || screenChanged(previous, now);
        if (capture) previous = now;
      }
      if (capture) {
        const frame = await Promise.race([frameOf(video), done]);
        if (!frame || stopped || options.signal.aborted || track.readyState !== "live") break;
        options.onFrame(frame);
        taken++;
        if (taken >= options.limit) break;
      }
      await Promise.race([
        new Promise<void>((resolve) =>
          setTimeout(resolve, options.everyMs ?? (options.mode === "manual" ? 250 : 1000)),
        ),
        done,
      ]);
    }
  } finally {
    stop();
    clearTimeout(timer);
    options.signal.removeEventListener("abort", stop);
    track?.removeEventListener("ended", stop);
    if (video) video.srcObject = null;
  }
}

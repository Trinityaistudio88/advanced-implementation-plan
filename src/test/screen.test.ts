import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acceptsScreenshot,
  screenChanged,
  SCREEN_CAPTURE_MAX_MS,
  watchScreen,
} from "@/integrations/attachments";

describe("screen recording keeps only changes", () => {
  const screen = new Uint8ClampedArray(400).fill(100);
  it("ignores a cursor-sized change and notices a new screen", () => {
    const cursor = screen.slice();
    cursor.fill(255, 0, 4);
    expect(screenChanged(screen, cursor)).toBe(false);
    expect(screenChanged(screen, new Uint8ClampedArray(400).fill(200))).toBe(true);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fakeCapture() {
  const track = Object.assign(new EventTarget(), { readyState: "live", stop: vi.fn() });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const getDisplayMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) =>
    callback(new Blob(["still"], { type: "image/png" })),
  );
  return { track, getDisplayMedia };
}

describe("bounded consenting screen capture", () => {
  it("rejects unsupported files and invalid limits without opening a screen picker", async () => {
    const { getDisplayMedia } = fakeCapture();
    expect(acceptsScreenshot(new Blob(["image"], { type: "image/png" }))).toBe(true);
    expect(acceptsScreenshot(new Blob(["text"], { type: "text/plain" }))).toBe(false);
    expect(acceptsScreenshot({ size: 10_000_001, type: "image/webp" })).toBe(false);
    await watchScreen({ limit: 5, signal: new AbortController().signal, onFrame: vi.fn() });
    expect(getDisplayMedia).not.toHaveBeenCalled();
  });
  it("manual mode waits for the owner and stops after the selected limit", async () => {
    vi.useFakeTimers();
    const { track, getDisplayMedia } = fakeCapture();
    const onFrame = vi.fn();
    let requested = false;
    const ready = vi.fn();
    const work = watchScreen({
      limit: 1,
      mode: "manual",
      signal: new AbortController().signal,
      onFrame,
      onReady: ready,
      takeFrame: () => requested,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toHaveBeenCalledOnce();
    expect(onFrame).not.toHaveBeenCalled();
    requested = true;
    await vi.advanceTimersByTimeAsync(250);
    await work;
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false });
    expect(onFrame).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it("stops sharing at the time limit even without any screen changes", async () => {
    vi.useFakeTimers();
    const { track } = fakeCapture();
    const onFrame = vi.fn();
    const work = watchScreen({
      limit: 4,
      mode: "manual",
      signal: new AbortController().signal,
      onFrame,
    });
    await vi.advanceTimersByTimeAsync(SCREEN_CAPTURE_MAX_MS);
    await work;
    expect(onFrame).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it("stops tracks when consent is withdrawn and does not retain a late frame", async () => {
    vi.useFakeTimers();
    const { track } = fakeCapture();
    const abort = new AbortController();
    const onFrame = vi.fn();
    const work = watchScreen({
      limit: 4,
      mode: "manual",
      signal: abort.signal,
      onFrame,
      takeFrame: () => false,
    });
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await work;
    expect(onFrame).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });
});

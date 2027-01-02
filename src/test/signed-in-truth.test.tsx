import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Composer } from "@/assistant/Composer";
import { voiceNote } from "@/domain/voice-note";
import { createSeed } from "@/store/seed";
import { enterLive, getState } from "@/store/store";

describe("what a signed-in customer is told", () => {
  it("never claims the microphone is unused", () => {
    expect(voiceNote(true)).not.toMatch(/never|demonstration/i);
    expect(voiceNote(false)).toMatch(/never used/);
  });

  it("dictates real speech instead of typing a sample request", () => {
    const engine = { start: vi.fn(), stop: vi.fn(), abort: vi.fn() } as Record<string, unknown>;
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("SpeechRecognition", function () {
      return engine;
    });
    const seed = createSeed(new Date().toISOString());
    enterLive({
      ...seed,
      assistant: { ...seed.assistant, voice: { ...seed.assistant.voice, enabled: true } },
    });
    render(<Composer busy={false} onSend={() => {}} onStop={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Dictate a message" }));
    expect(engine["start"]).toHaveBeenCalled();
    (engine["onresult"] as (e: unknown) => void)({ results: [[{ transcript: " call Ana " }]] });
    return screen.findByDisplayValue("call Ana").then(() => {
      expect(getState().assistant.voice.enabled).toBe(true);
      vi.unstubAllGlobals();
    });
  });
});

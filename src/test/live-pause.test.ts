import { beforeEach, describe, expect, it, vi } from "vitest";
const ports = vi.hoisted(() => ({ live: vi.fn(() => true), save: vi.fn(), api: vi.fn() }));
vi.mock("@/store/store", () => ({ isLive: ports.live, setState: ports.save }));
vi.mock("@/integrations/api", () => ({ callApi: ports.api }));
import { requestLivePause } from "@/integrations/live/safety";
describe("live emergency pause", () => {
  beforeEach(() => {
    ports.live.mockReturnValue(true);
    ports.save.mockClear();
    ports.api.mockReset();
  });
  it("changes the visible state only after the server confirms and blocks simultaneous toggles", async () => {
    let finish!: (value: { paused: boolean }) => void;
    ports.api.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const pending = requestLivePause(true);
    expect(ports.save).not.toHaveBeenCalled();
    await expect(requestLivePause(false)).rejects.toThrow("pause_unavailable");
    finish({ paused: true });
    await pending;
    expect(ports.save).toHaveBeenCalledWith({ paused: true });
  });
  it("does not report a pause after a network error or mismatched acknowledgement", async () => {
    ports.api.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ paused: false });
    await expect(requestLivePause(true)).rejects.toThrow("offline");
    await expect(requestLivePause(true)).rejects.toThrow("pause_unconfirmed");
    expect(ports.save).not.toHaveBeenCalled();
  });
  it("does not send a request from demonstration mode", async () => {
    ports.live.mockReturnValue(false);
    await expect(requestLivePause(true)).rejects.toThrow("pause_unavailable");
    expect(ports.api).not.toHaveBeenCalled();
  });
});

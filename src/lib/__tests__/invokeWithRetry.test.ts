import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { invokeWithRetry } from "../invokeWithRetry";

const mockedInvoke = vi.mocked(tauriInvoke);

describe("invokeWithRetry", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
  });

  it("returns the result on first success", async () => {
    mockedInvoke.mockResolvedValueOnce("ok" as never);
    const result = await invokeWithRetry<string>("any_cmd");
    expect(result).toBe("ok");
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  });

  it("retries 'state not managed' errors and eventually succeeds", async () => {
    mockedInvoke
      .mockRejectedValueOnce(new Error("state not managed for field `state` on command `foo`"))
      .mockRejectedValueOnce(new Error("state not managed for field `state` on command `foo`"))
      .mockResolvedValueOnce("ok" as never);
    const result = await invokeWithRetry<string>("foo", undefined, 4, 1);
    expect(result).toBe("ok");
    expect(mockedInvoke).toHaveBeenCalledTimes(3);
  });

  it("does not retry non-transient errors", async () => {
    mockedInvoke.mockRejectedValueOnce(new Error("invalid args"));
    await expect(invokeWithRetry("foo", undefined, 4, 1)).rejects.toThrow("invalid args");
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  });

  it("gives up after the attempt budget and throws the last transient error", async () => {
    const err = new Error("state not managed for field `state` on command `foo`");
    mockedInvoke.mockRejectedValue(err);
    await expect(invokeWithRetry("foo", undefined, 3, 1)).rejects.toBe(err);
    expect(mockedInvoke).toHaveBeenCalledTimes(3);
  });
});

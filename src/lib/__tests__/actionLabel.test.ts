import { describe, it, expect } from "vitest";
import { pickActionLabel } from "../actionLabel";

describe("pickActionLabel", () => {
  it("returns action_zh for zh language when present", () => {
    expect(
      pickActionLabel({ action: "Quick Open", action_zh: "快速打开" }, "zh")
    ).toBe("快速打开");
  });

  it("returns action_zh for any zh-* variant (zh-CN, zh-TW)", () => {
    expect(
      pickActionLabel({ action: "Save", action_zh: "保存" }, "zh-CN")
    ).toBe("保存");
    expect(
      pickActionLabel({ action: "Save", action_zh: "儲存" }, "zh-TW")
    ).toBe("儲存");
  });

  it("falls back to action when zh language but action_zh is null", () => {
    expect(pickActionLabel({ action: "Save", action_zh: null }, "zh")).toBe(
      "Save"
    );
  });

  it("falls back to action when zh language but action_zh is undefined", () => {
    expect(pickActionLabel({ action: "Save" }, "zh")).toBe("Save");
  });

  it("falls back to action when zh language but action_zh is empty string", () => {
    expect(pickActionLabel({ action: "Save", action_zh: "" }, "zh")).toBe(
      "Save"
    );
  });

  it("returns action for English language even if action_zh present", () => {
    expect(
      pickActionLabel({ action: "Save", action_zh: "保存" }, "en")
    ).toBe("Save");
  });

  it("returns action for non-zh languages (ja, ko, etc.)", () => {
    expect(
      pickActionLabel({ action: "Save", action_zh: "保存" }, "ja")
    ).toBe("Save");
    expect(
      pickActionLabel({ action: "Save", action_zh: "保存" }, "ko")
    ).toBe("Save");
  });
});

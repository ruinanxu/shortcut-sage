export type Platform = "windows" | "mac";

export function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "windows";
  return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
    ? "mac"
    : "windows";
}

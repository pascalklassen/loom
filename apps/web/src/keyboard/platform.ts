// The keyboard's platform decides what `Mod` means and how chips are labelled.
// The same build runs in the desktop window and in any browser, so it is read
// from the browser, not from the build.

export type Platform = "mac" | "windows" | "linux";

export function detectPlatform(): Platform {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const name = (nav.userAgentData?.platform ?? nav.platform ?? "").toLowerCase();
  if (name.startsWith("mac") || /iphone|ipad/.test(name)) return "mac";
  if (name.startsWith("win")) return "windows";
  return "linux";
}

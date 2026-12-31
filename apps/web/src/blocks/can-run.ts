// Whether this browser can lock a custom block in. The header that stops WebRTC,
// `Connection-Allowlist`, is Chromium's alone, from this version on; without it a block could
// send what it sees to anyone (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

const lockedSince = 152;

/** Not in TypeScript's library, as only Chromium has it, and that only over HTTPS or on this machine. */
interface WithBrands {
  userAgentData?: { brands: readonly { brand: string; version: string }[] };
}

export function canRunBlocks({ userAgentData }: WithBrands = navigator as WithBrands): boolean {
  const chromium = userAgentData?.brands.find(({ brand }) => brand === "Chromium");
  return chromium !== undefined && Number.parseInt(chromium.version) >= lockedSince;
}

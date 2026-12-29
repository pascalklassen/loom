// Whether an address is one of the internet at large. Loom's server asks others for a
// picture when the person pastes one, at an address a website chose, so it must not be
// led to this computer, to what stands around it, or to the tailnet: what answers there
// takes the question for one of the person's own. Whatever isn't known to be public is
// refused, an address inside another one (IPv4 in IPv6) in every form.

import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";

/** An address of this computer, and the network around it (`192.168.1.20/24`), if it has one. */
export interface OwnAddress {
  address: string;
  cidr: string | null;
}

const ownAddresses = (): OwnAddress[] =>
  Object.values(networkInterfaces()).flatMap((each) => each ?? []);

/** Of IPv4, what isn't public (IANA's registry of special addresses, and two more). */
const notPublic4 = listOf("ipv4", [
  "0.0.0.0/8",
  "10.0.0.0/8",
  // Carriers' own networks, and every address of a tailnet.
  "100.64.0.0/10",
  "127.0.0.0/8",
  // Where a rented computer asks its cloud about itself, as at 169.254.169.254.
  "168.63.129.16/32",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  // To many at once, and reserved.
  "224.0.0.0/3",
]);

/** Of IPv6 only this is given out for the internet: not a tailnet's (fd7a:…), nor what holds IPv4 at its end. */
const public6 = listOf("ipv6", ["2000::/3"]);
/** And of that, not these. */
const notPublic6 = listOf("ipv6", [
  // Teredo, which holds an IPv4 address, among others.
  "2001::/23",
  "2001:db8::/32",
  // 6to4, which holds one too.
  "2002::/16",
  "3fff::/20",
]);

/** ISATAP: the last four bytes are an IPv4 address, whatever comes before. */
const holdsIpv4 = /:(?:200:|0:)?5efe:[\da-f]{1,4}:[\da-f]{1,4}$/;

export function isPublicAddress(
  address: string,
  own: readonly OwnAddress[] = ownAddresses(),
): boolean {
  const version = isIP(address);
  // One that names a network of this computer's (`fe80::1%eth0`) is on that.
  if (version === 0 || address.includes("%")) return false;
  const family = version === 4 ? "ipv4" : "ipv6";
  // At home every device may have an address on the internet.
  if (listOf(family, own.flatMap(around)).check(address, family)) return false;
  if (family === "ipv4") return !notPublic4.check(address, family);
  return (
    public6.check(address, family) &&
    !notPublic6.check(address, family) &&
    !holdsIpv4.test(new URL(`http://[${address}]`).hostname.slice(1, -1))
  );
}

/**
 * The most a home or an office gets of the internet's IPv6 (RIPE-690 has providers give
 * out a /56 or a /48). It makes networks of it, such as one for guests, of which this
 * computer sees only the one it is in.
 */
const homeLength = 48;

/** An address of this computer's by itself, its network, and those of the same home. */
function around({ address, cidr }: OwnAddress): string[] {
  const [bare = ""] = address.split("%");
  const network = cidr ? [cidr.replace(/%[^/]*/, "")] : [];
  if (isIP(bare) === 4) return [`${bare}/32`, ...network];
  const home = public6.check(bare, "ipv6") ? [`${bare}/${homeLength}`] : [];
  return [`${bare}/128`, ...network, ...home];
}

function listOf(family: "ipv4" | "ipv6", networks: readonly string[]): BlockList {
  const list = new BlockList();
  for (const network of networks) {
    const [address = "", length] = network.split("/");
    if (isIP(address) !== (family === "ipv4" ? 4 : 6)) continue;
    // A network that is everything, as some tunnels have it, says nothing.
    if (Number(length) > 0) list.addSubnet(address, Number(length), family);
  }
  return list;
}

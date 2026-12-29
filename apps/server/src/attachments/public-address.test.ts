import { expect, test } from "vitest";
import { isPublicAddress } from "./public-address.ts";

// Which addresses Loom's server asks for a picture on a website. A name is looked up
// before it comes to this, so all of these are addresses.

/** This computer's: at home, with an address of its own on the internet. */
const own = [
  { address: "127.0.0.1", cidr: "127.0.0.1/8" },
  { address: "192.168.1.20", cidr: "192.168.1.20/24" },
  { address: "2a02:8109:9c0:1b00::20", cidr: "2a02:8109:9c0:1b00::20/64" },
  // A server that is rented, and one behind a line of its own.
  { address: "81.2.69.142", cidr: "81.2.69.142/28" },
  { address: "91.10.20.30", cidr: null },
];

test.each([
  ["a website", "93.184.215.14"],
  ["right below 10.0.0.0", "9.255.255.255"],
  ["right above it", "11.0.0.0"],
  ["right below the tailnet's", "100.63.255.255"],
  ["right above them", "100.128.0.0"],
  ["right above 172.16.0.0/12", "172.32.0.0"],
  ["the highest that is a computer's", "223.255.255.255"],
  ["a website", "2606:2800:220:1:248:1893:25c8:1946"],
  ["the same provider, far from this home", "2a02:8109:9c1::20"],
])("asks %s: %s", (_what, address) => {
  expect(isPublicAddress(address, own)).toBe(true);
});

test.each([
  ["this computer", "127.0.0.1"],
  ["this computer", "127.255.0.9"],
  ["this computer", "0.0.0.0"],
  ["this computer", "0.1.2.3"],
  ["this computer", "::1"],
  ["this computer", "::"],
  ["this computer, by its own address on the internet", "91.10.20.30"],
  ["this computer, by its own address on the internet", "2a02:8109:9c0:1b00::20"],
  ["the local network", "10.0.0.1"],
  ["the local network", "172.16.0.1"],
  ["the local network", "172.31.255.255"],
  ["the local network", "192.168.178.1"],
  ["the local network", "fd12:3456:789a::1"],
  ["the local network", "fc00::1"],
  ["the local network, where every device has a public address", "2a02:8109:9c0:1b00:1::5"],
  ["the local network, where every device has a public address", "81.2.69.129"],
  ["another network of the same home, such as the guests'", "2a02:8109:9c0:1b01::9"],
  ["another network of the same home, as far off as one can be", "2a02:8109:9c0:ffff::9"],
  ["the local network of old", "fec0::1"],
  ["link-local", "169.254.1.1"],
  ["a cloud's own data about this computer", "169.254.169.254"],
  ["a cloud's own data about this computer", "168.63.129.16"],
  ["link-local", "fe80::1"],
  ["link-local, with its network", "fe80::1%eth0"],
  ["link-local", "febf::1"],
  ["the tailnet, and a provider's own network", "100.64.0.1"],
  ["the tailnet, and a provider's own network", "100.100.100.100"],
  ["the tailnet, and a provider's own network", "100.127.255.255"],
  ["the tailnet", "fd7a:115c:a1e0::53"],
  ["many at once", "224.0.0.251"],
  ["many at once", "239.255.255.250"],
  ["many at once", "ff02::fb"],
  ["everyone", "255.255.255.255"],
  ["reserved", "240.0.0.1"],
  ["reserved", "192.0.0.8"],
  ["reserved for tests", "192.0.2.1"],
  ["reserved for tests", "198.18.0.1"],
  ["reserved for tests", "198.19.255.255"],
  ["reserved for tests", "198.51.100.7"],
  ["reserved for tests", "203.0.113.7"],
  ["reserved, once a way into IPv6", "192.88.99.1"],
  ["reserved for tests", "2001:db8::1"],
  ["reserved for tests", "3fff::1"],
  ["reserved", "2001:20::1"],
  ["given to nobody", "4000::1"],
  ["given to nobody", "100::1"],
  ["IPv4 inside IPv6", "::ffff:127.0.0.1"],
  ["IPv4 inside IPv6", "::ffff:7f00:1"],
  ["IPv4 inside IPv6", "::ffff:93.184.215.14"],
  ["IPv4 inside IPv6, translated", "::ffff:0:10.0.0.1"],
  ["IPv4 inside IPv6, of old", "::127.0.0.1"],
  ["IPv4 inside IPv6, NAT64", "64:ff9b::a00:1"],
  ["IPv4 inside IPv6, NAT64 of a network", "64:ff9b:1::a00:1"],
  ["IPv4 inside IPv6, 6to4", "2002:7f00:1::"],
  ["IPv4 inside IPv6, 6to4", "2002:c0a8:101::1"],
  ["IPv4 inside IPv6, Teredo", "2001:0:4136:e378:8000:63bf:3fff:fdd2"],
  ["IPv4 inside IPv6, ISATAP", "2606:2800:220:1::5efe:10.0.0.1"],
  ["IPv4 inside IPv6, ISATAP", "2606:2800:220:1:200:5efe:c0a8:101"],
  ["no address", "website.example"],
  ["no address: another spelling", "0x7f.1"],
  ["no address: another spelling", "2130706433"],
  ["no address: another spelling", "0177.0.0.1"],
  ["nothing", ""],
])("never asks %s: %s", (_what, address) => {
  expect(isPublicAddress(address, own)).toBe(false);
});

test("an address of its own that says nothing about its network closes the home around it too", () => {
  const alone = [{ address: "2a02:8109:9c0:1b00::20", cidr: "2a02:8109:9c0:1b00::20/128" }];
  expect(isPublicAddress("2a02:8109:9c0:1b00::7", alone)).toBe(false);
  expect(isPublicAddress("2606:2800:220:1:248:1893:25c8:1946", alone)).toBe(true);
});

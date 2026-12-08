/* global BigInt */
/**
 * IPv4/IPv6 parsing, subnetting and ULA generation. Pure functions; the app
 * supplies crypto bytes for ULAs. IPv4 is a number, IPv6 is a BigInt.
 */

const IPV4_MAX = 0xffffffff;

export function parseIPv4(text) {
  const parts = String(text ?? '').trim().split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = value * 256 + n;
  }
  return value >>> 0;
}

export function formatIPv4(value) {
  const n = Number(value) >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function ipv4ToBinary(value) {
  return (Number(value) >>> 0).toString(2).padStart(32, '0').replace(/(.{8})(?=.)/g, '$1.');
}

export function parseNetmask(text) {
  const value = parseIPv4(text);
  if (value === null) return null;
  const binary = value.toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(binary)) return null;
  return binary.indexOf('0') === -1 ? 32 : binary.indexOf('0');
}

export function prefixToMask(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  return prefix === 0 ? 0 : (IPV4_MAX << (32 - prefix)) >>> 0;
}

export function ipv4HostCount(prefix) {
  if (prefix === 32) return 1;
  if (prefix === 31) return 2;
  return 2 ** (32 - prefix) - 2;
}

export function ipv4Info(ip, prefix) {
  if (ip === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const mask = prefixToMask(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const hosts = ipv4HostCount(prefix);
  const first = hosts === 0 ? null : prefix >= 31 ? network : (network + 1) >>> 0;
  const last = hosts === 0 ? null : prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;
  return {
    ip: formatIPv4(ip),
    prefix,
    mask: formatIPv4(mask),
    wildcard: formatIPv4(~mask >>> 0),
    network: formatIPv4(network),
    broadcast: formatIPv4(broadcast),
    first: first === null ? null : formatIPv4(first),
    last: last === null ? null : formatIPv4(last),
    hostCount: hosts,
    binary: ipv4ToBinary(ip),
    networkBinary: ipv4ToBinary(network),
  };
}

export function parseIPv4Cidr(text) {
  const raw = String(text ?? '').trim();
  const [address, suffix] = raw.split('/');
  const ip = parseIPv4(address);
  if (ip === null || !suffix) return null;
  let prefix;
  if (/^\d{1,2}$/.test(suffix)) {
    prefix = Number(suffix);
    if (prefix > 32) return null;
  } else {
    prefix = parseNetmask(suffix);
    if (prefix === null) return null;
  }
  return { ip, prefix, ...ipv4Info(ip, prefix) };
}

export function splitIPv4(network, oldPrefix, newPrefix, limit = 256) {
  if (!Number.isInteger(oldPrefix) || !Number.isInteger(newPrefix) || newPrefix < oldPrefix || newPrefix > 32) return null;
  const count = 2 ** (newPrefix - oldPrefix);
  if (count > limit) return { tooMany: true, count };
  const base = network & prefixToMask(oldPrefix);
  const block = 2 ** (32 - newPrefix);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const ip = (base + i * block) >>> 0;
    out.push({ network: formatIPv4(ip), prefix: newPrefix, ...ipv4Info(ip, newPrefix) });
  }
  return { subnets: out, count };
}

// MARK: - IPv6

function parseIPv4Tail(text) {
  const value = parseIPv4(text);
  if (value === null) return null;
  return [(value >>> 16) & 0xffff, value & 0xffff];
}

function groupsFrom(text) {
  if (!text) return [];
  const parts = text.split(':');
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) return null;
    if (part.includes('.')) {
      if (i !== parts.length - 1) return null;
      const tail = parseIPv4Tail(part);
      if (!tail) return null;
      out.push(...tail);
    } else {
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
      out.push(Number.parseInt(part, 16));
    }
  }
  return out;
}

export function parseIPv6(text) {
  let raw = String(text ?? '').trim().toLowerCase();
  if (raw.startsWith('[') && raw.endsWith(']')) raw = raw.slice(1, -1);
  if (!raw || raw.includes('%')) return null;
  const halves = raw.split('::');
  if (halves.length > 2) return null;
  const left = groupsFrom(halves[0]);
  const right = halves.length === 2 ? groupsFrom(halves[1]) : [];
  if (!left || !right) return null;
  let groups;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }
  let value = 0n;
  for (const group of groups) value = (value << 16n) | BigInt(group);
  return value;
}

export function formatIPv6(value, { compress = true } = {}) {
  const groups = [];
  let n = BigInt(value);
  for (let i = 0; i < 8; i += 1) {
    groups.unshift(Number(n & 0xffffn));
    n >>= 16n;
  }
  const hex = groups.map((g) => g.toString(16));
  if (!compress) return hex.join(':');
  let bestStart = -1;
  let bestLength = 0;
  let start = -1;
  for (let i = 0; i <= 8; i += 1) {
    if (i < 8 && groups[i] === 0) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      const length = i - start;
      if (length > bestLength) {
        bestStart = start;
        bestLength = length;
      }
      start = -1;
    }
  }
  if (bestLength < 2) return hex.join(':');
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLength).join(':')}`;
}

export function expandIPv6(value) {
  return formatIPv6(value, { compress: false });
}

export function ipv6Type(value) {
  const n = BigInt(value);
  if (n === 0n) return 'unspecified';
  if (n === 1n) return 'loopback';
  if ((n >> 120n) === 0xffn) return 'multicast';
  if ((n >> 118n) === 0x3fan) return 'link-local'; // fe80::/10
  if ((n >> 121n) === 0x7en) return 'ula'; // fc00::/7
  if ((n >> 125n) === 0x1n) return 'global'; // 2000::/3
  if ((n >> 32n) === 0xffffn) return 'ipv4-mapped';
  return 'other';
}

export function ipv6Count(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return null;
  return 2n ** BigInt(128 - prefix);
}

export function ipv6Info(address, prefix) {
  const value = typeof address === 'bigint' ? address : parseIPv6(address);
  if (value === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) return null;
  const hostBits = 128n - BigInt(prefix);
  const mask = hostBits === 128n ? 0n : ((1n << 128n) - 1n) ^ ((1n << hostBits) - 1n);
  const network = value & mask;
  const last = network | ((1n << hostBits) - 1n);
  return {
    address: formatIPv6(value),
    expanded: expandIPv6(value),
    prefix,
    network: formatIPv6(network),
    networkExpanded: expandIPv6(network),
    last: formatIPv6(last),
    count: ipv6Count(prefix).toString(),
    type: ipv6Type(value),
  };
}

export function parseIPv6Cidr(text) {
  const raw = String(text ?? '').trim();
  const slash = raw.lastIndexOf('/');
  if (slash === -1) return null;
  const address = raw.slice(0, slash);
  const suffix = raw.slice(slash + 1);
  if (!/^\d{1,3}$/.test(suffix)) return null;
  const prefix = Number(suffix);
  const value = parseIPv6(address);
  if (value === null || prefix > 128) return null;
  return ipv6Info(value, prefix);
}

/** Generates a random /48 ULA prefix from 5 random bytes (after 0xfd). */
export function ulaPrefix(randomBytes) {
  if (!randomBytes || randomBytes.length < 5) throw new RangeError('random bytes');
  const groups = [0xfd00 | randomBytes[0], (randomBytes[1] << 8) | randomBytes[2], (randomBytes[3] << 8) | randomBytes[4]];
  return `${groups.map((g) => g.toString(16).padStart(4, '0')).join(':')}::/48`;
}

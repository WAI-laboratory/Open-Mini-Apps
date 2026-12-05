import {
  expandIPv6,
  formatIPv4,
  formatIPv6,
  ipv4HostCount,
  ipv4Info,
  ipv4ToBinary,
  ipv6Count,
  ipv6Info,
  ipv6Type,
  parseIPv4,
  parseIPv4Cidr,
  parseIPv6,
  parseIPv6Cidr,
  prefixToMask,
  splitIPv4,
  ulaPrefix,
} from '../../apps/ip/src/ip.js';

describe('IPv4', () => {
  test('parses and formats', () => {
    expect(parseIPv4('192.168.1.1')).toBe(0xc0a80101);
    expect(formatIPv4(0xc0a80101)).toBe('192.168.1.1');
    expect(parseIPv4('0.0.0.0')).toBe(0);
    expect(parseIPv4('255.255.255.255')).toBe(0xffffffff);
    expect(parseIPv4('256.0.0.1')).toBeNull();
    expect(parseIPv4('1.2.3')).toBeNull();
    expect(parseIPv4('01.2.3.4')).toBeNull();
  });

  test('host counts and masks', () => {
    expect(ipv4HostCount(24)).toBe(254);
    expect(ipv4HostCount(31)).toBe(2);
    expect(ipv4HostCount(32)).toBe(1);
    expect(ipv4HostCount(0)).toBe(4294967294);
    expect(formatIPv4(prefixToMask(24))).toBe('255.255.255.0');
    expect(formatIPv4(prefixToMask(0))).toBe('0.0.0.0');
    expect(ipv4ToBinary(parseIPv4('192.168.1.1'))).toBe('11000000.10101000.00000001.00000001');
  });

  test('CIDR info', () => {
    const info = parseIPv4Cidr('192.168.1.10/24');
    expect(info).toMatchObject({
      network: '192.168.1.0',
      broadcast: '192.168.1.255',
      first: '192.168.1.1',
      last: '192.168.1.254',
      hostCount: 254,
      prefix: 24,
    });
    expect(parseIPv4Cidr('10.0.0.0/255.255.255.0').prefix).toBe(24);
    expect(parseIPv4Cidr('10.0.0.0/33')).toBeNull();
    expect(parseIPv4Cidr('10.0.0.0/255.0.255.0')).toBeNull();
  });

  test('splits a network', () => {
    const result = splitIPv4(parseIPv4('10.0.0.0'), 24, 26);
    expect(result.count).toBe(4);
    expect(result.subnets.map((s) => s.network)).toEqual(['10.0.0.0', '10.0.0.64', '10.0.0.128', '10.0.0.192']);
    expect(splitIPv4(parseIPv4('10.0.0.0'), 24, 16)).toBeNull();
    expect(splitIPv4(parseIPv4('10.0.0.0'), 8, 32).tooMany).toBe(true);
  });

  test('edge prefixes', () => {
    expect(ipv4Info(parseIPv4('192.168.1.1'), 31)).toMatchObject({ first: '192.168.1.0', last: '192.168.1.1', hostCount: 2 });
    expect(ipv4Info(parseIPv4('192.168.1.1'), 32)).toMatchObject({ network: '192.168.1.1', broadcast: '192.168.1.1', first: '192.168.1.1', last: '192.168.1.1' });
  });
});

describe('IPv6', () => {
  test('parses compressed addresses', () => {
    expect(formatIPv6(parseIPv6('2001:0db8:0000:0000:0000:0000:0000:0001'))).toBe('2001:db8::1');
    expect(expandIPv6(parseIPv6('2001:db8::1'))).toBe('2001:db8:0:0:0:0:0:1');
    expect(formatIPv6(parseIPv6('::1'))).toBe('::1');
    expect(formatIPv6(parseIPv6('::'))).toBe('::');
    expect(parseIPv6('2001:db8:::1')).toBeNull();
    expect(parseIPv6('2001:db8::1::2')).toBeNull();
    expect(parseIPv6('gggg::1')).toBeNull();
  });

  test('supports IPv4-mapped addresses', () => {
    const value = parseIPv6('::ffff:192.0.2.1');
    expect(formatIPv6(value)).toBe('::ffff:c000:201');
    expect(ipv6Type(value)).toBe('ipv4-mapped');
  });

  test('reports types', () => {
    expect(ipv6Type(parseIPv6('::1'))).toBe('loopback');
    expect(ipv6Type(parseIPv6('::'))).toBe('unspecified');
    expect(ipv6Type(parseIPv6('fe80::1'))).toBe('link-local');
    expect(ipv6Type(parseIPv6('fc00::1'))).toBe('ula');
    expect(ipv6Type(parseIPv6('ff02::1'))).toBe('multicast');
    expect(ipv6Type(parseIPv6('2001:db8::1'))).toBe('global');
  });

  test('CIDR info and counts', () => {
    const info = parseIPv6Cidr('2001:db8::1/64');
    expect(info).toMatchObject({ network: '2001:db8::', prefix: 64, type: 'global' });
    expect(info.count).toBe('18446744073709551616');
    expect(ipv6Count(128)).toBe(1n);
    expect(ipv6Count(0)).toBe(2n ** 128n);
    expect(ipv6Info(parseIPv6('2001:db8::1'), 64).last).toBe('2001:db8::ffff:ffff:ffff:ffff');
    expect(parseIPv6Cidr('2001:db8::1/129')).toBeNull();
  });

  test('ULA prefix format', () => {
    const prefix = ulaPrefix(new Uint8Array([1, 2, 3, 4, 5]));
    expect(prefix).toMatch(/^fd01:0203:0405::\/48$/);
  });
});

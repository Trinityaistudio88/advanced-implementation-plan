/** Address rules shared by request validation and the egress guard, so they cannot drift. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
  if (v4) {
    const [a, b, c] = [Number(v4[1]), Number(v4[2]), Number(v4[3])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  // IPv6: only global unicast (2000::/3) is reachable; everything else is refused.
  // 6to4 and Teredo can tunnel to private IPv4, so they are refused too.
  const v6 = ip.toLowerCase();
  return !/^[23][0-9a-f]{3}:/.test(v6) || /^(2002:|2001:0?:|2001:db8:)/.test(v6);
}

/** Early rejection only. The egress guard re-checks the resolved address at connect time. */
export function publicUrl(value: unknown, protocols = ["https:", "http:"]): URL | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const literal = /^[\d.]+$/.test(host) || host.includes(":");
    if (!protocols.includes(url.protocol) || url.username || url.password || url.port) return null;
    if (literal ? isPrivateAddress(host) : !host.includes(".")) return null;
    if (/\.(local|internal|localhost|test|invalid)$/i.test(host)) return null;
    return url;
  } catch {
    return null;
  }
}

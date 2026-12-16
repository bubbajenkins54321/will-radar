import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import type { ReconExecutionResult } from '../src/types/platform.ts';

const DOMAIN_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
const CVE_REGEX = /^CVE-\d{4}-\d{4,7}$/i;
const SAFE_QUERY_REGEX = /^[a-zA-Z0-9._\-\s]{2,64}$/;

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }
  return false;
}

function sanitizeHostname(raw: string): string {
  let clean = raw.trim().toLowerCase();
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    try {
      clean = new URL(clean).hostname.toLowerCase();
    } catch {
      throw new Error('Invalid URL format');
    }
  }
  clean = clean.replace(/\.$/, '');
  if (!DOMAIN_REGEX.test(clean)) {
    throw new Error('Enter a valid public domain name (e.g., ventusky.com)');
  }
  if (clean === 'localhost' || clean.endsWith('.local') || clean.endsWith('.internal')) {
    throw new Error('Internal or local hostnames are restricted');
  }
  return clean;
}

async function assertPublicHostResolution(hostname: string): Promise<string[]> {
  const ips = await dns.resolve4(hostname).catch(() => [] as string[]);
  const ip6s = await dns.resolve6(hostname).catch(() => [] as string[]);
  const all = [...ips, ...ip6s];
  for (const ip of all) {
    if (isPrivateOrReservedIp(ip)) {
      throw new Error('Target resolves to a restricted private or reserved address');
    }
  }
  if (all.length === 0) {
    throw new Error(`No public A/AAAA records resolved for ${hostname}`);
  }
  return all;
}

export async function runDnsRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);
  const [a, aaaa, mx, txt, ns, cname] = await Promise.all([
    dns.resolve4(domain).catch(() => []),
    dns.resolve6(domain).catch(() => []),
    dns.resolveMx(domain).catch(() => []),
    dns.resolveTxt(domain).catch(() => []),
    dns.resolveNs(domain).catch(() => []),
    dns.resolveCname(domain).catch(() => []),
  ]);

  const total = a.length + aaaa.length + mx.length + txt.length + ns.length + cname.length;
  return {
    tool: 'dns',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'Node Authoritative DNS Resolver',
    summary: `Resolved ${total} DNS records (${a.length} A, ${aaaa.length} AAAA, ${mx.length} MX, ${ns.length} NS, ${txt.length} TXT).`,
    data: {
      domain,
      A: a,
      AAAA: aaaa,
      MX: mx.map((r) => `${r.priority} ${r.exchange}`),
      NS: ns,
      CNAME: cname,
      TXT: txt.map((parts) => parts.join('')).slice(0, 12),
    },
  };
}

export async function runRdapRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);
  const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    signal: AbortSignal.timeout(6500),
    headers: { Accept: 'application/rdap+json, application/json' },
  });
  if (!res.ok) {
    throw new Error(`RDAP registry returned HTTP ${res.status} for ${domain}`);
  }
  const json = (await res.json()) as {
    ldhName?: string;
    handle?: string;
    status?: string[];
    events?: Array<{ eventAction?: string; eventDate?: string }>;
    nameservers?: Array<{ ldhName?: string }>;
    entities?: Array<{ roles?: string[]; vcardArray?: unknown[] }>;
  };

  const registrarEntity = json.entities?.find((e) => e.roles?.includes('registrar'));
  let registrarName = 'Registry Listed';
  if (Array.isArray(registrarEntity?.vcardArray?.[1])) {
    const fnRow = (registrarEntity.vcardArray[1] as Array<unknown>).find(
      (row) => Array.isArray(row) && row[0] === 'fn',
    ) as unknown[] | undefined;
    if (fnRow && typeof fnRow[3] === 'string') {
      registrarName = fnRow[3];
    }
  }

  const events = Object.fromEntries(
    (json.events ?? [])
      .filter((e) => e.eventAction && e.eventDate)
      .map((e) => [e.eventAction!, e.eventDate!]),
  );

  return {
    tool: 'rdap',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'RDAP.org Bootstrap Registry',
    summary: `${domain} registered via ${registrarName} (${(json.status ?? []).slice(0, 2).join(', ') || 'active'}).`,
    data: {
      domain: json.ldhName || domain,
      handle: json.handle || 'N/A',
      registrar: registrarName,
      status: json.status ?? [],
      events,
      nameservers: (json.nameservers ?? []).map((n) => n.ldhName).filter(Boolean),
    },
  };
}

function inspectLiveTlsCert(hostname: string): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: 443, servername: hostname, timeout: 4500, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate(false);
        const protocol = socket.getProtocol();
        const cipher = socket.getCipher();
        socket.end();
        if (!cert || Object.keys(cert).length === 0) {
          resolve({ available: false });
          return;
        }
        resolve({
          available: true,
          subject: cert.subject?.CN || hostname,
          issuer: cert.issuer?.O || cert.issuer?.CN || 'Unknown CA',
          validFrom: cert.valid_from,
          validTo: cert.valid_to,
          protocol,
          cipher: cipher?.name,
          fingerprint256: cert.fingerprint256,
          sanCount: cert.subjectaltname ? cert.subjectaltname.split(',').length : 0,
        });
      },
    );
    socket.on('error', () => {
      socket.destroy();
      resolve({ available: false });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ available: false });
    });
  });
}

export async function runSslRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);
  await assertPublicHostResolution(domain);

  const [liveCert, crtRes] = await Promise.all([
    inspectLiveTlsCert(domain),
    fetch(`https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`, {
      signal: AbortSignal.timeout(7000),
    }).catch(() => null),
  ]);

  let subdomains: string[] = [];
  let recentCerts: Array<{ issuer: string; commonName: string; notAfter: string }> = [];

  if (crtRes && crtRes.ok) {
    try {
      const rows = (await crtRes.json()) as Array<{
        common_name?: string;
        name_value?: string;
        issuer_name?: string;
        not_after?: string;
      }>;
      const subSet = new Set<string>();
      for (const r of rows.slice(0, 120)) {
        const names = `${r.common_name || ''}\n${r.name_value || ''}`.split(/\r?\n/);
        for (const n of names) {
          const cleaned = n.trim().toLowerCase().replace(/^\*\./, '');
          if (cleaned.endsWith(domain)) subSet.add(cleaned);
        }
      }
      subdomains = Array.from(subSet).slice(0, 24);
      recentCerts = rows.slice(0, 6).map((r) => ({
        commonName: r.common_name || domain,
        issuer: r.issuer_name || 'Unknown',
        notAfter: r.not_after || '',
      }));
    } catch {
      // Ignore malformed crt.sh payload if live TLS succeeded
    }
  }

  return {
    tool: 'ssl',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'Live TLS Handshake + crt.sh Transparency Logs',
    summary: `TLS ${(liveCert.protocol as string) || 'Inspection'} · ${subdomains.length} unique CT log hostnames discovered.`,
    data: {
      liveCertificate: liveCert,
      discoveredHostsCount: subdomains.length,
      discoveredHosts: subdomains,
      recentCtEntries: recentCerts,
    },
  };
}

export async function runIpRecon(rawTarget: string): Promise<ReconExecutionResult> {
  let ip = rawTarget.trim();
  if (!net.isIP(ip)) {
    const host = sanitizeHostname(ip);
    const resolved = await assertPublicHostResolution(host);
    ip = resolved[0];
  } else if (isPrivateOrReservedIp(ip)) {
    throw new Error('Private, loopback, and reserved IP ranges cannot be queried externally');
  }

  const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw new Error(`IP Intelligence HTTP ${res.status}`);
  const json = (await res.json()) as {
    success?: boolean;
    ip?: string;
    country?: string;
    region?: string;
    city?: string;
    latitude?: number;
    longitude?: number;
    connection?: { asn?: number; org?: string; isp?: string; domain?: string };
    timezone?: { id?: string; utc?: string };
  };

  if (json.success === false) {
    throw new Error(`No public routing data for ${ip}`);
  }

  const reversePtr = await dns.reverse(ip).catch(() => [] as string[]);

  return {
    tool: 'ip',
    target: ip,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'IPWho.is BGP / ASN + Reverse PTR',
    summary: `${ip} · AS${json.connection?.asn ?? 'N/A'} (${json.connection?.org || json.connection?.isp || 'Unknown'}) · ${json.city || ''}, ${json.country || ''}`,
    data: {
      ip: json.ip || ip,
      asn: json.connection?.asn ? `AS${json.connection.asn}` : 'Unknown',
      organization: json.connection?.org || 'Unknown',
      isp: json.connection?.isp || 'Unknown',
      location: `${json.city || 'Unknown'}, ${json.region || ''}, ${json.country || ''}`,
      coordinates:
        typeof json.latitude === 'number' && typeof json.longitude === 'number'
          ? { lat: json.latitude, lon: json.longitude }
          : null,
      timezone: json.timezone?.id || 'UTC',
      reverseDns: reversePtr,
    },
  };
}

export async function runCveRecon(rawQuery: string): Promise<ReconExecutionResult> {
  const query = rawQuery.trim();
  if (!CVE_REGEX.test(query) && !SAFE_QUERY_REGEX.test(query)) {
    throw new Error('Enter a valid CVE ID (e.g., CVE-2024-3094) or software keyword');
  }

  const param = CVE_REGEX.test(query)
    ? `cveId=${encodeURIComponent(query.toUpperCase())}`
    : `keywordSearch=${encodeURIComponent(query)}&resultsPerPage=6`;

  const res = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?${param}`, {
    signal: AbortSignal.timeout(7000),
    headers: { 'User-Agent': 'WillAndRadar/2.0' },
  });

  if (!res.ok) {
    throw new Error(`NIST NVD API returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    totalResults?: number;
    vulnerabilities?: Array<{
      cve: {
        id: string;
        published?: string;
        lastModified?: string;
        descriptions?: Array<{ lang: string; value: string }>;
        metrics?: {
          cvssMetricV31?: Array<{ cvssData?: { baseScore?: number; baseSeverity?: string; vectorString?: string } }>;
          cvssMetricV30?: Array<{ cvssData?: { baseScore?: number; baseSeverity?: string; vectorString?: string } }>;
        };
        references?: Array<{ url: string }>;
      };
    }>;
  };

  const vulns = (json.vulnerabilities ?? []).slice(0, 6).map((v) => {
    const cvss = v.cve.metrics?.cvssMetricV31?.[0]?.cvssData ?? v.cve.metrics?.cvssMetricV30?.[0]?.cvssData;
    const desc = v.cve.descriptions?.find((d) => d.lang === 'en')?.value ?? 'No English description provided.';
    return {
      id: v.cve.id,
      score: cvss?.baseScore ?? null,
      severity: cvss?.baseSeverity ?? 'UNRATED',
      vector: cvss?.vectorString ?? 'N/A',
      published: v.cve.published?.slice(0, 10) ?? '',
      description: desc.slice(0, 320),
      reference: v.cve.references?.[0]?.url ?? `https://nvd.nist.gov/vuln/detail/${v.cve.id}`,
    };
  });

  return {
    tool: 'cve',
    target: query,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'NIST National Vulnerability Database (NVD v2.0)',
    summary: `Matched ${json.totalResults ?? vulns.length} advisories for "${query}".`,
    data: {
      totalMatches: json.totalResults ?? vulns.length,
      vulnerabilities: vulns,
    },
  };
}

function checkTcpPort(host: string, port: number): Promise<{ port: number; open: boolean; latencyMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = new net.Socket();
    sock.setTimeout(1800);
    sock.once('connect', () => {
      const latencyMs = Date.now() - start;
      sock.destroy();
      resolve({ port, open: true, latencyMs });
    });
    sock.once('timeout', () => {
      sock.destroy();
      resolve({ port, open: false, latencyMs: Date.now() - start });
    });
    sock.once('error', () => {
      sock.destroy();
      resolve({ port, open: false, latencyMs: Date.now() - start });
    });
    sock.connect(port, host);
  });
}

export async function runServiceProbe(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);
  const ips = await assertPublicHostResolution(domain);
  const targetIp = ips[0];

  const [httpRes, ports] = await Promise.all([
    fetch(`https://${domain}`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    }).catch(() => null),
    Promise.all([22, 80, 443, 8080, 8443].map((p) => checkTcpPort(targetIp, p))),
  ]);

  const headers: Record<string, string> = {};
  if (httpRes) {
    for (const key of [
      'server',
      'strict-transport-security',
      'content-security-policy',
      'x-frame-options',
      'x-content-type-options',
      'cache-control',
    ]) {
      const val = httpRes.headers.get(key);
      if (val) headers[key] = val;
    }
  }

  const openPorts = ports.filter((p) => p.open);
  return {
    tool: 'probe',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'HTTP Posture + Safe Service Port Check',
    summary: `${domain} (${targetIp}) · HTTPS ${httpRes ? httpRes.status : 'Unreachable'} · ${openPorts.length}/${ports.length} standard ports responsive.`,
    data: {
      resolvedIp: targetIp,
      httpsStatus: httpRes?.status ?? null,
      securityHeaders: headers,
      ports,
    },
  };
}

export async function runInternetDbRecon(rawTarget: string): Promise<ReconExecutionResult> {
  let ip = rawTarget.trim();
  if (!net.isIP(ip)) {
    const host = sanitizeHostname(ip);
    const resolved = await assertPublicHostResolution(host);
    ip = resolved[0];
  } else if (isPrivateOrReservedIp(ip)) {
    throw new Error('Private, loopback, and reserved IP addresses cannot be queried');
  }

  const res = await fetch(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, {
    signal: AbortSignal.timeout(5500),
  });
  if (res.status === 404) {
    return {
      tool: 'internetdb',
      target: ip,
      timestamp: new Date().toISOString(),
      status: 'ok',
      source: 'Shodan InternetDB',
      summary: `${ip} · No open ports or exposures indexed in InternetDB.`,
      data: { ip, ports: [], cpes: [], hostnames: [], tags: [], vulns: [] },
    };
  }
  if (!res.ok) {
    throw new Error(`Shodan InternetDB HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    ip?: string;
    ports?: number[];
    cpes?: string[];
    hostnames?: string[];
    tags?: string[];
    vulns?: string[];
  };

  const ports = json.ports ?? [];
  const vulns = json.vulns ?? [];
  return {
    tool: 'internetdb',
    target: ip,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'Shodan InternetDB (Fast Port & CPE Index)',
    summary: `${ip} · ${ports.length} open ports [${ports.slice(0, 6).join(', ')}] · ${vulns.length} associated CVEs.`,
    data: {
      ip: json.ip || ip,
      ports,
      hostnames: json.hostnames ?? [],
      cpes: json.cpes ?? [],
      tags: json.tags ?? [],
      vulns,
    },
  };
}

export async function runIocReputationRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const input = rawTarget.trim();
  const isSha256 = /^[a-fA-F0-9]{64}$/.test(input);
  const isMd5 = /^[a-fA-F0-9]{32}$/.test(input);

  let queryType: 'host' | 'sha256' | 'md5' = 'host';
  let normalizedTarget = input;

  if (isSha256) {
    queryType = 'sha256';
  } else if (isMd5) {
    queryType = 'md5';
  } else if (net.isIP(input)) {
    if (isPrivateOrReservedIp(input)) {
      throw new Error('Private or reserved IPs are excluded from external IOC lookups');
    }
    normalizedTarget = input;
  } else {
    normalizedTarget = sanitizeHostname(input);
  }

  const endpoint =
    queryType === 'host'
      ? 'https://urlhaus-api.abuse.ch/v1/host/'
      : 'https://urlhaus-api.abuse.ch/v1/payload/';

  const formBody = new URLSearchParams();
  if (queryType === 'host') {
    formBody.set('host', normalizedTarget);
  } else if (queryType === 'sha256') {
    formBody.set('sha256_hash', normalizedTarget);
  } else {
    formBody.set('md5_hash', normalizedTarget);
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
    signal: AbortSignal.timeout(6500),
  });

  if (!res.ok) {
    throw new Error(`URLhaus IOC API HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    query_status?: string;
    url_count?: string | number;
    blacklists?: Record<string, string>;
    urls?: Array<{ url?: string; url_status?: string; threat?: string; date_added?: string; tags?: string[] }>;
    file_type?: string;
    signature?: string;
    firstseen?: string;
  };

  const statusText = json.query_status || 'unknown';
  const hitCount = Number(json.url_count ?? json.urls?.length ?? 0);
  const clean = statusText === 'no_results' || hitCount === 0;

  return {
    tool: 'ioc',
    target: normalizedTarget,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'Abuse.ch URLhaus Threat Intelligence',
    summary: clean
      ? `${normalizedTarget} · Clean (no active malware/phishing distribution entries in URLhaus).`
      : `${normalizedTarget} · Flagged (${hitCount} threat entries · status: ${statusText}).`,
    data: {
      indicator: normalizedTarget,
      indicatorType: queryType,
      queryStatus: statusText,
      threatCount: hitCount,
      blacklists: json.blacklists ?? null,
      signature: json.signature ?? null,
      fileType: json.file_type ?? null,
      recentUrls: (json.urls ?? []).slice(0, 6).map((u) => ({
        status: u.url_status,
        threat: u.threat,
        added: u.date_added,
        tags: u.tags ?? [],
      })),
    },
  };
}

export async function runEmailPostureRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);

  const [mxRecords, rootTxt, dmarcTxt, bimiTxt, dkimTxt] = await Promise.all([
    dns.resolveMx(domain).catch(() => []),
    dns.resolveTxt(domain).catch(() => []),
    dns.resolveTxt(`_dmarc.${domain}`).catch(() => []),
    dns.resolveTxt(`default._bimi.${domain}`).catch(() => []),
    dns.resolveTxt(`google._domainkey.${domain}`).catch(() => []),
  ]);

  const flatRoot = rootTxt.map((parts) => parts.join(''));
  const spfRecord = flatRoot.find((t) => t.toLowerCase().startsWith('v=spf1')) || null;
  const flatDmarc = dmarcTxt.map((parts) => parts.join(''));
  const dmarcRecord = flatDmarc.find((t) => t.toLowerCase().startsWith('v=dmarc1')) || null;
  const bimiRecord = bimiTxt.map((p) => p.join('')).find((t) => t.toLowerCase().includes('v=bimi1')) || null;

  const dmarcPolicyMatch = dmarcRecord?.match(/p=(none|quarantine|reject)/i);
  const dmarcPolicy = dmarcPolicyMatch ? dmarcPolicyMatch[1].toLowerCase() : 'missing';
  const spfStrict = spfRecord ? (spfRecord.includes('-all') ? 'HardFail (-all)' : spfRecord.includes('~all') ? 'SoftFail (~all)' : 'Permissive') : 'Missing';

  return {
    tool: 'email',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'DNS Mail Authentication Audit (SPF / DMARC / BIMI / MX)',
    summary: `${domain} · SPF: ${spfStrict} · DMARC: p=${dmarcPolicy} · ${mxRecords.length} MX hosts.`,
    data: {
      domain,
      mx: mxRecords.sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.exchange}`),
      spf: {
        present: Boolean(spfRecord),
        policy: spfStrict,
        record: spfRecord,
      },
      dmarc: {
        present: Boolean(dmarcRecord),
        policy: dmarcPolicy,
        record: dmarcRecord,
      },
      bimiPresent: Boolean(bimiRecord),
      sampleDkimSelectorFound: dkimTxt.length > 0,
    },
  };
}

export async function runWaybackRecon(rawTarget: string): Promise<ReconExecutionResult> {
  const domain = sanitizeHostname(rawTarget);
  const cdxUrl =
    `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(domain)}/*` +
    `&output=json&limit=10&filter=statuscode:200&collapse=timestamp:6`;

  const res = await fetch(cdxUrl, { signal: AbortSignal.timeout(7000) });
  if (!res.ok) {
    throw new Error(`Wayback Machine CDX HTTP ${res.status}`);
  }
  const rows = (await res.json()) as string[][];
  const entries = (rows ?? []).slice(1).map((row) => {
    const ts = row[1] || '';
    const orig = row[2] || '';
    const mime = row[3] || '';
    const formattedDate =
      ts.length >= 8 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : ts;
    return {
      date: formattedDate,
      timestamp: ts,
      originalUrl: orig,
      mimeType: mime,
      archiveUrl: `https://web.archive.org/web/${ts}/${orig}`,
    };
  });

  return {
    tool: 'wayback',
    target: domain,
    timestamp: new Date().toISOString(),
    status: 'ok',
    source: 'Internet Archive Wayback CDX Index',
    summary: `${domain} · Retrieved ${entries.length} monthly historical HTTP 200 captures.`,
    data: {
      domain,
      snapshotCount: entries.length,
      snapshots: entries,
    },
  };
}

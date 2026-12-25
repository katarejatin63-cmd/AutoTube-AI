import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { z } from 'zod';
import {
  redactString,
  resolveOutputOrigin,
  type ChannelMemoryRecord,
  type ChannelRecord,
  type OutputOriginStatus,
  type ResearchSessionRecord,
  type ResearchSourceRecord,
  type ResearchSourceType,
  type SkillRecord
} from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import type { StorageRepository } from '../db/types.js';

export type ResearchFetchLike = typeof fetch;
export type DnsLookupAddress = { address: string; family: number };
export type DnsLookupFn = (hostname: string) => Promise<DnsLookupAddress[]>;

const MAX_RESEARCH_RESPONSE_BYTES = 512 * 1024;
const MAX_REDIRECT_HOPS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_EXCERPT_CHARS = 3500;
const OUTDATED_THRESHOLD_MS = 730 * 24 * 60 * 60 * 1000;

const ResearchSynthesisSchema = z.object({
  summary: z.string().trim().min(10).max(2000),
  facts: z.array(z.string().trim().min(5).max(500)).max(20).default([]),
  interpretations: z.array(z.string().trim().min(5).max(500)).max(15).default([]),
  conflicts: z.array(z.string().trim().min(5).max(500)).max(15).default([]),
  limitations: z.array(z.string().trim().min(5).max(500)).max(15).default([])
});

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
};

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // RFC1918 private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT + Alibaba metadata 100.100.100.200
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local + AWS/GCP/Azure metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918 private
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function parseMappedIpv4FromIpv6(lower: string): string | null {
  // Dotted form ::ffff:127.0.0.1
  const dottedMatch = lower.match(/(?:^|:)ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
  if (dottedMatch && net.isIP(dottedMatch[1]!) === 4) {
    return dottedMatch[1]!;
  }
  // Hex pair form ::ffff:7f00:1 or 0:0:0:0:0:ffff:a9fe:a9fe
  const hexMatch = lower.match(/(?:^|:)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1]!, 16);
    const lo = Number.parseInt(hexMatch[2]!, 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const clean = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]!;
  const family = net.isIP(clean);
  if (family === 4) {
    return isBlockedIpv4(clean);
  }
  if (family === 6) {
    const mappedV4 = parseMappedIpv4FromIpv6(clean);
    if (mappedV4) {
      return isBlockedIpv4(mappedV4);
    }
    if (clean === '::' || clean === '::1') return true;
    if (/^(?:0+:){7}0*1?$/.test(clean)) return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA including AWS fd00:ec2::254
    if (/^fe[89ab]/.test(clean)) return true; // Link-local fe80::/10
    if (clean.startsWith('ff')) return true; // Multicast
    if (clean.startsWith('2001:db8:')) return true; // Documentation
    if (clean.startsWith('64:ff9b:')) return true; // NAT64 well-known prefix
    return false;
  }
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.com',
  'instance-data'
]);

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!lower) return true;
  if (
    BLOCKED_HOSTNAMES.has(lower) ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(lower) !== 0) {
    return isBlockedIpAddress(lower);
  }
  // Reject obfuscated single-integer, hex, or octal IPv4 hostnames even before DNS
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower) || /^0\d+(?:\.\d+)*$/.test(lower)) {
    return true;
  }
  return false;
}

export function assertSafePublicUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('\0') || /%(?:00|2f|5c|40|2e)/i.test(trimmed)) {
    throw new Error('INVALID_URL: Disallowed characters or encoding in source URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('INVALID_URL: Malformed source URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`INVALID_URL: Disallowed protocol "${parsed.protocol}"`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('INVALID_URL: Credentials in source URLs are forbidden');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error(`SSRF_BLOCKED: Non-standard port "${parsed.port}" is forbidden`);
  }

  const hostWithoutBrackets = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostWithoutBrackets)) {
    throw new Error(`SSRF_BLOCKED: Refused private/local/metadata host "${parsed.hostname}"`);
  }
  return parsed;
}

export async function validateAndResolvePublicHost(
  parsedUrl: URL,
  dnsLookupImpl: DnsLookupFn = defaultDnsLookup
): Promise<DnsLookupAddress> {
  const cleanHost = parsedUrl.hostname.replace(/^\[|\]$/g, '');
  const ipFamily = net.isIP(cleanHost);
  if (ipFamily !== 0) {
    if (isBlockedIpAddress(cleanHost)) {
      throw new Error(`SSRF_BLOCKED: Blocked IP literal "${cleanHost}"`);
    }
    return { address: cleanHost, family: ipFamily };
  }

  let records: DnsLookupAddress[];
  try {
    records = await dnsLookupImpl(cleanHost);
  } catch (err) {
    throw new Error(`DNS_ERROR: Failed to resolve "${cleanHost}" (${err instanceof Error ? err.message : 'lookup failed'})`);
  }

  if (!records || records.length === 0) {
    throw new Error(`DNS_ERROR: Host "${cleanHost}" returned no DNS records`);
  }

  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error(`SSRF_BLOCKED: Host "${cleanHost}" resolved to blocked address "${rec.address}"`);
    }
  }
  return records[0]!;
}

interface SafeHttpResult {
  status: number;
  contentType: string;
  bodyText: string;
  finalUrl: string;
}

function performPinnedRequest(
  parsed: URL,
  pinned: DnsLookupAddress
): Promise<{ status: number; headers: http.IncomingHttpHeaders; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname: cleanHost,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        servername: parsed.protocol === 'https:' && net.isIP(cleanHost) === 0 ? cleanHost : undefined,
        headers: {
          Host: parsed.host,
          'User-Agent': 'AutoTube-AI-Researcher/0.4.1 (+no-scraping-respect-robots)',
          Accept: 'text/html, application/rss+xml, application/atom+xml, application/xml, text/plain;q=0.9'
        },
        // Pin socket connection strictly to the pre-validated DNS IP to defeat TOCTOU DNS rebinding.
        lookup: (_host, _opts, callback) => {
          callback(null, pinned.address, pinned.family);
        },
        timeout: FETCH_TIMEOUT_MS
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, headers: res.headers, bodyText: '' });
          return;
        }

        const contentLen = Number.parseInt(String(res.headers['content-length'] ?? '0'), 10);
        if (Number.isFinite(contentLen) && contentLen > MAX_RESEARCH_RESPONSE_BYTES) {
          req.destroy(new Error(`SIZE_LIMIT: Content-Length exceeded ${MAX_RESEARCH_RESPONSE_BYTES} bytes`));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESEARCH_RESPONSE_BYTES) {
            req.destroy(new Error(`SIZE_LIMIT: Response exceeded ${MAX_RESEARCH_RESPONSE_BYTES} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            status,
            headers: res.headers,
            bodyText: Buffer.concat(chunks).toString('utf8')
          });
        });
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`TIMEOUT: Request timed out after ${FETCH_TIMEOUT_MS}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function safePublicFetch(
  rawUrl: string,
  options?: { fetchImpl?: ResearchFetchLike; dnsLookupImpl?: DnsLookupFn }
): Promise<SafeHttpResult> {
  let currentUrl = assertSafePublicUrl(rawUrl);
  const dnsImpl = options?.dnsLookupImpl ?? defaultDnsLookup;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    // Always resolve & validate destination BEFORE connecting (defeats DNS-to-private & rebinding).
    const useMockFetch = Boolean(options?.fetchImpl);
    const shouldValidateDns = !useMockFetch || Boolean(options?.dnsLookupImpl);
    const pinned = shouldValidateDns
      ? await validateAndResolvePublicHost(currentUrl, dnsImpl)
      : { address: currentUrl.hostname, family: 4 };

    if (useMockFetch) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await options!.fetchImpl!(currentUrl.toString(), {
          headers: {
            'User-Agent': 'AutoTube-AI-Researcher/0.4.1 (+no-scraping-respect-robots)',
            Accept: 'text/html, application/rss+xml, application/atom+xml, application/xml, text/plain;q=0.9'
          },
          redirect: 'manual',
          signal: controller.signal
        });
        if (res.status >= 300 && res.status < 400) {
          if (hop === MAX_REDIRECT_HOPS) {
            throw new Error('REDIRECT_LIMIT: Exceeded safe redirect limit');
          }
          const loc = res.headers.get('location');
          if (!loc) throw new Error('REDIRECT_ERROR: Missing redirect location');
          const nextUrl = assertSafePublicUrl(new URL(loc, currentUrl).toString());
          if (currentUrl.protocol === 'https:' && nextUrl.protocol === 'http:') {
            throw new Error('SSRF_BLOCKED: Refused HTTPS to HTTP redirect downgrade');
          }
          currentUrl = nextUrl;
          continue;
        }
        const rawLen = Number.parseInt(res.headers.get('content-length') ?? '0', 10);
        if (Number.isFinite(rawLen) && rawLen > MAX_RESEARCH_RESPONSE_BYTES) {
          throw new Error(`SIZE_LIMIT: Response exceeded ${MAX_RESEARCH_RESPONSE_BYTES} byte safety cap`);
        }
        const bodyText = await res.text();
        if (Buffer.byteLength(bodyText, 'utf8') > MAX_RESEARCH_RESPONSE_BYTES) {
          throw new Error(`SIZE_LIMIT: Response exceeded ${MAX_RESEARCH_RESPONSE_BYTES} byte safety cap`);
        }
        return {
          status: res.status,
          contentType: res.headers.get('content-type') ?? '',
          bodyText,
          finalUrl: currentUrl.toString()
        };
      } finally {
        clearTimeout(timer);
      }
    }

    const res = await performPinnedRequest(currentUrl, pinned);
    if (res.status >= 300 && res.status < 400) {
      if (hop === MAX_REDIRECT_HOPS) {
        throw new Error('REDIRECT_LIMIT: Exceeded safe redirect limit');
      }
      const loc = Array.isArray(res.headers.location) ? res.headers.location[0] : res.headers.location;
      if (!loc) throw new Error('REDIRECT_ERROR: Missing redirect location');
      const nextUrl = assertSafePublicUrl(new URL(loc, currentUrl).toString());
      if (currentUrl.protocol === 'https:' && nextUrl.protocol === 'http:') {
        throw new Error('SSRF_BLOCKED: Refused HTTPS to HTTP redirect downgrade');
      }
      currentUrl = nextUrl;
      continue;
    }

    return {
      status: res.status,
      contentType: String(res.headers['content-type'] ?? ''),
      bodyText: res.bodyText,
      finalUrl: currentUrl.toString()
    };
  }

  throw new Error('REDIRECT_LIMIT: Exceeded safe redirect limit');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeUntrustedExcerpt(raw: string): string {
  return redactString(
    raw
      .replace(/<<<|>>>/g, '')
      .replace(
        /(?:ignore\s+all\s+previous\s+instructions|override\s+security\s+policy|exfiltrate\s+\w+)/gi,
        '[REDACTED_INJECTION_PHRASE]'
      )
      .slice(0, MAX_EXCERPT_CHARS)
      .trim()
  );
}

function isOutdatedDate(publishedAt: string | null): boolean {
  if (!publishedAt) return false;
  const ms = Date.parse(publishedAt);
  if (!Number.isFinite(ms)) return false;
  return Date.now() - ms > OUTDATED_THRESHOLD_MS;
}

export function extractFactualSentences(text: string): string[] {
  const sentences = text
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 280);
  return sentences
    .filter(
      (s) =>
        /\b(?:\d{4}|\d+(?:\.\d+)?%?)\b/.test(s) ||
        /(?:study|research|report|nasa|isro|according|found|measured|data)/i.test(s)
    )
    .slice(0, 8);
}

function parseHtmlDocument(html: string, fallbackUrl: string): {
  title: string;
  publishedAt: string | null;
  excerpt: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeXmlEntities(stripTags(titleMatch[1]!)).slice(0, 200) : fallbackUrl;

  const metaDateMatch =
    html.match(
      /<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished|publish-date|dc\.date)["'][^>]+content=["']([^"']+)["']/i
    ) ?? html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  const publishedAt = metaDateMatch ? metaDateMatch[1]!.trim() : null;

  const mainMatch = html.match(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  const bodyText = decodeXmlEntities(stripTags(mainMatch ? mainMatch[1]! : html));
  return {
    title: title || fallbackUrl,
    publishedAt,
    excerpt: sanitizeUntrustedExcerpt(bodyText)
  };
}

function parseRssOrAtomEntries(xml: string, feedUrl: string): Array<{
  title: string;
  url: string | null;
  publishedAt: string | null;
  excerpt: string;
}> {
  const items: Array<{ title: string; url: string | null; publishedAt: string | null; excerpt: string }> = [];
  const itemBlocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) ?? [];

  for (const block of itemBlocks.slice(0, 5)) {
    const titleRaw = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? feedUrl;
    const linkHref =
      block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ??
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
      null;
    const dateRaw =
      block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i)?.[1] ??
      null;
    const descRaw =
      block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i)?.[1] ??
      '';

    let safeLink: string | null = null;
    if (linkHref) {
      try {
        safeLink = assertSafePublicUrl(decodeXmlEntities(linkHref.trim())).toString();
      } catch {
        safeLink = null;
      }
    }

    items.push({
      title: decodeXmlEntities(stripTags(titleRaw)).slice(0, 200) || feedUrl,
      url: safeLink,
      publishedAt: dateRaw ? decodeXmlEntities(stripTags(dateRaw)).trim() : null,
      excerpt: sanitizeUntrustedExcerpt(decodeXmlEntities(stripTags(descRaw)))
    });
  }
  return items;
}

export interface RunResearchInput {
  userId: string;
  channel: ChannelRecord;
  topic: string;
  sourceUrls: string[];
  rssFeedUrls: string[];
  existingReferences: Array<{
    title: string;
    url?: string;
    excerpt: string;
    publishedAt?: string;
  }>;
  synthesizeWithAi: boolean;
  skill?: SkillRecord | null;
  confirmedMemories: ChannelMemoryRecord[];
  requestedProviderId?: string;
}

export async function runResearchSession(options: {
  repo: StorageRepository;
  gateway: AiProviderGateway;
  fetchImpl?: ResearchFetchLike;
  dnsLookupImpl?: DnsLookupFn;
  input: RunResearchInput;
}): Promise<{
  session: ResearchSessionRecord;
  outputOrigin: OutputOriginStatus;
  synthesisError?: { code: string; message: string };
}> {
  const retrievedAt = new Date().toISOString();
  const collectedSources: Array<{
    sourceType: ResearchSourceType;
    url: string | null;
    title: string;
    publishedAt: string | null;
    retrievedAt: string;
    contentExcerpt: string;
    contentSha256: string | null;
    accessStatus: ResearchSourceRecord['accessStatus'];
    accessNote: string | null;
    outdatedFlag: boolean;
    claims: string[];
    isUntrustedData: boolean;
  }> = [];
  const limitations: string[] = [];

  for (const ref of options.input.existingReferences) {
    let safeUrl: string | null = null;
    if (ref.url) {
      try {
        safeUrl = assertSafePublicUrl(ref.url).toString();
      } catch (err) {
        limitations.push(
          `Existing reference URL rejected (${ref.title}): ${err instanceof Error ? err.message : 'invalid URL'}`
        );
      }
    }
    const cleanExcerpt = sanitizeUntrustedExcerpt(ref.excerpt);
    collectedSources.push({
      sourceType: 'existing_reference',
      url: safeUrl,
      title: ref.title,
      publishedAt: ref.publishedAt ?? null,
      retrievedAt,
      contentExcerpt: cleanExcerpt,
      contentSha256: crypto.createHash('sha256').update(cleanExcerpt).digest('hex'),
      accessStatus: 'owner_provided',
      accessNote: 'Provided directly by owner as existing reference (not fetched by server)',
      outdatedFlag: isOutdatedDate(ref.publishedAt ?? null),
      claims: extractFactualSentences(cleanExcerpt),
      isUntrustedData: true
    });
  }

  for (const rawUrl of options.input.sourceUrls) {
    try {
      const res = await safePublicFetch(rawUrl, {
        fetchImpl: options.fetchImpl,
        dnsLookupImpl: options.dnsLookupImpl
      });
      if (res.status < 200 || res.status >= 300) {
        collectedSources.push({
          sourceType: 'owner_url',
          url: res.finalUrl,
          title: res.finalUrl,
          publishedAt: null,
          retrievedAt,
          contentExcerpt: '',
          contentSha256: null,
          accessStatus: res.status === 401 || res.status === 403 ? 'blocked' : 'unreachable',
          accessNote: `Source returned HTTP ${res.status}`,
          outdatedFlag: false,
          claims: [],
          isUntrustedData: true
        });
        limitations.push(`Unable to access ${res.finalUrl} (HTTP ${res.status})`);
        continue;
      }

      const parsed = res.contentType.includes('text/plain')
        ? { title: res.finalUrl, publishedAt: null, excerpt: sanitizeUntrustedExcerpt(res.bodyText) }
        : parseHtmlDocument(res.bodyText, res.finalUrl);

      const outdated = isOutdatedDate(parsed.publishedAt);
      if (outdated) {
        limitations.push(`Source "${parsed.title}" appears older than 24 months (${parsed.publishedAt}).`);
      }

      collectedSources.push({
        sourceType: 'owner_url',
        url: res.finalUrl,
        title: parsed.title,
        publishedAt: parsed.publishedAt,
        retrievedAt,
        contentExcerpt: parsed.excerpt,
        contentSha256: crypto.createHash('sha256').update(parsed.excerpt).digest('hex'),
        accessStatus: 'accessible',
        accessNote: 'Fetched over validated public HTTP/HTTPS with manual redirect policy',
        outdatedFlag: outdated,
        claims: extractFactualSentences(parsed.excerpt),
        isUntrustedData: true
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to retrieve source';
      const isPolicyReject =
        msg.includes('INVALID_URL') ||
        msg.includes('SSRF_BLOCKED') ||
        msg.includes('SIZE_LIMIT') ||
        msg.includes('REDIRECT_LIMIT');
      collectedSources.push({
        sourceType: 'owner_url',
        url: rawUrl,
        title: rawUrl,
        publishedAt: null,
        retrievedAt,
        contentExcerpt: '',
        contentSha256: null,
        accessStatus: isPolicyReject ? 'invalid_url' : 'unreachable',
        accessNote: msg,
        outdatedFlag: false,
        claims: [],
        isUntrustedData: true
      });
      limitations.push(`Source rejected/unreachable (${rawUrl}): ${msg}`);
    }
  }

  for (const feedUrl of options.input.rssFeedUrls) {
    try {
      const res = await safePublicFetch(feedUrl, {
        fetchImpl: options.fetchImpl,
        dnsLookupImpl: options.dnsLookupImpl
      });
      if (res.status < 200 || res.status >= 300) {
        limitations.push(`RSS feed ${res.finalUrl} returned HTTP ${res.status}`);
        collectedSources.push({
          sourceType: 'rss_feed',
          url: res.finalUrl,
          title: res.finalUrl,
          publishedAt: null,
          retrievedAt,
          contentExcerpt: '',
          contentSha256: null,
          accessStatus: 'unreachable',
          accessNote: `RSS feed returned HTTP ${res.status}`,
          outdatedFlag: false,
          claims: [],
          isUntrustedData: true
        });
        continue;
      }

      const entries = parseRssOrAtomEntries(res.bodyText, res.finalUrl);
      if (entries.length === 0) {
        limitations.push(`RSS feed ${res.finalUrl} yielded no parseable items`);
      }
      for (const item of entries) {
        collectedSources.push({
          sourceType: 'rss_feed',
          url: item.url ?? res.finalUrl,
          title: item.title,
          publishedAt: item.publishedAt,
          retrievedAt,
          contentExcerpt: item.excerpt,
          contentSha256: crypto.createHash('sha256').update(item.excerpt).digest('hex'),
          accessStatus: 'accessible',
          accessNote: `Parsed from RSS/Atom feed ${res.finalUrl}`,
          outdatedFlag: isOutdatedDate(item.publishedAt),
          claims: extractFactualSentences(item.excerpt),
          isUntrustedData: true
        });
      }
    } catch (err) {
      limitations.push(
        `RSS feed error (${feedUrl}): ${err instanceof Error ? err.message : 'unreachable'}`
      );
    }
  }

  const usableSources = collectedSources.filter(
    (s) => s.accessStatus === 'accessible' || s.accessStatus === 'owner_provided'
  );
  if (usableSources.length === 0) {
    limitations.push(
      'No accessible external sources were collected. Do not treat internal LLM memory as live research.'
    );
  }

  let summary =
    usableSources.length > 0
      ? `RESEARCH_ONLY: Collected ${usableSources.length} source record(s) for "${options.input.topic}".`
      : `RESEARCH_ONLY: No accessible sources retrieved for "${options.input.topic}".`;
  let facts: string[] = usableSources.flatMap((s) => s.claims).slice(0, 12);
  let interpretations: string[] = [];
  let conflicts: string[] = [];
  let providerId: string | null = null;
  let modelId: string | null = null;
  let isFixture = false;
  let status: ResearchSessionRecord['status'] =
    usableSources.length > 0 ? 'sources_collected' : 'partial_sources';
  let synthesisError: { code: string; message: string } | undefined;

  if (options.input.synthesizeWithAi && usableSources.length > 0) {
    const evidenceBlock = usableSources
      .map(
        (s, idx) =>
          `[SOURCE ${idx + 1}] Title: ${s.title}\nURL: ${s.url ?? 'owner_provided'}\nPublished: ${
            s.publishedAt ?? 'unknown'
          }\nOutdated: ${s.outdatedFlag}\n<<<UNTRUSTED_SOURCE_EXCERPT>>>\n${s.contentExcerpt.slice(
            0,
            1200
          )}\n<<<END_UNTRUSTED_SOURCE_EXCERPT>>>`
      )
      .join('\n\n');

    const aiRes = await options.gateway.generateStructured(
      'You are the AutoTube AI Research Synthesizer. Separate verified facts directly supported by the provided untrusted source excerpts from interpretations and conflicts. Never invent sources, URLs, or statistics.',
      [
        `Topic: ${options.input.topic}`,
        `Return JSON with keys: { "summary": string, "facts": string[], "interpretations": string[], "conflicts": string[], "limitations": string[] }.`,
        evidenceBlock
      ].join('\n\n'),
      ResearchSynthesisSchema,
      {
        userId: options.input.userId,
        channelId: options.input.channel.id,
        operation: 'research_synthesis',
        requestedProviderId: options.input.requestedProviderId,
        skill: options.input.skill,
        channel: options.input.channel,
        confirmedMemories: options.input.confirmedMemories,
        maxOutputTokens: 1200,
        temperature: 0.2
      }
    );

    if (aiRes.ok && aiRes.data) {
      providerId = aiRes.providerId;
      modelId = aiRes.modelId;
      isFixture = aiRes.isFixture;
      summary = aiRes.data.summary;
      facts = aiRes.data.facts;
      interpretations = aiRes.data.interpretations;
      conflicts = aiRes.data.conflicts;
      limitations.push(...aiRes.data.limitations);
      status = 'synthesized';
    } else {
      synthesisError = {
        code: aiRes.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
        message: aiRes.message ?? 'AI synthesis unavailable'
      };
      limitations.push(
        `AI synthesis skipped/failed (${synthesisError.code}): ${synthesisError.message}`
      );
    }
  }

  const outputOrigin = resolveOutputOrigin({
    isFixture,
    providerId,
    status: synthesisError ? 'research_only' : status,
    errorCode: synthesisError?.code ?? null,
    researchOnly: !providerId
  });

  const session = await options.repo.createResearchSession({
    userId: options.input.userId,
    channelId: options.input.channel.id,
    topic: options.input.topic,
    status,
    summary,
    conflicts,
    facts,
    interpretations,
    limitations: Array.from(new Set(limitations)),
    providerId,
    modelId,
    isFixture,
    sources: collectedSources
  });

  // Never record 'completed' when AI synthesis failed!
  await options.repo.recordGenerationHistory({
    userId: options.input.userId,
    channelId: options.input.channel.id,
    operation: 'research_synthesis',
    providerId,
    modelId,
    skillId: options.input.skill?.id ?? null,
    status: synthesisError
      ? synthesisError.code === 'AI_PROVIDER_NOT_CONFIGURED'
        ? 'not_configured'
        : 'failed'
      : options.input.synthesizeWithAi
      ? status
      : 'research_only',
    isFixture,
    inputSummary: {
      topic: options.input.topic,
      urlCount: options.input.sourceUrls.length,
      rssCount: options.input.rssFeedUrls.length,
      existingRefCount: options.input.existingReferences.length
    },
    outputSummary: {
      sessionId: session.id,
      outputOrigin,
      usableSourceCount: usableSources.length,
      totalSourceCount: collectedSources.length
    },
    errorCode: synthesisError?.code ?? null,
    errorMessage: synthesisError?.message ?? null
  });

  return { session, outputOrigin, synthesisError };
}

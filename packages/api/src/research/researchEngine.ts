import crypto from 'node:crypto';
import { z } from 'zod';
import type {
  ChannelMemoryRecord,
  ChannelRecord,
  ResearchSessionRecord,
  ResearchSourceRecord,
  ResearchSourceType,
  SkillRecord
} from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import type { StorageRepository } from '../db/types.js';

export type ResearchFetchLike = typeof fetch;

const MAX_RESEARCH_RESPONSE_BYTES = 512 * 1024;
const MAX_EXCERPT_CHARS = 3500;
const OUTDATED_THRESHOLD_MS = 730 * 24 * 60 * 60 * 1000;

const ResearchSynthesisSchema = z.object({
  summary: z.string().trim().min(10).max(2000),
  facts: z.array(z.string().trim().min(5).max(500)).max(20).default([]),
  interpretations: z.array(z.string().trim().min(5).max(500)).max(15).default([]),
  conflicts: z.array(z.string().trim().min(5).max(500)).max(15).default([]),
  limitations: z.array(z.string().trim().min(5).max(500)).max(15).default([])
});

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:')
  ) {
    return true;
  }

  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

export function assertSafePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('INVALID_URL: Malformed source URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`INVALID_URL: Disallowed protocol "${parsed.protocol}"`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('INVALID_URL: Credentials in source URLs are forbidden');
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new Error(`SSRF_BLOCKED: Refused private/local host "${parsed.hostname}"`);
  }
  return parsed;
}

async function safePublicFetch(fetchImpl: ResearchFetchLike, rawUrl: string): Promise<Response> {
  let currentUrl = assertSafePublicUrl(rawUrl).toString();
  for (let hop = 0; hop < 3; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetchImpl(currentUrl, {
        headers: {
          'User-Agent': 'AutoTube-AI-Researcher/0.4 (+no-scraping-respect-robots)',
          Accept: 'text/html, application/rss+xml, application/atom+xml, application/xml, text/plain;q=0.9'
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('REDIRECT_ERROR: Missing redirect location');
        currentUrl = assertSafePublicUrl(new URL(loc, currentUrl).toString()).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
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
  return raw
    .replace(/<<<|>>>/g, '')
    .replace(/(?:ignore\s+all\s+previous\s+instructions|override\s+security\s+policy|exfiltrate\s+\w+)/gi, '[REDACTED_INJECTION_PHRASE]')
    .slice(0, MAX_EXCERPT_CHARS)
    .trim();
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
    .filter((s) => /\b(?:\d{4}|\d+(?:\.\d+)?%?)\b/.test(s) || /(?:study|research|report|nasa|according|found|measured|data)/i.test(s))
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
    html.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished|publish-date|dc\.date)["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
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
      block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i)?.[1] ?? null;
    const descRaw =
      block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i)?.[1] ?? '';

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
  input: RunResearchInput;
}): Promise<{
  session: ResearchSessionRecord;
  synthesisError?: { code: string; message: string };
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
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
      accessNote: 'Provided directly by owner as existing reference',
      outdatedFlag: isOutdatedDate(ref.publishedAt ?? null),
      claims: extractFactualSentences(cleanExcerpt),
      isUntrustedData: true
    });
  }

  for (const rawUrl of options.input.sourceUrls) {
    try {
      const safeUrl = assertSafePublicUrl(rawUrl).toString();
      const res = await safePublicFetch(fetchImpl, safeUrl);
      if (!res.ok) {
        collectedSources.push({
          sourceType: 'owner_url',
          url: safeUrl,
          title: safeUrl,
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
        limitations.push(`Unable to access ${safeUrl} (HTTP ${res.status})`);
        continue;
      }
      const rawText = await res.text();
      if (Buffer.byteLength(rawText, 'utf8') > MAX_RESEARCH_RESPONSE_BYTES) {
        collectedSources.push({
          sourceType: 'owner_url',
          url: safeUrl,
          title: safeUrl,
          publishedAt: null,
          retrievedAt,
          contentExcerpt: '',
          contentSha256: null,
          accessStatus: 'blocked',
          accessNote: `Response exceeded ${MAX_RESEARCH_RESPONSE_BYTES} byte safety cap`,
          outdatedFlag: false,
          claims: [],
          isUntrustedData: true
        });
        limitations.push(`Skipped oversized source ${safeUrl} (>512 KB)`);
        continue;
      }

      const contentType = res.headers.get('content-type') ?? '';
      const parsed = contentType.includes('text/plain')
        ? { title: safeUrl, publishedAt: null, excerpt: sanitizeUntrustedExcerpt(rawText) }
        : parseHtmlDocument(rawText, safeUrl);

      const outdated = isOutdatedDate(parsed.publishedAt);
      if (outdated) {
        limitations.push(`Source "${parsed.title}" appears older than 24 months (${parsed.publishedAt}).`);
      }

      collectedSources.push({
        sourceType: 'owner_url',
        url: safeUrl,
        title: parsed.title,
        publishedAt: parsed.publishedAt,
        retrievedAt,
        contentExcerpt: parsed.excerpt,
        contentSha256: crypto.createHash('sha256').update(parsed.excerpt).digest('hex'),
        accessStatus: 'accessible',
        accessNote: 'Fetched over public HTTP/HTTPS',
        outdatedFlag: outdated,
        claims: extractFactualSentences(parsed.excerpt),
        isUntrustedData: true
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to retrieve source';
      collectedSources.push({
        sourceType: 'owner_url',
        url: rawUrl,
        title: rawUrl,
        publishedAt: null,
        retrievedAt,
        contentExcerpt: '',
        contentSha256: null,
        accessStatus: msg.includes('INVALID_URL') || msg.includes('SSRF_BLOCKED') ? 'invalid_url' : 'unreachable',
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
      const safeFeed = assertSafePublicUrl(feedUrl).toString();
      const res = await safePublicFetch(fetchImpl, safeFeed);
      if (!res.ok) {
        limitations.push(`RSS feed ${safeFeed} returned HTTP ${res.status}`);
        collectedSources.push({
          sourceType: 'rss_feed',
          url: safeFeed,
          title: safeFeed,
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
      const xml = (await res.text()).slice(0, MAX_RESEARCH_RESPONSE_BYTES);
      const entries = parseRssOrAtomEntries(xml, safeFeed);
      if (entries.length === 0) {
        limitations.push(`RSS feed ${safeFeed} yielded no parseable items`);
      }
      for (const item of entries) {
        collectedSources.push({
          sourceType: 'rss_feed',
          url: item.url ?? safeFeed,
          title: item.title,
          publishedAt: item.publishedAt,
          retrievedAt,
          contentExcerpt: item.excerpt,
          contentSha256: crypto.createHash('sha256').update(item.excerpt).digest('hex'),
          accessStatus: 'accessible',
          accessNote: `Parsed from RSS/Atom feed ${safeFeed}`,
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
    limitations.push('No accessible external sources were collected. Do not treat internal LLM memory as live research.');
  }

  let summary = usableSources.length > 0
    ? `Collected ${usableSources.length} source record(s) for "${options.input.topic}".`
    : `No accessible sources retrieved for "${options.input.topic}".`;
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

    providerId = aiRes.providerId;
    modelId = aiRes.modelId;
    isFixture = aiRes.isFixture;

    if (aiRes.ok && aiRes.data) {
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
      limitations.push(`AI synthesis skipped/failed (${synthesisError.code}): ${synthesisError.message}`);
    }
  }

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

  await options.repo.recordGenerationHistory({
    userId: options.input.userId,
    channelId: options.input.channel.id,
    operation: 'research_synthesis',
    providerId,
    modelId,
    skillId: options.input.skill?.id ?? null,
    status: synthesisError ? 'sources_only' : session.status,
    isFixture,
    inputSummary: {
      topic: options.input.topic,
      urlCount: options.input.sourceUrls.length,
      rssCount: options.input.rssFeedUrls.length,
      existingRefCount: options.input.existingReferences.length
    },
    outputSummary: {
      sessionId: session.id,
      usableSourceCount: usableSources.length,
      totalSourceCount: collectedSources.length
    },
    errorCode: synthesisError?.code ?? null,
    errorMessage: synthesisError?.message ?? null
  });

  return { session, synthesisError };
}

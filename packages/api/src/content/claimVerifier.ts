import type {
  ClaimVerificationRecord,
  ClaimVerificationStatus,
  ResearchSourceRecord,
  ScriptVersionRecord
} from '@autotube/shared';
import { computeLexicalSimilarity, normalizeTopic } from '../brain/topicSimilarity.js';
import type { StorageRepository } from '../db/types.js';

function extractNumbers(text: string): string[] {
  return Array.from(new Set(text.match(/\b\d+(?:[.,]\d+)?%?\b/g) ?? [])).map((n) => n.replace(/,/g, ''));
}

function hasNegation(text: string): boolean {
  return /\b(?:not|no|never|false|incorrect|cannot|can't|doesn't|isn't|wasn't|nahi|नहीं)\b/i.test(text);
}

export function extractClaimsFromScript(
  scriptVersion: ScriptVersionRecord,
  explicitClaims?: Array<{ claimText: string; citedSourceUrl?: string | null }>
): Array<{ claimText: string; citedSourceUrl?: string | null }> {
  const seen = new Set<string>();
  const collected: Array<{ claimText: string; citedSourceUrl?: string | null }> = [];

  for (const c of explicitClaims ?? []) {
    const clean = c.claimText.trim();
    const key = clean.toLowerCase();
    if (clean.length >= 10 && !seen.has(key)) {
      seen.add(key);
      collected.push({ claimText: clean, citedSourceUrl: c.citedSourceUrl ?? null });
    }
  }

  const sentences = scriptVersion.fullText
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.replace(/^\[[^\]]+\]\s*/g, '').trim())
    .filter((s) => s.length >= 25 && s.length <= 320);

  for (const sentence of sentences) {
    const looksFactual =
      /\b(?:\d{4}|\d+(?:\.\d+)?%|\d+\s+(?:million|billion|km|light|years|percent|times|seconds|percent))\b/i.test(
        sentence
      ) || /(?:discovered|proved|measured|according to|published|research shows|study found|mission|nasa|isro)/i.test(sentence);
    if (!looksFactual) continue;
    const key = sentence.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      collected.push({ claimText: sentence, citedSourceUrl: null });
    }
  }

  return collected.slice(0, 25);
}

export function verifyClaimAgainstSources(
  claimText: string,
  sources: ResearchSourceRecord[]
): {
  status: ClaimVerificationStatus;
  supportingSourceId: string | null;
  supportingSourceUrl: string | null;
  evidenceExcerpt: string | null;
  resolutionNote: string | null;
} {
  const usable = sources.filter(
    (s) =>
      (s.accessStatus === 'accessible' || s.accessStatus === 'owner_provided') &&
      s.contentExcerpt.trim().length > 0
  );
  if (usable.length === 0) {
    return {
      status: 'INSUFFICIENT_EVIDENCE',
      supportingSourceId: null,
      supportingSourceUrl: null,
      evidenceExcerpt: null,
      resolutionNote: 'No accessible research source text available (not independently verified).'
    };
  }

  const normClaim = normalizeTopic(claimText);
  const claimNumbers = extractNumbers(claimText);
  const claimNegated = hasNegation(claimText);

  const scored: Array<{
    source: ResearchSourceRecord;
    sentence: string;
    score: number;
    numberMatch: boolean;
    numberMismatch: boolean;
    negationMismatch: boolean;
  }> = [];

  for (const src of usable) {
    const candidateSentences = src.contentExcerpt
      .split(/(?<=[.!?।])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 15);
    const blocks = candidateSentences.length > 0 ? candidateSentences : [src.contentExcerpt];

    for (const sentence of blocks) {
      const { score } = computeLexicalSimilarity(normClaim, normalizeTopic(sentence));
      if (score < 0.2) continue;

      const sentNumbers = extractNumbers(sentence);
      const numberMatch =
        claimNumbers.length === 0 || claimNumbers.every((n) => sentNumbers.includes(n));
      const numberMismatch =
        claimNumbers.length > 0 &&
        sentNumbers.length > 0 &&
        claimNumbers.some((n) => !sentNumbers.includes(n)) &&
        score >= 0.4;
      const negationMismatch = hasNegation(sentence) !== claimNegated && score >= 0.45;

      scored.push({ source: src, sentence, score, numberMatch, numberMismatch, negationMismatch });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) {
    return {
      status: 'INSUFFICIENT_EVIDENCE',
      supportingSourceId: null,
      supportingSourceUrl: null,
      evidenceExcerpt: null,
      resolutionNote: 'No overlapping statement found in collected source excerpts (not independently verified).'
    };
  }

  const conflictingMatch = scored.find(
    (item) => (item.numberMismatch || item.negationMismatch) && item.score >= 0.4
  );
  if (conflictingMatch && (best.numberMismatch || best.negationMismatch || conflictingMatch.source.id !== best.source.id)) {
    return {
      status: conflictingMatch.numberMismatch ? 'NUMERIC_CONFLICT_DETECTED' : 'SOURCE_CONFLICT',
      supportingSourceId: conflictingMatch.source.id,
      supportingSourceUrl: conflictingMatch.source.url,
      evidenceExcerpt: conflictingMatch.sentence.slice(0, 360),
      resolutionNote: conflictingMatch.numberMismatch
        ? 'Numeric value mismatch detected against retrieved source text; verify manually before publishing.'
        : 'Potential polarity/negation disagreement detected across source text; resolve manually before publishing.'
    };
  }

  if (best.score >= 0.5 && best.numberMatch) {
    return {
      status: 'SOURCE_OVERLAP_FOUND',
      supportingSourceId: best.source.id,
      supportingSourceUrl: best.source.url,
      evidenceExcerpt: best.sentence.slice(0, 360),
      resolutionNote: best.source.outdatedFlag
        ? 'Lexical/numeric overlap found (NOT independent verification); source publication date is >24 months old.'
        : 'Lexical/numeric overlap found with retrieved source excerpt (NOT independent factual verification).'
    };
  }

  return {
    status: 'INSUFFICIENT_EVIDENCE',
    supportingSourceId: best.score >= 0.28 ? best.source.id : null,
    supportingSourceUrl: best.score >= 0.28 ? best.source.url : null,
    evidenceExcerpt: best.score >= 0.28 ? best.sentence.slice(0, 360) : null,
    resolutionNote:
      best.score >= 0.28
        ? 'Partial lexical overlap only; insufficient evidence to treat as supported.'
        : 'Insufficient lexical overlap with retrieved research excerpts.'
  };
}

export async function runScriptClaimVerification(options: {
  repo: StorageRepository;
  projectId: string;
  scriptVersion: ScriptVersionRecord;
  researchSessionId: string | null;
  sources: ResearchSourceRecord[];
  explicitClaims?: Array<{ claimText: string; citedSourceUrl?: string | null }>;
}): Promise<ClaimVerificationRecord[]> {
  const claims = extractClaimsFromScript(options.scriptVersion, options.explicitClaims);
  const rows = claims.map((claim) => {
    const verdict = verifyClaimAgainstSources(claim.claimText, options.sources);
    return {
      researchSessionId: options.researchSessionId,
      claimText: claim.claimText,
      supportingSourceId: verdict.supportingSourceId,
      supportingSourceUrl: verdict.supportingSourceUrl ?? claim.citedSourceUrl ?? null,
      status: verdict.status,
      evidenceExcerpt: verdict.evidenceExcerpt,
      verificationMethod: 'deterministic_source_overlap_not_independent_verification',
      resolutionNote: verdict.resolutionNote
    };
  });

  return options.repo.replaceClaimVerifications(options.projectId, options.scriptVersion.id, rows);
}

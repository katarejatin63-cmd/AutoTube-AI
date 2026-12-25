import type {
  ChannelMemoryRecord,
  TopicIdeaRecord,
  TopicSimilarityCheckResult,
  TopicSimilarityMatch
} from '@autotube/shared';

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'from',
  'with',
  'by',
  'is',
  'are',
  'was',
  'were',
  'how',
  'what',
  'why',
  'when',
  'which',
  'about',
  'into',
  'your',
  'you',
  'explained',
  'video',
  'ka',
  'ki',
  'ke',
  'ko',
  'me',
  'se',
  'par',
  'aur',
  'kya',
  'kaise',
  'kyon',
  'hai',
  'hain'
]);

export interface SemanticEmbeddingAdapter {
  readonly status: 'NOT_CONFIGURED' | 'READY';
  computeEmbedding(text: string): Promise<number[] | null>;
}

export class UnconfiguredSemanticAdapter implements SemanticEmbeddingAdapter {
  public readonly status = 'NOT_CONFIGURED' as const;

  async computeEmbedding(_text: string): Promise<number[] | null> {
    return null;
  }
}

export function normalizeTopic(raw: string): string {
  const cleaned = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter((token) => token.length > 0 && !STOPWORDS.has(token));
  if (tokens.length === 0) {
    return cleaned;
  }
  return Array.from(new Set(tokens)).sort().join(' ');
}

function buildTrigrams(text: string): Set<string> {
  const padded = ` ${text} `;
  const set = new Set<string>();
  if (padded.length < 3) {
    set.add(padded);
    return set;
  }
  for (let i = 0; i <= padded.length - 3; i++) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

export function computeLexicalSimilarity(normalizedA: string, normalizedB: string): {
  score: number;
  matchedTerms: string[];
} {
  if (!normalizedA || !normalizedB) {
    return { score: 0, matchedTerms: [] };
  }
  if (normalizedA === normalizedB) {
    return { score: 1, matchedTerms: normalizedA.split(' ') };
  }

  const tokensA = new Set(normalizedA.split(' ').filter(Boolean));
  const tokensB = new Set(normalizedB.split(' ').filter(Boolean));
  const matchedTerms: string[] = [];
  for (const t of tokensA) {
    if (tokensB.has(t)) {
      matchedTerms.push(t);
    }
  }
  const unionTokens = new Set([...tokensA, ...tokensB]);
  const tokenJaccard = unionTokens.size > 0 ? matchedTerms.length / unionTokens.size : 0;

  const triA = buildTrigrams(normalizedA);
  const triB = buildTrigrams(normalizedB);
  let sharedTri = 0;
  for (const tri of triA) {
    if (triB.has(tri)) sharedTri++;
  }
  const trigramDice = triA.size + triB.size > 0 ? (2 * sharedTri) / (triA.size + triB.size) : 0;

  const combined = Number((0.65 * tokenJaccard + 0.35 * trigramDice).toFixed(4));
  return { score: combined, matchedTerms };
}

export function analyzeTopicSimilarity(input: {
  candidateTopic: string;
  existingIdeas: TopicIdeaRecord[];
  channelMemories: ChannelMemoryRecord[];
  threshold?: number;
  semanticAdapter?: SemanticEmbeddingAdapter;
}): TopicSimilarityCheckResult {
  const threshold = input.threshold ?? 0.55;
  const normalizedCandidate = normalizeTopic(input.candidateTopic);
  const matches: TopicSimilarityMatch[] = [];

  for (const idea of input.existingIdeas) {
    const normalizedExisting = idea.normalizedTopic || normalizeTopic(idea.topic);
    const { score, matchedTerms } = computeLexicalSimilarity(normalizedCandidate, normalizedExisting);
    if (score >= 0.25) {
      matches.push({
        topicId: idea.id,
        sourceType: 'topic_history',
        existingTopic: idea.topic,
        normalizedExisting,
        similarityScore: score,
        matchedTerms,
        status: idea.status
      });
    }
  }

  const relevantMemoryCategories = new Set([
    'previous_topics',
    'approved_content',
    'published_video_history',
    'rejected_content'
  ]);

  for (const mem of input.channelMemories) {
    if (!relevantMemoryCategories.has(mem.category)) continue;
    const rawTopic =
      typeof mem.content.topic === 'string'
        ? mem.content.topic
        : typeof mem.content.title === 'string'
        ? mem.content.title
        : typeof mem.content.summary === 'string'
        ? mem.content.summary
        : '';
    if (!rawTopic) continue;
    const normalizedExisting = normalizeTopic(rawTopic);
    const { score, matchedTerms } = computeLexicalSimilarity(normalizedCandidate, normalizedExisting);
    if (score >= 0.25) {
      matches.push({
        topicId: mem.id,
        sourceType: 'channel_memory',
        existingTopic: rawTopic,
        normalizedExisting,
        similarityScore: score,
        matchedTerms,
        status: `${mem.category}:${mem.confirmationStatus}`
      });
    }
  }

  matches.sort((a, b) => b.similarityScore - a.similarityScore);

  const isNearDuplicate = matches.some((m) => m.similarityScore >= threshold);
  const repetitionFloor = Math.min(threshold, 0.4);
  const repetitionCount = matches.filter((m) => m.similarityScore >= repetitionFloor).length;

  return {
    candidateTopic: input.candidateTopic,
    normalizedCandidate,
    isNearDuplicate,
    excessiveRepetitionFlag: repetitionCount >= 2,
    repetitionCount,
    threshold,
    comparisonMethod: 'deterministic_lexical_similarity',
    semanticAdapterStatus: 'NOT_CONFIGURED',
    matches: matches.slice(0, 15)
  };
}

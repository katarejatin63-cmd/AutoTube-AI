import { z } from 'zod';

export const YOUTUBE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';

export const MIN_VIDEOS_FOR_STRATEGY_INSIGHT = 3;
export const MIN_VIEWS_FOR_COMPARISON = 50;

export const ANALYTICS_SYNC_STATES = [
  'QUEUED',
  'SYNCING',
  'COMPLETED',
  'PARTIAL',
  'BLOCKED',
  'FAILED'
] as const;
export type AnalyticsSyncState = (typeof ANALYTICS_SYNC_STATES)[number];

export const ANALYTICS_DATA_FRESHNESS = ['fresh', 'stale', 'unavailable', 'mock_fixture'] as const;
export type AnalyticsDataFreshness = (typeof ANALYTICS_DATA_FRESHNESS)[number];

export const ANALYTICS_VERIFICATION_STATUSES = [
  'verified_api',
  'unavailable_from_api',
  'insufficient_scope',
  'quota_exhausted',
  'mock_fixture'
] as const;
export type AnalyticsVerificationStatus = (typeof ANALYTICS_VERIFICATION_STATUSES)[number];

export const AnalyticsSyncRequestSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD').optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD').optional(),
  includeRetentionForVideoIds: z.array(z.string().trim().min(3).max(64)).max(10).default([]),
  incremental: z.boolean().default(true)
});
export type AnalyticsSyncRequest = z.infer<typeof AnalyticsSyncRequestSchema>;

export interface AnalyticsSyncJobRecord {
  id: string;
  userId: string;
  channelId: string;
  idempotencyKey: string;
  syncMode: 'manual' | 'scheduled' | 'incremental';
  state: AnalyticsSyncState;
  startDate: string;
  endDate: string;
  sourceApi: string;
  metricsRequested: string[];
  rowsSynced: number;
  quotaUnitsUsed: number;
  errorCode: string | null;
  errorMessage: string | null;
  retryCount: number;
  maxRetries: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelAnalyticsSnapshotRecord {
  id: string;
  userId: string;
  channelId: string;
  periodStart: string;
  periodEnd: string;
  sourceApi: string;
  views: number | null;
  estimatedMinutesWatched: number | null;
  averageViewDurationSec: number | null;
  subscribersGained: number | null;
  subscribersLost: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  impressions: number | null;
  impressionCtr: number | null;
  verificationStatus: AnalyticsVerificationStatus;
  dataFreshness: AnalyticsDataFreshness;
  rawMetadata: Record<string, unknown>;
  retrievedAt: string;
}

export interface RetentionPoint {
  elapsedVideoTimeRatio: number;
  audienceWatchRatio: number | null;
  relativeRetentionPerformance: number | null;
}

export interface VideoAnalyticsRecord {
  id: string;
  userId: string;
  channelId: string;
  youtubeVideoId: string;
  title: string;
  publishedAt: string | null;
  periodStart: string;
  periodEnd: string;
  sourceApi: string;
  views: number | null;
  estimatedMinutesWatched: number | null;
  averageViewDurationSec: number | null;
  audienceWatchRatioAvg: number | null;
  impressions: number | null;
  impressionCtr: number | null;
  subscribersGained: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  topicTag: string | null;
  language: string | null;
  format: string | null;
  verificationStatus: AnalyticsVerificationStatus;
  dataFreshness: AnalyticsDataFreshness;
  retentionCurve: RetentionPoint[];
  retrievedAt: string;
}

export interface AnalyticsMetricHistoryRecord {
  id: string;
  userId: string;
  channelId: string;
  youtubeVideoId: string | null;
  metricName: string;
  metricValue: number | null;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  sourceApi: string;
  verificationStatus: AnalyticsVerificationStatus;
  dataFreshness: AnalyticsDataFreshness;
  retrievedAt: string;
}

export interface AnalyticsInsightRecord {
  id: string;
  userId: string;
  channelId: string;
  insightType: 'topic_performance' | 'publishing_consistency' | 'format_comparison' | 'language_comparison' | 'trend_pattern' | 'improvement_opportunity';
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  sampleSize: number;
  confidenceLabel: 'insufficient_sample' | 'low' | 'moderate';
  isDeterministic: boolean;
  suggestedTopic: string | null;
  correlationWarning: string;
  confirmedByOwner: boolean;
  status: 'proposed' | 'confirmed' | 'dismissed';
  createdAt: string;
  updatedAt: string;
}

export interface AnalyticsReportRecord {
  id: string;
  userId: string;
  channelId: string;
  reportType: string;
  periodStart: string;
  periodEnd: string;
  summary: Record<string, unknown>;
  isDeterministic: boolean;
  sourceNote: string;
  createdAt: string;
}

export interface AnalyticsDashboardSummary {
  channelId: string;
  connectionStatus: string;
  hasAnalyticsScope: boolean;
  hasReadonlyScope: boolean;
  latestSnapshot: ChannelAnalyticsSnapshotRecord | null;
  snapshots: ChannelAnalyticsSnapshotRecord[];
  videos: VideoAnalyticsRecord[];
  dailyHistory: AnalyticsMetricHistoryRecord[];
  insights: AnalyticsInsightRecord[];
  reports: AnalyticsReportRecord[];
  syncJobs: AnalyticsSyncJobRecord[];
  lastSuccessfulSyncAt: string | null;
  dataFreshness: AnalyticsDataFreshness;
  unavailableMetricsNote: string;
  contentBreakdown: {
    topTopics: Array<{ topic: string; videos: number; avgViews: number | null; totalViews: number }>;
    byFormat: Array<{ format: string; videos: number; avgViews: number | null }>;
    byLanguage: Array<{ language: string; videos: number; avgViews: number | null }>;
  };
}

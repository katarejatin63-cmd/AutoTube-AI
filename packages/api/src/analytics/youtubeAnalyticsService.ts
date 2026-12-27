import {
  MIN_VIDEOS_FOR_STRATEGY_INSIGHT,
  YOUTUBE_ANALYTICS_SCOPE,
  YOUTUBE_READONLY_SCOPE,
  type AnalyticsDashboardSummary,
  type AnalyticsDataFreshness,
  type AnalyticsInsightRecord,
  type AnalyticsSyncJobRecord,
  type AnalyticsSyncRequest,
  type RetentionPoint
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import { GoogleYouTubeService, OAuthServiceError, type FetchLike } from '../integrations/googleYouTubeService.js';
import type { StructuredLogger } from '../security/logger.js';
import { safeRecordSecurityEvent } from '../security/shield.js';

const YOUTUBE_ANALYTICS_REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';
const YOUTUBE_DATA_CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels';
const YOUTUBE_DATA_PLAYLIST_ITEMS_URL = 'https://www.googleapis.com/youtube/v3/playlistItems';
const YOUTUBE_DATA_VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';

function formatYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function computeFreshness(isoTimestamp: string | null): AnalyticsDataFreshness {
  if (!isoTimestamp) return 'unavailable';
  const ageMs = Date.now() - Date.parse(isoTimestamp);
  return ageMs <= 24 * 3600_000 ? 'fresh' : 'stale';
}

function parseReportRows(body: {
  columnHeaders?: Array<{ name: string }>;
  rows?: Array<Array<string | number>>;
}): Array<Record<string, string | number>> {
  const headers = body.columnHeaders ?? [];
  const rows = body.rows ?? [];
  return rows.map((r) => {
    const out: Record<string, string | number> = {};
    headers.forEach((h, i) => {
      out[h.name] = r[i] ?? '';
    });
    return out;
  });
}

export class YouTubeAnalyticsService {
  private readonly repo: StorageRepository;
  private readonly youtubeService: GoogleYouTubeService;
  private readonly logger: StructuredLogger;
  private readonly fetchImpl: FetchLike;

  constructor(params: {
    repo: StorageRepository;
    youtubeService: GoogleYouTubeService;
    logger: StructuredLogger;
    fetchImpl?: FetchLike;
  }) {
    this.repo = params.repo;
    this.youtubeService = params.youtubeService;
    this.logger = params.logger;
    this.fetchImpl = params.fetchImpl ?? fetch;
  }

  async syncChannelAnalytics(params: {
    userId: string;
    channelId: string;
    request: AnalyticsSyncRequest;
    syncMode?: 'manual' | 'scheduled' | 'incremental';
    isMockFixture?: boolean;
  }): Promise<{ syncJob: AnalyticsSyncJobRecord; deduplicated: boolean; summary: AnalyticsDashboardSummary }> {
    const channel = await this.repo.getChannelById(params.userId, params.channelId);
    if (!channel) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }

    const endDate = params.request.endDate ?? formatYmd(new Date());
    const defaultStart = new Date(Date.now() - 28 * 24 * 3600_000);
    const startDate = params.request.startDate ?? formatYmd(defaultStart);
    const idempotencyKey = `yt-analytics-${channel.id}-${startDate}-${endDate}-${params.syncMode ?? 'manual'}`;

    const metricsRequested = [
      'views',
      'estimatedMinutesWatched',
      'averageViewDuration',
      'subscribersGained',
      'subscribersLost',
      'likes',
      'comments',
      'shares'
    ];

    const { job, created } = await this.repo.createOrGetAnalyticsSyncJob({
      userId: params.userId,
      channelId: channel.id,
      idempotencyKey,
      syncMode: params.syncMode ?? 'manual',
      state: 'SYNCING',
      startDate,
      endDate,
      sourceApi: 'youtube_analytics_v2',
      metricsRequested
    });

    if (!created && job.state === 'COMPLETED') {
      const summary = await this.getDashboardSummary(params.userId, channel.id);
      return { syncJob: job, deduplicated: true, summary };
    }

    // Check YouTube OAuth + yt-analytics.readonly scope honestly
    if (!channel.grantedScopes.includes(YOUTUBE_ANALYTICS_SCOPE)) {
      const blocked = (await this.repo.finishAnalyticsSyncJob(job.id, {
        state: 'BLOCKED',
        rowsSynced: 0,
        quotaUnitsUsed: 0,
        errorCode: 'MISSING_ANALYTICS_SCOPE',
        errorMessage: `REQUIRES_AUTHORIZATION: Grant ${YOUTUBE_ANALYTICS_SCOPE} via Google OAuth to retrieve YouTube Analytics API v2 reports.`
      }))!;
      const summary = await this.getDashboardSummary(params.userId, channel.id);
      return { syncJob: blocked, deduplicated: false, summary };
    }

    let accessToken: string;
    try {
      const auth = await this.youtubeService.getAuthorizedAccessToken(
        params.userId,
        channel.id,
        YOUTUBE_ANALYTICS_SCOPE
      );
      accessToken = auth.accessToken;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authorization failed';
      const code = err instanceof OAuthServiceError ? err.code : 'REQUIRES_AUTHORIZATION';
      const blocked = (await this.repo.finishAnalyticsSyncJob(job.id, {
        state: 'BLOCKED',
        rowsSynced: 0,
        quotaUnitsUsed: 0,
        errorCode: code,
        errorMessage: msg
      }))!;
      const summary = await this.getDashboardSummary(params.userId, channel.id);
      return { syncJob: blocked, deduplicated: false, summary };
    }

    let quotaUnitsUsed = 0;
    let rowsSynced = 0;
    const verificationStatus = params.isMockFixture ? 'mock_fixture' : 'verified_api';
    const dataFreshness: AnalyticsDataFreshness = params.isMockFixture ? 'mock_fixture' : 'fresh';

    try {
      await this.youtubeService.assertQuotaAvailable(2, 0);

      // 1. Official YouTube Analytics API v2: Channel Overview Metrics
      const chUrl = new URL(YOUTUBE_ANALYTICS_REPORTS_URL);
      chUrl.searchParams.set('ids', 'channel==MINE');
      chUrl.searchParams.set('startDate', startDate);
      chUrl.searchParams.set('endDate', endDate);
      chUrl.searchParams.set('metrics', metricsRequested.join(','));
      const chRes = await this.fetchImpl(chUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` }
      });

      if (chRes.status === 429) {
        const blocked = (await this.repo.finishAnalyticsSyncJob(job.id, {
          state: 'BLOCKED',
          rowsSynced: 0,
          quotaUnitsUsed: 0,
          errorCode: 'QUOTA_EXHAUSTED',
          errorMessage: 'YouTube Analytics API quota exhausted (HTTP 429); sync paused safely.'
        }))!;
        return {
          syncJob: blocked,
          deduplicated: false,
          summary: await this.getDashboardSummary(params.userId, channel.id)
        };
      }
      if (!chRes.ok) {
        const failed = (await this.repo.finishAnalyticsSyncJob(job.id, {
          state: chRes.status === 401 || chRes.status === 403 ? 'BLOCKED' : 'FAILED',
          rowsSynced: 0,
          quotaUnitsUsed: 0,
          errorCode: `ANALYTICS_HTTP_${chRes.status}`,
          errorMessage: `YouTube Analytics API reports.query failed (HTTP ${chRes.status})`,
          incrementRetry: true
        }))!;
        return {
          syncJob: failed,
          deduplicated: false,
          summary: await this.getDashboardSummary(params.userId, channel.id)
        };
      }

      const chBody = (await chRes.json()) as {
        columnHeaders?: Array<{ name: string }>;
        rows?: Array<Array<string | number>>;
      };
      const chRows = parseReportRows(chBody);
      const firstRow = chRows[0] ?? {};

      // Targeted reports.query does NOT provide impressions/CTR consistently — record null honestly!
      await this.repo.upsertChannelAnalyticsSnapshot({
        userId: params.userId,
        channelId: channel.id,
        periodStart: startDate,
        periodEnd: endDate,
        sourceApi: 'youtube_analytics_v2',
        views: firstRow.views !== undefined ? Number(firstRow.views) : null,
        estimatedMinutesWatched: firstRow.estimatedMinutesWatched !== undefined ? Number(firstRow.estimatedMinutesWatched) : null,
        averageViewDurationSec: firstRow.averageViewDuration !== undefined ? Number(firstRow.averageViewDuration) : null,
        subscribersGained: firstRow.subscribersGained !== undefined ? Number(firstRow.subscribersGained) : null,
        subscribersLost: firstRow.subscribersLost !== undefined ? Number(firstRow.subscribersLost) : null,
        likes: firstRow.likes !== undefined ? Number(firstRow.likes) : null,
        comments: firstRow.comments !== undefined ? Number(firstRow.comments) : null,
        shares: firstRow.shares !== undefined ? Number(firstRow.shares) : null,
        impressions: null,
        impressionCtr: null,
        verificationStatus,
        dataFreshness,
        rawMetadata: {
          impressionsStatus: 'unavailable_from_reports_query_requires_reporting_api_reach_bulk'
        }
      });
      rowsSynced += 1;

      // 2. Daily series history (dimensions=day)
      const dayUrl = new URL(YOUTUBE_ANALYTICS_REPORTS_URL);
      dayUrl.searchParams.set('ids', 'channel==MINE');
      dayUrl.searchParams.set('startDate', startDate);
      dayUrl.searchParams.set('endDate', endDate);
      dayUrl.searchParams.set('dimensions', 'day');
      dayUrl.searchParams.set('metrics', 'views,estimatedMinutesWatched,subscribersGained');
      dayUrl.searchParams.set('sort', 'day');
      const dayRes = await this.fetchImpl(dayUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (dayRes.ok) {
        const dayBody = (await dayRes.json()) as {
          columnHeaders?: Array<{ name: string }>;
          rows?: Array<Array<string | number>>;
        };
        for (const row of parseReportRows(dayBody)) {
          const day = String(row.day ?? '');
          if (!day) continue;
          for (const metricName of ['views', 'estimatedMinutesWatched', 'subscribersGained']) {
            if (row[metricName] === undefined) continue;
            await this.repo.upsertAnalyticsMetricHistory({
              userId: params.userId,
              channelId: channel.id,
              metricName,
              metricValue: Number(row[metricName]),
              reportingPeriodStart: day,
              reportingPeriodEnd: day,
              sourceApi: 'youtube_analytics_v2',
              verificationStatus,
              dataFreshness
            });
            rowsSynced += 1;
          }
        }
      }

      // 3. Per-video analytics + Data API v3 metadata (titles/publishedAt)
      const vidUrl = new URL(YOUTUBE_ANALYTICS_REPORTS_URL);
      vidUrl.searchParams.set('ids', 'channel==MINE');
      vidUrl.searchParams.set('startDate', startDate);
      vidUrl.searchParams.set('endDate', endDate);
      vidUrl.searchParams.set('dimensions', 'video');
      vidUrl.searchParams.set('metrics', 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,likes,comments,shares');
      vidUrl.searchParams.set('sort', '-views');
      vidUrl.searchParams.set('maxResults', '25');
      const vidRes = await this.fetchImpl(vidUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` }
      });

      const videoRows = vidRes.ok
        ? parseReportRows(
            (await vidRes.json()) as {
              columnHeaders?: Array<{ name: string }>;
              rows?: Array<Array<string | number>>;
            }
          )
        : [];

      const videoMetaMap = new Map<string, { title: string; publishedAt: string | null; topicTag: string | null }>();
      const videoIds = videoRows.map((r) => String(r.video ?? '')).filter(Boolean);

      if (videoIds.length > 0 && channel.grantedScopes.includes(YOUTUBE_READONLY_SCOPE)) {
        await this.youtubeService.assertQuotaAvailable(1, 0);
        const metaRes = await this.fetchImpl(
          `${YOUTUBE_DATA_VIDEOS_URL}?part=snippet&id=${encodeURIComponent(videoIds.join(','))}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        await this.repo.recordApiQuotaUsage({
          provider: 'youtube_data_api_v3',
          operation: 'videos.list.analytics_meta',
          units: 1,
          channelProfileId: channel.id,
          httpStatus: metaRes.status
        });
        quotaUnitsUsed += 1;
        if (metaRes.ok) {
          const metaJson = (await metaRes.json()) as {
            items?: Array<{ id?: string; snippet?: { title?: string; publishedAt?: string; tags?: string[] } }>;
          };
          for (const item of metaJson.items ?? []) {
            if (item.id) {
              videoMetaMap.set(item.id, {
                title: item.snippet?.title ?? item.id,
                publishedAt: item.snippet?.publishedAt ?? null,
                topicTag: item.snippet?.tags?.[0] ?? null
              });
            }
          }
        }
      }

      // 4. Optional Audience Retention curve (requires elapsedVideoTimeRatio dimension!)
      const retentionTargets = new Set(params.request.includeRetentionForVideoIds ?? []);
      for (const row of videoRows) {
        const videoId = String(row.video ?? '');
        if (!videoId) continue;
        let retentionCurve: RetentionPoint[] = [];
        let watchRatioAvg: number | null = null;
        if (retentionTargets.has(videoId)) {
          const retUrl = new URL(YOUTUBE_ANALYTICS_REPORTS_URL);
          retUrl.searchParams.set('ids', 'channel==MINE');
          retUrl.searchParams.set('startDate', startDate);
          retUrl.searchParams.set('endDate', endDate);
          retUrl.searchParams.set('dimensions', 'elapsedVideoTimeRatio');
          retUrl.searchParams.set('metrics', 'audienceWatchRatio,relativeRetentionPerformance');
          retUrl.searchParams.set('filters', `video==${videoId}`);
          const retRes = await this.fetchImpl(retUrl.toString(), {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          if (retRes.ok) {
            const retBody = (await retRes.json()) as {
              columnHeaders?: Array<{ name: string }>;
              rows?: Array<Array<string | number>>;
            };
            retentionCurve = parseReportRows(retBody).map((rr) => ({
              elapsedVideoTimeRatio: Number(rr.elapsedVideoTimeRatio ?? 0),
              audienceWatchRatio: rr.audienceWatchRatio !== undefined ? Number(rr.audienceWatchRatio) : null,
              relativeRetentionPerformance:
                rr.relativeRetentionPerformance !== undefined ? Number(rr.relativeRetentionPerformance) : null
            }));
            const validRatios = retentionCurve.map((p) => p.audienceWatchRatio).filter((v): v is number => v !== null);
            if (validRatios.length > 0) {
              watchRatioAvg = Number((validRatios.reduce((a, b) => a + b, 0) / validRatios.length).toFixed(4));
            }
          }
        }
        const meta = videoMetaMap.get(videoId);
        await this.repo.upsertVideoAnalytics({
          userId: params.userId,
          channelId: channel.id,
          youtubeVideoId: videoId,
          title: meta?.title ?? videoId,
          publishedAt: meta?.publishedAt ?? null,
          periodStart: startDate,
          periodEnd: endDate,
          sourceApi: 'youtube_analytics_v2',
          views: row.views !== undefined ? Number(row.views) : null,
          estimatedMinutesWatched: row.estimatedMinutesWatched !== undefined ? Number(row.estimatedMinutesWatched) : null,
          averageViewDurationSec: row.averageViewDuration !== undefined ? Number(row.averageViewDuration) : null,
          audienceWatchRatioAvg: watchRatioAvg,
          impressions: null,
          impressionCtr: null,
          subscribersGained: row.subscribersGained !== undefined ? Number(row.subscribersGained) : null,
          likes: row.likes !== undefined ? Number(row.likes) : null,
          comments: row.comments !== undefined ? Number(row.comments) : null,
          shares: row.shares !== undefined ? Number(row.shares) : null,
          topicTag: meta?.topicTag ?? null,
          language: channel.language ?? null,
          format: channel.videoFormats?.[0] ?? null,
          verificationStatus,
          dataFreshness,
          retentionCurve
        });
        rowsSynced += 1;
      }

      const completed = (await this.repo.finishAnalyticsSyncJob(job.id, {
        state: 'COMPLETED',
        rowsSynced,
        quotaUnitsUsed
      }))!;

      await this.repo.createAnalyticsReport({
        userId: params.userId,
        channelId: channel.id,
        reportType: 'periodic_sync_summary',
        periodStart: startDate,
        periodEnd: endDate,
        summary: {
          rowsSynced,
          videosAnalyzed: videoRows.length,
          totalViews: firstRow.views !== undefined ? Number(firstRow.views) : null,
          estimatedMinutesWatched: firstRow.estimatedMinutesWatched !== undefined ? Number(firstRow.estimatedMinutesWatched) : null,
          impressionsAvailable: false,
          ctrAvailable: false
        },
        isDeterministic: true,
        sourceNote: 'Retrieved from official YouTube Analytics API v2 (reports.query) & Data API v3; impressions/CTR require separate bulk Reporting API reach reports.'
      });

      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'YOUTUBE_ANALYTICS_SYNC_COMPLETED',
        severity: 'info',
        source: 'youtube_analytics_service',
        ipAddress: null,
        details: { channelId: channel.id, rowsSynced, quotaUnitsUsed, startDate, endDate }
      });

      return {
        syncJob: completed,
        deduplicated: false,
        summary: await this.getDashboardSummary(params.userId, channel.id)
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analytics sync error';
      const code = err instanceof OAuthServiceError ? err.code : 'ANALYTICS_SYNC_ERROR';
      const failedState = code.includes('QUOTA') ? 'BLOCKED' : 'FAILED';
      const failed = (await this.repo.finishAnalyticsSyncJob(job.id, {
        state: failedState,
        rowsSynced,
        quotaUnitsUsed,
        errorCode: code,
        errorMessage: msg,
        incrementRetry: failedState === 'FAILED'
      }))!;
      return {
        syncJob: failed,
        deduplicated: false,
        summary: await this.getDashboardSummary(params.userId, channel.id)
      };
    }
  }

  /**
   * Produces deterministic, rule-based analytics insights strictly honoring minimum sample thresholds.
   * Never mislabels deterministic arithmetic as AI reasoning.
   */
  async generateDeterministicInsights(userId: string, channelId: string): Promise<AnalyticsInsightRecord[]> {
    const videos = await this.repo.listVideoAnalytics(userId, channelId);
    const created: AnalyticsInsightRecord[] = [];
    const warning =
      'Deterministic statistical summary (NOT AI reasoning). Correlation does not prove causation; no future views, revenue, or subscriber gains are guaranteed.';

    if (videos.length < MIN_VIDEOS_FOR_STRATEGY_INSIGHT) {
      const note = await this.repo.createAnalyticsInsight({
        userId,
        channelId,
        insightType: 'improvement_opportunity',
        title: 'Insufficient Sample Size for Strategy Shifts',
        summary: `Only ${videos.length} video(s) synced. AutoTube AI requires at least ${MIN_VIDEOS_FOR_STRATEGY_INSIGHT} verified videos before recommending topic or format changes.`,
        evidence: { videoCount: videos.length, minRequired: MIN_VIDEOS_FOR_STRATEGY_INSIGHT },
        sampleSize: videos.length,
        confidenceLabel: 'insufficient_sample',
        isDeterministic: true,
        suggestedTopic: null,
        correlationWarning: warning
      });
      created.push(note);
      return created;
    }

    const byTopic = new Map<string, number[]>();
    for (const v of videos) {
      if (v.views === null) continue;
      const t = v.topicTag ?? 'untagged';
      byTopic.set(t, [...(byTopic.get(t) ?? []), v.views]);
    }
    const topicRank = Array.from(byTopic.entries())
      .map(([topic, arr]) => ({
        topic,
        count: arr.length,
        avgViews: Math.round(arr.reduce((a, b) => a + b, 0) / arr.length)
      }))
      .sort((a, b) => b.avgViews - a.avgViews);

    if (topicRank.length > 0) {
      const top = topicRank[0]!;
      const bottom = topicRank[topicRank.length - 1]!;
      created.push(
        await this.repo.createAnalyticsInsight({
          userId,
          channelId,
          insightType: 'topic_performance',
          title: `Top Observed Topic: ${top.topic} (Deterministic)`,
          summary: `Across ${videos.length} synced videos, "${top.topic}" averaged ${top.avgViews} views (${top.count} video(s)) compared to "${bottom.topic}" at ${bottom.avgViews} views (${bottom.count} video(s)).`,
          evidence: { topicRank },
          sampleSize: videos.length,
          confidenceLabel: videos.length >= 6 ? 'moderate' : 'low',
          isDeterministic: true,
          suggestedTopic: top.topic !== 'untagged' ? `${top.topic} — deep dive follow-up` : null,
          correlationWarning: warning
        })
      );
    }

    const withDuration = videos.filter((v) => v.averageViewDurationSec !== null);
    if (withDuration.length >= MIN_VIDEOS_FOR_STRATEGY_INSIGHT) {
      const avgDur = Math.round(
        withDuration.reduce((sum, v) => sum + (v.averageViewDurationSec ?? 0), 0) / withDuration.length
      );
      created.push(
        await this.repo.createAnalyticsInsight({
          userId,
          channelId,
          insightType: 'trend_pattern',
          title: `Average View Duration Baseline: ${avgDur}s`,
          summary: `Observed average view duration across ${withDuration.length} videos is ${avgDur} seconds. Monitor retention drop-off points once elapsedVideoTimeRatio curves are synced.`,
          evidence: { avgViewDurationSec: avgDur, sampleCount: withDuration.length },
          sampleSize: withDuration.length,
          confidenceLabel: 'low',
          isDeterministic: true,
          suggestedTopic: null,
          correlationWarning: warning
        })
      );
    }

    return created;
  }

  async getDashboardSummary(userId: string, channelId: string): Promise<AnalyticsDashboardSummary> {
    const channel = await this.repo.getChannelById(userId, channelId);
    if (!channel) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }
    const [snapshots, videos, dailyHistory, insights, reports, syncJobs] = await Promise.all([
      this.repo.listChannelAnalyticsSnapshots(userId, channelId, 30),
      this.repo.listVideoAnalytics(userId, channelId),
      this.repo.listAnalyticsMetricHistory(userId, channelId, 120),
      this.repo.listAnalyticsInsights(userId, channelId),
      this.repo.listAnalyticsReports(userId, channelId, 20),
      this.repo.listAnalyticsSyncJobs(userId, channelId, 25)
    ]);

    const latestSnapshot = snapshots[0] ?? null;
    const lastCompleted = syncJobs.find((j) => j.state === 'COMPLETED') ?? null;

    const topicAgg = new Map<string, { videos: number; viewsSum: number; viewsCount: number }>();
    const fmtAgg = new Map<string, { videos: number; viewsSum: number; viewsCount: number }>();
    const langAgg = new Map<string, { videos: number; viewsSum: number; viewsCount: number }>();

    for (const v of videos) {
      const t = v.topicTag ?? 'untagged';
      const f = v.format ?? 'unknown';
      const l = v.language ?? 'unknown';
      for (const [map, key] of [
        [topicAgg, t],
        [fmtAgg, f],
        [langAgg, l]
      ] as const) {
        const cur = map.get(key) ?? { videos: 0, viewsSum: 0, viewsCount: 0 };
        cur.videos++;
        if (v.views !== null) {
          cur.viewsSum += v.views;
          cur.viewsCount++;
        }
        map.set(key, cur);
      }
    }

    return {
      channelId,
      connectionStatus: channel.connectionStatus,
      hasAnalyticsScope: channel.grantedScopes.includes(YOUTUBE_ANALYTICS_SCOPE),
      hasReadonlyScope: channel.grantedScopes.includes(YOUTUBE_READONLY_SCOPE),
      latestSnapshot,
      snapshots,
      videos,
      dailyHistory,
      insights,
      reports,
      syncJobs,
      lastSuccessfulSyncAt: lastCompleted?.finishedAt ?? latestSnapshot?.retrievedAt ?? null,
      dataFreshness: latestSnapshot?.dataFreshness === 'mock_fixture'
        ? 'mock_fixture'
        : computeFreshness(latestSnapshot?.retrievedAt ?? null),
      unavailableMetricsNote:
        'Impressions and thumbnail CTR are returned as null ("unavailable_from_api") when using targeted YouTube Analytics reports.query; bulk reach reports require YouTube Reporting API.',
      contentBreakdown: {
        topTopics: Array.from(topicAgg.entries())
          .map(([topic, s]) => ({
            topic,
            videos: s.videos,
            avgViews: s.viewsCount > 0 ? Math.round(s.viewsSum / s.viewsCount) : null,
            totalViews: s.viewsSum
          }))
          .sort((a, b) => (b.avgViews ?? -1) - (a.avgViews ?? -1)),
        byFormat: Array.from(fmtAgg.entries()).map(([format, s]) => ({
          format,
          videos: s.videos,
          avgViews: s.viewsCount > 0 ? Math.round(s.viewsSum / s.viewsCount) : null
        })),
        byLanguage: Array.from(langAgg.entries()).map(([language, s]) => ({
          language,
          videos: s.videos,
          avgViews: s.viewsCount > 0 ? Math.round(s.viewsSum / s.viewsCount) : null
        }))
      }
    };
  }

  // Silence unused lint for constants reserved for extended Data API sync paths
  static readonly ENDPOINTS = {
    YOUTUBE_DATA_CHANNELS_URL,
    YOUTUBE_DATA_PLAYLIST_ITEMS_URL,
    YOUTUBE_DATA_VIDEOS_URL,
    YOUTUBE_ANALYTICS_REPORTS_URL
  };
}

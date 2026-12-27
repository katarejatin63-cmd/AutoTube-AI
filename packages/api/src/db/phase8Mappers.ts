import type {
  AnalyticsDataFreshness,
  AnalyticsInsightRecord,
  AnalyticsMetricHistoryRecord,
  AnalyticsReportRecord,
  AnalyticsSyncJobRecord,
  AnalyticsSyncState,
  AnalyticsVerificationStatus,
  ChannelAnalyticsSnapshotRecord,
  CredentialHistoryRecord,
  IntegrationCategory,
  IntegrationConnectionState,
  IntegrationPricingClassification,
  IntegrationSecretKind,
  ProviderSelectionPolicyRecord,
  ProviderSwitchEventRecord,
  RetentionPoint,
  StoredCredentialSummary,
  VideoAnalyticsRecord
} from '@autotube/shared';
import { parseJsonColumn } from './mappers.js';

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function mapAnalyticsSyncJobRow(row: Record<string, unknown>): AnalyticsSyncJobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    idempotencyKey: String(row.idempotency_key),
    syncMode: String(row.sync_mode) as AnalyticsSyncJobRecord['syncMode'],
    state: String(row.state) as AnalyticsSyncState,
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    sourceApi: String(row.source_api),
    metricsRequested: parseJsonColumn<string[]>(row.metrics_requested_json, []),
    rowsSynced: Number(row.rows_synced ?? 0),
    quotaUnitsUsed: Number(row.quota_units_used ?? 0),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    retryCount: Number(row.retry_count ?? 0),
    maxRetries: Number(row.max_retries ?? 3),
    startedAt: row.started_at ? iso(row.started_at) : null,
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

export function mapChannelAnalyticsSnapshotRow(row: Record<string, unknown>): ChannelAnalyticsSnapshotRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    sourceApi: String(row.source_api),
    views: numOrNull(row.views),
    estimatedMinutesWatched: numOrNull(row.estimated_minutes_watched),
    averageViewDurationSec: numOrNull(row.average_view_duration_sec),
    subscribersGained: numOrNull(row.subscribers_gained),
    subscribersLost: numOrNull(row.subscribers_lost),
    likes: numOrNull(row.likes),
    comments: numOrNull(row.comments),
    shares: numOrNull(row.shares),
    impressions: numOrNull(row.impressions),
    impressionCtr: numOrNull(row.impression_ctr),
    verificationStatus: String(row.verification_status) as AnalyticsVerificationStatus,
    dataFreshness: String(row.data_freshness) as AnalyticsDataFreshness,
    rawMetadata: parseJsonColumn<Record<string, unknown>>(row.raw_metadata_json, {}),
    retrievedAt: iso(row.retrieved_at)
  };
}

export function mapVideoAnalyticsRow(row: Record<string, unknown>): VideoAnalyticsRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    youtubeVideoId: String(row.youtube_video_id),
    title: String(row.title),
    publishedAt: row.published_at ? iso(row.published_at) : null,
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    sourceApi: String(row.source_api),
    views: numOrNull(row.views),
    estimatedMinutesWatched: numOrNull(row.estimated_minutes_watched),
    averageViewDurationSec: numOrNull(row.average_view_duration_sec),
    audienceWatchRatioAvg: numOrNull(row.audience_watch_ratio_avg),
    impressions: numOrNull(row.impressions),
    impressionCtr: numOrNull(row.impression_ctr),
    subscribersGained: numOrNull(row.subscribers_gained),
    likes: numOrNull(row.likes),
    comments: numOrNull(row.comments),
    shares: numOrNull(row.shares),
    topicTag: row.topic_tag ? String(row.topic_tag) : null,
    language: row.language ? String(row.language) : null,
    format: row.format ? String(row.format) : null,
    verificationStatus: String(row.verification_status) as AnalyticsVerificationStatus,
    dataFreshness: String(row.data_freshness) as AnalyticsDataFreshness,
    retentionCurve: parseJsonColumn<RetentionPoint[]>(row.retention_curve_json, []),
    retrievedAt: iso(row.retrieved_at)
  };
}

export function mapAnalyticsMetricHistoryRow(row: Record<string, unknown>): AnalyticsMetricHistoryRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    youtubeVideoId: row.youtube_video_id ? String(row.youtube_video_id) || null : null,
    metricName: String(row.metric_name),
    metricValue: numOrNull(row.metric_value),
    reportingPeriodStart: String(row.reporting_period_start),
    reportingPeriodEnd: String(row.reporting_period_end),
    sourceApi: String(row.source_api),
    verificationStatus: String(row.verification_status) as AnalyticsVerificationStatus,
    dataFreshness: String(row.data_freshness) as AnalyticsDataFreshness,
    retrievedAt: iso(row.retrieved_at)
  };
}

export function mapAnalyticsInsightRow(row: Record<string, unknown>): AnalyticsInsightRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    insightType: String(row.insight_type) as AnalyticsInsightRecord['insightType'],
    title: String(row.title),
    summary: String(row.summary),
    evidence: parseJsonColumn<Record<string, unknown>>(row.evidence_json, {}),
    sampleSize: Number(row.sample_size ?? 0),
    confidenceLabel: String(row.confidence_label) as AnalyticsInsightRecord['confidenceLabel'],
    isDeterministic: Boolean(row.is_deterministic),
    suggestedTopic: row.suggested_topic ? String(row.suggested_topic) : null,
    correlationWarning: String(row.correlation_warning),
    confirmedByOwner: Boolean(row.confirmed_by_owner),
    status: String(row.status) as AnalyticsInsightRecord['status'],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

export function mapAnalyticsReportRow(row: Record<string, unknown>): AnalyticsReportRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    reportType: String(row.report_type),
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    summary: parseJsonColumn<Record<string, unknown>>(row.summary_json, {}),
    isDeterministic: Boolean(row.is_deterministic),
    sourceNote: String(row.source_note),
    createdAt: iso(row.created_at)
  };
}

export function mapStoredCredentialSummaryRow(row: Record<string, unknown>): StoredCredentialSummary {
  return {
    id: String(row.id),
    integrationId: String(row.integration_id),
    category: String(row.category) as IntegrationCategory,
    providerName: String(row.provider_name),
    secretKind: String(row.secret_kind) as IntegrationSecretKind,
    maskedIdentifier: String(row.masked_identifier),
    lastFour: row.last_four ? String(row.last_four) : null,
    keyVersion: String(row.key_version ?? 'v1'),
    versionNumber: Number(row.version_number ?? 1),
    expiresAt: row.expires_at ? iso(row.expires_at) : null,
    rotationReminderAt: row.rotation_reminder_at ? iso(row.rotation_reminder_at) : null,
    healthState: String(row.health_state) as IntegrationConnectionState,
    lastVerifiedAt: row.last_verified_at ? iso(row.last_verified_at) : null,
    lastSuccessfulOpAt: row.last_successful_op_at ? iso(row.last_successful_op_at) : null,
    lastFailureAt: row.last_failure_at ? iso(row.last_failure_at) : null,
    lastErrorCategory: row.last_error_category ? String(row.last_error_category) : null,
    lastErrorMessage: row.last_error_message ? String(row.last_error_message) : null,
    quotaState: String(row.quota_state ?? 'unknown'),
    pricingClassification: String(row.pricing_classification) as IntegrationPricingClassification,
    ownerAuthorized: Boolean(row.owner_authorized),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

export function mapCredentialHistoryRow(row: Record<string, unknown>): CredentialHistoryRecord {
  return {
    id: String(row.id),
    integrationId: String(row.integration_id),
    action: String(row.action),
    actor: String(row.actor),
    keyVersion: row.key_version ? String(row.key_version) : null,
    maskedIdentifier: row.masked_identifier ? String(row.masked_identifier) : null,
    healthState: row.health_state ? (String(row.health_state) as IntegrationConnectionState) : null,
    note: row.note ? String(row.note) : null,
    createdAt: iso(row.created_at)
  };
}

export function mapProviderSelectionPolicyRow(row: Record<string, unknown>): ProviderSelectionPolicyRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    featureKey: String(row.feature_key),
    primaryProviderId: row.primary_provider_id ? String(row.primary_provider_id) : null,
    backupProviders: parseJsonColumn<string[]>(row.backup_providers_json, []),
    allowedProviders: parseJsonColumn<string[]>(row.allowed_providers_json, []),
    priorityOrder: parseJsonColumn<string[]>(row.priority_order_json, []),
    automaticFailover: Boolean(row.automatic_failover),
    maxRetries: Number(row.max_retries ?? 2),
    quotaLimit: numOrNull(row.quota_limit),
    privacyRequirement: String(row.privacy_requirement ?? 'zero_external_data') as ProviderSelectionPolicyRecord['privacyRequirement'],
    activeProviderId: row.active_provider_id ? String(row.active_provider_id) : null,
    updatedAt: iso(row.updated_at)
  };
}

export function mapProviderSwitchEventRow(row: Record<string, unknown>): ProviderSwitchEventRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    featureKey: String(row.feature_key),
    previousProviderId: row.previous_provider_id ? String(row.previous_provider_id) : null,
    newProviderId: row.new_provider_id ? String(row.new_provider_id) : null,
    reason: String(row.reason),
    costClassification: String(row.cost_classification) as IntegrationPricingClassification,
    authorizationDecision: String(row.authorization_decision),
    result: String(row.result),
    createdAt: iso(row.created_at)
  };
}

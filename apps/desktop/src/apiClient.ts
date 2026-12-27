import {
  classifyNetworkError,
  evaluateHealthPayload,
  validateCloudApiUrl,
  type ActiveSessionSummary,
  type AiProviderStatus,
  type CloudHealthDiagnostics,
  AiUsageRecord,
  AnalyticsDashboardSummary,
  AnalyticsInsightRecord,
  AnalyticsReportRecord,
  AnalyticsSyncJobRecord,
  AnalyticsSyncRequest,
  AutopilotPolicy,
  ChannelConfigInput,
  ChannelMemoryRecord,
  ChannelRecord,
  ClaimVerificationRecord,
  CloudSecurityChecklistItem,
  ConsentAcceptanceInput,
  ContentCandidateRecord,
  ContentCandidateStatus,
  CredentialAccessAuditRecord,
  CredentialHistoryRecord,
  DashboardOverviewResponse,
  DataDeletionCategory,
  DataDeletionResult,
  FeatureDependencyDefinition,
  GenerationHistoryRecord,
  HealthStatusResponse,
  InfrastructureSecretStatus,
  IntegrationCatalogueEntry,
  MediaAssetRecord,
  MediaAssetType,
  MediaGenerationHistoryRecord,
  MediaJobRecord,
  MediaProviderDescriptor,
  MediaValidationReport,
  MemoryCategory,
  MemoryConfirmationStatus,
  NetworkProtectionPolicyInput,
  NetworkProtectionPolicyRecord,
  PrivacyInventorySummary,
  ProviderSelectionPolicyInput,
  ProviderSelectionPolicyRecord,
  ProviderSwitchEventRecord,
  RenderFormat,
  RenderJobRecord,
  RenderProfileName,
  RenderProfileSpec,
  RenderTransition,
  ResearchSessionRecord,
  RetentionPoint,
  SceneMotion,
  ScriptSection,
  ScriptVersionRecord,
  SecurityEmergencyStateRecord,
  SecurityEventRecord,
  SecurityLayerStatus,
  SecurityThreatAlertRecord,
  SkillCategory,
  SkillExecutionRecord,
  SkillRecord,
  StorageUsageSummary,
  StoreCredentialInput,
  StoredCredentialSummary,
  StoryboardRecord,
  SubtitleFormat,
  SubtitleStylePreset,
  SubtitleValidationReport,
  TaskRecord,
  TopicIdeaRecord,
  TopicIdeaStatus,
  TopicSimilarityCheckResult,
  UploadJobState,
  UploadPreconditionReport,
  UserConsentRecord,
  UserSummary,
  VideoFormat,
  VideoProjectRecord,
  WorkerHeartbeatRecord,
  YoutubeMetadataInput,
  YoutubePublicationScheduleRecord,
  YoutubeQuotaSummary,
  YoutubeUploadAttemptRecord,
  YoutubeUploadEventRecord,
  YoutubeUploadJobRecord
} from '@autotube/shared';

const BROWSER_API_URL_KEY = 'autotube.apiBaseUrl';
const BROWSER_TOKEN_KEY = 'autotube.sessionToken';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function getDesktopConfig() {
  if (window.autotubeDesktop) {
    return window.autotubeDesktop.getConfig();
  }
  const saved = localStorage.getItem(BROWSER_API_URL_KEY) ?? '';
  const allowLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const check = validateCloudApiUrl(saved, { allowInsecureLocalhost: allowLocal });
  return {
    apiBaseUrl: check.valid && check.normalizedUrl ? check.normalizedUrl : '',
    configured: Boolean(check.valid && check.normalizedUrl),
    allowInsecureLocalhost: allowLocal,
    hasToken: Boolean(localStorage.getItem(BROWSER_TOKEN_KEY)),
    keyringAvailable: false,
    onboardingCompleted: Boolean(check.valid && check.normalizedUrl),
    lastVerifiedAt: null,
    lastApiVersion: null
  };
}

export async function getApiBaseUrl(): Promise<string> {
  const cfg = await getDesktopConfig();
  return cfg.apiBaseUrl;
}

export async function setApiBaseUrl(url: string): Promise<{
  ok: boolean;
  apiBaseUrl: string;
  hostnameChanged: boolean;
  tokenCleared: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (window.autotubeDesktop) {
    return window.autotubeDesktop.saveApiUrl(url);
  }
  const allowLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const check = validateCloudApiUrl(url, { allowInsecureLocalhost: allowLocal });
  if (!check.valid || !check.normalizedUrl) {
    return {
      ok: false,
      apiBaseUrl: '',
      hostnameChanged: false,
      tokenCleared: false,
      errorCode: check.code ?? 'INVALID_CLOUD_URL',
      errorMessage: check.reason ?? 'Invalid Cloud API URL.'
    };
  }
  const prev = localStorage.getItem(BROWSER_API_URL_KEY) ?? '';
  let prevHost: string | null = null;
  try {
    prevHost = prev ? new URL(prev).hostname.toLowerCase() : null;
  } catch {
    prevHost = null;
  }
  const hostnameChanged = Boolean(prevHost && prevHost !== check.hostname);
  localStorage.setItem(BROWSER_API_URL_KEY, check.normalizedUrl);
  let tokenCleared = false;
  if (hostnameChanged) {
    localStorage.removeItem(BROWSER_TOKEN_KEY);
    tokenCleared = true;
  }
  return { ok: true, apiBaseUrl: check.normalizedUrl, hostnameChanged, tokenCleared };
}

export async function verifyCloudHealth(candidateUrl?: string): Promise<CloudHealthDiagnostics> {
  if (window.autotubeDesktop?.verifyHealth) {
    return window.autotubeDesktop.verifyHealth(candidateUrl);
  }
  const cfg = await getDesktopConfig();
  const target = candidateUrl && candidateUrl.trim().length > 0 ? candidateUrl : cfg.apiBaseUrl;
  const check = validateCloudApiUrl(target, { allowInsecureLocalhost: cfg.allowInsecureLocalhost });
  const checkedAt = new Date().toISOString();
  if (!check.valid || !check.normalizedUrl) {
    return {
      reachable: false,
      healthy: false,
      cloudApiState: check.code === 'API_NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion: null,
      service: null,
      checkedAt,
      correlationId: null,
      errorCode: check.code ?? 'INVALID_CLOUD_URL',
      errorMessage: check.reason ?? 'CLOUD API NOT CONFIGURED.'
    };
  }
  try {
    const res = await fetch(`${check.normalizedUrl}/api/health`, { method: 'GET', redirect: 'manual' });
    const data = await res.json().catch(() => null);
    return evaluateHealthPayload(data, res.status, res.headers.get('x-correlation-id'), checkedAt);
  } catch (err) {
    const classified = classifyNetworkError(err);
    return {
      reachable: false,
      healthy: false,
      cloudApiState: 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion: null,
      service: null,
      checkedAt,
      correlationId: null,
      errorCode: classified.code,
      errorMessage: classified.message
    };
  }
}

export async function saveSessionToken(token: string | null): Promise<void> {
  if (window.autotubeDesktop) {
    await window.autotubeDesktop.setToken(token);
    return;
  }
  if (token) {
    localStorage.setItem(BROWSER_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(BROWSER_TOKEN_KEY);
  }
}

async function request<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  includeAuth = true,
  extraHeaders?: Record<string, string>
): Promise<T> {
  if (window.autotubeDesktop) {
    const resp = await window.autotubeDesktop.apiRequest({
      method,
      path,
      body,
      includeAuth,
      headers: extraHeaders
    });
    if (!resp.ok) {
      const errObj = (resp.data ?? {}) as Record<string, unknown>;
      throw new ApiClientError(
        resp.status,
        String(resp.errorCode ?? errObj.error ?? 'API_ERROR'),
        String(resp.errorMessage ?? errObj.message ?? `Request failed (${resp.status || 'network error'})`),
        { ...errObj, correlationId: resp.correlationId ?? errObj.correlationId }
      );
    }
    return resp.data as T;
  }

  const base = await getApiBaseUrl();
  if (!base) {
    throw new ApiClientError(0, 'API_NOT_CONFIGURED', 'CLOUD API NOT CONFIGURED. Enter your deployed HTTPS AutoTube API URL.');
  }
  const token = localStorage.getItem(BROWSER_TOKEN_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extraHeaders ?? {})
  };
  if (includeAuth && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers,
      redirect: 'manual',
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (err) {
    const classified = classifyNetworkError(err);
    throw new ApiClientError(0, classified.code, classified.message);
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      String(data.error ?? 'API_ERROR'),
      String(data.message ?? `Request failed (${res.status})`),
      data
    );
  }
  return data as T;
}

export interface YoutubeOAuthConfigStatus {
  configured: boolean;
  redirectUri: string | null;
  requiredScopes: string[];
  uploadScope?: string;
  testingMode: boolean;
  livePublishingEnabled?: boolean;
  quota: YoutubeQuotaSummary & {
    dailyUnitsUsed: number;
    dailyUnitsLimit: number;
  };
}

export async function openExternalOAuthUrl(url: string): Promise<void> {
  if (window.autotubeDesktop) {
    await window.autotubeDesktop.openExternalOAuth(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function openOfficialProviderUrl(url: string): Promise<void> {
  if (window.autotubeDesktop?.openExternalPolicyUrl) {
    await window.autotubeDesktop.openExternalPolicyUrl(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export const apiClient = {
  async getHealth(): Promise<HealthStatusResponse> {
    const diag = await verifyCloudHealth();
    if (!diag.reachable || !diag.service) {
      throw new ApiClientError(0, diag.errorCode ?? 'API_UNAVAILABLE', diag.errorMessage ?? 'Cloud API unreachable');
    }
    return {
      status: diag.healthy ? 'ok' : 'degraded',
      service: diag.service,
      version: diag.apiVersion ?? 'unknown',
      database: {
        driver: diag.databaseDriver === 'postgres' ? 'postgres' : 'sqlite-dev',
        connected: diag.databaseState === 'CONNECTED',
        error: diag.databaseState === 'CONNECTED' ? null : diag.errorMessage
      },
      worker: {
        status: diag.workerState === 'CONNECTED' || diag.workerState === 'UNAVAILABLE' ? diag.workerState : 'UNKNOWN',
        activeCount: 0
      },
      scheduler: {
        status: diag.schedulerState === 'CONFIGURED' || diag.schedulerState === 'UNAVAILABLE' ? diag.schedulerState : 'UNKNOWN'
      },
      timestamp: diag.checkedAt
    };
  },

  getAuthStatus: () =>
    request<{ initialized: boolean; authenticated: boolean; user: UserSummary | null }>(
      'GET',
      '/api/v1/auth/status'
    ),

  bootstrapOwner: async (payload: {
    email: string;
    password: string;
    displayName?: string;
    bootstrapToken: string;
  }) => {
    const res = await request<{ token: string; expiresAt: string; user: UserSummary }>(
      'POST',
      '/api/v1/auth/bootstrap',
      { email: payload.email, password: payload.password, displayName: payload.displayName },
      false,
      { 'X-Bootstrap-Token': payload.bootstrapToken }
    );
    await saveSessionToken(res.token);
    return res;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await request<{ token: string; expiresAt: string; user: UserSummary }>(
      'POST',
      '/api/v1/auth/login',
      payload,
      false
    );
    await saveSessionToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      await request<{ ok: boolean }>('POST', '/api/v1/auth/logout');
    } finally {
      await saveSessionToken(null);
    }
  },

  getOverview: () => request<DashboardOverviewResponse>('GET', '/api/v1/overview'),

  listChannels: () => request<{ channels: ChannelRecord[] }>('GET', '/api/v1/channels'),
  createChannel: (payload: ChannelConfigInput) =>
    request<{ channel: ChannelRecord }>('POST', '/api/v1/channels', payload),
  updateChannel: (id: string, payload: Partial<ChannelConfigInput>) =>
    request<{ channel: ChannelRecord }>('PATCH', `/api/v1/channels/${id}`, payload),
  deleteChannel: (id: string) => request<{ ok: boolean }>('DELETE', `/api/v1/channels/${id}`),

  pauseAutomation: (channelId: string, reason: string) =>
    request<{ channel: ChannelRecord }>('POST', `/api/v1/channels/${channelId}/automation/pause`, { reason }),
  resumeAutomation: (channelId: string) =>
    request<{ channel: ChannelRecord }>('POST', `/api/v1/channels/${channelId}/automation/resume`, {}),

  listTasks: () => request<{ tasks: TaskRecord[] }>('GET', '/api/v1/tasks'),
  createTask: (payload: {
    channelId?: string | null;
    objective: string;
    triggerSource: 'manual' | 'scheduler' | 'system_probe' | 'synthetic_ffmpeg_test';
    idempotencyKey: string;
    resourceReqs?: { requiresFfmpeg: boolean; maxDurationSec: number };
  }) => request<{ task: TaskRecord; deduplicated: boolean }>('POST', '/api/v1/tasks', payload),
  cancelTask: (taskId: string) => request<{ task: TaskRecord }>('POST', `/api/v1/tasks/${taskId}/cancel`, {}),

  listWorkers: () => request<{ workers: WorkerHeartbeatRecord[] }>('GET', '/api/v1/workers'),
  listShieldEvents: (limit = 50) =>
    request<{
      shieldStatus: Record<string, string>;
      events: SecurityEventRecord[];
    }>('GET', `/api/v1/shield/events?limit=${limit}`),

  // Phase 9: AutoTube Shield Advanced Security Dashboard & Controls
  getShieldOverview: () =>
    request<{
      emergency: SecurityEmergencyStateRecord;
      layers: SecurityLayerStatus[];
      metrics: Record<string, number>;
      permissions: string[];
      recentAlerts: SecurityThreatAlertRecord[];
      recentEvents: SecurityEventRecord[];
      detectionDisclosure: string;
    }>('GET', '/api/v1/shield/overview'),

  getShieldNetwork: () =>
    request<{
      policy: NetworkProtectionPolicyRecord;
      metrics: {
        totalRequestsObserved: number;
        blockedIpRequests: number;
        blockedMethodRequests: number;
        rateLimitedRequests: number;
        suspiciousOriginHits: number;
        timedOutRequests: number;
        recentOrigins: Array<{ origin: string; blocked: boolean; count: number; lastSeenAt: string }>;
      } | null;
      layers: SecurityLayerStatus[];
      recentBlockedEvents: SecurityEventRecord[];
    }>('GET', '/api/v1/shield/network'),

  saveShieldNetworkPolicy: (payload: NetworkProtectionPolicyInput) =>
    request<{ policy: NetworkProtectionPolicyRecord }>('PUT', '/api/v1/shield/network/policy', payload),

  getShieldCredentials: () =>
    request<{
      credentials: StoredCredentialSummary[];
      accessAudits: CredentialAccessAuditRecord[];
      history: CredentialHistoryRecord[];
      keyStorageDisclosure: string;
    }>('GET', '/api/v1/shield/credentials'),

  getShieldSkills: () =>
    request<{
      skills: SkillRecord[];
      disabledExecutableCount: number;
      executionPolicy: string;
      executions: SkillExecutionRecord[];
      securityEvents: SecurityEventRecord[];
    }>('GET', '/api/v1/shield/skills'),

  getShieldWorkers: () =>
    request<{
      workers: WorkerHeartbeatRecord[];
      securityEvents: SecurityEventRecord[];
    }>('GET', '/api/v1/shield/workers'),

  listShieldSessions: () =>
    request<{ sessions: ActiveSessionSummary[] }>('GET', '/api/v1/shield/sessions'),

  revokeShieldSession: (sessionId: string) =>
    request<{ ok: boolean }>('POST', `/api/v1/shield/sessions/${encodeURIComponent(sessionId)}/revoke`, {}),

  revokeOtherShieldSessions: () =>
    request<{ ok: boolean; revokedCount: number }>('POST', '/api/v1/shield/sessions/revoke-others', {}),

  listShieldAlerts: () =>
    request<{ alerts: SecurityThreatAlertRecord[]; detectionMode: string }>('GET', '/api/v1/shield/alerts'),

  evaluateShieldAlerts: () =>
    request<{ alerts: SecurityThreatAlertRecord[]; evaluatedAt: string; detectionMode: string }>(
      'POST',
      '/api/v1/shield/alerts/evaluate',
      {}
    ),

  updateShieldAlertStatus: (alertId: string, status: 'open' | 'acknowledged' | 'resolved') =>
    request<{ alert: SecurityThreatAlertRecord }>(
      'POST',
      `/api/v1/shield/alerts/${encodeURIComponent(alertId)}/status`,
      { status }
    ),

  activateEmergencyMode: (payload: {
    reason: string;
    inProgressPolicy: 'checkpoint_and_pause' | 'cancel_queued';
  }) =>
    request<{ emergency: SecurityEmergencyStateRecord }>('POST', '/api/v1/shield/emergency/activate', payload),

  recoverEmergencyMode: (payload: { confirmPhrase: string; recoveryNote: string }) =>
    request<{ emergency: SecurityEmergencyStateRecord }>('POST', '/api/v1/shield/emergency/recover', payload),

  getShieldChecklist: () =>
    request<{ checklist: CloudSecurityChecklistItem[]; layers: SecurityLayerStatus[] }>(
      'GET',
      '/api/v1/shield/checklist'
    ),

  getYoutubeOAuthConfigStatus: () =>
    request<YoutubeOAuthConfigStatus>('GET', '/api/v1/youtube/oauth/config-status'),

  startYoutubeOAuth: (
    channelProfileId: string,
    forceConsent = false,
    includeUploadScope = false,
    includeAnalyticsScope = false
  ) =>
    request<{ authorizationUrl: string; expiresAt: string; requestedScopes?: string[] }>(
      'POST',
      '/api/v1/youtube/oauth/start',
      {
        channelProfileId,
        forceConsent,
        includeUploadScope,
        includeAnalyticsScope
      }
    ),

  verifyYoutubeChannel: (channelProfileId: string, forceRefresh = false) =>
    request<{
      channel: ChannelRecord;
      refreshedToken: boolean;
      quota: YoutubeOAuthConfigStatus['quota'];
    }>('POST', `/api/v1/youtube/channels/${channelProfileId}/verify`, { forceRefresh }),

  disconnectYoutubeChannel: (channelProfileId: string) =>
    request<{ channel: ChannelRecord; remoteRevoked: boolean }>(
      'POST',
      `/api/v1/youtube/channels/${channelProfileId}/disconnect`,
      {}
    ),

  listChannelMemory: (
    channelId: string,
    filters?: { category?: MemoryCategory; confirmationStatus?: MemoryConfirmationStatus }
  ) => {
    const params = new URLSearchParams();
    if (filters?.category) params.set('category', filters.category);
    if (filters?.confirmationStatus) params.set('confirmationStatus', filters.confirmationStatus);
    const qs = params.toString();
    return request<{ memories: ChannelMemoryRecord[] }>(
      'GET',
      `/api/v1/brain/${channelId}/memory${qs ? `?${qs}` : ''}`
    );
  },

  createChannelMemory: (
    channelId: string,
    payload: {
      category: MemoryCategory;
      content: Record<string, unknown>;
      source: string;
      confidence: number;
      confirmationStatus: MemoryConfirmationStatus;
    }
  ) => request<{ memory: ChannelMemoryRecord }>('POST', `/api/v1/brain/${channelId}/memory`, payload),

  correctChannelMemory: (
    channelId: string,
    memoryId: string,
    payload: {
      content?: Record<string, unknown>;
      confirmationStatus?: MemoryConfirmationStatus;
      confidence?: number;
      reason: string;
    }
  ) =>
    request<{ memory: ChannelMemoryRecord }>(
      'PATCH',
      `/api/v1/brain/${channelId}/memory/${memoryId}/correct`,
      payload
    ),

  deleteChannelMemory: (channelId: string, memoryId: string) =>
    request<{ ok: boolean }>('DELETE', `/api/v1/brain/${channelId}/memory/${memoryId}`),

  listTopics: (channelId: string, status?: TopicIdeaStatus) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ topics: TopicIdeaRecord[] }>('GET', `/api/v1/brain/${channelId}/topics${qs}`);
  },

  checkTopicSimilarity: (channelId: string, candidateTopic: string, similarityThreshold = 0.55) =>
    request<{ checkResult: TopicSimilarityCheckResult; avoidedTopicWarnings: string[] }>(
      'POST',
      `/api/v1/brain/${channelId}/topics/check`,
      { candidateTopic, similarityThreshold }
    ),

  recordTopicIdea: (
    channelId: string,
    payload: {
      topic: string;
      status: TopicIdeaStatus;
      notes?: string;
      overrideDuplicate?: boolean;
      overrideReason?: string;
      similarityThreshold?: number;
    }
  ) =>
    request<{
      idea: TopicIdeaRecord;
      checkResult: TopicSimilarityCheckResult;
      avoidedTopicWarnings: string[];
    }>('POST', `/api/v1/brain/${channelId}/topics`, payload),

  deleteTopicIdea: (channelId: string, ideaId: string) =>
    request<{ ok: boolean }>('DELETE', `/api/v1/brain/${channelId}/topics/${ideaId}`),

  getAiProviderStatus: () =>
    request<{ provider: AiProviderStatus; costPolicy: string }>('GET', '/api/v1/skills/providers/status'),

  listSkills: () => request<{ skills: SkillRecord[] }>('GET', '/api/v1/skills'),

  listSkillExecutions: (skillId?: string, limit = 50) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (skillId) params.set('skillId', skillId);
    return request<{ executions: SkillExecutionRecord[] }>(
      'GET',
      `/api/v1/skills/executions?${params.toString()}`
    );
  },

  registerSkill: (payload: {
    repositoryUrl: string;
    commitRef?: string;
    skillPath?: string;
    category: SkillCategory;
  }) =>
    request<{
      skill: SkillRecord;
      policyDecision: { activatable: boolean; reason: string };
    }>('POST', '/api/v1/skills/register', payload),

  activateSkill: (skillId: string) =>
    request<{ skill: SkillRecord }>('POST', `/api/v1/skills/${skillId}/activate`, {}),

  deactivateSkill: (skillId: string) =>
    request<{ skill: SkillRecord }>('POST', `/api/v1/skills/${skillId}/deactivate`, {}),

  deleteSkill: (skillId: string) => request<{ ok: boolean }>('DELETE', `/api/v1/skills/${skillId}`),

  executeSkill: (
    skillId: string,
    payload: { channelId?: string | null; taskInput: string }
  ) =>
    request<{
      provider: AiProviderStatus;
      inference: {
        status: string;
        providerId: string;
        modelId?: string;
        isFixture: boolean;
        outputText?: string;
        message?: string;
      };
      execution: SkillExecutionRecord;
    }>('POST', `/api/v1/skills/${skillId}/execute`, payload),

  // Phase 4: AI Provider Gateway & Resource Governance
  getAiProviders: () =>
    request<{
      activeProviderId: string;
      costPolicy: 'INR_0_FREE_ONLY';
      limits: NonNullable<AiProviderStatus['limits']>;
      globalUsage: NonNullable<AiProviderStatus['usage']>;
      providers: AiProviderStatus[];
    }>('GET', '/api/v1/ai/providers'),

  listAiUsage: (limit = 50) => request<{ usage: AiUsageRecord[] }>('GET', `/api/v1/ai/usage?limit=${limit}`),

  clearAiProviderBlock: (providerId: string) =>
    request<{ ok?: boolean }>('POST', `/api/v1/ai/providers/${encodeURIComponent(providerId)}/clear-block`, {}),

  // Phase 4: Research Engine, Content Planner, Scripts, Storyboards & Claims
  listResearchSessions: (channelId: string) =>
    request<{ sessions: ResearchSessionRecord[] }>('GET', `/api/v1/content/${channelId}/research`),

  createResearchSession: (
    channelId: string,
    payload: {
      topic: string;
      sourceUrls: string[];
      rssFeedUrls: string[];
      existingReferences: Array<{ title: string; url?: string; excerpt: string; publishedAt?: string }>;
      synthesizeWithAi: boolean;
      skillId?: string;
    }
  ) =>
    request<{
      session: ResearchSessionRecord;
      synthesisError: { code: string; message: string } | null;
    }>('POST', `/api/v1/content/${channelId}/research`, payload),

  listContentCandidates: (channelId: string, status?: ContentCandidateStatus) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ candidates: ContentCandidateRecord[] }>(
      'GET',
      `/api/v1/content/${channelId}/candidates${qs}`
    );
  },

  generateContentCandidates: (
    channelId: string,
    payload: {
      count: number;
      focusArea?: string;
      researchSessionId?: string;
      skillId?: string;
    }
  ) =>
    request<{
      candidates: ContentCandidateRecord[];
      providerId: string;
      modelId: string;
      isFixture: boolean;
    }>('POST', `/api/v1/content/${channelId}/candidates/generate`, payload),

  updateContentCandidate: (
    channelId: string,
    candidateId: string,
    payload: {
      status?: ContentCandidateStatus;
      overrideDuplicate?: boolean;
      overrideReason?: string;
      createProject?: boolean;
    }
  ) =>
    request<{ candidate: ContentCandidateRecord; project: VideoProjectRecord | null }>(
      'PATCH',
      `/api/v1/content/${channelId}/candidates/${candidateId}`,
      payload
    ),

  listVideoProjects: (channelId: string) =>
    request<{ projects: VideoProjectRecord[] }>('GET', `/api/v1/content/${channelId}/projects`),

  createVideoProject: (
    channelId: string,
    payload: { title: string; durationSec: number; format: VideoFormat }
  ) => request<{ project: VideoProjectRecord }>('POST', `/api/v1/content/${channelId}/projects`, payload),

  getVideoProjectDetails: (projectId: string) =>
    request<{
      project: VideoProjectRecord;
      scriptVersions: ScriptVersionRecord[];
      storyboards: StoryboardRecord[];
      claims: ClaimVerificationRecord[];
      history: GenerationHistoryRecord[];
    }>('GET', `/api/v1/content/projects/${projectId}`),

  generateScript: (
    projectId: string,
    payload: {
      language?: string;
      targetDurationSec?: number;
      researchSessionId?: string;
      additionalInstructions?: string;
      skillId?: string;
    }
  ) =>
    request<{
      scriptVersion: ScriptVersionRecord;
      claims: ClaimVerificationRecord[];
      providerId: string;
      modelId: string;
      isFixture: boolean;
    }>('POST', `/api/v1/content/projects/${projectId}/scripts/generate`, payload),

  regenerateScriptSection: (
    projectId: string,
    versionId: string,
    payload: { sectionId: string; instruction: string; skillId?: string }
  ) =>
    request<{ scriptVersion: ScriptVersionRecord; providerId: string; modelId: string; isFixture: boolean }>(
      'POST',
      `/api/v1/content/projects/${projectId}/scripts/${versionId}/regenerate-section`,
      payload
    ),

  saveManualScriptVersion: (
    projectId: string,
    payload: {
      title: string;
      language: string;
      hook: string;
      sections: ScriptSection[];
      notes?: string;
    }
  ) => request<{ scriptVersion: ScriptVersionRecord }>('POST', `/api/v1/content/projects/${projectId}/scripts`, payload),

  approveScriptVersion: (projectId: string, versionId: string) =>
    request<{ scriptVersion: ScriptVersionRecord }>(
      'POST',
      `/api/v1/content/projects/${projectId}/scripts/${versionId}/approve`,
      {}
    ),

  generateStoryboard: (
    projectId: string,
    payload: { scriptVersionId: string; requestedDurationSec?: number; skillId?: string }
  ) =>
    request<{ storyboard: StoryboardRecord; providerId: string; modelId: string; isFixture: boolean }>(
      'POST',
      `/api/v1/content/projects/${projectId}/storyboards/generate`,
      payload
    ),

  verifyScriptClaims: (
    projectId: string,
    payload: { scriptVersionId: string; researchSessionId?: string }
  ) => request<{ claims: ClaimVerificationRecord[] }>('POST', `/api/v1/content/projects/${projectId}/claims/verify`, payload),

  updateClaimVerification: (
    projectId: string,
    claimId: string,
    payload: {
      status: 'MANUALLY_CONFIRMED' | 'INSUFFICIENT_EVIDENCE' | 'SOURCE_CONFLICT';
      resolutionNote: string;
    }
  ) => request<{ claim: ClaimVerificationRecord }>('PATCH', `/api/v1/content/projects/${projectId}/claims/${claimId}`, payload),

  listGenerationHistory: (channelId: string) =>
    request<{ history: GenerationHistoryRecord[] }>('GET', `/api/v1/content/${channelId}/history`),

  // Phase 5A: Media Studio (Voice, Visual, Subtitles, Jobs & Storage)
  listMediaProviders: () =>
    request<{
      providers: MediaProviderDescriptor[];
      storage: StorageUsageSummary;
      policy: Record<string, unknown>;
    }>('GET', '/api/v1/media/providers'),

  getStorageSummary: () => request<{ storage: StorageUsageSummary }>('GET', '/api/v1/media/storage/summary'),

  runStorageCleanup: () =>
    request<{ cleanup: { scanned: number; deleted: number; errors: string[] }; storage: StorageUsageSummary }>(
      'POST',
      '/api/v1/media/storage/cleanup',
      {}
    ),

  listMediaAssets: (filters?: { projectId?: string; channelId?: string; mediaType?: MediaAssetType }) => {
    const qs = new URLSearchParams();
    if (filters?.projectId) qs.set('projectId', filters.projectId);
    if (filters?.channelId) qs.set('channelId', filters.channelId);
    if (filters?.mediaType) qs.set('mediaType', filters.mediaType);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ assets: MediaAssetRecord[] }>('GET', `/api/v1/media/assets${suffix}`);
  },

  deleteMediaAsset: (assetId: string) => request<{ ok: boolean }>('DELETE', `/api/v1/media/assets/${assetId}`),

  uploadMediaAsset: (payload: {
    projectId: string;
    scriptVersionId?: string | null;
    storyboardId?: string | null;
    sceneId: string;
    mediaType: MediaAssetType;
    assetRole: string;
    title: string;
    filename: string;
    declaredMimeType: string;
    contentBase64: string;
    origin: 'OWNER_UPLOADED' | 'ORIGINAL_FIXTURE' | 'EXTERNAL_LICENSED';
    sourceUrl?: string | null;
    license: string;
    language?: string | null;
    voiceIdentity?: string | null;
  }) =>
    request<{ asset: MediaAssetRecord; validationReport: MediaValidationReport }>(
      'POST',
      '/api/v1/media/assets/upload',
      payload
    ),

  requestVoiceGeneration: (payload: {
    projectId: string;
    scriptVersionId?: string | null;
    storyboardId?: string | null;
    sceneId: string;
    narrationText: string;
    language: string;
    voiceIdentity?: string;
    format: 'wav' | 'mp3';
    idempotencyKey: string;
    fixtureMode?: boolean;
  }) =>
    request<{ job: MediaJobRecord; asset?: MediaAssetRecord; origin: string; deduplicated?: boolean }>(
      'POST',
      '/api/v1/media/voice/requests',
      payload
    ),

  requestVisualGeneration: (payload: {
    projectId: string;
    storyboardId?: string | null;
    sceneId: string;
    prompt: string;
    assetRole: 'illustration' | 'diagram' | 'chart' | 'background' | 'text_card' | 'thumbnail_source';
    format: 'png' | 'jpeg' | 'webp' | 'svg';
    idempotencyKey: string;
    fixtureMode?: boolean;
  }) =>
    request<{ job: MediaJobRecord; asset?: MediaAssetRecord; origin: string; deduplicated?: boolean }>(
      'POST',
      '/api/v1/media/visual/requests',
      payload
    ),

  prepareSubtitles: (payload: {
    projectId: string;
    scriptVersionId?: string | null;
    storyboardId?: string | null;
    sceneId: string;
    title: string;
    format: SubtitleFormat;
    language: string;
    origin: 'OWNER_UPLOADED' | 'ORIGINAL_FIXTURE';
    narrationDurationMs?: number;
    rawContent?: string;
    useStoryboardScenes?: boolean;
    license?: string;
  }) =>
    request<{
      asset: MediaAssetRecord;
      content: string;
      validationReport: MediaValidationReport;
      asrPerformed: boolean;
    }>('POST', '/api/v1/media/subtitles/prepare', payload),

  updateSubtitleAsset: (
    assetId: string,
    payload: { title?: string; format?: SubtitleFormat; language?: string; rawContent: string; narrationDurationMs?: number }
  ) =>
    request<{ asset: MediaAssetRecord; content: string; validationReport: SubtitleValidationReport }>(
      'PATCH',
      `/api/v1/media/subtitles/${assetId}`,
      payload
    ),

  listMediaJobs: (projectId?: string) =>
    request<{ jobs: MediaJobRecord[] }>('GET', `/api/v1/media/jobs${projectId ? `?projectId=${projectId}` : ''}`),

  cancelMediaJob: (jobId: string) =>
    request<{ job: MediaJobRecord }>('POST', `/api/v1/media/jobs/${jobId}/cancel`, {}),

  retryMediaJob: (jobId: string) =>
    request<{ job: MediaJobRecord }>('POST', `/api/v1/media/jobs/${jobId}/retry`, {}),

  listMediaHistory: (projectId?: string) =>
    request<{ history: MediaGenerationHistoryRecord[] }>(
      'GET',
      `/api/v1/media/history${projectId ? `?projectId=${projectId}` : ''}`
    ),

  async fetchMediaAssetContent(assetId: string): Promise<{ mimeType: string; bytes: Uint8Array; text: string }> {
    const apiPath = `/api/v1/media/assets/${assetId}/content`;
    if (window.autotubeDesktop?.apiRequestBinary) {
      const resp = await window.autotubeDesktop.apiRequestBinary({ path: apiPath });
      if (!resp.ok) {
        throw new ApiClientError(resp.status, 'MEDIA_FETCH_FAILED', `Failed to load media preview (${resp.status})`);
      }
      const binaryStr = atob(resp.base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      return {
        mimeType: resp.contentType,
        bytes,
        text: new TextDecoder('utf-8').decode(bytes)
      };
    }

    const base = await getApiBaseUrl();
    const token = localStorage.getItem(BROWSER_TOKEN_KEY);
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${apiPath}`, { headers });
    if (!res.ok) {
      throw new ApiClientError(res.status, 'MEDIA_FETCH_FAILED', `Failed to load media preview (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    return {
      mimeType: res.headers.get('content-type') ?? 'application/octet-stream',
      bytes,
      text: new TextDecoder('utf-8').decode(bytes)
    };
  },

  // Phase 6: Cloud FFmpeg Video Studio & Render Jobs
  listRenderProfiles: () =>
    request<{
      profiles: RenderProfileSpec[];
      supportedFormats: RenderFormat[];
      supportedTransitions: RenderTransition[];
      supportedMotions: SceneMotion[];
      supportedSubtitleStyles: SubtitleStylePreset[];
      storage: StorageUsageSummary;
      policy: Record<string, unknown>;
    }>('GET', '/api/v1/renders/profiles'),

  listRenderJobs: (projectId?: string) =>
    request<{ jobs: RenderJobRecord[] }>('GET', `/api/v1/renders/jobs${projectId ? `?projectId=${projectId}` : ''}`),

  getRenderJobDetails: (jobId: string) =>
    request<{
      job: RenderJobRecord;
      outputAsset: MediaAssetRecord | null;
      thumbnailAsset: MediaAssetRecord | null;
      subtitleSidecarAsset: MediaAssetRecord | null;
    }>('GET', `/api/v1/renders/jobs/${jobId}`),

  createRenderJob: (payload: {
    projectId: string;
    storyboardId?: string | null;
    scriptVersionId?: string | null;
    format: RenderFormat;
    profile: RenderProfileName;
    fps: 24 | 25 | 30;
    scenes: Array<{
      sceneId: string;
      order: number;
      visualAssetId: string;
      audioAssetId?: string | null;
      durationSec: number;
      motion: SceneMotion;
      onScreenText?: string | null;
      transition: RenderTransition;
      transitionDurationSec: number;
    }>;
    audio: {
      allowSilentPreview: boolean;
      backgroundMusicAssetId?: string | null;
      backgroundMusicVolume: number;
      normalizeLoudness: boolean;
      targetLufs: number;
      fadeInSec: number;
      fadeOutSec: number;
    };
    subtitles: {
      subtitleAssetId?: string | null;
      burnIn: boolean;
      keepSidecar: boolean;
      style: SubtitleStylePreset;
      language: string;
    };
    branding: {
      channelWatermarkText?: string | null;
      showTitleCard: boolean;
      accentColorHex: string;
    };
    thumbnail: {
      extractPoster: boolean;
    };
    idempotencyKey: string;
  }) => request<{ job: RenderJobRecord; deduplicated?: boolean }>('POST', '/api/v1/renders/jobs', payload),

  cancelRenderJob: (jobId: string) =>
    request<{ job: RenderJobRecord }>('POST', `/api/v1/renders/jobs/${jobId}/cancel`, {}),

  retryRenderJob: (jobId: string) =>
    request<{ job: RenderJobRecord }>('POST', `/api/v1/renders/jobs/${jobId}/retry`, {}),

  // Phase 7: YouTube Publishing, Metadata, Scheduling & Autopilot
  getPublishingQuota: () =>
    request<{ quota: YoutubeQuotaSummary; configStatus: YoutubeOAuthConfigStatus }>('GET', '/api/v1/publishing/quota'),

  getAutopilotPolicy: (channelId: string) =>
    request<{
      channel: ChannelRecord;
      policy: AutopilotPolicy;
      usage: { dailyCount: number; weeklyCount: number };
    }>('GET', `/api/v1/publishing/autopilot/${channelId}`),

  saveAutopilotPolicy: (channelId: string, policy: AutopilotPolicy) =>
    request<{ policy: AutopilotPolicy }>('PUT', `/api/v1/publishing/autopilot/${channelId}`, policy),

  pauseAutopilotEmergency: (channelId: string, reason?: string) =>
    request<{ channel: ChannelRecord; policy: AutopilotPolicy }>(
      'POST',
      `/api/v1/publishing/autopilot/${channelId}/pause`,
      { reason }
    ),

  listUploadJobs: (filters?: { channelId?: string; projectId?: string; state?: UploadJobState }) => {
    const params = new URLSearchParams();
    if (filters?.channelId) params.set('channelId', filters.channelId);
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.state) params.set('state', filters.state);
    const qs = params.toString();
    return request<{
      jobs: YoutubeUploadJobRecord[];
      schedules: YoutubePublicationScheduleRecord[];
    }>('GET', `/api/v1/publishing/jobs${qs ? `?${qs}` : ''}`);
  },

  getUploadJobDetail: (jobId: string) =>
    request<{
      job: YoutubeUploadJobRecord;
      preconditionReport: UploadPreconditionReport;
      schedule: YoutubePublicationScheduleRecord | null;
      attempts: YoutubeUploadAttemptRecord[];
      events: YoutubeUploadEventRecord[];
      renderJob: RenderJobRecord | null;
      outputAsset: MediaAssetRecord | null;
    }>('GET', `/api/v1/publishing/jobs/${jobId}`),

  createUploadJob: (payload: {
    renderJobId: string;
    publishingMode: 'approval' | 'autopilot';
    metadata: YoutubeMetadataInput;
    idempotencyKey: string;
  }) =>
    request<{
      job: YoutubeUploadJobRecord;
      deduplicated: boolean;
      preconditionReport: UploadPreconditionReport;
    }>('POST', '/api/v1/publishing/jobs', payload),

  updateUploadMetadata: (jobId: string, metadata: YoutubeMetadataInput) =>
    request<{ job: YoutubeUploadJobRecord }>('PATCH', `/api/v1/publishing/jobs/${jobId}/metadata`, { metadata }),

  scheduleUploadPublication: (
    jobId: string,
    payload: { scheduledDate: string; scheduledTime: string; timezone: string }
  ) =>
    request<{ job: YoutubeUploadJobRecord; schedule: YoutubePublicationScheduleRecord }>(
      'POST',
      `/api/v1/publishing/jobs/${jobId}/schedule`,
      payload
    ),

  approveUploadJob: (jobId: string, expectedMetadataRevision?: number) =>
    request<{ job: YoutubeUploadJobRecord; approvalToken?: string; preconditionReport: UploadPreconditionReport }>(
      'POST',
      `/api/v1/publishing/jobs/${jobId}/approve`,
      { confirmedSummary: true, expectedMetadataRevision }
    ),

  uploadJobNow: (jobId: string, queueOnly = false, approvalToken?: string) =>
    request<{ job: YoutubeUploadJobRecord; preconditionReport: UploadPreconditionReport; queued?: boolean }>(
      'POST',
      `/api/v1/publishing/jobs/${jobId}/upload-now`,
      { queueOnly, ...(approvalToken ? { approvalToken } : {}) }
    ),

  pauseUploadJob: (jobId: string) =>
    request<{ job: YoutubeUploadJobRecord }>('POST', `/api/v1/publishing/jobs/${jobId}/pause`, {}),

  cancelUploadJob: (jobId: string) =>
    request<{ job: YoutubeUploadJobRecord }>('POST', `/api/v1/publishing/jobs/${jobId}/cancel`, {}),

  retryUploadJob: (jobId: string) =>
    request<{ job: YoutubeUploadJobRecord }>('POST', `/api/v1/publishing/jobs/${jobId}/retry`, {}),

  verifyUploadJob: (jobId: string) =>
    request<{ job: YoutubeUploadJobRecord; schedule: YoutubePublicationScheduleRecord | null }>(
      'POST',
      `/api/v1/publishing/jobs/${jobId}/verify`,
      {}
    ),

  // Phase 7.1: Compliance, Privacy, Persistent Consent & Owner Data Deletion
  getPrivacyDisclosures: () =>
    request<{
      policyVersion: string;
      applicationModel: string;
      externalLinks: { youtubeTermsOfService: string; googlePrivacyPolicy: string };
      youtubeApiServicesNotice: string;
      dataAccessed: string[];
      requestedOAuthScopes: Array<{ scope: string; purpose: string }>;
      tokenProtection: string;
      storedData: string[];
      processingPurpose: string;
      externalProvidersReceivingData: string[];
      dataRetention: string;
      externalDeletionLimitation: string;
    }>('GET', '/api/v1/privacy/disclosures', undefined, false),

  getPrivacyConsent: (channelId?: string) =>
    request<{
      consent: UserConsentRecord | null;
      youtubeTermsOfServiceUrl: string;
      googlePrivacyPolicyUrl: string;
      policyVersion: string;
    }>('GET', `/api/v1/privacy/consent${channelId ? `?channelId=${encodeURIComponent(channelId)}` : ''}`),

  savePrivacyConsent: (payload: ConsentAcceptanceInput) =>
    request<{ consent: UserConsentRecord }>('PUT', '/api/v1/privacy/consent', payload),

  getPrivacyInventory: () =>
    request<{
      inventory: PrivacyInventorySummary;
      channels: Array<{
        id: string;
        channelName: string;
        channelId: string | null;
        connectionStatus: string;
        grantedScopes: string[];
        publishingMode: string;
        automationActive: boolean;
      }>;
      consent: UserConsentRecord | null;
    }>('GET', '/api/v1/privacy/inventory'),

  deleteOwnerData: (payload: {
    categories: DataDeletionCategory[];
    channelId?: string;
    confirmPhrase: string;
    reason?: string;
  }) => request<DataDeletionResult>('POST', '/api/v1/privacy/delete', payload),

  // Phase 8: Analytics Intelligence Engine
  getAnalyticsOverview: (channelId: string) =>
    request<AnalyticsDashboardSummary>('GET', `/api/v1/analytics/${encodeURIComponent(channelId)}/overview`),

  syncChannelAnalytics: (channelId: string, payload?: Partial<AnalyticsSyncRequest>) =>
    request<{ syncJob: AnalyticsSyncJobRecord; deduplicated: boolean; summary: AnalyticsDashboardSummary }>(
      'POST',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/sync`,
      payload ?? {}
    ),

  generateAnalyticsInsights: (channelId: string) =>
    request<{ insights: AnalyticsInsightRecord[] }>(
      'POST',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/insights/generate`,
      {}
    ),

  confirmAnalyticsInsight: (channelId: string, insightId: string, confirmToChannelBrain = true) =>
    request<{ insight: AnalyticsInsightRecord; memory: ChannelMemoryRecord | null }>(
      'POST',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/insights/${encodeURIComponent(insightId)}/confirm`,
      { confirmToChannelBrain }
    ),

  dismissAnalyticsInsight: (channelId: string, insightId: string) =>
    request<{ insight: AnalyticsInsightRecord }>(
      'POST',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/insights/${encodeURIComponent(insightId)}/dismiss`,
      {}
    ),

  listAnalyticsReports: (channelId: string) =>
    request<{ reports: AnalyticsReportRecord[] }>(
      'GET',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/reports`
    ),

  getVideoRetention: (channelId: string, videoId: string) =>
    request<{
      youtubeVideoId: string;
      title: string;
      audienceWatchRatioAvg: number | null;
      retentionCurve: RetentionPoint[];
      verificationStatus: string;
    }>(
      'GET',
      `/api/v1/analytics/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}/retention`
    ),

  // Phase 8: Integrations & Credential Center
  getIntegrationCatalogue: () =>
    request<{
      catalogue: IntegrationCatalogueEntry[];
      dependencyMap: FeatureDependencyDefinition[];
      manifestValidation: { valid: boolean; errors: string[] };
    }>('GET', '/api/v1/integrations/catalogue'),

  getCredentialVault: () =>
    request<{
      credentials: StoredCredentialSummary[];
      infrastructure: InfrastructureSecretStatus[];
    }>('GET', '/api/v1/integrations/vault'),

  getIntegrationHealth: () =>
    request<{
      credentials: StoredCredentialSummary[];
      infrastructure: InfrastructureSecretStatus[];
      dependencies: Array<{
        featureKey: string;
        label: string;
        description: string;
        status: string;
        missingIntegrations: string[];
        requiredStates: Array<{ integrationId: string; state: string }>;
        optionalStates: Array<{ integrationId: string; state: string }>;
      }>;
    }>('GET', '/api/v1/integrations/health'),

  getIntegrationHistory: () =>
    request<{
      credentialHistory: CredentialHistoryRecord[];
      switchEvents: ProviderSwitchEventRecord[];
      securityEvents: SecurityEventRecord[];
    }>('GET', '/api/v1/integrations/history'),

  getIntegrationPricing: () =>
    request<{
      budgetPolicyInr: number;
      providers: Array<{
        id: string;
        name: string;
        category: string;
        pricingClassification: string;
        lastPricingVerifiedDate: string;
        freeQuota: string;
        billingRequirements: string;
        automaticOverageRisk: string;
        accountEligibilityNote: string;
        permittedUnderZeroCostPolicy: boolean;
      }>;
    }>('GET', '/api/v1/integrations/pricing'),

  storeCredential: (integrationId: string, payload: StoreCredentialInput, replace = false) =>
    request<{ credential: StoredCredentialSummary }>(
      replace ? 'PUT' : 'POST',
      `/api/v1/integrations/vault/${encodeURIComponent(integrationId)}`,
      payload
    ),

  uploadCredentialFile: (
    integrationId: string,
    payload: {
      filename: string;
      format: 'google_oauth_client_json' | 'service_api_key_json';
      contentBase64: string;
      expectedVersionNumber?: number;
    }
  ) =>
    request<{ credential: StoredCredentialSummary; rawFileRetained: boolean }>(
      'POST',
      `/api/v1/integrations/vault/${encodeURIComponent(integrationId)}/upload`,
      payload
    ),

  verifyCredential: (integrationId: string) =>
    request<{ credential: StoredCredentialSummary }>(
      'POST',
      `/api/v1/integrations/vault/${encodeURIComponent(integrationId)}/verify`,
      {}
    ),

  disconnectCredential: (integrationId: string) =>
    request<{ ok: boolean; integrationId: string }>(
      'POST',
      `/api/v1/integrations/vault/${encodeURIComponent(integrationId)}/disconnect`,
      {}
    ),

  deleteCredential: (integrationId: string) =>
    request<{ ok: boolean; integrationId: string }>(
      'DELETE',
      `/api/v1/integrations/vault/${encodeURIComponent(integrationId)}`
    ),

  rotateVaultKey: (payload: { newKeyHex: string; newKeyVersion: string }) =>
    request<{ rotatedCount: number; failedIds: string[]; newKeyVersion: string }>(
      'POST',
      '/api/v1/integrations/vault/rotate-key',
      payload
    ),

  listProviderSelectionPolicies: () =>
    request<{
      policies: ProviderSelectionPolicyRecord[];
      switchEvents: ProviderSwitchEventRecord[];
    }>('GET', '/api/v1/integrations/selection'),

  saveProviderSelectionPolicy: (featureKey: string, payload: ProviderSelectionPolicyInput) =>
    request<{ policy: ProviderSelectionPolicyRecord }>(
      'PUT',
      `/api/v1/integrations/selection/${encodeURIComponent(featureKey)}`,
      payload
    ),

  resolveProviderSelection: (
    featureKey: string,
    payload?: { reason?: string; forceSkipProviderIds?: string[] }
  ) =>
    request<{
      selectedProviderId: string | null;
      previousProviderId: string | null;
      switched: boolean;
      blockedReason: string | null;
      checks: Array<{ providerId: string; eligible: boolean; reason: string; pricing: string }>;
      switchEvent: ProviderSwitchEventRecord | null;
    }>('POST', `/api/v1/integrations/selection/${encodeURIComponent(featureKey)}/resolve`, payload ?? {})
};

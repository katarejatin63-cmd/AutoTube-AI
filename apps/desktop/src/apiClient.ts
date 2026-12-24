import type {
  ChannelConfigInput,
  ChannelRecord,
  DashboardOverviewResponse,
  HealthStatusResponse,
  SecurityEventRecord,
  TaskRecord,
  UserSummary,
  WorkerHeartbeatRecord
} from '@autotube/shared';

const BROWSER_API_URL_KEY = 'autotube.apiBaseUrl';
const BROWSER_TOKEN_KEY = 'autotube.sessionToken';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function getApiBaseUrl(): Promise<string> {
  if (window.autotubeDesktop) {
    const cfg = await window.autotubeDesktop.getConfig();
    return cfg.apiBaseUrl;
  }
  return localStorage.getItem(BROWSER_API_URL_KEY) ?? 'http://127.0.0.1:4000';
}

export async function setApiBaseUrl(url: string): Promise<string> {
  if (window.autotubeDesktop) {
    const res = await window.autotubeDesktop.saveApiUrl(url);
    return res.apiBaseUrl;
  }
  const clean = url.trim().replace(/\/$/, '');
  localStorage.setItem(BROWSER_API_URL_KEY, clean);
  return clean;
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
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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
      const errObj = (resp.data ?? {}) as { error?: string; message?: string };
      throw new ApiClientError(
        resp.status,
        errObj.error ?? 'API_ERROR',
        errObj.message ?? `Request failed (${resp.status})`
      );
    }
    return resp.data as T;
  }

  const base = await getApiBaseUrl();
  const token = localStorage.getItem(BROWSER_TOKEN_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extraHeaders ?? {})
  };
  if (includeAuth && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      String(data.error ?? 'API_ERROR'),
      String(data.message ?? `Request failed (${res.status})`)
    );
  }
  return data as T;
}

export interface YoutubeOAuthConfigStatus {
  configured: boolean;
  redirectUri: string | null;
  requiredScopes: string[];
  testingMode: boolean;
  quota: {
    provider: string;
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

export const apiClient = {
  async getHealth(): Promise<HealthStatusResponse> {
    if (window.autotubeDesktop) {
      const resp = await window.autotubeDesktop.apiRequest({
        method: 'GET',
        path: '/api/health',
        includeAuth: false
      });
      if (resp.data && typeof resp.data === 'object' && 'database' in resp.data) {
        return resp.data as HealthStatusResponse;
      }
      throw new ApiClientError(resp.status, 'HEALTH_UNREACHABLE', 'Unexpected health response');
    }
    const base = await getApiBaseUrl();
    const res = await fetch(`${base}/api/health`);
    return (await res.json()) as HealthStatusResponse;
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

  getYoutubeOAuthConfigStatus: () =>
    request<YoutubeOAuthConfigStatus>('GET', '/api/v1/youtube/oauth/config-status'),

  startYoutubeOAuth: (channelProfileId: string, forceConsent = false) =>
    request<{ authorizationUrl: string; expiresAt: string }>('POST', '/api/v1/youtube/oauth/start', {
      channelProfileId,
      forceConsent
    }),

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
    )
};

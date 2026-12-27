import type { CloudHealthDiagnostics } from '@autotube/shared';

export type NavSection =
  | 'overview'
  | 'channels'
  | 'channel_brain'
  | 'content_planner'
  | 'media_studio'
  | 'video_studio'
  | 'video_library'
  | 'calendar'
  | 'automation'
  | 'analytics'
  | 'integrations'
  | 'skills'
  | 'shield'
  | 'privacy'
  | 'settings';

export interface DesktopConfigState {
  apiBaseUrl: string;
  configured: boolean;
  allowInsecureLocalhost: boolean;
  hasToken: boolean;
  keyringAvailable: boolean;
  onboardingCompleted?: boolean;
  lastVerifiedAt?: string | null;
  lastApiVersion?: string | null;
}

export interface SaveApiUrlResult {
  ok: boolean;
  apiBaseUrl: string;
  hostnameChanged: boolean;
  tokenCleared: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface DesktopBridge {
  getConfig: () => Promise<DesktopConfigState>;
  completeOnboarding?: () => Promise<{ ok: boolean }>;
  saveApiUrl: (apiBaseUrl: string) => Promise<SaveApiUrlResult>;
  verifyHealth?: (candidateUrl?: string) => Promise<CloudHealthDiagnostics>;
  getToken: () => Promise<string | null>;
  setToken: (token: string | null) => Promise<{ ok: boolean }>;
  getRuntimeInfo: () => Promise<{
    platform: string;
    arch: string;
    electronVersion: string;
    chromeVersion: string;
    appVersion: string;
    appId?: string;
    packaged?: string;
    signingStatus?: string;
    userDataPath?: string;
    exePath?: string;
    allowInsecureLocalhost?: string;
  }>;
  openExternalOAuth: (url: string) => Promise<{ ok: boolean; errorMessage?: string }>;
  openExternalPolicyUrl?: (url: string) => Promise<{ ok: boolean; errorMessage?: string }>;
  apiRequest: (args: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
    includeAuth?: boolean;
    headers?: Record<string, string>;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string | null;
    errorMessage?: string | null;
    correlationId?: string | null;
    data: unknown;
  }>;
  apiRequestBinary?: (args: {
    path: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
    contentType: string;
    base64: string;
  }>;
}

declare global {
  interface Window {
    autotubeDesktop?: DesktopBridge;
  }
}

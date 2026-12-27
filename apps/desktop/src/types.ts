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

export interface DesktopBridge {
  getConfig: () => Promise<{ apiBaseUrl: string; hasToken: boolean; keyringAvailable: boolean; onboardingCompleted?: boolean }>;
  completeOnboarding?: () => Promise<{ ok: boolean }>;
  saveApiUrl: (apiBaseUrl: string) => Promise<{ apiBaseUrl: string }>;
  getToken: () => Promise<string | null>;
  setToken: (token: string | null) => Promise<{ ok: boolean }>;
  getRuntimeInfo: () => Promise<{
    platform: string;
    arch: string;
    electronVersion: string;
    chromeVersion: string;
    appVersion: string;
  }>;
  openExternalOAuth: (url: string) => Promise<{ ok: boolean }>;
  openExternalPolicyUrl?: (url: string) => Promise<{ ok: boolean }>;
  apiRequest: (args: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
    includeAuth?: boolean;
    headers?: Record<string, string>;
  }) => Promise<{ ok: boolean; status: number; data: unknown }>;
  apiRequestBinary?: (args: {
    path: string;
  }) => Promise<{ ok: boolean; status: number; contentType: string; base64: string }>;
}

declare global {
  interface Window {
    autotubeDesktop?: DesktopBridge;
  }
}

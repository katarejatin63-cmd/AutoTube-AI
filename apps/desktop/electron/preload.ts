import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopApiRequestArgs {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  includeAuth?: boolean;
  headers?: Record<string, string>;
}

export interface DesktopApiResponse {
  ok: boolean;
  status: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  correlationId?: string | null;
  data: unknown;
}

contextBridge.exposeInMainWorld('autotubeDesktop', {
  getConfig: () => ipcRenderer.invoke('desktop:get-config'),
  completeOnboarding: () => ipcRenderer.invoke('desktop:complete-onboarding'),
  saveApiUrl: (apiBaseUrl: string) => ipcRenderer.invoke('desktop:save-api-url', apiBaseUrl),
  verifyHealth: (candidateUrl?: string) => ipcRenderer.invoke('desktop:verify-health', candidateUrl),
  getToken: () => ipcRenderer.invoke('desktop:get-token'),
  setToken: (token: string | null) => ipcRenderer.invoke('desktop:set-token', token),
  getRuntimeInfo: () => ipcRenderer.invoke('desktop:get-runtime-info'),
  openExternalOAuth: (url: string): Promise<{ ok: boolean; errorMessage?: string }> =>
    ipcRenderer.invoke('desktop:open-external-oauth', url),
  openExternalPolicyUrl: (url: string): Promise<{ ok: boolean; errorMessage?: string }> =>
    ipcRenderer.invoke('desktop:open-policy-url', url),
  apiRequest: (args: DesktopApiRequestArgs): Promise<DesktopApiResponse> =>
    ipcRenderer.invoke('desktop:api-request', args),
  apiRequestBinary: (args: {
    path: string;
  }): Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string; contentType: string; base64: string }> =>
    ipcRenderer.invoke('desktop:api-request-binary', args)
});

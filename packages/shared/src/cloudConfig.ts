export type StructuredApiErrorCode =
  | 'API_NOT_CONFIGURED'
  | 'INVALID_CLOUD_URL'
  | 'API_UNAVAILABLE'
  | 'API_TIMEOUT'
  | 'TLS_VALIDATION_FAILED'
  | 'DNS_RESOLUTION_FAILED'
  | 'API_UNAUTHORIZED'
  | 'API_FORBIDDEN'
  | 'API_SERVER_ERROR'
  | 'API_INVALID_RESPONSE';

export type ServiceComponentState = 'CONNECTED' | 'CONFIGURED' | 'UNAVAILABLE' | 'NOT_CONFIGURED' | 'UNKNOWN';

export interface CloudHealthDiagnostics {
  reachable: boolean;
  healthy: boolean;
  cloudApiState: ServiceComponentState;
  databaseState: ServiceComponentState;
  databaseDriver: string | null;
  workerState: ServiceComponentState;
  schedulerState: ServiceComponentState;
  apiVersion: string | null;
  service: string | null;
  checkedAt: string;
  correlationId: string | null;
  errorCode: StructuredApiErrorCode | null;
  errorMessage: string | null;
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl: string | null;
  hostname: string | null;
  code: StructuredApiErrorCode | null;
  reason: string | null;
}

function parseIpv4Octets(host: string): number[] | null {
  const clean = host.trim().toLowerCase();
  // Dotted quad
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return null;
    return parts;
  }
  // Single integer decimal / hex / octal IPv4 encoding (e.g. 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/.test(clean)) {
    const num = clean.startsWith('0x')
      ? Number.parseInt(clean.slice(2), 16)
      : clean.startsWith('0') && clean.length > 1
      ? Number.parseInt(clean, 8)
      : Number.parseInt(clean, 10);
    if (!Number.isFinite(num) || num < 0 || num > 0xffffffff) return null;
    return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255];
  }
  return null;
}

function isBlockedIpv4(octets: number[]): boolean {
  const [a, b] = octets as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local + cloud metadata 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const raw = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;
  if (
    raw === 'localhost' ||
    raw.endsWith('.localhost') ||
    raw.endsWith('.local') ||
    raw === 'metadata.google.internal' ||
    raw === 'metadata' ||
    raw === '::1' ||
    raw === '::' ||
    raw === '0:0:0:0:0:0:0:1'
  ) {
    return true;
  }
  // IPv6 link-local / ULA / mapped IPv4
  if (raw.includes(':')) {
    if (/^(fe80|fc|fd)/i.test(raw)) return true;
    const mapped = raw.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped && mapped[1]) {
      const oct = parseIpv4Octets(mapped[1]);
      if (oct && isBlockedIpv4(oct)) return true;
    }
    const mappedHex = raw.match(/::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1]!, 16);
      const lo = Number.parseInt(mappedHex[2]!, 16);
      if (isBlockedIpv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255])) return true;
    }
    return false;
  }
  const octets = parseIpv4Octets(raw);
  if (octets && isBlockedIpv4(octets)) return true;
  return false;
}

export function validateCloudApiUrl(
  rawUrl: string | null | undefined,
  options: { allowInsecureLocalhost: boolean }
): UrlValidationResult {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: null,
      hostname: null,
      code: 'API_NOT_CONFIGURED',
      reason: 'CLOUD API NOT CONFIGURED. Enter your deployed HTTPS AutoTube API URL.'
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      hostname: null,
      code: 'INVALID_CLOUD_URL',
      reason: 'Malformed URL. Example format: https://api.example.com'
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: null,
      hostname: null,
      code: 'INVALID_CLOUD_URL',
      reason: 'Embedded credentials (username:password) are prohibited in the Cloud API URL.'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: null,
      hostname: null,
      code: 'INVALID_CLOUD_URL',
      reason: `Unsupported protocol "${parsed.protocol}". Production requires https://.`
    };
  }

  const hostLower = parsed.hostname.toLowerCase();
  const isDevLocalhostAllowed =
    options.allowInsecureLocalhost &&
    (hostLower === 'localhost' || hostLower === '127.0.0.1' || hostLower === '[::1]');

  if (!isDevLocalhostAllowed) {
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: null,
        hostname: parsed.hostname,
        code: 'INVALID_CLOUD_URL',
        reason: 'Production requires a valid HTTPS Cloud API endpoint (http:// is blocked).'
      };
    }
    if (isBlockedHostname(parsed.hostname)) {
      return {
        valid: false,
        normalizedUrl: null,
        hostname: parsed.hostname,
        code: 'INVALID_CLOUD_URL',
        reason: `Host "${parsed.hostname}" is prohibited in production (localhost, private, link-local, and metadata hosts are blocked).`
      };
    }
  }

  const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  return {
    valid: true,
    normalizedUrl: clean,
    hostname: parsed.hostname.toLowerCase(),
    code: null,
    reason: null
  };
}

export function classifyNetworkError(err: unknown): {
  code: StructuredApiErrorCode;
  message: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('aborted') || lower.includes('timed_out') || lower.includes('timeout')) {
    return {
      code: 'API_TIMEOUT',
      message: 'Connection to the Cloud API timed out. Verify the server is running and reachable.'
    };
  }
  if (
    lower.includes('err_cert') ||
    lower.includes('cert_') ||
    lower.includes('certificate') ||
    lower.includes('ssl') ||
    lower.includes('tls') ||
    lower.includes('unable_to_verify_leaf_signature')
  ) {
    return {
      code: 'TLS_VALIDATION_FAILED',
      message: 'TLS certificate validation failed. Ensure the Cloud API uses a valid trusted HTTPS certificate.'
    };
  }
  if (lower.includes('err_name_not_resolved') || lower.includes('enotfound') || lower.includes('getaddrinfo')) {
    return {
      code: 'DNS_RESOLUTION_FAILED',
      message: 'Could not resolve the Cloud API hostname (DNS failure). Check the URL spelling and internet access.'
    };
  }
  return {
    code: 'API_UNAVAILABLE',
    message: 'Cloud API server is unreachable or refused the connection. Verify deployment status and endpoint URL.'
  };
}

export function evaluateHealthPayload(
  data: unknown,
  httpStatus: number,
  correlationId: string | null,
  checkedAt = new Date().toISOString()
): CloudHealthDiagnostics {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      reachable: true,
      healthy: false,
      cloudApiState: 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion: null,
      service: null,
      checkedAt,
      correlationId,
      errorCode: 'API_INVALID_RESPONSE',
      errorMessage: `Endpoint returned unexpected non-JSON health response (HTTP ${httpStatus}).`
    };
  }
  const obj = data as Record<string, unknown>;
  const service = typeof obj.service === 'string' ? obj.service : null;
  const apiVersion = typeof obj.version === 'string' ? obj.version : null;
  const db = obj.database && typeof obj.database === 'object' ? (obj.database as Record<string, unknown>) : null;

  if (service !== 'autotube-cloud-api' || !db || typeof db.connected !== 'boolean') {
    return {
      reachable: true,
      healthy: false,
      cloudApiState: 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion,
      service,
      checkedAt,
      correlationId,
      errorCode: 'API_INVALID_RESPONSE',
      errorMessage: 'Server did not identify as autotube-cloud-api with a valid health payload.'
    };
  }

  const dbConnected = Boolean(db.connected);
  const databaseDriver = typeof db.driver === 'string' ? db.driver : null;
  const workerObj = obj.worker && typeof obj.worker === 'object' ? (obj.worker as Record<string, unknown>) : null;
  const schedulerObj = obj.scheduler && typeof obj.scheduler === 'object' ? (obj.scheduler as Record<string, unknown>) : null;

  const workerRaw = typeof workerObj?.status === 'string' ? workerObj.status.toUpperCase() : 'UNKNOWN';
  const schedulerRaw = typeof schedulerObj?.status === 'string' ? schedulerObj.status.toUpperCase() : 'UNKNOWN';

  const workerState: ServiceComponentState =
    workerRaw === 'CONNECTED' ? 'CONNECTED' : workerRaw === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'UNKNOWN';
  const schedulerState: ServiceComponentState =
    schedulerRaw === 'CONFIGURED' ? 'CONFIGURED' : schedulerRaw === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'UNKNOWN';

  const isHealthy = httpStatus >= 200 && httpStatus < 300 && obj.status === 'ok' && dbConnected;

  return {
    reachable: true,
    healthy: isHealthy,
    cloudApiState: 'CONNECTED',
    databaseState: dbConnected ? 'CONNECTED' : 'UNAVAILABLE',
    databaseDriver,
    workerState,
    schedulerState,
    apiVersion,
    service,
    checkedAt,
    correlationId,
    errorCode: isHealthy ? null : dbConnected ? 'API_SERVER_ERROR' : 'API_UNAVAILABLE',
    errorMessage: isHealthy
      ? null
      : dbConnected
      ? `Cloud API reported degraded status (HTTP ${httpStatus}).`
      : 'Cloud API is reachable, but its database is currently unavailable.'
  };
}

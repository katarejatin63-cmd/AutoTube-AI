import { describe, expect, it } from 'vitest';
import {
  classifyNetworkError,
  evaluateHealthPayload,
  validateCloudApiUrl
} from './cloudConfig.js';

describe('Phase 10.1: Cloud API Startup Validation, Diagnostics & Production Policy', () => {
  it('returns API_NOT_CONFIGURED for missing or blank endpoints', () => {
    expect(validateCloudApiUrl('', { allowInsecureLocalhost: false }).code).toBe('API_NOT_CONFIGURED');
    expect(validateCloudApiUrl('   ', { allowInsecureLocalhost: false }).code).toBe('API_NOT_CONFIGURED');
    expect(validateCloudApiUrl(null, { allowInsecureLocalhost: false }).code).toBe('API_NOT_CONFIGURED');
  });

  it('rejects localhost, HTTP, private IPs, link-local, metadata, hex/decimal IPs, userinfo, and malformed URLs in production', () => {
    const blocked = [
      'http://127.0.0.1:4000',
      'https://127.0.0.1:4000',
      'https://localhost:4000',
      'https://sub.localhost',
      'http://api.example.com',
      'https://10.0.0.5',
      'https://172.16.1.10',
      'https://192.168.1.5',
      'https://169.254.169.254/latest/meta-data',
      'https://metadata.google.internal',
      'https://[::1]:4000',
      'https://[fe80::1]',
      'https://[fc00::1]',
      'https://[::ffff:127.0.0.1]',
      'https://2130706433',
      'https://0x7f000001',
      'https://user:pass@api.example.com',
      'ftp://api.example.com',
      'not-a-url'
    ];
    for (const raw of blocked) {
      const res = validateCloudApiUrl(raw, { allowInsecureLocalhost: false });
      expect(res.valid, `Expected blocked: ${raw}`).toBe(false);
      expect(res.code).toBe('INVALID_CLOUD_URL');
    }
  });

  it('accepts valid HTTPS cloud endpoints and strips trailing slashes', () => {
    const res = validateCloudApiUrl('https://autotube-api.onrender.com///', {
      allowInsecureLocalhost: false
    });
    expect(res.valid).toBe(true);
    expect(res.normalizedUrl).toBe('https://autotube-api.onrender.com');
    expect(res.hostname).toBe('autotube-api.onrender.com');
  });

  it('permits HTTP localhost only when explicitly running in development mode', () => {
    expect(
      validateCloudApiUrl('http://127.0.0.1:4000', { allowInsecureLocalhost: true }).valid
    ).toBe(true);
    expect(
      validateCloudApiUrl('http://localhost:4000', { allowInsecureLocalhost: true }).valid
    ).toBe(true);
    // Still rejects non-localhost HTTP even in dev
    expect(
      validateCloudApiUrl('http://api.example.com', { allowInsecureLocalhost: true }).valid
    ).toBe(false);
  });

  it('classifies TLS, DNS, timeout, and connection-refused errors cleanly without raw stack traces', () => {
    expect(classifyNetworkError(new Error('net::ERR_CERT_AUTHORITY_INVALID')).code).toBe('TLS_VALIDATION_FAILED');
    expect(classifyNetworkError(new Error('UNABLE_TO_VERIFY_LEAF_SIGNATURE')).code).toBe('TLS_VALIDATION_FAILED');
    expect(classifyNetworkError(new Error('net::ERR_NAME_NOT_RESOLVED')).code).toBe('DNS_RESOLUTION_FAILED');
    expect(classifyNetworkError(new Error('AbortError: operation aborted')).code).toBe('API_TIMEOUT');
    expect(classifyNetworkError(new Error('net::ERR_CONNECTION_REFUSED')).code).toBe('API_UNAVAILABLE');
    for (const msg of ['net::ERR_CERT_AUTHORITY_INVALID', 'net::ERR_CONNECTION_REFUSED']) {
      expect(classifyNetworkError(new Error(msg)).message).not.toContain('Error invoking remote method');
    }
  });

  it('evaluates /api/health strictly and separates API, DB, worker, and scheduler states', () => {
    const ok = evaluateHealthPayload(
      {
        status: 'ok',
        service: 'autotube-cloud-api',
        version: '0.1.0',
        database: { driver: 'postgres', connected: true, error: null },
        worker: { status: 'CONNECTED', activeCount: 1 },
        scheduler: { status: 'CONFIGURED' }
      },
      200,
      'corr-123'
    );
    expect(ok.healthy).toBe(true);
    expect(ok.cloudApiState).toBe('CONNECTED');
    expect(ok.databaseState).toBe('CONNECTED');
    expect(ok.workerState).toBe('CONNECTED');
    expect(ok.schedulerState).toBe('CONFIGURED');
    expect(ok.correlationId).toBe('corr-123');

    const dbDown = evaluateHealthPayload(
      {
        status: 'degraded',
        service: 'autotube-cloud-api',
        version: '0.1.0',
        database: { driver: 'postgres', connected: false, error: 'down' },
        worker: { status: 'UNAVAILABLE', activeCount: 0 },
        scheduler: { status: 'UNAVAILABLE' }
      },
      503,
      null
    );
    expect(dbDown.reachable).toBe(true);
    expect(dbDown.healthy).toBe(false);
    expect(dbDown.cloudApiState).toBe('CONNECTED');
    expect(dbDown.databaseState).toBe('UNAVAILABLE');
    expect(dbDown.workerState).toBe('UNAVAILABLE');
    expect(dbDown.schedulerState).toBe('UNAVAILABLE');

    const wrongService = evaluateHealthPayload({ status: 'ok', service: 'other-app' }, 200, null);
    expect(wrongService.healthy).toBe(false);
    expect(wrongService.errorCode).toBe('API_INVALID_RESPONSE');
  });
});

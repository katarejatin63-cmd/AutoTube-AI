import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type {
  CloudSecurityChecklistItem,
  NetworkProtectionPolicyRecord,
  SecurityLayerStatus
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import { defaultNetworkPolicy } from '../db/phase9Mappers.js';
import type { StructuredLogger } from './logger.js';
import { safeRecordSecurityEvent, type AuthenticatedRequest } from './shield.js';

export interface NetworkRuntimeMetrics {
  totalRequestsObserved: number;
  blockedIpRequests: number;
  blockedMethodRequests: number;
  rateLimitedRequests: number;
  suspiciousOriginHits: number;
  timedOutRequests: number;
  recentOrigins: Array<{ origin: string; blocked: boolean; count: number; lastSeenAt: string }>;
}

function normalizeIp(raw: string | undefined | null): string {
  if (!raw) return 'unknown';
  return raw.replace(/^::ffff:/i, '').trim();
}

export class NetworkProtectionService {
  private readonly config: AppConfig;
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;
  private cachedPolicy: NetworkProtectionPolicyRecord = defaultNetworkPolicy();
  private policyLoadedAt = 0;

  private totalRequestsObserved = 0;
  private blockedIpRequests = 0;
  private blockedMethodRequests = 0;
  private rateLimitedRequests = 0;
  private suspiciousOriginHits = 0;
  private timedOutRequests = 0;
  private readonly originCounts = new Map<string, { blocked: boolean; count: number; lastSeenAt: string }>();
  private readonly ipMinuteBuckets = new Map<string, { windowStartMs: number; count: number }>();

  constructor(params: { config: AppConfig; repo: StorageRepository; logger: StructuredLogger }) {
    this.config = params.config;
    this.repo = params.repo;
    this.logger = params.logger;
  }

  async getPolicy(forceReload = false): Promise<NetworkProtectionPolicyRecord> {
    if (forceReload || Date.now() - this.policyLoadedAt > 5000) {
      try {
        this.cachedPolicy = await this.repo.getNetworkProtectionPolicy();
        this.policyLoadedAt = Date.now();
      } catch {
        // Keep last valid in-memory policy during brief DB outages
      }
    }
    return this.cachedPolicy;
  }

  invalidatePolicyCache(): void {
    this.policyLoadedAt = 0;
  }

  recordCorsDecision(origin: string, blocked: boolean): void {
    const existing = this.originCounts.get(origin);
    this.originCounts.set(origin, {
      blocked,
      count: (existing?.count ?? 0) + 1,
      lastSeenAt: new Date().toISOString()
    });
    if (blocked) {
      this.suspiciousOriginHits += 1;
    }
    if (this.originCounts.size > 100) {
      const oldestKey = this.originCounts.keys().next().value;
      if (oldestKey) this.originCounts.delete(oldestKey);
    }
  }

  recordRateLimitHit(): void {
    this.rateLimitedRequests += 1;
  }

  getMetrics(): NetworkRuntimeMetrics {
    return {
      totalRequestsObserved: this.totalRequestsObserved,
      blockedIpRequests: this.blockedIpRequests,
      blockedMethodRequests: this.blockedMethodRequests,
      rateLimitedRequests: this.rateLimitedRequests,
      suspiciousOriginHits: this.suspiciousOriginHits,
      timedOutRequests: this.timedOutRequests,
      recentOrigins: Array.from(this.originCounts.entries())
        .map(([origin, stats]) => ({ origin, ...stats }))
        .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
        .slice(0, 25)
    };
  }

  getLayerStatuses(): SecurityLayerStatus[] {
    return [
      {
        layer: 'cloud_network',
        label: 'Cloud Network Layer',
        status: 'UNVERIFIED',
        providerScope: 'Render / Cloud Host (not deployed in local workspace)',
        implementedControls: [],
        limitations:
          'No cloud-provider L3/L4 firewall or DDoS mitigation has been verified on a live deployment. App middleware cannot replace cloud network firewalls.'
      },
      {
        layer: 'reverse_proxy_waf',
        label: 'Reverse Proxy / Free-Tier WAF Adapter',
        status: 'UNVERIFIED',
        providerScope: 'Cloudflare Free Proxy / Render TLS (adapter interface only)',
        implementedControls: ['trust proxy configured', 'CORS allowlist checked at API edge'],
        limitations:
          'No Cloudflare WAF ruleset or paid WAF subscription is active. Only configure genuine free-tier edge rules once deployed.'
      },
      {
        layer: 'express_api_firewall',
        label: 'Express API Firewall',
        status: 'FUNCTIONALLY_VERIFIED',
        providerScope: 'AutoTube Cloud API (Node.js / Express)',
        implementedControls: [
          'Helmet CSP headers (default-src none, frame-ancestors none)',
          'IP blocklist & optional allowlist enforcement',
          'Unsupported HTTP method blocking (TRACE/TRACK/CONNECT)',
          'Global (100 KB) & route-scoped body size caps',
          'High-risk endpoint-specific rate limiters',
          'Per-request correlation IDs & timeout guard',
          'Strict malformed JSON rejection & redacted errors'
        ],
        limitations: 'Single-process in-memory rate limits reset on API restart; move shared rate-limit state to Redis/edge if scaling horizontally.'
      },
      {
        layer: 'application_authorization',
        label: 'Application Authorization & Isolation',
        status: 'FUNCTIONALLY_VERIFIED',
        providerScope: 'AutoTube Shield RBAC + Vault + Worker Leases',
        implementedControls: [
          '12-permission centralized matrix (requirePermission)',
          'SHA-256 hashed expiring bearer sessions + session revocation',
          'Emergency Mode blocking uploads, credentials, skills & worker dispatches',
          'Scoped Credential Vault caller allowlist + credential_access_audit',
          'Manifest-scoped worker asset downloads & lease ownership checks',
          'DNS-pinned SSRF guards & declarative-only GitHub skill policy'
        ],
        limitations: 'V1 remains single-owner; multi-tenant SaaS IAM is out of scope for V1.'
      }
    ];
  }

  getCloudSecurityChecklist(): CloudSecurityChecklistItem[] {
    return [
      {
        id: 'https_tls',
        label: 'HTTPS / TLS Termination',
        layer: 'Reverse Proxy / Cloud Host',
        status: 'UNVERIFIED',
        verifiedLocally: false,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Render & Cloudflare provide free TLS on live deploy; local dev uses loopback HTTP.'
      },
      {
        id: 'pg_production_enforcement',
        label: 'PostgreSQL Mandatory in Production',
        layer: 'Database',
        status: 'FUNCTIONALLY_VERIFIED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'SQLite is blocked outside explicit dev/test; live remote DATABASE_URL remains unprovisioned.'
      },
      {
        id: 'secret_manager_separation',
        label: 'Cloud Secret Manager Separation',
        layer: 'Credential Protection',
        status: 'IMPLEMENTED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'DATABASE_URL, TOKEN_ENCRYPTION_KEY, WORKER_SHARED_SECRET, SCHEDULER_SHARED_SECRET cannot be stored in vault.'
      },
      {
        id: 'private_storage_buckets',
        label: 'Private Artifact Storage Access',
        layer: 'Cloud Storage',
        status: 'BLOCKED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Supabase/B2 adapters mock-verified with private object rules; live cloud buckets unprovisioned.'
      },
      {
        id: 'worker_auth_leases',
        label: 'Worker Shared Secret & Scoped Leases',
        layer: 'Cloud Workers',
        status: 'FUNCTIONALLY_VERIFIED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Constant-time X-Worker-Token, manifest-scoped asset access, expired-lease 409 guard.'
      },
      {
        id: 'scheduler_auth_quotas',
        label: 'Scheduler Auth & Zero-Cost Dispatch Caps',
        layer: 'Cloud Scheduler',
        status: 'FUNCTIONALLY_VERIFIED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'X-Scheduler-Token + cooldown dedup + monthly minute cap (1500 mins).'
      },
      {
        id: 'api_rate_limiting',
        label: 'Global & High-Risk Endpoint Rate Limiting',
        layer: 'Express API Firewall',
        status: 'FUNCTIONALLY_VERIFIED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Separate limiters on auth, OAuth, vault, skills, media uploads, publishing, deletion, and security.'
      },
      {
        id: 'log_redaction',
        label: 'Recursive Secret Redaction in Logs & Errors',
        layer: 'Observability',
        status: 'FUNCTIONALLY_VERIFIED',
        verifiedLocally: true,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Redacts OAuth secrets, API keys, Supabase/B2 keys, refresh tokens, and resumable URIs.'
      },
      {
        id: 'db_backups_recovery',
        label: 'Database Backups & Recovery Verification',
        layer: 'Operations',
        status: 'UNVERIFIED',
        verifiedLocally: false,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'Configure free-tier PostgreSQL snapshot/export schedule once remote DB is provisioned.'
      },
      {
        id: 'cloud_edge_waf',
        label: 'Cloudflare / Provider Edge WAF Rules',
        layer: 'Cloud Network Layer',
        status: 'UNVERIFIED',
        verifiedLocally: false,
        verifiedInCloud: false,
        freeTierCompatible: true,
        note: 'No paid WAF used; apply only genuine free-tier rules after deployment.'
      }
    ];
  }

  /**
   * Application-level request filter middleware enforcing blocked HTTP methods,
   * IP blocklist/allowlist, suspicious volume warning, and per-request timeout.
   */
  requestFilterMiddleware() {
    return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      this.totalRequestsObserved += 1;
      const policy = await this.getPolicy();
      const clientIp = normalizeIp(req.ip ?? req.socket.remoteAddress);

      // 1. Unsupported / dangerous HTTP method check
      if (policy.blockedMethods.includes(req.method.toUpperCase())) {
        this.blockedMethodRequests += 1;
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: 'HTTP_METHOD_BLOCKED',
          severity: 'medium',
          source: 'autotube_shield_network',
          ipAddress: clientIp,
          details: { method: req.method, path: req.path, correlationId: req.correlationId }
        });
        res.status(405).json({
          error: 'METHOD_NOT_ALLOWED',
          message: `HTTP method ${req.method} is blocked by AutoTube Shield`
        });
        return;
      }

      // 2. IP Blocklist / Allowlist enforcement
      if (policy.ipBlocklist.map(normalizeIp).includes(clientIp)) {
        this.blockedIpRequests += 1;
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: 'IP_BLOCKED_BY_POLICY',
          severity: 'high',
          source: 'autotube_shield_network',
          ipAddress: clientIp,
          details: { path: req.path, reason: 'ip_blocklist', correlationId: req.correlationId }
        });
        res.status(403).json({
          error: 'IP_BLOCKED',
          message: 'Client IP blocked by AutoTube Shield network policy'
        });
        return;
      }

      if (policy.ipAllowlist.length > 0 && !policy.ipAllowlist.map(normalizeIp).includes(clientIp)) {
        this.blockedIpRequests += 1;
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: 'IP_BLOCKED_BY_POLICY',
          severity: 'high',
          source: 'autotube_shield_network',
          ipAddress: clientIp,
          details: { path: req.path, reason: 'not_in_allowlist', correlationId: req.correlationId }
        });
        res.status(403).json({
          error: 'IP_NOT_ALLOWLISTED',
          message: 'Client IP is not permitted by AutoTube Shield allowlist'
        });
        return;
      }

      // 3. Suspicious per-IP volume tracking (warning event, does not replace rate limiters)
      const now = Date.now();
      const bucket = this.ipMinuteBuckets.get(clientIp);
      if (!bucket || now - bucket.windowStartMs > 60_000) {
        this.ipMinuteBuckets.set(clientIp, { windowStartMs: now, count: 1 });
      } else {
        bucket.count += 1;
        if (bucket.count === policy.suspiciousThresholdPerMin + 1) {
          await safeRecordSecurityEvent(this.repo, this.logger, {
            eventType: 'UNUSUAL_REQUEST_VOLUME',
            severity: 'medium',
            source: 'autotube_shield_network',
            ipAddress: clientIp,
            details: { requestsInMinute: bucket.count, threshold: policy.suspiciousThresholdPerMin }
          });
        }
      }

      // 4. Request timeout protection
      req.setTimeout(policy.requestTimeoutMs, () => {
        if (!res.headersSent) {
          this.timedOutRequests += 1;
          void safeRecordSecurityEvent(this.repo, this.logger, {
            eventType: 'REQUEST_TIMEOUT',
            severity: 'low',
            source: 'autotube_shield_network',
            ipAddress: clientIp,
            details: { path: req.path, timeoutMs: policy.requestTimeoutMs }
          });
          res.status(408).json({ error: 'REQUEST_TIMEOUT', message: 'Request exceeded AutoTube Shield timeout' });
        }
      });

      next();
    };
  }

  createEndpointLimiter(endpointGroup: string, defaultMax: number) {
    return rateLimit({
      windowMs: this.config.rateLimitWindowMs,
      max: () => Math.max(defaultMax, this.config.nodeEnv === 'test' ? Math.max(defaultMax, 250) : defaultMax),
      standardHeaders: true,
      legacyHeaders: false,
      handler: async (req: Request, res: Response) => {
        this.recordRateLimitHit();
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: 'HIGH_RISK_RATE_LIMIT_EXCEEDED',
          severity: 'high',
          source: `autotube_shield_${endpointGroup}_limiter`,
          ipAddress: req.ip ?? null,
          details: { endpointGroup, path: req.path, method: req.method }
        });
        res.status(429).json({
          error: 'RATE_LIMIT_EXCEEDED',
          message: `Too many ${endpointGroup} requests; blocked by AutoTube Shield`
        });
      }
    });
  }
}

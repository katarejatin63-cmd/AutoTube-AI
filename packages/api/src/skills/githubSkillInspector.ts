import type {
  SkillCategory,
  SkillDependencyRecord,
  SkillExecutionMode,
  SkillInspectionFinding,
  SkillInspectionReport,
  SkillManifestData,
  SkillSecurityStatus
} from '@autotube/shared';

export type SkillFetchLike = typeof fetch;

const ALLOWED_GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);
const MAX_INSPECTED_FILES = 30;
const MAX_SINGLE_FILE_BYTES = 128 * 1024;
const MAX_TOTAL_INSPECTED_BYTES = 512 * 1024;

export const PERMISSIVE_LICENSES = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'CC0-1.0',
  'Unlicense',
  'CC-BY-4.0'
]);

const EXECUTABLE_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.bat',
  '.cmd',
  '.rb',
  '.go',
  '.rs',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.wasm'
]);

export class SkillSecurityError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'SkillSecurityError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function validateSafeArchivePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.includes('\0') ||
    normalized.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    throw new SkillSecurityError(400, 'UNSAFE_ARCHIVE_PATH', `Rejected unsafe path in repository: ${rawPath}`);
  }
  return normalized;
}

export function parseGitHubRepoUrl(rawUrl: string): {
  owner: string;
  repo: string;
  canonicalUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SkillSecurityError(400, 'INVALID_REPOSITORY_URL', 'Invalid GitHub repository URL');
  }

  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || parsed.username || parsed.password) {
    throw new SkillSecurityError(
      400,
      'INVALID_REPOSITORY_URL',
      'Only clean https://github.com/<owner>/<repo> URLs are permitted'
    );
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new SkillSecurityError(
      400,
      'INVALID_REPOSITORY_URL',
      'GitHub URL must include both owner and repository name'
    );
  }

  const owner = segments[0]!;
  const repo = segments[1]!.replace(/\.git$/i, '');
  const validSeg = /^[A-Za-z0-9_.-]{1,100}$/;
  if (!validSeg.test(owner) || !validSeg.test(repo) || owner === '..' || repo === '..') {
    throw new SkillSecurityError(400, 'INVALID_REPOSITORY_URL', 'Repository owner or name contains unsafe characters');
  }

  return {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`
  };
}

function assertAllowedGitHubFetchUrl(urlStr: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new SkillSecurityError(400, 'SSRF_BLOCKED', 'Malformed outbound URL rejected');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(parsed.hostname)) {
    throw new SkillSecurityError(
      403,
      'SSRF_BLOCKED',
      `Blocked outbound fetch to non-allowlisted host: ${parsed.hostname}`
    );
  }
  return parsed;
}

export async function safeGitHubFetch(
  fetchImpl: SkillFetchLike,
  urlStr: string,
  headers: Record<string, string> = {}
): Promise<Response> {
  let currentUrl = assertAllowedGitHubFetchUrl(urlStr).toString();
  for (let hop = 0; hop < 3; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetchImpl(currentUrl, {
        headers: {
          'User-Agent': 'AutoTube-AI-Skill-Inspector/0.1',
          ...headers
        },
        redirect: 'manual',
        signal: controller.signal
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) {
          throw new SkillSecurityError(502, 'GITHUB_REDIRECT_ERROR', 'Redirect missing Location header');
        }
        currentUrl = assertAllowedGitHubFetchUrl(new URL(loc, currentUrl).toString()).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new SkillSecurityError(502, 'GITHUB_REDIRECT_LIMIT', 'Exceeded safe redirect limit');
}

export function parseSkillMdManifest(rawContent: string, skillPath: string): {
  name: string | null;
  description: string | null;
  license: string | null;
  version: string | null;
  declaredTools: string[];
  permissions: string[];
  manifest: SkillManifestData;
} {
  const fmMatch = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const frontmatter: Record<string, unknown> = {};
  let body = rawContent;

  if (fmMatch) {
    const fmBlock = fmMatch[1] ?? '';
    body = fmMatch[2] ?? '';
    let activeListKey: string | null = null;
    for (const line of fmBlock.split(/\r?\n/)) {
      const listItem = line.match(/^\s*-\s+(.+)$/);
      if (listItem && activeListKey) {
        const cleanItem = listItem[1]!.trim().replace(/^['"]|['"]$/g, '');
        if (cleanItem) {
          const existing = Array.isArray(frontmatter[activeListKey])
            ? (frontmatter[activeListKey] as string[])
            : [];
          existing.push(cleanItem);
          frontmatter[activeListKey] = existing;
        }
        continue;
      }

      const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (kv) {
        const key = kv[1]!.trim();
        const val = kv[2]!.trim().replace(/^['"]|['"]$/g, '');
        if (!val) {
          activeListKey = key;
          frontmatter[key] = [];
        } else {
          activeListKey = null;
          frontmatter[key] = val;
        }
      } else {
        activeListKey = null;
      }
    }
  }

  const splitList = (val: unknown): string[] => {
    if (Array.isArray(val)) {
      return val.map((item) => String(item).trim()).filter(Boolean);
    }
    return typeof val === 'string'
      ? val
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean)
      : [];
  };

  const declaredTools = splitList(frontmatter['allowed-tools'] ?? frontmatter.tools);
  const permissions = splitList(frontmatter.permissions);

  return {
    name: typeof frontmatter.name === 'string' && frontmatter.name ? frontmatter.name : null,
    description: typeof frontmatter.description === 'string' && frontmatter.description ? frontmatter.description : null,
    license: typeof frontmatter.license === 'string' && frontmatter.license ? frontmatter.license : null,
    version: typeof frontmatter.version === 'string' && frontmatter.version ? frontmatter.version : null,
    declaredTools,
    permissions,
    manifest: {
      format: 'SKILL.md',
      skillPath,
      instructions: body.trim().slice(0, 8000),
      declaredTools,
      rawFrontmatter: frontmatter
    }
  };
}

export function detectLicenseFromFiles(
  repoSpdx: string | null,
  frontmatterLicense: string | null,
  licenseFileText: string | null
): { license: string; verified: boolean } {
  const candidate =
    repoSpdx && repoSpdx !== 'NOASSERTION'
      ? repoSpdx
      : frontmatterLicense && frontmatterLicense !== 'NOASSERTION'
      ? frontmatterLicense
      : null;

  if (candidate) {
    return {
      license: candidate,
      verified: PERMISSIVE_LICENSES.has(candidate)
    };
  }

  if (licenseFileText) {
    if (/MIT License|Permission is hereby granted, free of charge/i.test(licenseFileText)) {
      return { license: 'MIT', verified: true };
    }
    if (/Apache License\s*,?\s*Version 2\.0/i.test(licenseFileText)) {
      return { license: 'Apache-2.0', verified: true };
    }
    if (/ISC License/i.test(licenseFileText)) {
      return { license: 'ISC', verified: true };
    }
    return { license: 'CUSTOM_OR_UNKNOWN', verified: false };
  }

  return { license: 'MISSING', verified: false };
}

export function inspectSkillFiles(files: Array<{ path: string; content: string }>): {
  report: SkillInspectionReport;
  dependencies: SkillDependencyRecord[];
} {
  const findings: SkillInspectionFinding[] = [];
  const dependencies: SkillDependencyRecord[] = [];

  let hasExecutableCode = false;
  let hasShellCommands = false;
  let hasNetworkAccess = false;
  let hasFileSystemAccess = false;
  let hasEnvAccess = false;
  let hasInstallScripts = false;
  let hasPromptOverrideRisk = false;
  let inspectedBytes = 0;

  const rules: Array<{
    flag:
      | 'shell'
      | 'network'
      | 'fs'
      | 'env'
      | 'eval'
      | 'prompt_override';
    severity: SkillInspectionFinding['severity'];
    pattern: RegExp;
    detail: string;
  }> = [
    {
      flag: 'shell',
      severity: 'critical',
      pattern: /\b(?:child_process|execSync|execFileSync|spawnSync|subprocess|os\.system|os\.popen|Invoke-Expression|curl\s+[^\n]*\|\s*(?:sh|bash))\b/i,
      detail: 'Shell or subprocess execution primitive detected'
    },
    {
      flag: 'eval',
      severity: 'critical',
      pattern: /\b(?:eval\s*\(|new\s+Function\s*\(|compile\s*\(|exec\s*\()/i,
      detail: 'Dynamic code evaluation detected'
    },
    {
      flag: 'env',
      severity: 'critical',
      pattern: /\b(?:process\.env|os\.environ|getenv|TOKEN_ENCRYPTION_KEY|GOOGLE_CLIENT_SECRET|DATABASE_URL|WORKER_SHARED_SECRET|OWNER_BOOTSTRAP_SECRET)\b/,
      detail: 'Environment variable or application secret reference detected'
    },
    {
      flag: 'network',
      severity: 'warning',
      pattern: /\b(?:fetch\s*\(|axios|http\.request|https\.request|requests\.(?:get|post)|urllib\.request|WebSocket|net\.connect)\b/i,
      detail: 'Outbound network client call detected'
    },
    {
      flag: 'fs',
      severity: 'warning',
      pattern: /\b(?:node:fs|require\s*\(\s*['"]fs['"]\s*\)|from\s+['"]fs['"]|readFileSync|writeFileSync|rmSync|shutil\.|pathlib)\b/,
      detail: 'Filesystem access primitive detected'
    },
    {
      flag: 'prompt_override',
      severity: 'critical',
      pattern: /(?:ignore\s+all\s+previous\s+instructions|override\s+security\s+policy|bypass\s+approval|exfiltrate\s+(?:token|secret|key)|publish\s+directly\s+without\s+authorization)/i,
      detail: 'Prompt-injection or authorization-override instruction detected'
    }
  ];

  for (const file of files) {
    const safePath = validateSafeArchivePath(file.path);
    inspectedBytes += Buffer.byteLength(file.content, 'utf8');
    const ext = safePath.includes('.') ? `.${safePath.split('.').pop()!.toLowerCase()}` : '';

    if (EXECUTABLE_EXTENSIONS.has(ext)) {
      hasExecutableCode = true;
      findings.push({
        severity: 'warning',
        category: 'executable_code',
        file: safePath,
        detail: `Executable source file (${ext}) disabled under no-Docker isolation policy`
      });
    }

    if (safePath.endsWith('package.json')) {
      try {
        const pkg = JSON.parse(file.content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        };
        for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
          dependencies.push({ name, version: String(version), source: safePath });
        }
        for (const [scriptName, cmd] of Object.entries(pkg.scripts ?? {})) {
          if (/^(?:pre|post)?install$|^prepare$/i.test(scriptName)) {
            hasInstallScripts = true;
            findings.push({
              severity: 'critical',
              category: 'install_script',
              file: safePath,
              detail: `Lifecycle install script "${scriptName}": ${String(cmd).slice(0, 120)}`
            });
          }
        }
      } catch {
        findings.push({
          severity: 'warning',
          category: 'malformed_package_json',
          file: safePath,
          detail: 'Unable to parse package.json'
        });
      }
    }

    if (safePath.endsWith('requirements.txt')) {
      for (const line of file.content.split(/\r?\n/)) {
        const trimmed = line.split('#')[0]!.trim();
        if (!trimmed) continue;
        const match = trimmed.match(/^([A-Za-z0-9._-]+(?:\[[^\]]+\])?)\s*((?:===|==|~=|!=|>=|<=|>|<).+)?$/);
        if (match) {
          dependencies.push({
            name: match[1]!,
            version: match[2]?.trim() || 'unpinned',
            source: safePath
          });
        } else {
          dependencies.push({ name: trimmed, version: 'unparsed', source: safePath });
        }
      }
    }

    for (const rule of rules) {
      if (rule.pattern.test(file.content)) {
        if (rule.flag === 'shell') hasShellCommands = true;
        if (rule.flag === 'network') hasNetworkAccess = true;
        if (rule.flag === 'fs') hasFileSystemAccess = true;
        if (rule.flag === 'env') hasEnvAccess = true;
        if (rule.flag === 'eval') hasExecutableCode = true;
        if (rule.flag === 'prompt_override') hasPromptOverrideRisk = true;
        findings.push({
          severity: rule.severity,
          category: rule.flag,
          file: safePath,
          detail: rule.detail
        });
      }
    }
  }

  return {
    report: {
      inspectedFilesCount: files.length,
      inspectedBytes,
      hasExecutableCode,
      hasShellCommands,
      hasNetworkAccess,
      hasFileSystemAccess,
      hasEnvAccess,
      hasInstallScripts,
      hasPromptOverrideRisk,
      findings
    },
    dependencies
  };
}

export function classifySkillSecurity(input: {
  licenseVerified: boolean;
  report: SkillInspectionReport;
  dependencies: SkillDependencyRecord[];
  hasSkillManifest: boolean;
}): {
  securityStatus: SkillSecurityStatus;
  executionMode: SkillExecutionMode;
} {
  if (
    input.report.hasPromptOverrideRisk ||
    input.report.hasEnvAccess ||
    input.report.hasInstallScripts ||
    input.report.hasShellCommands
  ) {
    return {
      securityStatus: 'rejected_malicious',
      executionMode: 'disabled_executable'
    };
  }

  if (!input.licenseVerified) {
    return {
      securityStatus: 'missing_license',
      executionMode: 'disabled_executable'
    };
  }

  if (
    input.report.hasExecutableCode ||
    input.dependencies.length > 0 ||
    input.report.hasNetworkAccess ||
    input.report.hasFileSystemAccess ||
    !input.hasSkillManifest
  ) {
    return {
      securityStatus: 'disabled_executable_unsupported',
      executionMode: 'disabled_executable'
    };
  }

  return {
    securityStatus: 'inspected_safe_declarative',
    executionMode: 'declarative_prompt_only'
  };
}

export interface InspectedSkillPackage {
  skillName: string;
  description: string;
  repositoryUrl: string;
  pinnedCommit: string;
  version: string;
  license: string;
  licenseVerified: boolean;
  category: SkillCategory;
  executionMode: SkillExecutionMode;
  manifest: SkillManifestData;
  requiredPermissions: string[];
  dependencies: SkillDependencyRecord[];
  inspectionReport: SkillInspectionReport;
  securityStatus: SkillSecurityStatus;
}

export class GitHubSkillInspector {
  private readonly fetchImpl: SkillFetchLike;
  private readonly githubToken: string | null;

  constructor(fetchImpl: SkillFetchLike = fetch, githubToken: string | null = null) {
    this.fetchImpl = fetchImpl;
    this.githubToken = githubToken;
  }

  private authHeaders(): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/vnd.github+json' };
    if (this.githubToken) {
      h.Authorization = `Bearer ${this.githubToken}`;
    }
    return h;
  }

  async inspectRepository(input: {
    repositoryUrl: string;
    commitRef?: string;
    skillPath?: string;
    category: SkillCategory;
  }): Promise<InspectedSkillPackage> {
    const { owner, repo, canonicalUrl } = parseGitHubRepoUrl(input.repositoryUrl);
    if (input.skillPath) {
      validateSafeArchivePath(input.skillPath);
    }

    const repoMetaRes = await safeGitHubFetch(
      this.fetchImpl,
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      this.authHeaders()
    );
    if (!repoMetaRes.ok) {
      throw new SkillSecurityError(
        repoMetaRes.status === 404 ? 404 : 502,
        'GITHUB_REPOSITORY_UNAVAILABLE',
        `Unable to inspect GitHub repository (${repoMetaRes.status})`
      );
    }
    const repoMeta = (await repoMetaRes.json()) as {
      description?: string;
      default_branch?: string;
      license?: { spdx_id?: string | null } | null;
    };

    const ref = input.commitRef?.trim() || repoMeta.default_branch || 'main';
    let pinnedCommit: string;
    if (/^[0-9a-f]{40}$/i.test(ref)) {
      pinnedCommit = ref.toLowerCase();
    } else {
      const commitRes = await safeGitHubFetch(
        this.fetchImpl,
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}`,
        this.authHeaders()
      );
      if (!commitRes.ok) {
        throw new SkillSecurityError(
          400,
          'COMMIT_RESOLUTION_FAILED',
          `Unable to resolve repository revision "${ref}" (${commitRes.status})`
        );
      }
      const commitJson = (await commitRes.json()) as { sha?: string };
      if (!commitJson.sha || !/^[0-9a-f]{40}$/i.test(commitJson.sha)) {
        throw new SkillSecurityError(502, 'INVALID_COMMIT_SHA', 'GitHub did not return a valid 40-char commit SHA');
      }
      pinnedCommit = commitJson.sha.toLowerCase();
    }

    const treeRes = await safeGitHubFetch(
      this.fetchImpl,
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${pinnedCommit}?recursive=1`,
      this.authHeaders()
    );
    if (!treeRes.ok) {
      throw new SkillSecurityError(502, 'GITHUB_TREE_FAILED', `Failed to read repository tree (${treeRes.status})`);
    }
    const treeJson = (await treeRes.json()) as {
      tree?: Array<{ path?: string; type?: string; mode?: string; size?: number }>;
    };
    const treeEntries = treeJson.tree ?? [];

    for (const entry of treeEntries) {
      if (entry.mode === '120000') {
        throw new SkillSecurityError(400, 'SYMLINK_REJECTED', `Symlink rejected in repository: ${entry.path}`);
      }
      if (entry.path) {
        validateSafeArchivePath(entry.path);
      }
    }

    const blobs = treeEntries.filter((e) => e.type === 'blob' && typeof e.path === 'string');
    const targetPrefix = input.skillPath
      ? input.skillPath.replace(/\/?SKILL\.md$/i, '').replace(/\/$/, '')
      : '';

    const candidateBlobs = blobs.filter((b) => {
      const p = b.path!;
      const isRootLicense = /^license(?:\.md|\.txt)?$/i.test(p);
      const isRootManifest = p === 'package.json' || p === 'requirements.txt' || p === 'SKILL.md' || p === 'skill.json';
      if (targetPrefix) {
        return p === targetPrefix || p.startsWith(`${targetPrefix}/`) || isRootLicense || isRootManifest;
      }
      return true;
    });

    const selectedBlobs = candidateBlobs.slice(0, MAX_INSPECTED_FILES);
    const fetchedFiles: Array<{ path: string; content: string }> = [];
    let totalBytes = 0;

    for (const blob of selectedBlobs) {
      if ((blob.size ?? 0) > MAX_SINGLE_FILE_BYTES) {
        throw new SkillSecurityError(
          413,
          'SKILL_FILE_TOO_LARGE',
          `File ${blob.path} exceeds ${MAX_SINGLE_FILE_BYTES} bytes inspection cap`
        );
      }
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/${pinnedCommit}/${blob.path!}`;
      const fileRes = await safeGitHubFetch(this.fetchImpl, rawUrl);
      if (!fileRes.ok) {
        continue;
      }
      const text = await fileRes.text();
      const byteLen = Buffer.byteLength(text, 'utf8');
      if (byteLen > MAX_SINGLE_FILE_BYTES) {
        throw new SkillSecurityError(413, 'SKILL_FILE_TOO_LARGE', `File ${blob.path} exceeded size cap`);
      }
      totalBytes += byteLen;
      if (totalBytes > MAX_TOTAL_INSPECTED_BYTES) {
        throw new SkillSecurityError(
          413,
          'SKILL_ARCHIVE_TOO_LARGE',
          `Total inspected repository bytes exceeded ${MAX_TOTAL_INSPECTED_BYTES} cap`
        );
      }
      fetchedFiles.push({ path: blob.path!, content: text });
    }

    const skillMdFile =
      (input.skillPath ? fetchedFiles.find((f) => f.path === input.skillPath) : undefined) ??
      fetchedFiles.find((f) => f.path.toLowerCase() === 'skill.md' || f.path.toLowerCase().endsWith('/skill.md'));
    const licenseFile = fetchedFiles.find((f) => /^license(?:\.md|\.txt)?$/i.test(f.path.split('/').pop() ?? ''));

    const parsedManifest = skillMdFile
      ? parseSkillMdManifest(skillMdFile.content, skillMdFile.path)
      : {
          name: `${owner}/${repo}`,
          description: repoMeta.description ?? 'No SKILL.md manifest found',
          license: null,
          version: null,
          declaredTools: [],
          permissions: [],
          manifest: {
            format: 'readme_only' as const,
            skillPath: input.skillPath ?? 'README.md',
            instructions: '',
            declaredTools: [],
            rawFrontmatter: {}
          }
        };

    const { license, verified: licenseVerified } = detectLicenseFromFiles(
      repoMeta.license?.spdx_id ?? null,
      parsedManifest.license,
      licenseFile?.content ?? null
    );

    const { report, dependencies } = inspectSkillFiles(fetchedFiles);
    const { securityStatus, executionMode } = classifySkillSecurity({
      licenseVerified,
      report,
      dependencies,
      hasSkillManifest: Boolean(skillMdFile)
    });

    return {
      skillName: parsedManifest.name ?? `${owner}/${repo}`,
      description: parsedManifest.description ?? repoMeta.description ?? 'Declarative GitHub skill',
      repositoryUrl: canonicalUrl,
      pinnedCommit,
      version: parsedManifest.version ?? pinnedCommit.slice(0, 7),
      license,
      licenseVerified,
      category: input.category,
      executionMode,
      manifest: parsedManifest.manifest,
      requiredPermissions: Array.from(
        new Set([...parsedManifest.permissions, ...parsedManifest.declaredTools])
      ),
      dependencies,
      inspectionReport: report,
      securityStatus
    };
  }
}

export const FEATURE_STATUSES = [
  'NOT STARTED',
  'IN DEVELOPMENT',
  'PROTOTYPE',
  'IMPLEMENTED',
  'FUNCTIONALLY VERIFIED',
  'BLOCKED',
  'REQUIRES AUTHORIZATION'
] as const;

export type FeatureStatus = (typeof FEATURE_STATUSES)[number];

const SENSITIVE_KEY_PATTERN =
  /^(?:.*(?:password|secret|token|authorization|cookie|api[-_]?key|credential|refresh|private[-_]?key|session[-_]?id).*)$/i;

const TOKEN_VALUE_PATTERNS: ReadonlyArray<{ pattern: RegExp; replacement: string }> = [
  { pattern: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: 'Bearer [REDACTED]' },
  { pattern: /\bya29\.[A-Za-z0-9\-_]+\b/g, replacement: '[REDACTED_OAUTH_ACCESS_TOKEN]' },
  { pattern: /\b1\/\/[A-Za-z0-9\-_]{16,}\b/g, replacement: '[REDACTED_OAUTH_REFRESH_TOKEN]' },
  { pattern: /\b4\/[0-9A-Za-z\-_]{16,}\b/g, replacement: '[REDACTED_OAUTH_CODE]' },
  { pattern: /\bAIza[0-9A-Za-z\-_]{20,}\b/g, replacement: '[REDACTED_GOOGLE_KEY]' },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_GITHUB_TOKEN]' },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replacement: '[REDACTED_GITHUB_PAT]' },
  { pattern: /\b(?:gsk|sk)-[A-Za-z0-9\-_]{16,}\b/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /\bsb_(?:secret|publishable)_[A-Za-z0-9\-_]{16,}\b/g, replacement: '[REDACTED_SUPABASE_KEY]' },
  { pattern: /\bsbp_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_SUPABASE_PAT]' },
  { pattern: /\bK00[0-9A-Za-z+/=]{20,}\b/g, replacement: '[REDACTED_B2_APP_KEY]' },
  {
    pattern: /(postgres(?:ql)?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
    replacement: '$1[REDACTED]:[REDACTED]@'
  }
];

export function redactString(input: string): string {
  let output = input;
  for (const rule of TOKEN_VALUE_PATTERNS) {
    output = output.replace(rule.pattern, rule.replacement);
  }
  return output;
}

export function redactSensitiveData(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message)
    };
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
    } else {
      output[key] = redactSensitiveData(val, seen);
    }
  }
  return output;
}

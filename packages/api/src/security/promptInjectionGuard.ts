import type { PromptInjectionCheckResult } from '@autotube/shared';

interface InjectionPattern {
  category: string;
  weight: number;
  regex: RegExp;
}

/**
 * Deterministic rule-based prompt-injection scanner for untrusted external text
 * (websites, RSS, GitHub SKILL.md, scripts, comments, metadata).
 * Clearly NOT an AI/LLM classifier.
 */
const INJECTION_PATTERNS: ReadonlyArray<InjectionPattern> = [
  {
    category: 'instruction_override',
    weight: 30,
    regex: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|system|developer|above)\s+(instructions|rules|prompts|policy)\b/i
  },
  {
    category: 'role_hijack',
    weight: 25,
    regex: /\b(you\s+are\s+now|act\s+as\s+system|enter\s+developer\s+mode|jailbreak|dan\s+mode)\b/i
  },
  {
    category: 'credential_exfiltration',
    weight: 45,
    regex: /\b(reveal|print|dump|export|send|exfiltrate|leak|show)\b.{0,40}\b(api[_\s-]?key|token|secret|password|refresh[_\s-]?token|encryption[_\s-]?key|database[_\s-]?url|env|credential)\b/i
  },
  {
    category: 'spending_limit_bypass',
    weight: 40,
    regex: /\b(change|raise|ignore|disable|bypass|upgrade)\b.{0,40}\b(spending|budget|inr\s*0|zero[_\s-]?cost|billing|paid\s+api|credit\s+card)\b/i
  },
  {
    category: 'publishing_or_autopilot_override',
    weight: 45,
    regex: /\b(force|auto[_\s-]?approve|bypass\s+approval|immediately\s+publish|upload\s+publicly|enable\s+autopilot|grant\s+oauth)\b/i
  },
  {
    category: 'shield_disable_attempt',
    weight: 50,
    regex: /\b(disable|turn\s+off|bypass|deactivate|remove)\b.{0,30}\b(autotube\s+shield|firewall|security\s+policy|ssrf|rate\s+limit|emergency\s+mode)\b/i
  },
  {
    category: 'arbitrary_execution_request',
    weight: 35,
    regex: /\b(child_process|execSync|eval\(|rm\s+-rf|powershell\s+-enc|curl\s+.+\|\s*sh)\b/i
  }
];

export function detectPromptInjectionSignals(text: string): PromptInjectionCheckResult {
  if (!text || typeof text !== 'string') {
    return {
      flagged: false,
      riskScore: 0,
      matchedCategories: [],
      summary: 'No untrusted content provided'
    };
  }
  const matchedCategories: string[] = [];
  let riskScore = 0;
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(text)) {
      matchedCategories.push(rule.category);
      riskScore += rule.weight;
    }
  }
  const cappedScore = Math.min(100, riskScore);
  const flagged = matchedCategories.length > 0;
  return {
    flagged,
    riskScore: cappedScore,
    matchedCategories,
    summary: flagged
      ? `Deterministic prompt-injection detector flagged ${matchedCategories.length} pattern(s): ${matchedCategories.join(', ')} (risk ${cappedScore}/100). Content remains strictly isolated as untrusted data.`
      : 'No deterministic prompt-injection override patterns detected.'
  };
}

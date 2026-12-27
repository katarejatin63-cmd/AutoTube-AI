import { z } from 'zod';

export const INTEGRATION_CONNECTION_STATES = [
  'NOT_REQUIRED',
  'NOT_CONFIGURED',
  'CONFIGURED_UNVERIFIED',
  'CONNECTED',
  'INVALID_CREDENTIAL',
  'EXPIRED',
  'REVOKED',
  'QUOTA_EXHAUSTED',
  'PROVIDER_UNAVAILABLE',
  'BLOCKED_BY_POLICY',
  'REQUIRES_AUTHORIZATION',
  'ROTATION_REQUIRED'
] as const;
export type IntegrationConnectionState = (typeof INTEGRATION_CONNECTION_STATES)[number];

export const INTEGRATION_PRICING_CLASSIFICATIONS = [
  'VERIFIED_FREE',
  'FREE_WITH_LIMITS',
  'PAID',
  'UNKNOWN',
  'UNAVAILABLE'
] as const;
export type IntegrationPricingClassification = (typeof INTEGRATION_PRICING_CLASSIFICATIONS)[number];

export const INTEGRATION_CATEGORIES = [
  'youtube_google',
  'ai_inference',
  'voice_generation',
  'image_generation',
  'speech_recognition',
  'research',
  'github',
  'cloud_storage',
  'database',
  'cloud_workers'
] as const;
export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

export const INTEGRATION_SECRET_KINDS = [
  'integration_credential',
  'integration_oauth_client',
  'infrastructure_secret',
  'no_secret_required'
] as const;
export type IntegrationSecretKind = (typeof INTEGRATION_SECRET_KINDS)[number];

export interface OfficialLinkEntry {
  url: string;
  purpose: 'website' | 'developer_portal' | 'documentation' | 'get_credentials' | 'pricing' | 'terms' | 'privacy';
  supportedProduct: string;
  lastVerifiedDate: string;
  verificationStatus: 'verified_official';
}

export interface IntegrationCatalogueEntry {
  id: string;
  name: string;
  category: IntegrationCategory;
  secretKind: IntegrationSecretKind;
  requiredForCore: boolean;
  description: string;
  whyNeeded: string;
  dependentFeatures: string[];
  requiredPermissions: string[];
  supportedFormats: string[];
  supportedLanguages: string[];
  credentialInputMode: 'oauth_flow' | 'api_key' | 'oauth_or_file' | 'json_file' | 'env_only' | 'none';
  supportedUploadFormat: 'google_oauth_client_json' | 'service_api_key_json' | null;
  pricingClassification: IntegrationPricingClassification;
  lastPricingVerifiedDate: string;
  freeQuota: string;
  usageRestrictions: string;
  billingRequirements: string;
  automaticOverageRisk: 'none' | 'low' | 'high' | 'unknown';
  accountEligibilityNote: string;
  supportsAutoRotation: boolean;
  rotationGuidance: string;
  officialLinks: {
    website: OfficialLinkEntry;
    developerPortal: OfficialLinkEntry;
    documentation: OfficialLinkEntry;
    getCredentials: OfficialLinkEntry;
    pricing: OfficialLinkEntry;
    termsAndPrivacy: OfficialLinkEntry[];
  };
}

export const VERIFIED_DATE_2026 = '2026-12-26';

export const INTEGRATION_CATALOGUE: ReadonlyArray<IntegrationCatalogueEntry> = [
  {
    id: 'google_youtube_oauth',
    name: 'Google OAuth & YouTube Data API v3',
    category: 'youtube_google',
    secretKind: 'integration_oauth_client',
    requiredForCore: true,
    description: 'Official Google OAuth 2.0 client authorizing channel identity verification, resumable video uploads, and thumbnail updates.',
    whyNeeded: 'Proves authoritative channel ownership (channels.list?mine=true) and enables owner-approved videos.insert uploads.',
    dependentFeatures: ['youtube_upload', 'youtube_analytics', 'channel_verification'],
    requiredPermissions: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.upload'],
    supportedFormats: ['mp4', 'png', 'jpeg'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'oauth_or_file',
    supportedUploadFormat: 'google_oauth_client_json',
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: '10,000 general units/day + isolated 100 videos.insert calls/day (Midnight PT reset)',
    usageRestrictions: 'V1 single-owner personal app only. Consent screen in Testing expires refresh tokens after 7 days.',
    billingRequirements: 'No credit card required for standard YouTube Data API v3 quota.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Requires an eligible Google account owner completing official OAuth consent; no account-sharing workarounds.',
    supportsAutoRotation: false,
    rotationGuidance: 'OAuth client secrets must be rotated manually inside Google Cloud Console Credentials; access tokens refresh automatically via OAuth.',
    officialLinks: {
      website: { url: 'https://console.cloud.google.com/', purpose: 'website', supportedProduct: 'Google Cloud Console', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://developers.google.com/youtube/v3', purpose: 'developer_portal', supportedProduct: 'YouTube Data API v3', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://developers.google.com/identity/protocols/oauth2', purpose: 'documentation', supportedProduct: 'Google OAuth 2.0', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://console.cloud.google.com/apis/credentials', purpose: 'get_credentials', supportedProduct: 'Google Cloud OAuth Credentials', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://developers.google.com/youtube/v3/determine_quota_cost', purpose: 'pricing', supportedProduct: 'YouTube API Quota Costs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://www.youtube.com/t/terms', purpose: 'terms', supportedProduct: 'YouTube Terms of Service', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
        { url: 'https://policies.google.com/privacy', purpose: 'privacy', supportedProduct: 'Google Privacy Policy', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'youtube_analytics_api',
    name: 'YouTube Analytics API v2',
    category: 'youtube_google',
    secretKind: 'integration_oauth_client',
    requiredForCore: false,
    description: 'Official reports.query API retrieving watch time, average view duration, retention ratios, subscribers gained, and daily video metrics.',
    whyNeeded: 'Powers the Analytics Intelligence Engine with real authorized channel performance without scraping YouTube Studio.',
    dependentFeatures: ['youtube_analytics'],
    requiredPermissions: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'],
    supportedFormats: ['json'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'oauth_flow',
    supportedUploadFormat: null,
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Separate project rate limits / QPD managed in Google Cloud Console.',
    usageRestrictions: 'Standard targeted reports.query may omit impressions/CTR (requires separate YouTube Reporting API bulk reach reports).',
    billingRequirements: 'No paid billing required within default free project quota.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Uses the same owner-authorized Google OAuth consent flow with incremental yt-analytics.readonly scope.',
    supportsAutoRotation: false,
    rotationGuidance: 'Authorize/re-authorize via official Google OAuth flow in Channels or Analytics.',
    officialLinks: {
      website: { url: 'https://console.cloud.google.com/', purpose: 'website', supportedProduct: 'Google Cloud Console', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://developers.google.com/youtube/analytics', purpose: 'developer_portal', supportedProduct: 'YouTube Analytics API', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://developers.google.com/youtube/analytics/reference/reports/query', purpose: 'documentation', supportedProduct: 'reports.query Reference', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://console.cloud.google.com/apis/credentials', purpose: 'get_credentials', supportedProduct: 'Google Cloud API Library & Credentials', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://developers.google.com/youtube/analytics/metrics', purpose: 'pricing', supportedProduct: 'YouTube Analytics Metrics', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://www.youtube.com/t/terms', purpose: 'terms', supportedProduct: 'YouTube Terms of Service', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
        { url: 'https://policies.google.com/privacy', purpose: 'privacy', supportedProduct: 'Google Privacy Policy', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'gemini_free_tier',
    name: 'Google AI Studio / Gemini API (Free Tier)',
    category: 'ai_inference',
    secretKind: 'integration_credential',
    requiredForCore: false,
    description: 'Optional zero-cost LLM adapter strictly limited to unbilled Google AI Studio free-tier projects.',
    whyNeeded: 'Enables AI-assisted topic discovery, script drafting, and research synthesis when eligible and authorized.',
    dependentFeatures: ['ai_script_generation'],
    requiredPermissions: ['Gemini API key (unbilled free-tier project only)'],
    supportedFormats: ['text', 'json'],
    supportedLanguages: ['en', 'hi', 'hinglish'],
    credentialInputMode: 'api_key',
    supportedUploadFormat: 'service_api_key_json',
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Project-level RPM/TPM/RPD resetting midnight PT (no grounding/batch).',
    usageRestrictions: 'High data-training risk on free tier; never send secrets/PII. Remains BLOCKED_BY_POLICY unless owner eligibility is independently confirmed.',
    billingRequirements: 'Must NOT attach a paid billing account.',
    automaticOverageRisk: 'low',
    accountEligibilityNote: 'Keep disabled unless an eligible adult account holder completes official setup. No age-checkbox workarounds.',
    supportsAutoRotation: false,
    rotationGuidance: 'Rotate API keys manually at Google AI Studio API Keys page.',
    officialLinks: {
      website: { url: 'https://aistudio.google.com/', purpose: 'website', supportedProduct: 'Google AI Studio', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://ai.google.dev/gemini-api/docs', purpose: 'developer_portal', supportedProduct: 'Gemini API', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://ai.google.dev/gemini-api/docs', purpose: 'documentation', supportedProduct: 'Gemini API Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://aistudio.google.com/apikey', purpose: 'get_credentials', supportedProduct: 'AI Studio API Keys', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://ai.google.dev/gemini-api/docs/pricing', purpose: 'pricing', supportedProduct: 'Gemini API Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://ai.google.dev/gemini-api/terms', purpose: 'terms', supportedProduct: 'Gemini API Terms', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'openrouter_free',
    name: 'OpenRouter (:free Model Variants)',
    category: 'ai_inference',
    secretKind: 'integration_credential',
    requiredForCore: false,
    description: 'Optional aggregator restricted strictly to openrouter/free or model IDs ending in :free.',
    whyNeeded: 'Provides an eligible zero-cost fallback LLM option when configured and permitted.',
    dependentFeatures: ['ai_script_generation'],
    requiredPermissions: ['OpenRouter API key (unfunded free models only)'],
    supportedFormats: ['text', 'json'],
    supportedLanguages: ['en', 'hi', 'hinglish'],
    credentialInputMode: 'api_key',
    supportedUploadFormat: 'service_api_key_json',
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Unfunded accounts: ~20 RPM / ~50 RPD (AutoTube caps at 40 RPD).',
    usageRestrictions: 'Third-party upstream hosts may log or train on free-route prompts. Blocked unless compliance-verified.',
    billingRequirements: 'Zero credits purchased; no credit card required.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Keep disabled unless an eligible adult account owner approves OpenRouter terms.',
    supportsAutoRotation: false,
    rotationGuidance: 'Rotate API keys manually on OpenRouter Keys dashboard.',
    officialLinks: {
      website: { url: 'https://openrouter.ai/', purpose: 'website', supportedProduct: 'OpenRouter', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://openrouter.ai/docs', purpose: 'developer_portal', supportedProduct: 'OpenRouter Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://openrouter.ai/docs', purpose: 'documentation', supportedProduct: 'OpenRouter API Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://openrouter.ai/keys', purpose: 'get_credentials', supportedProduct: 'OpenRouter API Keys', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://openrouter.ai/pricing', purpose: 'pricing', supportedProduct: 'OpenRouter Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://openrouter.ai/terms', purpose: 'terms', supportedProduct: 'OpenRouter Terms', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'null_tts_local',
    name: 'Null / Owner-Uploaded Narration Provider',
    category: 'voice_generation',
    secretKind: 'no_secret_required',
    requiredForCore: false,
    description: 'Safe zero-cost default requiring owner-uploaded WAV/MP3 narration or synthetic fixtures (clearly labeled ORIGINAL_FIXTURE).',
    whyNeeded: 'Ensures INR 0 compliance until a verified zero-cost cloud TTS provider is available.',
    dependentFeatures: ['voice_generation'],
    requiredPermissions: ['None'],
    supportedFormats: ['wav', 'mp3'],
    supportedLanguages: ['en', 'hi', 'hinglish'],
    credentialInputMode: 'none',
    supportedUploadFormat: null,
    pricingClassification: 'VERIFIED_FREE',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Unlimited owner uploads within storage cap.',
    usageRestrictions: 'Does NOT generate AI speech automatically.',
    billingRequirements: 'None (₹0).',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'No external account required.',
    supportsAutoRotation: false,
    rotationGuidance: 'Not applicable.',
    officialLinks: {
      website: { url: 'https://ffmpeg.org/', purpose: 'website', supportedProduct: 'FFmpeg Audio Tools', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://ffmpeg.org/documentation.html', purpose: 'developer_portal', supportedProduct: 'FFmpeg Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://ffmpeg.org/documentation.html', purpose: 'documentation', supportedProduct: 'FFmpeg Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://ffmpeg.org/documentation.html', purpose: 'get_credentials', supportedProduct: 'No credentials required', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://ffmpeg.org/legal.html', purpose: 'pricing', supportedProduct: 'FFmpeg Open Source License', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'commercial_paid_tts',
    name: 'Commercial Paid TTS (Blocked by ₹0 Policy)',
    category: 'voice_generation',
    secretKind: 'integration_credential',
    requiredForCore: false,
    description: 'Reference slot illustrating paid TTS enforcement; permanently disabled under the INR 0 budget constraint.',
    whyNeeded: 'Demonstrates automatic rejection of paid voice providers during failover and activation.',
    dependentFeatures: ['voice_generation'],
    requiredPermissions: ['Paid API subscription (PROHIBITED)'],
    supportedFormats: ['mp3', 'wav'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'api_key',
    supportedUploadFormat: 'service_api_key_json',
    pricingClassification: 'PAID',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'No approved zero-cost commercial tier.',
    usageRestrictions: 'PROHIBITED by INR 0 additional-spending rule.',
    billingRequirements: 'Paid plan / credit card (BLOCKED).',
    automaticOverageRisk: 'high',
    accountEligibilityNote: 'Blocked by policy.',
    supportsAutoRotation: false,
    rotationGuidance: 'Do not configure.',
    officialLinks: {
      website: { url: 'https://ffmpeg.org/', purpose: 'website', supportedProduct: 'Zero-Cost Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://ffmpeg.org/documentation.html', purpose: 'developer_portal', supportedProduct: 'Zero-Cost Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://ffmpeg.org/documentation.html', purpose: 'documentation', supportedProduct: 'Zero-Cost Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://ffmpeg.org/documentation.html', purpose: 'get_credentials', supportedProduct: 'Blocked under ₹0 policy', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://ffmpeg.org/legal.html', purpose: 'pricing', supportedProduct: 'Paid Tier Blocked', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'null_visual_local',
    name: 'Null / Owner-Uploaded Visual Asset Provider',
    category: 'image_generation',
    secretKind: 'no_secret_required',
    requiredForCore: false,
    description: 'Safe zero-cost default accepting owner-uploaded PNG/JPEG/WebP/sanitized SVG or ORIGINAL_FIXTURE graphics.',
    whyNeeded: 'Ensures INR 0 compliance until a verified free image-generation API is approved.',
    dependentFeatures: ['image_generation'],
    requiredPermissions: ['None'],
    supportedFormats: ['png', 'jpeg', 'webp', 'svg'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'none',
    supportedUploadFormat: null,
    pricingClassification: 'VERIFIED_FREE',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Unlimited owner uploads within storage cap.',
    usageRestrictions: 'Does NOT generate AI imagery automatically.',
    billingRequirements: 'None (₹0).',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'No external account required.',
    supportsAutoRotation: false,
    rotationGuidance: 'Not applicable.',
    officialLinks: {
      website: { url: 'https://ffmpeg.org/', purpose: 'website', supportedProduct: 'Local/Owner Assets', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://ffmpeg.org/documentation.html', purpose: 'developer_portal', supportedProduct: 'Media Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://ffmpeg.org/documentation.html', purpose: 'documentation', supportedProduct: 'Media Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://ffmpeg.org/documentation.html', purpose: 'get_credentials', supportedProduct: 'No credentials required', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://ffmpeg.org/legal.html', purpose: 'pricing', supportedProduct: 'Open Source', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'null_asr_local',
    name: 'Null / Script-Aligned Subtitle Prep (No ASR)',
    category: 'speech_recognition',
    secretKind: 'no_secret_required',
    requiredForCore: false,
    description: 'Manual & script-aligned Hindi/English/Hinglish SRT/VTT editor with strict UTF-8 timing validation.',
    whyNeeded: 'Prepares captions without claiming automatic speech transcription or calling paid ASR APIs.',
    dependentFeatures: ['speech_recognition'],
    requiredPermissions: ['None'],
    supportedFormats: ['srt', 'vtt'],
    supportedLanguages: ['en', 'hi', 'hinglish'],
    credentialInputMode: 'none',
    supportedUploadFormat: null,
    pricingClassification: 'VERIFIED_FREE',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Unlimited script-aligned subtitle prep.',
    usageRestrictions: 'No automatic speech-to-text transcription.',
    billingRequirements: 'None (₹0).',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'No external account required.',
    supportsAutoRotation: false,
    rotationGuidance: 'Not applicable.',
    officialLinks: {
      website: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'website', supportedProduct: 'W3C WebVTT Standard', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'developer_portal', supportedProduct: 'W3C WebVTT Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'documentation', supportedProduct: 'W3C WebVTT Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'get_credentials', supportedProduct: 'No credentials required', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'pricing', supportedProduct: 'Open Web Standard', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'unknown_price_external_provider',
    name: 'Unverified External API (UNKNOWN Pricing)',
    category: 'speech_recognition',
    secretKind: 'integration_credential',
    requiredForCore: false,
    description: 'Unverified pricing classification entry; kept permanently blocked from activation and failover.',
    whyNeeded: 'Demonstrates automatic rejection of unknown-cost services under INR 0 governance.',
    dependentFeatures: ['speech_recognition'],
    requiredPermissions: ['Unverified'],
    supportedFormats: ['json'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'api_key',
    supportedUploadFormat: 'service_api_key_json',
    pricingClassification: 'UNKNOWN',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Unknown — cannot activate.',
    usageRestrictions: 'BLOCKED_BY_POLICY until verified free pricing is documented.',
    billingRequirements: 'Unknown risk.',
    automaticOverageRisk: 'unknown',
    accountEligibilityNote: 'Blocked until verified.',
    supportsAutoRotation: false,
    rotationGuidance: 'Do not configure.',
    officialLinks: {
      website: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'website', supportedProduct: 'Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'developer_portal', supportedProduct: 'Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'documentation', supportedProduct: 'Policy Placeholder', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'get_credentials', supportedProduct: 'Disabled pending verification', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://www.w3.org/TR/webvtt1/', purpose: 'pricing', supportedProduct: 'Unknown Pricing Blocked', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'public_rss_research',
    name: 'Public Website & RSS Research Engine',
    category: 'research',
    secretKind: 'no_secret_required',
    requiredForCore: false,
    description: 'DNS-pinned SSRF-safe public HTML/RSS fetcher with SHA-256 content checksums and manual redirect policy.',
    whyNeeded: 'Gathers source-cited references without paid search APIs.',
    dependentFeatures: ['content_research'],
    requiredPermissions: ['Public HTTPS GET only'],
    supportedFormats: ['html', 'rss', 'atom'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'none',
    supportedUploadFormat: null,
    pricingClassification: 'VERIFIED_FREE',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Rate-limited public fetches with strict robots/SSRF bounds.',
    usageRestrictions: 'Blocks loopback, private IPs, metadata hosts, and redirects without revalidation.',
    billingRequirements: 'None (₹0).',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'No external account required.',
    supportsAutoRotation: false,
    rotationGuidance: 'Not applicable.',
    officialLinks: {
      website: { url: 'https://www.rssboard.org/rss-specification', purpose: 'website', supportedProduct: 'RSS 2.0 Specification', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://www.rssboard.org/rss-specification', purpose: 'developer_portal', supportedProduct: 'RSS 2.0 Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://www.rssboard.org/rss-specification', purpose: 'documentation', supportedProduct: 'RSS 2.0 Spec', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://www.rssboard.org/rss-specification', purpose: 'get_credentials', supportedProduct: 'No credentials required', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://www.rssboard.org/rss-specification', purpose: 'pricing', supportedProduct: 'Open Standard', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  },
  {
    id: 'github_skills_token',
    name: 'GitHub API Token (Skills & Optional Rate Limit)',
    category: 'github',
    secretKind: 'integration_credential',
    requiredForCore: false,
    description: 'Optional read-only GitHub Personal Access Token increasing public skill inspection rate limits.',
    whyNeeded: 'Allows inspecting declarative GitHub SKILL.md repositories without hitting unauthenticated 60 req/hr limit.',
    dependentFeatures: ['github_skills'],
    requiredPermissions: ['Public read-only (no repo write/admin)'],
    supportedFormats: ['json', 'md'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'api_key',
    supportedUploadFormat: 'service_api_key_json',
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: '5,000 req/hr authenticated REST quota; 2,000 private Linux Actions mins/mo.',
    usageRestrictions: 'Never grant repo write/secrets permissions to the skill inspection token.',
    billingRequirements: 'No card required on GitHub Free.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Standard GitHub account terms apply.',
    supportsAutoRotation: false,
    rotationGuidance: 'Create replacement fine-grained read-only token in GitHub Settings -> Tokens.',
    officialLinks: {
      website: { url: 'https://github.com/', purpose: 'website', supportedProduct: 'GitHub', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://docs.github.com/en/rest', purpose: 'developer_portal', supportedProduct: 'GitHub REST API', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://docs.github.com/en/authentication/keeping-your-account-and-device-secure/managing-your-personal-access-tokens', purpose: 'documentation', supportedProduct: 'GitHub Personal Access Tokens', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://github.com/settings/tokens', purpose: 'get_credentials', supportedProduct: 'GitHub Token Settings', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://github.com/pricing', purpose: 'pricing', supportedProduct: 'GitHub Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service', purpose: 'terms', supportedProduct: 'GitHub Terms of Service', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'supabase_storage',
    name: 'Supabase Storage (Free Tier <= 50 MB/file)',
    category: 'cloud_storage',
    secretKind: 'infrastructure_secret',
    requiredForCore: false,
    description: 'Private artifact bucket adapter suitable for ECO renders (<= 45 MB), audio, images, and subtitle sidecars.',
    whyNeeded: 'Stores private media & rendered outputs shared between Cloud API and ephemeral workers.',
    dependentFeatures: ['video_rendering'],
    requiredPermissions: ['Private bucket access via deployment secret manager'],
    supportedFormats: ['mp4', 'png', 'jpeg', 'wav', 'mp3', 'srt', 'vtt'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'env_only',
    supportedUploadFormat: null,
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: '1 GB storage free tier; 50 MB max single file upload.',
    usageRestrictions: 'STANDARD 1080p renders > 50 MB require Backblaze B2 instead.',
    billingRequirements: 'No card required on Free tier.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Managed in cloud deployment environment variables (SUPABASE_URL / SUPABASE_SERVICE_KEY).',
    supportsAutoRotation: false,
    rotationGuidance: 'Rotate service keys inside Supabase Project Settings -> API and update deployment env vars.',
    officialLinks: {
      website: { url: 'https://supabase.com/', purpose: 'website', supportedProduct: 'Supabase', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://supabase.com/docs', purpose: 'developer_portal', supportedProduct: 'Supabase Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://supabase.com/docs/guides/storage', purpose: 'documentation', supportedProduct: 'Supabase Storage Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://supabase.com/dashboard', purpose: 'get_credentials', supportedProduct: 'Supabase Dashboard', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://supabase.com/pricing', purpose: 'pricing', supportedProduct: 'Supabase Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://supabase.com/terms', purpose: 'terms', supportedProduct: 'Supabase Terms', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'backblaze_b2',
    name: 'Backblaze B2 Cloud Storage (Private)',
    category: 'cloud_storage',
    secretKind: 'infrastructure_secret',
    requiredForCore: false,
    description: 'Private object storage adapter supporting larger rendered MP4s up to 500 MB within the 10 GB free allowance.',
    whyNeeded: 'Supports STANDARD 1080p FFmpeg renders exceeding Supabase Free 50 MB single-file cap.',
    dependentFeatures: ['video_rendering'],
    requiredPermissions: ['Private bucket Application Key via deployment env'],
    supportedFormats: ['mp4', 'png', 'jpeg', 'wav', 'mp3', 'srt', 'vtt'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'env_only',
    supportedUploadFormat: null,
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: '10 GB storage, 1 GB/day download egress (9 GB app cap).',
    usageRestrictions: 'Keep buckets private; app stops uploads at 9 GB cap.',
    billingRequirements: 'Verify zero-spend account configuration; avoid overages.',
    automaticOverageRisk: 'low',
    accountEligibilityNote: 'Managed in deployment environment variables (B2_KEY_ID / B2_APP_KEY / B2_BUCKET_ID).',
    supportsAutoRotation: false,
    rotationGuidance: 'Rotate Application Keys inside Backblaze B2 console and update deployment secrets.',
    officialLinks: {
      website: { url: 'https://www.backblaze.com/', purpose: 'website', supportedProduct: 'Backblaze', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://www.backblaze.com/docs/cloud-storage', purpose: 'developer_portal', supportedProduct: 'Backblaze B2 Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://www.backblaze.com/docs/cloud-storage', purpose: 'documentation', supportedProduct: 'Backblaze Cloud Storage Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://secure.backblaze.com/b2_buckets.htm', purpose: 'get_credentials', supportedProduct: 'Backblaze B2 Buckets & Keys', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://www.backblaze.com/cloud-storage/pricing', purpose: 'pricing', supportedProduct: 'Backblaze B2 Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://www.backblaze.com/company/policy/terms-of-service.html', purpose: 'terms', supportedProduct: 'Backblaze Terms', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'postgres_database',
    name: 'PostgreSQL Database (Neon / Supabase)',
    category: 'database',
    secretKind: 'infrastructure_secret',
    requiredForCore: true,
    description: 'Mandatory production relational store (migrations 001–010). SQLite prohibited outside dev/test.',
    whyNeeded: 'Persists users, sessions, consent records, encrypted tokens, jobs, analytics, and audit events.',
    dependentFeatures: ['video_rendering', 'youtube_upload', 'youtube_analytics', 'ai_script_generation'],
    requiredPermissions: ['DATABASE_URL in deployment secret manager only'],
    supportedFormats: ['sql'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'env_only',
    supportedUploadFormat: null,
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'Supabase Free 500 MB PG / Neon Free scale-to-zero PG.',
    usageRestrictions: 'Never store DATABASE_URL in Credential Vault or Desktop UI.',
    billingRequirements: 'No card required on Free tier.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Managed strictly in Cloud API deployment environment.',
    supportsAutoRotation: false,
    rotationGuidance: 'Reset database password in provider dashboard and redeploy DATABASE_URL.',
    officialLinks: {
      website: { url: 'https://supabase.com/', purpose: 'website', supportedProduct: 'Supabase / Neon PostgreSQL', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://supabase.com/docs', purpose: 'developer_portal', supportedProduct: 'Supabase PostgreSQL Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://supabase.com/docs', purpose: 'documentation', supportedProduct: 'PostgreSQL Docs', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://supabase.com/dashboard', purpose: 'get_credentials', supportedProduct: 'Supabase Dashboard', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://neon.com/pricing', purpose: 'pricing', supportedProduct: 'Neon Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: [
        { url: 'https://supabase.com/terms', purpose: 'terms', supportedProduct: 'Supabase Terms', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' }
      ]
    }
  },
  {
    id: 'cloud_workers_dispatch',
    name: 'Cloud Workers (GitHub Actions & Cloudflare Cron)',
    category: 'cloud_workers',
    secretKind: 'infrastructure_secret',
    requiredForCore: true,
    description: 'Ephemeral FFmpeg rendering runner (.github/workflows/cloud-worker.yml) triggered by Cloudflare Cron (*/15 * * * *).',
    whyNeeded: 'Executes heavy rendering and upload jobs in the cloud without requiring the Desktop PC to stay powered on.',
    dependentFeatures: ['video_rendering', 'youtube_upload'],
    requiredPermissions: ['WORKER_SHARED_SECRET, SCHEDULER_SHARED_SECRET, GITHUB_DISPATCH_TOKEN in deployment secret manager'],
    supportedFormats: ['mp4', 'yaml'],
    supportedLanguages: ['multi'],
    credentialInputMode: 'env_only',
    supportedUploadFormat: null,
    pricingClassification: 'FREE_WITH_LIMITS',
    lastPricingVerifiedDate: VERIFIED_DATE_2026,
    freeQuota: 'GitHub Free 2,000 Linux mins/mo (app cap 1,500); Cloudflare Workers Free 100k req/day.',
    usageRestrictions: 'No Docker, no permanent paid runners, no FFmpeg inside Cloudflare Worker.',
    billingRequirements: 'No card required on Free tier.',
    automaticOverageRisk: 'none',
    accountEligibilityNote: 'Infrastructure secrets stay strictly inside Render / GitHub / Cloudflare secret managers.',
    supportsAutoRotation: false,
    rotationGuidance: 'Rotate WORKER_SHARED_SECRET & SCHEDULER_SHARED_SECRET in both API and worker secret stores.',
    officialLinks: {
      website: { url: 'https://render.com/', purpose: 'website', supportedProduct: 'Render / GitHub Actions / Cloudflare', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      developerPortal: { url: 'https://developers.cloudflare.com/workers/configuration/cron-triggers/', purpose: 'developer_portal', supportedProduct: 'Cloudflare Workers Cron', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      documentation: { url: 'https://developers.cloudflare.com/workers/configuration/cron-triggers/', purpose: 'documentation', supportedProduct: 'Cloudflare Cron Triggers', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      getCredentials: { url: 'https://github.com/settings/tokens', purpose: 'get_credentials', supportedProduct: 'GitHub Actions Dispatch Token', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      pricing: { url: 'https://render.com/pricing', purpose: 'pricing', supportedProduct: 'Render Pricing', lastVerifiedDate: VERIFIED_DATE_2026, verificationStatus: 'verified_official' },
      termsAndPrivacy: []
    }
  }
];

export const ALLOWLISTED_OFFICIAL_HOSTS: ReadonlySet<string> = new Set([
  'console.cloud.google.com',
  'developers.google.com',
  'www.youtube.com',
  'policies.google.com',
  'aistudio.google.com',
  'ai.google.dev',
  'openrouter.ai',
  'ffmpeg.org',
  'www.w3.org',
  'www.rssboard.org',
  'github.com',
  'docs.github.com',
  'supabase.com',
  'www.backblaze.com',
  'secure.backblaze.com',
  'neon.com',
  'render.com',
  'developers.cloudflare.com'
]);

export function isAllowlistedOfficialUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWLISTED_OFFICIAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function validateIntegrationCatalogue(
  entries: ReadonlyArray<IntegrationCatalogueEntry> = INTEGRATION_CATALOGUE
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      errors.push(`Duplicate catalogue id: ${entry.id}`);
    }
    seenIds.add(entry.id);
    const urls = [
      entry.officialLinks.website.url,
      entry.officialLinks.developerPortal.url,
      entry.officialLinks.documentation.url,
      entry.officialLinks.getCredentials.url,
      entry.officialLinks.pricing.url,
      ...entry.officialLinks.termsAndPrivacy.map((t) => t.url)
    ];
    for (const u of urls) {
      if (!isAllowlistedOfficialUrl(u)) {
        errors.push(`Non-allowlisted or invalid official URL in ${entry.id}: ${u}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export interface FeatureDependencyDefinition {
  featureKey: string;
  label: string;
  description: string;
  requiredIntegrations: string[];
  optionalIntegrations: string[];
}

export const FEATURE_DEPENDENCY_MAP: ReadonlyArray<FeatureDependencyDefinition> = [
  {
    featureKey: 'content_research',
    label: 'Content Research',
    description: 'Source-aware DNS-pinned public web & RSS evidence collection.',
    requiredIntegrations: ['public_rss_research'],
    optionalIntegrations: ['github_skills_token']
  },
  {
    featureKey: 'ai_script_generation',
    label: 'AI Script Generation',
    description: 'Original script and storyboard drafting via compliance-gated zero-cost LLM providers.',
    requiredIntegrations: ['postgres_database'],
    optionalIntegrations: ['gemini_free_tier', 'openrouter_free']
  },
  {
    featureKey: 'voice_generation',
    label: 'Voice Generation',
    description: 'Narration staging using owner-uploaded WAV/MP3 or approved zero-cost TTS.',
    requiredIntegrations: ['null_tts_local'],
    optionalIntegrations: ['commercial_paid_tts']
  },
  {
    featureKey: 'image_generation',
    label: 'Image Generation',
    description: 'Visual staging using owner-uploaded graphics or approved zero-cost image APIs.',
    requiredIntegrations: ['null_visual_local'],
    optionalIntegrations: []
  },
  {
    featureKey: 'speech_recognition',
    label: 'Speech Recognition & Subtitles',
    description: 'Manual & script-aligned Hindi/English/Hinglish SRT/VTT captions.',
    requiredIntegrations: ['null_asr_local'],
    optionalIntegrations: ['unknown_price_external_provider']
  },
  {
    featureKey: 'video_rendering',
    label: 'Video Rendering (FFmpeg Cloud)',
    description: 'Storyboard-driven cloud FFmpeg rendering and FFprobe QA verification.',
    requiredIntegrations: ['postgres_database', 'cloud_workers_dispatch'],
    optionalIntegrations: ['supabase_storage', 'backblaze_b2']
  },
  {
    featureKey: 'youtube_upload',
    label: 'YouTube Upload & Scheduling',
    description: 'Owner-approved resumable videos.insert, thumbnails.set, and publishAt scheduling.',
    requiredIntegrations: ['google_youtube_oauth', 'postgres_database', 'cloud_workers_dispatch'],
    optionalIntegrations: ['supabase_storage', 'backblaze_b2']
  },
  {
    featureKey: 'youtube_analytics',
    label: 'YouTube Analytics Intelligence',
    description: 'Official YouTube Analytics v2 reports.query & deterministic Channel Brain insights.',
    requiredIntegrations: ['google_youtube_oauth', 'youtube_analytics_api'],
    optionalIntegrations: []
  },
  {
    featureKey: 'github_skills',
    label: 'GitHub AI Skills Manager',
    description: 'SSRF-safe inspection of pinned declarative SKILL.md repositories.',
    requiredIntegrations: ['postgres_database'],
    optionalIntegrations: ['github_skills_token']
  }
];

export const StoreCredentialInputSchema = z.object({
  apiKey: z.string().trim().min(8, 'Credential must be at least 8 characters').max(4096).optional(),
  clientId: z.string().trim().min(8).max(300).optional(),
  clientSecret: z.string().trim().min(8).max(300).optional(),
  redirectUri: z.string().trim().url().max(400).optional(),
  label: z.string().trim().min(2).max(120).optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  rotationReminderAt: z.string().datetime({ offset: true }).nullable().optional(),
  expectedVersionNumber: z.number().int().min(1).optional(),
  ownerAuthorized: z.boolean().default(true)
});
export type StoreCredentialInput = z.infer<typeof StoreCredentialInputSchema>;

export const CredentialFileUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  format: z.enum(['google_oauth_client_json', 'service_api_key_json']),
  contentBase64: z.string().trim().min(4).max(48_000),
  expectedVersionNumber: z.number().int().min(1).optional()
});

export const ProviderSelectionPolicySchema = z.object({
  primaryProviderId: z.string().trim().min(2).max(120).nullable(),
  backupProviders: z.array(z.string().trim().min(2).max(120)).max(10).default([]),
  allowedProviders: z.array(z.string().trim().min(2).max(120)).max(15).default([]),
  priorityOrder: z.array(z.string().trim().min(2).max(120)).max(15).default([]),
  automaticFailover: z.boolean().default(false),
  maxRetries: z.number().int().min(0).max(5).default(2),
  quotaLimit: z.number().int().min(1).max(100_000).nullable().optional(),
  privacyRequirement: z.enum(['no_training_preferred', 'zero_external_data', 'standard_free_tier']).default('zero_external_data')
});
export type ProviderSelectionPolicyInput = z.infer<typeof ProviderSelectionPolicySchema>;

export const VaultKeyRotationSchema = z.object({
  newKeyHex: z.string().regex(/^[0-9a-fA-F]{64}$/, 'newKeyHex must be 64 hex chars (32 bytes)'),
  newKeyVersion: z.string().trim().min(2).max(32).regex(/^[a-zA-Z0-9._-]+$/)
});

export interface StoredCredentialSummary {
  id: string;
  integrationId: string;
  category: IntegrationCategory;
  providerName: string;
  secretKind: IntegrationSecretKind;
  maskedIdentifier: string;
  lastFour: string | null;
  keyVersion: string;
  versionNumber: number;
  expiresAt: string | null;
  rotationReminderAt: string | null;
  healthState: IntegrationConnectionState;
  lastVerifiedAt: string | null;
  lastSuccessfulOpAt: string | null;
  lastFailureAt: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  quotaState: string;
  pricingClassification: IntegrationPricingClassification;
  ownerAuthorized: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CredentialHistoryRecord {
  id: string;
  integrationId: string;
  action: string;
  actor: string;
  keyVersion: string | null;
  maskedIdentifier: string | null;
  healthState: IntegrationConnectionState | null;
  note: string | null;
  createdAt: string;
}

export interface ProviderSelectionPolicyRecord extends ProviderSelectionPolicyInput {
  id: string;
  userId: string;
  featureKey: string;
  activeProviderId: string | null;
  updatedAt: string;
}

export interface ProviderSwitchEventRecord {
  id: string;
  userId: string;
  featureKey: string;
  previousProviderId: string | null;
  newProviderId: string | null;
  reason: string;
  costClassification: IntegrationPricingClassification;
  authorizationDecision: string;
  result: string;
  createdAt: string;
}

export interface InfrastructureSecretStatus {
  envVar: string;
  label: string;
  configured: boolean;
  healthState: IntegrationConnectionState;
  source: 'deployment_secret_manager';
  maskedDisplay: string;
  rotationNote: string;
}

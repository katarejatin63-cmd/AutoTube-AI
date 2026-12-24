import { describe, expect, it } from 'vitest';
import {
  assertValidTaskTransition,
  canTransitionTaskState,
  ChannelConfigInputSchema,
  redactSensitiveData
} from './index.js';

describe('@autotube/shared', () => {
  it('enforces valid task state transitions', () => {
    expect(canTransitionTaskState('QUEUED', 'RUNNING')).toBe(true);
    expect(canTransitionTaskState('QUEUED', 'PUBLISHED')).toBe(false);
    expect(canTransitionTaskState('CANCELLED', 'QUEUED')).toBe(false);
    expect(() => assertValidTaskTransition('PUBLISHED', 'QUEUED')).toThrow();
  });

  it('redacts sensitive fields and credential strings recursively', () => {
    const input = {
      email: 'owner@example.com',
      password: 'super-secret-password',
      refreshToken: 'ya29.abc1234567890',
      nested: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
        dbUrl: 'postgresql://postgres:mysecretpass@db.example.com:5432/postgres',
        safeMessage: 'Channel saved successfully'
      }
    };

    const redacted = redactSensitiveData(input) as Record<string, unknown>;
    expect(redacted.email).toBe('owner@example.com');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.refreshToken).toBe('[REDACTED]');
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.authorization).toBe('[REDACTED]');
    expect(nested.dbUrl).toBe('postgresql://[REDACTED]:[REDACTED]@db.example.com:5432/postgres');
    expect(nested.safeMessage).toBe('Channel saved successfully');
  });

  it('validates channel configuration defaults safely', () => {
    const parsed = ChannelConfigInputSchema.parse({
      channelName: 'Physics Explained Hindi',
      niche: 'Science and Physics',
      targetAudience: 'High school and university students',
      language: 'Hindi'
    });
    expect(parsed.publishingMode).toBe('approval');
    expect(parsed.preferredDurationSec).toBe(480);
    expect(parsed.videoFormats).toEqual(['16:9']);
  });
});

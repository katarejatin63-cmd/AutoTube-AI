import crypto from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encryptSecret(plaintext: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('Encryption key must be 32 bytes (64 hex chars)');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string, keyHex: string): string {
  const parts = payload.split(':');
  if (parts[0] === 'v1' && parts.length === 4) {
    const [, ivHex, tagHex, dataHex] = parts;
    if (!ivHex || !tagHex || !dataHex) {
      throw new Error('Malformed encrypted payload');
    }
    const key = Buffer.from(keyHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  }
  if (parts[0] === 'v2' && parts.length === 5) {
    const [, , ivHex, tagHex, dataHex] = parts;
    if (!ivHex || !tagHex || !dataHex) {
      throw new Error('Malformed v2 encrypted payload');
    }
    const key = Buffer.from(keyHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  }
  throw new Error('Unsupported encrypted payload format');
}

export function encryptSecretWithVersion(plaintext: string, keyHex: string, keyVersion = 'k1'): string {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('Encryption key must be 32 bytes (64 hex chars)');
  }
  const safeVersion = keyVersion.replace(/[^a-zA-Z0-9._-]/g, '') || 'k1';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2:${safeVersion}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function getEncryptedPayloadKeyVersion(payload: string): string {
  const parts = payload.split(':');
  if (parts[0] === 'v2' && parts.length === 5 && parts[1]) return parts[1];
  if (parts[0] === 'v1' && parts.length === 4) return 'v1';
  return 'unknown';
}

export function decryptSecretWithKeyring(
  payload: string,
  primaryKeyHex: string,
  fallbackKeysByVersion?: ReadonlyMap<string, string>
): { plaintext: string; keyVersion: string } {
  const version = getEncryptedPayloadKeyVersion(payload);
  const orderedKeys: string[] = [];
  const versionMatch = fallbackKeysByVersion?.get(version);
  if (versionMatch) orderedKeys.push(versionMatch);
  orderedKeys.push(primaryKeyHex);
  if (fallbackKeysByVersion) {
    for (const k of fallbackKeysByVersion.values()) {
      if (!orderedKeys.includes(k)) orderedKeys.push(k);
    }
  }
  let lastError: unknown;
  for (const keyHex of orderedKeys) {
    try {
      return { plaintext: decryptSecret(payload, keyHex), keyVersion: version };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt secret with active keyring');
}

export function rotateEncryptedSecret(
  payload: string,
  oldKeyHex: string,
  newKeyHex: string,
  newKeyVersion: string
): string {
  const plaintext = decryptSecret(payload, oldKeyHex);
  return encryptSecretWithVersion(plaintext, newKeyHex, newKeyVersion);
}

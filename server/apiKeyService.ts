import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiKeyPublicRecord, PlanTierId } from '../src/types/platform.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const KEYS_FILE = path.resolve(DATA_DIR, 'api-keys.json');

interface StoredApiKeyRecord extends ApiKeyPublicRecord {
  tokenHash: string;
}

const VALID_SCOPES = new Set(['weather:read', 'osint:read', 'recon:read']);

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function readStore(): StoredApiKeyRecord[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(KEYS_FILE)) return [];
    const raw = fs.readFileSync(KEYS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredApiKeyRecord[]) : [];
  } catch {
    return [];
  }
}

function writeStore(records: StoredApiKeyRecord[]): void {
  ensureDataDir();
  if (!KEYS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid keystore path boundary');
  }
  fs.writeFileSync(KEYS_FILE, JSON.stringify(records, null, 2), 'utf8');
}

function sanitizeRecord(r: StoredApiKeyRecord): ApiKeyPublicRecord {
  const { tokenHash: _omit, ...pub } = r;
  return pub;
}

export function listApiKeys(): ApiKeyPublicRecord[] {
  return readStore().map(sanitizeRecord);
}

export function mintApiKey(input: {
  name: string;
  tier?: PlanTierId;
  scopes?: string[];
}): { record: ApiKeyPublicRecord; rawToken: string } {
  const cleanName = String(input.name || '')
    .replace(/[^\w\s\-.:]/g, '')
    .trim()
    .slice(0, 48);
  if (cleanName.length < 2) {
    throw new Error('Key label must be at least 2 alphanumeric characters.');
  }

  const tier: PlanTierId =
    input.tier === 'pro' || input.tier === 'enterprise' ? input.tier : 'enterprise';

  const scopes = Array.isArray(input.scopes)
    ? input.scopes.filter((s) => VALID_SCOPES.has(s))
    : ['weather:read', 'osint:read'];

  if (scopes.length === 0) {
    scopes.push('weather:read', 'osint:read');
  }

  const records = readStore();
  if (records.filter((r) => !r.revoked).length >= 12) {
    throw new Error('Active API key limit (12) reached. Revoke an unused key first.');
  }

  const secretPart = crypto.randomBytes(24).toString('base64url');
  const rawToken = `ao_live_${secretPart}`;
  const prefix = `${rawToken.slice(0, 14)}...${rawToken.slice(-4)}`;
  const id = `key_${crypto.randomBytes(6).toString('hex')}`;

  const entry: StoredApiKeyRecord = {
    id,
    name: cleanName,
    prefix,
    tokenHash: hashToken(rawToken),
    tier,
    scopes,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    requestCount: 0,
    revoked: false,
  };

  records.unshift(entry);
  writeStore(records);
  return { record: sanitizeRecord(entry), rawToken };
}

export function revokeApiKey(id: string): ApiKeyPublicRecord {
  const cleanId = String(id || '').trim();
  if (!/^key_[a-f0-9]{12}$/.test(cleanId)) {
    throw new Error('Invalid API key identifier.');
  }
  const records = readStore();
  const target = records.find((r) => r.id === cleanId);
  if (!target) {
    throw new Error('API key not found.');
  }
  target.revoked = true;
  writeStore(records);
  return sanitizeRecord(target);
}

export function verifyBearerApiKey(authHeader: string | undefined): {
  valid: boolean;
  record?: ApiKeyPublicRecord;
  error?: string;
} {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { valid: false, error: 'Missing Authorization: Bearer <ao_live_...> header.' };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token.startsWith('ao_live_') || token.length < 24 || token.length > 96) {
    return { valid: false, error: 'Malformed API key format.' };
  }

  const candidateBuf = Buffer.from(hashToken(token), 'hex');
  const records = readStore();

  for (const rec of records) {
    if (rec.revoked) continue;
    const storedBuf = Buffer.from(rec.tokenHash, 'hex');
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateBuf)
    ) {
      rec.requestCount += 1;
      rec.lastUsedAt = new Date().toISOString();
      writeStore(records);
      return { valid: true, record: sanitizeRecord(rec) };
    }
  }

  return { valid: false, error: 'Invalid or revoked API key.' };
}

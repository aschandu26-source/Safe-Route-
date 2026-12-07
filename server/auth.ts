import crypto from 'node:crypto';
import { db } from './db.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || EPHEMERAL_SESSION_SECRET;
}

export interface AdminSessionPayload {
  sub: string;
  role: 'admin';
  exp: number;
}

export function isEnvPasscodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function hasClaimedAdminAccount(): boolean {
  const row = db.prepare('SELECT id FROM admin_credentials WHERE id = 1').get();
  return Boolean(row);
}

export function getAdminAuthStatus() {
  const envConfigured = isEnvPasscodeConfigured();
  const claimed = hasClaimedAdminAccount();
  return {
    requiresBootstrap: !envConfigured && !claimed,
    envPasscodeActive: envConfigured,
    claimedEmail: claimed
      ? ((db.prepare('SELECT email FROM admin_credentials WHERE id = 1').get() as { email: string }).email)
      : null,
  };
}

export function bootstrapFirstAdmin(email: string, password: string): { ok: boolean; error?: string } {
  if (isEnvPasscodeConfigured()) {
    return { ok: false, error: 'Admin passcode is managed via server configuration.' };
  }
  if (hasClaimedAdminAccount()) {
    return { ok: false, error: 'Admin access has already been claimed.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid admin email address.' };
  }
  if (!password || password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  db.prepare(`
    INSERT INTO admin_credentials (id, email, password_hash, salt, created_at_ms)
    VALUES (1, ?, ?, ?, ?)
  `).run(cleanEmail, hash, salt, Date.now());

  return { ok: true };
}

export function verifyAdminCredentials(email: string, password: string): { ok: boolean; adminEmail?: string; error?: string } {
  const cleanEmail = email.trim().toLowerCase() || 'admin@saferoute.civic';

  if (isEnvPasscodeConfigured()) {
    const expected = Buffer.from(process.env.ADMIN_PASSCODE!.trim(), 'utf8');
    const provided = Buffer.from(password, 'utf8');
    if (expected.length === provided.length && crypto.timingSafeEqual(expected, provided)) {
      return { ok: true, adminEmail: cleanEmail };
    }
    return { ok: false, error: 'Invalid admin passcode.' };
  }

  const row = db
    .prepare('SELECT email, password_hash, salt FROM admin_credentials WHERE id = 1')
    .get() as { email: string; password_hash: string; salt: string } | undefined;

  if (!row) {
    return { ok: false, error: 'No admin account configured yet. Complete first-run setup.' };
  }

  const derived = crypto.scryptSync(password, row.salt, 64);
  const stored = Buffer.from(row.password_hash, 'hex');
  if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
    return { ok: false, error: 'Invalid admin credentials.' };
  }

  if (cleanEmail && cleanEmail !== row.email.toLowerCase()) {
    return { ok: false, error: 'Email does not match the registered municipal admin account.' };
  }

  return { ok: true, adminEmail: row.email };
}

export function issueAdminToken(adminEmail: string): string {
  const payload: AdminSessionPayload = {
    sub: adminEmail,
    role: 'admin',
    exp: Date.now() + 12 * 3_600_000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(authHeader: string | undefined): AdminSessionPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
    if (parsed.role !== 'admin' || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

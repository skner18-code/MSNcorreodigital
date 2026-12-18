import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  AI_INFO_EMAIL,
  CURP_REGEX,
  EMAIL_DOMAIN,
  HEX_16_REGEX,
  isDeprecatedPlaceholderAppUrl,
  isSafeAttachmentDataUrl,
  isSafeHttpUrl,
  normalizePhoneDigits,
  normalizeUsernameInput,
  OWNER_ALIAS_EMAIL,
  OWNER_EMAIL,
  OWNER_PIN_REGEX,
  resolveLoginEmail,
  resolveRecipientAddress,
  resolveSystemAiAddress,
  SUPPORT_EMAIL,
  SYSTEM_EMAIL,
  validateCurpDateMatch,
  validateNewPasswordPair,
  validateRegistrationInput,
} from '../src/shared/msndigital.ts';
import type {
  ConnectedApp,
  FieldValidationResult,
  LoginHistoryEntry,
  MailAttachment,
  MailMessage,
  PublicAccount,
  PublicDeviceLock,
  RegistrationFormValues,
} from '../src/shared/msndigital.ts';
import {
  generateAiAssistantReply,
  generateMailSpeechAudio,
  generateSupportGuidanceEmail,
  generateSupportRecoveryEmail,
  generateSystemPasswordChangedEmail,
  translateMailContent,
} from './msndigitalAi.ts';
import {
  base64UrlEncode,
  resolveRpContext,
  verifyAndroidBridgeAssertion,
  verifyAndroidBridgeRegistration,
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from './webauthn.ts';
import type { StoredDeviceLockCredential } from './webauthn.ts';
import {
  forwardOwnerIncomingMessage,
  getOwnerForwardingConfiguration,
} from './ownerForwarder.ts';

interface StoredAccount extends PublicAccount {
  passwordHash: string;
  deviceLockCreds?: StoredDeviceLockCredential[];
}

interface OwnerConfig {
  pinHash: string;
  claimedAt: string;
}

interface PendingChallenge {
  code: string;
  expiresAt: number;
}

interface RecoveryChallenge {
  accountId: string;
  email: string;
  hexCode: string;
  expiresAt: number;
}

interface ResetTicket {
  accountId: string;
  email: string;
  expiresAt: number;
}

interface WebAuthnChallenge {
  challenge: string;
  accountId: string;
  rpId: string;
  expectedHost: string;
  expiresAt: number;
}

interface StoreState {
  accounts: StoredAccount[];
  messages: MailMessage[];
  apps: ConnectedApp[];
  ownerConfig?: OwnerConfig | null;
}

interface SessionRecord {
  accountId: string;
  expiresAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'msndigital-store.json');

if (!STORE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store file boundary');
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const WEBAUTHN_TTL_MS = 5 * 60 * 1000;
const RECOVERY_TTL_MS = 15 * 60 * 1000;
const MAX_ATTACHMENTS = 5;
const MAX_DEVICE_LOCKS = 8;
const MAX_ATTACHMENT_DATA_CHARS = 8 * 1024 * 1024;
const MAX_AVATAR_DATA_CHARS = 4 * 1024 * 1024;

const sessions = new Map<string, SessionRecord>();
const pendingChallenges = new Map<string, PendingChallenge>();
const recoveryChallenges = new Map<string, RecoveryChallenge>();
const resetTickets = new Map<string, ResetTicket>();
const profilePasswordTickets = new Map<string, ResetTicket>();
const webauthnRegisterChallenges = new Map<string, WebAuthnChallenge>();
const webauthnLoginChallenges = new Map<string, WebAuthnChallenge>();

interface AuthOtpRecord {
  code: string;
  expiresAt: number;
  accountId: string;
  failedAttempts: number;
}

interface BruteForceRecord {
  attempts: number;
  firstAttemptAt: number;
  blockedUntil: number;
}

const authOtpCodes = new Map<string, AuthOtpRecord>();
const credentialsBruteForceMap = new Map<string, BruteForceRecord>();
const codeBruteForceMap = new Map<string, BruteForceRecord>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkBruteForceLimit(
  map: Map<string, BruteForceRecord>,
  key: string,
  windowMs: number = 10 * 60 * 1000,
): { blocked: boolean; remainingSec: number } {
  const now = Date.now();
  const record = map.get(key);
  if (!record) return { blocked: false, remainingSec: 0 };

  if (record.blockedUntil > now) {
    const remainingSec = Math.ceil((record.blockedUntil - now) / 1000);
    return { blocked: true, remainingSec };
  }

  if (now - record.firstAttemptAt > windowMs) {
    map.delete(key);
    return { blocked: false, remainingSec: 0 };
  }

  return { blocked: false, remainingSec: 0 };
}

function recordBruteForceFailure(
  map: Map<string, BruteForceRecord>,
  key: string,
  maxAttempts: number = 5,
  windowMs: number = 10 * 60 * 1000,
  lockoutMs: number = 15 * 60 * 1000,
) {
  const now = Date.now();
  let record = map.get(key);
  if (!record || now - record.firstAttemptAt > windowMs) {
    record = { attempts: 1, firstAttemptAt: now, blockedUntil: 0 };
    map.set(key, record);
    return;
  }

  record.attempts += 1;
  if (record.attempts >= maxAttempts) {
    record.blockedUntil = now + lockoutMs;
  }
}

function clearBruteForceRecord(map: Map<string, BruteForceRecord>, key: string) {
  map.delete(key);
}

let writeLock: Promise<void> = Promise.resolve();

async function ensureStore(): Promise<StoreState> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      ownerConfig: parsed.ownerConfig ?? null,
    };
  } catch {
    const initial: StoreState = {
      accounts: [],
      messages: [],
      apps: [],
      ownerConfig: null,
    };
    await fs.writeFile(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

async function mutateStore<T>(
  mutator: (state: StoreState) => Promise<T> | T,
): Promise<T> {
  let result!: T;
  const run = async () => {
    const state = await ensureStore();
    result = await mutator(state);
    await fs.writeFile(STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  };
  writeLock = writeLock.then(run, run);
  await writeLock;
  return result;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function getEnvOwnerPin(): string | null {
  const raw = process.env.OWNER_QUICK_PIN?.trim() ?? '';
  return OWNER_PIN_REGEX.test(raw) ? raw : null;
}

function isOwnerPinConfigured(state: StoreState): boolean {
  return Boolean(getEnvOwnerPin() || state.ownerConfig?.pinHash);
}

function verifyOwnerQuickPin(pin: string, state: StoreState): boolean {
  if (!OWNER_PIN_REGEX.test(pin)) return false;
  const envPin = getEnvOwnerPin();
  if (envPin) {
    const a = Buffer.from(pin, 'utf8');
    const b = Buffer.from(envPin, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (state.ownerConfig?.pinHash) {
    return verifyPassword(pin, state.ownerConfig.pinHash);
  }
  return false;
}

function toPublicDeviceLocks(
  creds?: StoredDeviceLockCredential[],
): PublicDeviceLock[] {
  if (!Array.isArray(creds)) return [];
  return creds.map((cred) => ({
    id: cred.id,
    label: cred.label,
    authType: cred.authType === 'android_bridge' ? 'android_bridge' : 'platform_lock',
    createdAt: cred.createdAt,
    lastUsedAt: cred.lastUsedAt ?? null,
  }));
}

function toPublicAccount(account: StoredAccount): PublicAccount {
  const {
    passwordHash: _omitted,
    deviceLockCreds,
    ...publicFields
  } = account;
  return {
    ...publicFields,
    avatarDataUrl: publicFields.avatarDataUrl ?? null,
    deviceLocks: toPublicDeviceLocks(deviceLockCreds),
    loginHistory: Array.isArray(publicFields.loginHistory)
      ? publicFields.loginHistory
      : [],
  };
}

function ensureOwnerAccount(state: StoreState, userAgent?: string): StoredAccount {
  const existing = state.accounts.find(
    (item) => item.email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
  );
  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const accountId = crypto.randomUUID();
  const ownerAccount: StoredAccount = {
    id: accountId,
    email: OWNER_EMAIL,
    fullName: 'Propietario Oficial MSNcorreodigital',
    birthDate: '1990-01-01',
    curp: 'MSND900101HDFR0001',
    countryOfOrigin: 'México',
    address: 'Sede Central MSNcorreodigital',
    phone: '+520000000000',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    avatarDataUrl: null,
    deviceLockCreds: [],
    loginHistory: [
      {
        id: crypto.randomUUID(),
        timestamp: now,
        action: 'register',
        userAgent: userAgent ? userAgent.slice(0, 120) : undefined,
      },
    ],
    createdAt: now,
  };

  state.accounts.push(ownerAccount);

  const welcomeOwnerMsg: MailMessage = {
    id: crypto.randomUUID(),
    ownerId: accountId,
    folder: 'inbox',
    fromEmail: SYSTEM_EMAIL,
    fromName: 'Sistema Digital MSNcorreodigital',
    toEmail: OWNER_EMAIL,
    subject: `Cuenta oficial del propietario activa (${OWNER_EMAIL})`,
    body: `Bienvenido propietario de MSNcorreodigital,\n\nTu cuenta oficial ${OWNER_EMAIL} está activa con acceso rápido prioritario mediante el atajo ${OWNER_ALIAS_EMAIL} (o escribiendo "msndigital" en la barra de acceso).\n\nTambién puedes vincular el bloqueo de pantalla de tu dispositivo (PIN, huella digital o reconocimiento facial) en Ajustes del perfil → Cambiar contraseña.`,
    read: false,
    createdAt: now,
  };
  state.messages.unshift(welcomeOwnerMsg);

  return ownerAccount;
}

function createSessionToken(accountId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    accountId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function revokeAccountSessions(accountId: string) {
  for (const [token, session] of sessions.entries()) {
    if (session.accountId === accountId) {
      sessions.delete(token);
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function extractCurpFromInput(explicitCurp: string, bodyText: string): string | null {
  const cleanedExplicit = explicitCurp.trim().toUpperCase();
  if (CURP_REGEX.test(cleanedExplicit)) {
    return cleanedExplicit;
  }
  const upperBody = bodyText.toUpperCase();
  const match = upperBody.match(/[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d/);
  return match ? match[0] : null;
}

function sanitizeAttachments(raw: unknown): {
  valid: boolean;
  attachments: MailAttachment[];
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return { valid: true, attachments: [] };
  }
  if (!Array.isArray(raw)) {
    return { valid: false, attachments: [], error: 'Formato de archivos adjuntos inválido.' };
  }
  if (raw.length > MAX_ATTACHMENTS) {
    return {
      valid: false,
      attachments: [],
      error: `Puedes adjuntar máximo ${MAX_ATTACHMENTS} archivos por correo.`,
    };
  }

  const sanitized: MailAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { valid: false, attachments: [], error: 'Archivo adjunto inválido.' };
    }
    const candidate = item as Partial<MailAttachment>;
    const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 120) : '';
    const mimeType =
      typeof candidate.mimeType === 'string'
        ? candidate.mimeType.trim().toLowerCase()
        : 'application/octet-stream';
    const dataUrl = typeof candidate.dataUrl === 'string' ? candidate.dataUrl.trim() : '';
    const size = typeof candidate.size === 'number' && Number.isFinite(candidate.size)
      ? Math.max(0, candidate.size)
      : 0;

    if (!name || !dataUrl || dataUrl.length > MAX_ATTACHMENT_DATA_CHARS) {
      return {
        valid: false,
        attachments: [],
        error: `El archivo "${name || 'adjunto'}" excede el límite permitido (máx. 6 MB).`,
      };
    }

    if (!isSafeAttachmentDataUrl(dataUrl)) {
      return {
        valid: false,
        attachments: [],
        error: `Tipo de archivo no permitido para "${name}". Solo se aceptan fotos, videos, PDF o texto.`,
      };
    }

    const kind: MailAttachment['kind'] = mimeType.startsWith('image/')
      ? 'image'
      : mimeType.startsWith('video/')
        ? 'video'
        : 'file';

    sanitized.push({
      id: typeof candidate.id === 'string' && candidate.id ? candidate.id : crypto.randomUUID(),
      name,
      mimeType,
      size,
      kind,
      dataUrl,
    });
  }

  return { valid: true, attachments: sanitized };
}

function appendLoginHistory(
  account: StoredAccount,
  action: LoginHistoryEntry['action'],
  userAgentHeader?: string,
) {
  const entry: LoginHistoryEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    action,
    userAgent: userAgentHeader ? userAgentHeader.slice(0, 120) : undefined,
  };
  const current = Array.isArray(account.loginHistory) ? account.loginHistory : [];
  account.loginHistory = [entry, ...current].slice(0, 50);
}

interface AuthenticatedRequest extends Request {
  account?: PublicAccount;
  sessionToken?: string;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Sesión requerida. Inicia sesión con tu cuenta @msndigital.com.',
    });
    return;
  }

  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) sessions.delete(token);
    res.status(401).json({ error: 'Tu sesión expiró. Vuelve a iniciar sesión.' });
    return;
  }

  const state = await ensureStore();
  const account = state.accounts.find((item) => item.id === session.accountId);
  if (!account) {
    sessions.delete(token);
    res.status(401).json({ error: 'Cuenta no encontrada.' });
    return;
  }

  req.account = toPublicAccount(account);
  req.sessionToken = token;
  next();
}

export function createMsndigitalRouter() {
  const router = express.Router();

  const ALLOWED_CORS_ORIGINS = new Set([
    'https://proud-scan-intel-core.base44.app',
    'https://ai-bot-xlabs-7a200173.base44.app',
  ]);

  // CORS Middleware for all /api/msndigital/* routes
  router.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      res.status(204).end();
      return;
    }

    next();
  });

  // POST /auth/verify-credentials
  router.post('/auth/verify-credentials', async (req, res) => {
    const rawEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !password) {
      res.status(400).json({
        ok: false,
        error: 'Debes proporcionar correo y contraseña.',
      });
      return;
    }

    const clientIp = getClientIp(req);
    const resolved = resolveLoginEmail(rawEmail);
    const normalizedEmail = (resolved.email || rawEmail).toLowerCase();
    const rateLimitKey = `cred:${clientIp}:${normalizedEmail}`;
    const ipRateLimitKey = `cred_ip:${clientIp}`;

    const limitCheck =
      checkBruteForceLimit(credentialsBruteForceMap, rateLimitKey) ||
      checkBruteForceLimit(credentialsBruteForceMap, ipRateLimitKey);

    if (limitCheck.blocked) {
      res.status(429).json({
        ok: false,
        error: `Demasiados intentos fallidos. Intenta nuevamente en ${limitCheck.remainingSec} segundos.`,
        retryAfter: limitCheck.remainingSec,
      });
      return;
    }

    const state = await ensureStore();
    let targetAccount: StoredAccount | null = null;

    if (resolved.isOwnerShortcut) {
      if (OWNER_PIN_REGEX.test(password.trim())) {
        const trimmedPin = password.trim();
        if (
          isOwnerPinConfigured(state) &&
          verifyOwnerQuickPin(trimmedPin, state)
        ) {
          targetAccount = ensureOwnerAccount(state, req.get('user-agent'));
        }
      } else {
        const ownerTarget = state.accounts.find(
          (item) => item.email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
        );
        if (ownerTarget && verifyPassword(password, ownerTarget.passwordHash)) {
          targetAccount = ownerTarget;
        }
      }
    } else if (resolved.email) {
      const target = state.accounts.find(
        (item) => item.email.toLowerCase() === resolved.email.toLowerCase(),
      );
      if (target && verifyPassword(password, target.passwordHash)) {
        targetAccount = target;
      }
    }

    if (!targetAccount) {
      recordBruteForceFailure(credentialsBruteForceMap, rateLimitKey);
      recordBruteForceFailure(credentialsBruteForceMap, ipRateLimitKey);
      res.status(401).json({
        ok: false,
        error: 'Correo o contraseña incorrectos.',
      });
      return;
    }

    clearBruteForceRecord(credentialsBruteForceMap, rateLimitKey);

    const userApps = state.apps
      .filter(
        (app) =>
          app.ownerId === targetAccount.id &&
          !isDeprecatedPlaceholderAppUrl(app.url),
      )
      .map((app) => ({
        id: app.id,
        name: app.name,
        url: app.url,
        category: app.category,
        description: app.description,
        status: app.status,
        linkedEmail: app.linkedEmail,
        lastAccessedAt: app.lastAccessedAt,
        createdAt: app.createdAt,
      }));

    res.json({
      ok: true,
      email: targetAccount.email,
      fullName: targetAccount.fullName,
      apps: userApps,
    });
  });

  // POST /auth/verify-token
  router.post('/auth/verify-token', async (req, res) => {
    const token =
      typeof req.body?.token === 'string' && req.body.token.trim()
        ? req.body.token.trim()
        : extractBearerToken(req);

    if (!token) {
      res.status(400).json({ ok: false, error: 'Token no proporcionado.' });
      return;
    }

    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) {
      if (session) sessions.delete(token);
      res.status(401).json({ ok: false, error: 'Token inválido o expirado.' });
      return;
    }

    const state = await ensureStore();
    const account = state.accounts.find((a) => a.id === session.accountId);
    if (!account) {
      sessions.delete(token);
      res.status(401).json({ ok: false, error: 'Cuenta no encontrada.' });
      return;
    }

    res.json({
      ok: true,
      email: account.email,
    });
  });

  // POST /auth/issue-code
  router.post('/auth/issue-code', async (req, res) => {
    const rawEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!rawEmail) {
      res
        .status(400)
        .json({ error: 'Debes proporcionar un correo electrónico.' });
      return;
    }

    const resolved = resolveLoginEmail(rawEmail);
    const targetEmail = resolved.email || rawEmail;
    const rawNormalized = rawEmail.trim().toLowerCase();
    const intendedRecipient =
      rawNormalized === OWNER_ALIAS_EMAIL || rawNormalized === 'msn'
        ? OWNER_ALIAS_EMAIL
        : targetEmail;

    let targetAccount: StoredAccount | undefined;
    if (resolved.isOwnerShortcut) {
      const userAgent = req.get('user-agent');
      targetAccount = await mutateStore((s) => ensureOwnerAccount(s, userAgent));
    } else {
      const state = await ensureStore();
      targetAccount = state.accounts.find(
        (a) => a.email.toLowerCase() === targetEmail.toLowerCase(),
      );
    }

    if (!targetAccount) {
      res
        .status(404)
        .json({ error: 'No se encontró ninguna cuenta asociada a este correo.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + 10 * 60 * 1000;

    authOtpCodes.set(targetAccount.email.toLowerCase(), {
      code,
      expiresAt,
      accountId: targetAccount.id,
      failedAttempts: 0,
    });

    const now = new Date().toISOString();
    const effectiveRecipient =
      targetAccount.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
        ? intendedRecipient
        : targetAccount.email;
    const verificationMail: MailMessage = {
      id: crypto.randomUUID(),
      ownerId: targetAccount.id,
      folder: 'inbox',
      fromEmail: SYSTEM_EMAIL,
      fromName: 'Seguridad MSNcorreodigital',
      toEmail: effectiveRecipient,
      subject: `Código de verificación de acceso: ${code}`,
      body: `Hola ${targetAccount.fullName},\n\nTu código de verificación de 6 dígitos es: ${code}\n\nEste código vence en 10 minutos (600 segundos). Ingrésalo para verificar tu cuenta y continuar tu acceso.\n\nSi tú no solicitaste este código, puedes ignorar este mensaje de forma segura.`,
      verificationCode: code,
      read: false,
      createdAt: now,
    };

    await mutateStore((s) => {
      s.messages.unshift(verificationMail);
      return true;
    });

    if (targetAccount.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
      await forwardOwnerIncomingMessage(verificationMail, effectiveRecipient).catch(
        () => null,
      );
    }

    res.json({ sent: true, expires_in: 600 });
  });

  // POST /auth/verify-code
  router.post('/auth/verify-code', async (req, res) => {
    const rawEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const rawCode =
      typeof req.body?.codigo === 'string'
        ? req.body.codigo.trim()
        : typeof req.body?.code === 'string'
          ? req.body.code.trim()
          : '';

    if (!rawEmail || !rawCode) {
      res.status(400).json({
        ok: false,
        error: 'Debes proporcionar correo y código de verificación.',
      });
      return;
    }

    const clientIp = getClientIp(req);
    const resolved = resolveLoginEmail(rawEmail);
    const targetEmail = resolved.email || rawEmail;
    const emailKey = targetEmail.toLowerCase();
    const rateLimitKey = `code:${clientIp}:${emailKey}`;
    const ipRateLimitKey = `code_ip:${clientIp}`;

    const limitCheck =
      checkBruteForceLimit(codeBruteForceMap, rateLimitKey) ||
      checkBruteForceLimit(codeBruteForceMap, ipRateLimitKey);

    if (limitCheck.blocked) {
      res.status(429).json({
        ok: false,
        error: `Demasiados intentos incorrectos. Intenta nuevamente en ${limitCheck.remainingSec} segundos.`,
        retryAfter: limitCheck.remainingSec,
      });
      return;
    }

    const storedOtp = authOtpCodes.get(emailKey);
    if (!storedOtp || storedOtp.expiresAt < Date.now()) {
      if (storedOtp) authOtpCodes.delete(emailKey);
      recordBruteForceFailure(codeBruteForceMap, rateLimitKey);
      recordBruteForceFailure(codeBruteForceMap, ipRateLimitKey);
      res.status(400).json({
        ok: false,
        error: 'No hay un código activo o ya expiró. Solicita un nuevo código.',
      });
      return;
    }

    if (storedOtp.code !== rawCode) {
      storedOtp.failedAttempts += 1;
      recordBruteForceFailure(codeBruteForceMap, rateLimitKey);
      recordBruteForceFailure(codeBruteForceMap, ipRateLimitKey);

      if (storedOtp.failedAttempts >= 5) {
        authOtpCodes.delete(emailKey);
        res.status(429).json({
          ok: false,
          error:
            'Se superó el límite de intentos incorrectos. El código fue invalidado. Solicita un nuevo código.',
        });
        return;
      }

      res.status(401).json({
        ok: false,
        error: 'Código de verificación incorrecto.',
        remainingAttempts: 5 - storedOtp.failedAttempts,
      });
      return;
    }

    // Code matches: invalidate OTP and clear brute-force limit
    authOtpCodes.delete(emailKey);
    clearBruteForceRecord(codeBruteForceMap, rateLimitKey);

    const state = await ensureStore();
    const targetAccount = state.accounts.find(
      (a) => a.id === storedOtp.accountId,
    );
    if (!targetAccount) {
      res.status(404).json({ ok: false, error: 'Cuenta no encontrada.' });
      return;
    }

    const token = createSessionToken(targetAccount.id);
    res.json({
      ok: true,
      email: targetAccount.email,
      token,
    });
  });

  router.get('/check-availability', async (req, res) => {
    const rawUsername =
      typeof req.query.username === 'string' ? req.query.username : '';
    const { localPart, email, domainError } = normalizeUsernameInput(rawUsername);

    if (!localPart) {
      res.json({ available: false, valid: false, email: '' });
      return;
    }

    if (
      domainError ||
      !/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(localPart) ||
      resolveSystemAiAddress(email) ||
      email.toLowerCase() === OWNER_EMAIL ||
      localPart === 'msn' ||
      localPart === 'msndigital'
    ) {
      res.json({
        available: false,
        valid: false,
        email,
        error:
          domainError ??
          (resolveSystemAiAddress(email)
            ? 'Esta dirección está reservada para servicios del sistema.'
            : email.toLowerCase() === OWNER_EMAIL ||
                localPart === 'msn' ||
                localPart === 'msndigital'
              ? 'Esta dirección está reservada para el propietario de la plataforma.'
              : 'Usa entre 3 y 32 caracteres (minúsculas, números, punto o guion).'),
      });
      return;
    }

    const state = await ensureStore();
    const exists = state.accounts.some(
      (acc) => acc.email.toLowerCase() === email.toLowerCase(),
    );

    res.json({
      available: !exists,
      valid: true,
      email,
    });
  });

  router.post('/register', async (req, res) => {
    const body = req.body as Partial<RegistrationFormValues>;
    const values: RegistrationFormValues = {
      username: typeof body.username === 'string' ? body.username : '',
      fullName: typeof body.fullName === 'string' ? body.fullName : '',
      birthDate: typeof body.birthDate === 'string' ? body.birthDate : '',
      curp: typeof body.curp === 'string' ? body.curp : '',
      countryOfOrigin:
        typeof body.countryOfOrigin === 'string' ? body.countryOfOrigin : '',
      address: typeof body.address === 'string' ? body.address : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      password: typeof body.password === 'string' ? body.password : '',
      confirmPassword:
        typeof body.confirmPassword === 'string' ? body.confirmPassword : '',
    };

    const validation = validateRegistrationInput(values);
    if (!validation.valid) {
      res.status(400).json({
        error: 'Revisa los campos del formulario antes de crear tu cuenta.',
        fieldErrors: validation.errors,
      });
      return;
    }

    try {
      type RegisterResult =
        | { ok: false; conflictField: 'username' | 'curp'; message: string }
        | { ok: true; account: PublicAccount };

      const userAgent = req.get('user-agent');

      const created = await mutateStore<RegisterResult>((state) => {
        const emailExists = state.accounts.some(
          (acc) =>
            acc.email.toLowerCase() === validation.normalizedEmail.toLowerCase(),
        );
        if (emailExists) {
          return {
            ok: false,
            conflictField: 'username',
            message: `La dirección ${validation.normalizedEmail} ya está registrada.`,
          };
        }

        const curpExists = state.accounts.some(
          (acc) => acc.curp === validation.normalizedCurp,
        );
        if (curpExists) {
          return {
            ok: false,
            conflictField: 'curp',
            message: 'Ya existe una cuenta registrada con esta CURP.',
          };
        }

        const now = new Date().toISOString();
        const accountId = crypto.randomUUID();
        const newAccount: StoredAccount = {
          id: accountId,
          email: validation.normalizedEmail,
          fullName: values.fullName.trim(),
          birthDate: values.birthDate.trim(),
          curp: validation.normalizedCurp,
          countryOfOrigin: values.countryOfOrigin.trim(),
          address: values.address.trim(),
          phone: validation.normalizedPhone,
          passwordHash: hashPassword(values.password),
          avatarDataUrl: null,
          loginHistory: [
            {
              id: crypto.randomUUID(),
              timestamp: now,
              action: 'register',
              userAgent: userAgent ? userAgent.slice(0, 120) : undefined,
            },
          ],
          createdAt: now,
        };

        state.accounts.push(newAccount);

        const welcomeMessage: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: accountId,
          folder: 'inbox',
          fromEmail: SYSTEM_EMAIL,
          fromName: 'Sistema Digital MSNcorreodigital',
          toEmail: newAccount.email,
          subject: `Bienvenido a MSNcorreodigital — Tu cuenta ${newAccount.email} está activa`,
          body: `Hola ${newAccount.fullName},\n\nTu dirección ${newAccount.email} quedó registrada correctamente.\n\n• Soporte y recuperación con IA: ${SUPPORT_EMAIL}\n• Notificaciones del sistema: ${SYSTEM_EMAIL}\n• Asistente de información IA: ${AI_INFO_EMAIL}\n\nDesde "Opciones" en la esquina superior derecha puedes abrir Mis Apps, ver todos tus correos o escribir a nuestra IA cuando lo necesites.`,
          read: false,
          createdAt: now,
        };
        state.messages.unshift(welcomeMessage);

        return { ok: true, account: toPublicAccount(newAccount) };
      });

      if (!created.ok) {
        res.status(409).json({
          error: created.message,
          fieldErrors: { [created.conflictField]: created.message },
        });
        return;
      }

      const token = createSessionToken(created.account.id);
      res.status(201).json({
        token,
        account: created.account,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo completar el registro.',
      });
    }
  });

  router.get('/owner/status', async (_req, res) => {
    const state = await ensureStore();
    res.json({
      officialEmail: OWNER_EMAIL,
      aliasEmail: OWNER_ALIAS_EMAIL,
      pinConfigured: isOwnerPinConfigured(state),
    });
  });

  router.get(
    '/owner/forwarding',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.account!.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
        res.status(403).json({
          error: 'Solo la cuenta oficial del propietario puede consultar el reenvío.',
        });
        return;
      }
      res.json(getOwnerForwardingConfiguration());
    },
  );

  router.post(
    '/owner/forwarding/test',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      if (account.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
        res.status(403).json({
          error: 'Solo la cuenta oficial del propietario puede probar el reenvío.',
        });
        return;
      }

      const testCode = String(crypto.randomInt(100000, 999999));
      const testMessage: MailMessage = {
        id: crypto.randomUUID(),
        ownerId: account.id,
        folder: 'inbox',
        fromEmail: SYSTEM_EMAIL,
        fromName: 'Prueba de reenvío MSNcorreodigital',
        toEmail: OWNER_ALIAS_EMAIL,
        subject: `Prueba de reenvío automático (clave ${testCode})`,
        body: `Mensaje de prueba enviado desde MSNcorreodigital para verificar la entrega automática de texto y claves (${testCode}) desde ${OWNER_ALIAS_EMAIL} y ${OWNER_EMAIL}.`,
        verificationCode: testCode,
        read: false,
        createdAt: new Date().toISOString(),
      };

      const summary = await forwardOwnerIncomingMessage(
        testMessage,
        OWNER_ALIAS_EMAIL,
      );
      res.json({ ok: true, summary });
    },
  );

  router.post('/owner/claim-pin', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

    const resolved = resolveLoginEmail(rawEmail);
    if (!resolved.isOwnerShortcut) {
      res.status(400).json({
        error: `Solo la cuenta oficial del propietario (${OWNER_EMAIL} / ${OWNER_ALIAS_EMAIL}) puede activar el acceso rápido de 6 dígitos.`,
      });
      return;
    }

    if (!OWNER_PIN_REGEX.test(pin)) {
      res.status(400).json({
        error: 'El PIN de acceso rápido del propietario debe ser exactamente de 6 dígitos numéricos.',
      });
      return;
    }

    const userAgent = req.get('user-agent');
    const claimResult = await mutateStore<
      | { ok: false; status: number; error: string }
      | { ok: true; account: PublicAccount }
    >((state) => {
      if (isOwnerPinConfigured(state)) {
        return {
          ok: false,
          status: 403,
          error:
            'El acceso rápido de 6 dígitos del propietario ya fue configurado y está bloqueado contra reconfiguración.',
        };
      }

      state.ownerConfig = {
        pinHash: hashPassword(pin),
        claimedAt: new Date().toISOString(),
      };

      const ownerAccount = ensureOwnerAccount(state, userAgent);
      appendLoginHistory(ownerAccount, 'owner_quick_login', userAgent);
      return { ok: true, account: toPublicAccount(ownerAccount) };
    });

    if (!claimResult.ok) {
      res.status(claimResult.status).json({ error: claimResult.error });
      return;
    }

    const token = createSessionToken(claimResult.account.id);
    res.status(201).json({
      token,
      account: claimResult.account,
    });
  });

  router.post('/login', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    const resolved = resolveLoginEmail(rawEmail);
    if (!resolved.email || resolved.domainError) {
      res.status(400).json({
        error:
          resolved.domainError ??
          `Ingresa tu correo completo terminado en ${EMAIL_DOMAIN} o el acceso rápido ${OWNER_ALIAS_EMAIL}.`,
      });
      return;
    }

    if (!password) {
      res.status(400).json({ error: 'Ingresa tu contraseña o PIN de acceso.' });
      return;
    }

    const userAgent = req.get('user-agent');
    const loginResult = await mutateStore<
      | { status: 'ok'; account: PublicAccount }
      | { status: 'needs_owner_claim' }
      | { status: 'invalid' }
    >((state) => {
      if (resolved.isOwnerShortcut) {
        if (OWNER_PIN_REGEX.test(password.trim())) {
          const trimmedPin = password.trim();
          if (!isOwnerPinConfigured(state)) {
            return { status: 'needs_owner_claim' };
          }
          if (!verifyOwnerQuickPin(trimmedPin, state)) {
            return { status: 'invalid' };
          }
          const ownerAccount = ensureOwnerAccount(state, userAgent);
          appendLoginHistory(ownerAccount, 'owner_quick_login', userAgent);
          return { status: 'ok', account: toPublicAccount(ownerAccount) };
        }

        const ownerTarget = state.accounts.find(
          (item) => item.email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
        );
        if (!ownerTarget || !verifyPassword(password, ownerTarget.passwordHash)) {
          return { status: 'invalid' };
        }
        appendLoginHistory(ownerTarget, 'login', userAgent);
        return { status: 'ok', account: toPublicAccount(ownerTarget) };
      }

      const target = state.accounts.find(
        (item) => item.email.toLowerCase() === resolved.email.toLowerCase(),
      );
      if (!target || !verifyPassword(password, target.passwordHash)) {
        return { status: 'invalid' };
      }
      appendLoginHistory(target, 'login', userAgent);
      return { status: 'ok', account: toPublicAccount(target) };
    });

    if (loginResult.status === 'needs_owner_claim') {
      res.status(409).json({
        needsOwnerPinClaim: true,
        email: OWNER_EMAIL,
        error:
          `El acceso rápido de 6 dígitos para ${OWNER_EMAIL} aún no se ha activado en este servidor. Confirma y activa el PIN de 6 dígitos del propietario ahora.`,
      });
      return;
    }

    if (loginResult.status !== 'ok') {
      res.status(401).json({
        error: 'Correo @msndigital.com o contraseña incorrectos.',
      });
      return;
    }

    const token = createSessionToken(loginResult.account.id);
    res.json({
      token,
      account: loginResult.account,
    });
  });

  // Device screen-lock (WebAuthn PIN / fingerprint / facial recognition) registration
  router.post(
    '/auth/device-lock/register-options',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const state = await ensureStore();
      const stored = state.accounts.find((a) => a.id === account.id);
      if (!stored) {
        res.status(404).json({ error: 'Cuenta no encontrada.' });
        return;
      }

      const currentLocks = stored.deviceLockCreds ?? [];
      if (currentLocks.length >= MAX_DEVICE_LOCKS) {
        res.status(400).json({
          error: `Puedes vincular máximo ${MAX_DEVICE_LOCKS} dispositivos a tu cuenta.`,
        });
        return;
      }

      const { rpId, expectedHost } = resolveRpContext(req);
      const challenge = base64UrlEncode(crypto.randomBytes(32));
      webauthnRegisterChallenges.set(account.id, {
        challenge,
        accountId: account.id,
        rpId,
        expectedHost,
        expiresAt: Date.now() + WEBAUTHN_TTL_MS,
      });

      res.json({
        challenge,
        rp: {
          name: 'MSNcorreodigital',
          id: rpId,
        },
        user: {
          id: base64UrlEncode(Buffer.from(account.id, 'utf8')),
          name: account.email,
          displayName: account.fullName,
        },
        excludeCredentials: currentLocks.map((cred) => ({
          id: cred.id,
          type: 'public-key' as const,
        })),
      });
    },
  );

  router.post(
    '/auth/device-lock/register-verify',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const challengeRecord = webauthnRegisterChallenges.get(account.id);
      webauthnRegisterChallenges.delete(account.id);

      if (!challengeRecord || challengeRecord.expiresAt < Date.now()) {
        res.status(400).json({
          error: 'La solicitud de vinculación expiró. Vuelve a intentarlo.',
        });
        return;
      }

      const credential = req.body?.credential as
        | {
            bridgeType?: string;
            id?: string;
            rawId?: string;
            publicKeySpki?: string;
            signature?: string;
            response?: {
              clientDataJSON?: string;
              attestationObject?: string;
            };
          }
        | undefined;
      const label =
        typeof req.body?.label === 'string' && req.body.label.trim()
          ? req.body.label.trim()
          : 'Bloqueo de pantalla (PIN / Huella / Rostro)';

      const isAndroidBridge = credential?.bridgeType === 'android_keystore';
      if (isAndroidBridge) {
        if (
          !credential?.id ||
          !credential?.publicKeySpki ||
          !credential?.signature
        ) {
          res.status(400).json({
            error: 'Datos de credencial Android @JavascriptInterface incompletos.',
          });
          return;
        }
      } else if (
        !credential?.id ||
        !credential?.rawId ||
        !credential.response?.clientDataJSON ||
        !credential.response?.attestationObject
      ) {
        res.status(400).json({
          error: 'Datos de credencial de bloqueo de dispositivo incompletos.',
        });
        return;
      }

      try {
        const verifiedCred = isAndroidBridge
          ? verifyAndroidBridgeRegistration({
              credentialId: credential!.id!,
              publicKeySpki: credential!.publicKeySpki!,
              signature: credential!.signature!,
              expectedChallenge: challengeRecord.challenge,
              rpId: challengeRecord.rpId,
              label,
            })
          : verifyWebAuthnRegistration({
              credentialId: credential!.id!,
              rawId: credential!.rawId!,
              clientDataJSON: credential!.response!.clientDataJSON!,
              attestationObject: credential!.response!.attestationObject!,
              expectedChallenge: challengeRecord.challenge,
              rpId: challengeRecord.rpId,
              expectedHost: challengeRecord.expectedHost,
              label,
            });

        const updatedAccount = await mutateStore((state) => {
          const target = state.accounts.find((a) => a.id === account.id);
          if (!target) return null;
          const existing = Array.isArray(target.deviceLockCreds)
            ? target.deviceLockCreds
            : [];
          const filtered = existing.filter((item) => item.id !== verifiedCred.id);
          target.deviceLockCreds = [verifiedCred, ...filtered].slice(
            0,
            MAX_DEVICE_LOCKS,
          );
          return toPublicAccount(target);
        });

        if (!updatedAccount) {
          res.status(404).json({ error: 'Cuenta no encontrada.' });
          return;
        }

        res.status(201).json({ ok: true, account: updatedAccount });
      } catch (error) {
        res.status(400).json({
          error:
            error instanceof Error
              ? error.message
              : 'No se pudo verificar el bloqueo de dispositivo.',
        });
      }
    },
  );

  router.delete(
    '/auth/device-lock/:credId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const credId = req.params.credId;

      const updatedAccount = await mutateStore((state) => {
        const target = state.accounts.find((a) => a.id === account.id);
        if (!target) return null;
        target.deviceLockCreds = (target.deviceLockCreds ?? []).filter(
          (item) => item.id !== credId,
        );
        return toPublicAccount(target);
      });

      if (!updatedAccount) {
        res.status(404).json({ error: 'Cuenta no encontrada.' });
        return;
      }

      res.json({ ok: true, account: updatedAccount });
    },
  );

  // Device screen-lock authentication (login via PIN, fingerprint, or facial recognition)
  router.post('/auth/device-lock/login-options', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const resolved = resolveLoginEmail(rawEmail);

    if (!resolved.email || resolved.domainError) {
      res.status(400).json({
        error:
          resolved.domainError ??
          `Ingresa tu correo @msndigital.com o ${OWNER_ALIAS_EMAIL} antes de usar el bloqueo de pantalla.`,
      });
      return;
    }

    const state = await ensureStore();
    const target = state.accounts.find(
      (acc) => acc.email.toLowerCase() === resolved.email.toLowerCase(),
    );

    if (!target || !target.deviceLockCreds || target.deviceLockCreds.length === 0) {
      res.status(404).json({
        error:
          'Esta cuenta aún no tiene vinculado un bloqueo de pantalla de dispositivo. Inicia sesión con tu contraseña y vincúlalo en Ajustes del perfil.',
      });
      return;
    }

    const { rpId, expectedHost } = resolveRpContext(req);
    const challenge = base64UrlEncode(crypto.randomBytes(32));
    webauthnLoginChallenges.set(target.id, {
      challenge,
      accountId: target.id,
      rpId,
      expectedHost,
      expiresAt: Date.now() + WEBAUTHN_TTL_MS,
    });

    res.json({
      challenge,
      rpId,
      email: target.email,
      allowCredentials: target.deviceLockCreds.map((cred) => ({
        id: cred.id,
        type: 'public-key' as const,
      })),
    });
  });

  router.post('/auth/device-lock/login-verify', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const resolved = resolveLoginEmail(rawEmail);
    const credential = req.body?.credential as
      | {
          bridgeType?: string;
          id?: string;
          rawId?: string;
          signature?: string;
          response?: {
            clientDataJSON?: string;
            authenticatorData?: string;
            signature?: string;
          };
        }
      | undefined;

    const isAndroidBridge = credential?.bridgeType === 'android_keystore';
    if (isAndroidBridge) {
      if (!resolved.email || !credential?.id || !credential?.signature) {
        res.status(400).json({
          error: 'Datos de desbloqueo Android @JavascriptInterface incompletos.',
        });
        return;
      }
    } else if (
      !resolved.email ||
      !credential?.rawId ||
      !credential.response?.clientDataJSON ||
      !credential.response?.authenticatorData ||
      !credential.response?.signature
    ) {
      res.status(400).json({
        error: 'Datos de verificación biométrica / PIN incompletos.',
      });
      return;
    }

    const stateSnapshot = await ensureStore();
    const targetSnapshot = stateSnapshot.accounts.find(
      (acc) => acc.email.toLowerCase() === resolved.email.toLowerCase(),
    );

    if (!targetSnapshot) {
      res.status(401).json({ error: 'Cuenta no encontrada.' });
      return;
    }

    const challengeRecord = webauthnLoginChallenges.get(targetSnapshot.id);
    webauthnLoginChallenges.delete(targetSnapshot.id);

    if (!challengeRecord || challengeRecord.expiresAt < Date.now()) {
      res.status(401).json({
        error: 'El desafío de desbloqueo expiró. Vuelve a intentarlo.',
      });
      return;
    }

    const userAgent = req.get('user-agent');
    try {
      const authenticated = await mutateStore((state) => {
        const target = state.accounts.find((acc) => acc.id === targetSnapshot.id);
        if (!target) return null;

        const cred = (target.deviceLockCreds ?? []).find(
          (item) => item.id === credential!.rawId || item.id === credential!.id,
        );
        if (!cred) {
          throw new Error(
            'Este dispositivo no está vinculado a la cuenta seleccionada.',
          );
        }

        if (isAndroidBridge) {
          verifyAndroidBridgeAssertion({
            storedCredential: cred,
            signature: credential!.signature!,
            expectedChallenge: challengeRecord.challenge,
            rpId: challengeRecord.rpId,
          });
        } else {
          const { newSignCount } = verifyWebAuthnAssertion({
            storedCredential: cred,
            clientDataJSON: credential!.response!.clientDataJSON!,
            authenticatorData: credential!.response!.authenticatorData!,
            signature: credential!.response!.signature!,
            expectedChallenge: challengeRecord.challenge,
            rpId: challengeRecord.rpId,
            expectedHost: challengeRecord.expectedHost,
          });
          cred.signCount = newSignCount;
        }

        cred.lastUsedAt = new Date().toISOString();
        appendLoginHistory(target, 'device_lock_login', userAgent);
        return toPublicAccount(target);
      });

      if (!authenticated) {
        res.status(401).json({ error: 'Cuenta no encontrada.' });
        return;
      }

      const token = createSessionToken(authenticated.id);
      res.json({
        token,
        account: authenticated,
      });
    } catch (error) {
      res.status(401).json({
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo verificar el bloqueo de pantalla del dispositivo.',
      });
    }
  });

  router.post('/logout', (req: AuthenticatedRequest, res) => {
    const token = extractBearerToken(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ account: req.account });
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const hasAddress = typeof req.body?.address === 'string';
    const hasPhone = typeof req.body?.phone === 'string';
    const hasAvatar = req.body?.avatarDataUrl !== undefined;

    let nextAddress: string | undefined;
    let nextPhone: string | undefined;
    let nextAvatar: string | null | undefined;

    if (hasAddress) {
      const trimmed = req.body.address.trim();
      if (trimmed.length < 8) {
        res.status(400).json({
          error: 'El domicilio debe tener al menos 8 caracteres.',
        });
        return;
      }
      nextAddress = trimmed;
    }

    if (hasPhone) {
      const normalizedPhone = normalizePhoneDigits(req.body.phone.trim());
      const digitCount = normalizedPhone.replace(/\D/g, '').length;
      if (digitCount < 10 || digitCount > 15) {
        res.status(400).json({
          error: 'El número de celular debe tener entre 10 y 15 dígitos.',
        });
        return;
      }
      nextPhone = normalizedPhone;
    }

    if (hasAvatar) {
      if (req.body.avatarDataUrl === null || req.body.avatarDataUrl === '') {
        nextAvatar = null;
      } else if (typeof req.body.avatarDataUrl === 'string') {
        const rawAvatar = req.body.avatarDataUrl.trim();
        const isSafeImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(
          rawAvatar,
        );
        if (!isSafeImage || rawAvatar.length > MAX_AVATAR_DATA_CHARS) {
          res.status(400).json({
            error: 'La foto de perfil debe ser PNG, JPG o WEBP válida (máx. 3 MB).',
          });
          return;
        }
        nextAvatar = rawAvatar;
      } else {
        res.status(400).json({ error: 'Formato de foto de perfil inválido.' });
        return;
      }
    }

    const updated = await mutateStore((state) => {
      const target = state.accounts.find((a) => a.id === account.id);
      if (!target) return null;
      if (nextAddress !== undefined) target.address = nextAddress;
      if (nextPhone !== undefined) target.phone = nextPhone;
      if (nextAvatar !== undefined) target.avatarDataUrl = nextAvatar;
      return toPublicAccount(target);
    });

    if (!updated) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }

    res.json({ account: updated });
  });

  router.get('/profile/export', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const state = await ensureStore();
    const userMessages = state.messages.filter((m) => m.ownerId === account.id);
    const userApps = state.apps.filter((a) => a.ownerId === account.id);
    res.json({
      exportedAt: new Date().toISOString(),
      account,
      messages: userMessages,
      apps: userApps,
    });
  });

  router.delete('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    await mutateStore((state) => {
      state.accounts = state.accounts.filter((a) => a.id !== account.id);
      state.messages = state.messages.filter((m) => m.ownerId !== account.id);
      state.apps = state.apps.filter((a) => a.ownerId !== account.id);
      return true;
    });
    const token = extractBearerToken(req);
    if (token) {
      sessions.delete(token);
    }
    res.json({ success: true, message: 'Cuenta eliminada permanentemente.' });
  });

  // Step 1 of in-profile password change: verify current password
  router.post(
    '/profile/verify-password',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const currentPassword =
        typeof req.body?.currentPassword === 'string'
          ? req.body.currentPassword
          : '';

      if (!currentPassword) {
        res.status(400).json({ error: 'Introduce tu contraseña actual.' });
        return;
      }

      const state = await ensureStore();
      const stored = state.accounts.find((a) => a.id === account.id);
      const isValidOwnerPin =
        stored?.email.toLowerCase() === OWNER_EMAIL.toLowerCase() &&
        verifyOwnerQuickPin(currentPassword.trim(), state);
      if (
        !stored ||
        (!verifyPassword(currentPassword, stored.passwordHash) && !isValidOwnerPin)
      ) {
        res.status(401).json({
          error:
            'La contraseña actual es incorrecta. No puedes cambiarla sin validarla o solicita un código a soportemsn@msndigital.com.',
        });
        return;
      }

      const ticket = crypto.randomBytes(24).toString('hex');
      profilePasswordTickets.set(ticket, {
        accountId: account.id,
        email: account.email,
        expiresAt: Date.now() + CHALLENGE_TTL_MS,
      });

      res.json({ ok: true, changeTicket: ticket });
    },
  );

  // Step 2 of in-profile password change: save new password + AI notification from sistemadigital@msndigital.com
  router.post(
    '/profile/change-password',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const changeTicket =
        typeof req.body?.changeTicket === 'string'
          ? req.body.changeTicket.trim()
          : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string'
          ? req.body.confirmPassword
          : '';

      const ticket = profilePasswordTickets.get(changeTicket);
      if (
        !ticket ||
        ticket.accountId !== account.id ||
        ticket.expiresAt < Date.now()
      ) {
        if (ticket) profilePasswordTickets.delete(changeTicket);
        res.status(401).json({
          error: 'Debes confirmar primero tu contraseña actual válida.',
        });
        return;
      }

      const passCheck = validateNewPasswordPair(newPassword, confirmPassword);
      if (!passCheck.valid) {
        res.status(400).json({ error: passCheck.error });
        return;
      }

      try {
        const systemCopy = await generateSystemPasswordChangedEmail({
          fullName: account.fullName,
          accountEmail: account.email,
          method: 'profile',
        });

        profilePasswordTickets.delete(changeTicket);
        const userAgent = req.get('user-agent');

        const result = await mutateStore((state) => {
          const target = state.accounts.find((a) => a.id === account.id);
          if (!target) return null;
          target.passwordHash = hashPassword(newPassword);
          appendLoginHistory(target, 'password_reset', userAgent);

          const now = new Date().toISOString();
          const sysMessage: MailMessage = {
            id: crypto.randomUUID(),
            ownerId: target.id,
            folder: 'inbox',
            fromEmail: SYSTEM_EMAIL,
            fromName: 'Sistema Digital MSNcorreodigital (IA)',
            toEmail: target.email,
            subject: systemCopy.subject,
            body: systemCopy.body,
            read: false,
            createdAt: now,
          };
          state.messages.unshift(sysMessage);
          return { account: toPublicAccount(target), systemMessage: sysMessage };
        });

        if (!result) {
          res.status(404).json({ error: 'Cuenta no encontrada.' });
          return;
        }

        if (result.account.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
          await forwardOwnerIncomingMessage(
            result.systemMessage,
            result.account.email,
          ).catch(() => null);
        }

        res.json({
          ok: true,
          account: result.account,
          systemMessage: result.systemMessage,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo generar la confirmación del sistema IA.';
        const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: message });
      }
    },
  );

  // Recovery Step 1 (usable from Login "Olvidé mi contraseña" OR Profile -> soportemsn@msndigital.com)
  router.post('/recovery/request', async (req, res) => {
    const rawFrom =
      typeof req.body?.fromEmail === 'string' ? req.body.fromEmail : '';
    const subjectInput =
      typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const bodyText =
      typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    const explicitCurp =
      typeof req.body?.curp === 'string' ? req.body.curp : '';

    const { email: senderEmail, domainError } = normalizeUsernameInput(rawFrom);
    if (!senderEmail || domainError) {
      res.status(400).json({
        error:
          domainError ??
          `Ingresa tu correo @msndigital.com en el campo "De:" para solicitar recuperación.`,
      });
      return;
    }

    if (!bodyText || bodyText.length > 4000) {
      res.status(400).json({
        error: 'Escribe tu mensaje indicando que olvidaste tu contraseña e incluye tu CURP.',
      });
      return;
    }

    const attachmentCheck = sanitizeAttachments(req.body?.attachments);
    if (!attachmentCheck.valid) {
      res.status(400).json({ error: attachmentCheck.error });
      return;
    }

    const extractedCurp = extractCurpFromInput(explicitCurp, bodyText);
    if (!extractedCurp) {
      res.status(400).json({
        error:
          'Incluye tu CURP válida de 18 caracteres para que soporte pueda validarla.',
      });
      return;
    }

    const state = await ensureStore();
    const account = state.accounts.find(
      (acc) => acc.email.toLowerCase() === senderEmail.toLowerCase(),
    );

    if (!account || account.curp.toUpperCase() !== extractedCurp) {
      res.status(404).json({
        error:
          'No se encontró una cuenta @msndigital.com cuya CURP coincida con los datos enviados.',
      });
      return;
    }

    const hexCode = crypto.randomBytes(8).toString('hex').toUpperCase();
    const subject = subjectInput || 'Olvidé mi contraseña — Validación de CURP';

    try {
      const supportCopy = await generateSupportRecoveryEmail({
        fullName: account.fullName,
        accountEmail: account.email,
        curp: account.curp,
        hexCode,
        userMessage: bodyText,
      });

      recoveryChallenges.set(account.email.toLowerCase(), {
        accountId: account.id,
        email: account.email,
        hexCode,
        expiresAt: Date.now() + RECOVERY_TTL_MS,
      });

      const saved = await mutateStore((mutableState) => {
        const now = new Date().toISOString();
        const sentMessage: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: account.id,
          folder: 'sent',
          fromEmail: account.email,
          fromName: account.fullName,
          toEmail: SUPPORT_EMAIL,
          subject,
          body: bodyText,
          attachments: attachmentCheck.attachments,
          read: true,
          createdAt: now,
        };
        mutableState.messages.unshift(sentMessage);

        const replyMessage: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: account.id,
          folder: 'inbox',
          fromEmail: SUPPORT_EMAIL,
          fromName: 'Soporte MSNcorreodigital (IA)',
          toEmail: account.email,
          subject: supportCopy.subject,
          body: supportCopy.body,
          recoveryHexCode: hexCode,
          curpVerified: true,
          read: false,
          createdAt: new Date(Date.now() + 50).toISOString(),
        };
        mutableState.messages.unshift(replyMessage);

        return { sentMessage, replyMessage };
      });

      if (account.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
        await forwardOwnerIncomingMessage(
          saved.replyMessage,
          account.email,
        ).catch(() => null);
      }

      res.status(201).json({
        ok: true,
        email: account.email,
        sentMessage: saved.sentMessage,
        replyMessage: saved.replyMessage,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'No se pudo procesar la respuesta de soporte IA.';
      const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  // Recovery Step 2: validate 16-digit hexadecimal code
  router.post('/recovery/verify-code', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
    const { email, domainError } = normalizeUsernameInput(rawEmail);

    if (!email || domainError) {
      res.status(400).json({
        error: domainError ?? `Correo @msndigital.com inválido.`,
      });
      return;
    }

    const code = rawCode.trim().toUpperCase().replace(/\s+/g, '');
    if (!HEX_16_REGEX.test(code)) {
      res.status(400).json({
        error: 'El código debe ser un código hexadecimal exacto de 16 dígitos (0-9, A-F).',
      });
      return;
    }

    const challenge = recoveryChallenges.get(email.toLowerCase());
    if (!challenge || challenge.expiresAt < Date.now()) {
      if (challenge) recoveryChallenges.delete(email.toLowerCase());
      res.status(400).json({
        error: 'El código de recuperación expiró o no existe. Solicita uno nuevo a soportemsn@msndigital.com.',
      });
      return;
    }

    const aBuf = Buffer.from(challenge.hexCode, 'utf8');
    const bBuf = Buffer.from(code, 'utf8');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
      res.status(400).json({
        error: 'El código hexadecimal de 16 dígitos no coincide. Verifica y vuelve a intentar.',
      });
      return;
    }

    const resetTicket = crypto.randomBytes(24).toString('hex');
    resetTickets.set(resetTicket, {
      accountId: challenge.accountId,
      email: challenge.email,
      expiresAt: Date.now() + RECOVERY_TTL_MS,
    });

    res.json({
      ok: true,
      resetTicket,
      email: challenge.email,
    });
  });

  // Recovery Step 3: create new password + AI email from sistemadigital@msndigital.com
  router.post('/recovery/reset-password', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const resetTicketId =
      typeof req.body?.resetTicket === 'string' ? req.body.resetTicket.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string'
        ? req.body.confirmPassword
        : '';

    const { email, domainError } = normalizeUsernameInput(rawEmail);
    if (!email || domainError) {
      res.status(400).json({ error: domainError ?? 'Correo inválido.' });
      return;
    }

    const ticket = resetTickets.get(resetTicketId);
    if (
      !ticket ||
      ticket.email.toLowerCase() !== email.toLowerCase() ||
      ticket.expiresAt < Date.now()
    ) {
      if (ticket) resetTickets.delete(resetTicketId);
      res.status(401).json({
        error: 'La validación del código expiró. Vuelve a validar tu código de 16 dígitos.',
      });
      return;
    }

    const passCheck = validateNewPasswordPair(newPassword, confirmPassword);
    if (!passCheck.valid) {
      res.status(400).json({ error: passCheck.error });
      return;
    }

    const currentState = await ensureStore();
    const targetAccount = currentState.accounts.find(
      (a) => a.id === ticket.accountId,
    );
    if (!targetAccount) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }

    try {
      const systemCopy = await generateSystemPasswordChangedEmail({
        fullName: targetAccount.fullName,
        accountEmail: targetAccount.email,
        method: 'recovery',
      });

      resetTickets.delete(resetTicketId);
      recoveryChallenges.delete(email.toLowerCase());
      revokeAccountSessions(targetAccount.id);

      const userAgent = req.get('user-agent');
      const savedSysMessage = await mutateStore((state) => {
        const account = state.accounts.find((a) => a.id === targetAccount.id);
        if (!account) return null;
        account.passwordHash = hashPassword(newPassword);
        appendLoginHistory(account, 'password_reset', userAgent);

        const sysMessage: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: account.id,
          folder: 'inbox',
          fromEmail: SYSTEM_EMAIL,
          fromName: 'Sistema Digital MSNcorreodigital (IA)',
          toEmail: account.email,
          subject: systemCopy.subject,
          body: systemCopy.body,
          read: false,
          createdAt: new Date().toISOString(),
        };
        state.messages.unshift(sysMessage);
        return sysMessage;
      });

      if (
        savedSysMessage &&
        targetAccount.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
      ) {
        await forwardOwnerIncomingMessage(
          savedSysMessage,
          targetAccount.email,
        ).catch(() => null);
      }

      res.json({
        ok: true,
        email: targetAccount.email,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'No se pudo enviar el correo de confirmación del sistema.';
      const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  router.get('/mail', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const state = await ensureStore();
    const messages = state.messages
      .filter((msg) => msg.ownerId === account.id)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    res.json({ messages });
  });

  router.post('/mail/send', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sender = req.account!;
    const rawTo = typeof req.body?.toEmail === 'string' ? req.body.toEmail : '';
    const rawSubject =
      typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const subject = rawSubject || 'Sin asunto';
    const bodyText =
      typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    const explicitCurp =
      typeof req.body?.curp === 'string' ? req.body.curp : '';

    const {
      email: recipientEmail,
      domainError,
      intendedAddress,
      isOwnerTarget,
    } = resolveRecipientAddress(rawTo);
    if (!recipientEmail || domainError) {
      res.status(400).json({
        error:
          domainError ??
          `El destinatario debe ser una cuenta válida ${EMAIL_DOMAIN}.`,
      });
      return;
    }

    if (rawSubject.length > 160) {
      res.status(400).json({
        error: 'El asunto no puede superar los 160 caracteres.',
      });
      return;
    }

    const attachmentCheck = sanitizeAttachments(req.body?.attachments);
    if (!attachmentCheck.valid) {
      res.status(400).json({ error: attachmentCheck.error });
      return;
    }

    if (!bodyText && attachmentCheck.attachments.length === 0) {
      res.status(400).json({
        error: 'Escribe un mensaje o adjunta al menos un archivo, foto o video.',
      });
      return;
    }

    if (bodyText.length > 4000) {
      res.status(400).json({
        error: 'El mensaje supera el máximo de 4000 caracteres.',
      });
      return;
    }

    const systemAddress = resolveSystemAiAddress(recipientEmail);

    // Handle AI-powered system accounts: soportemsn, sistemadigital, informaciónIAmsn
    if (systemAddress) {
      try {
        const now = new Date().toISOString();
        const sentMessage: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: sender.id,
          folder: 'sent',
          fromEmail: sender.email,
          fromName: sender.fullName,
          toEmail: systemAddress,
          subject,
          body: bodyText || '(Archivo adjunto)',
          attachments: attachmentCheck.attachments,
          read: true,
          createdAt: now,
        };

        let aiReply: MailMessage;

        if (systemAddress === SUPPORT_EMAIL) {
          const extractedCurp = extractCurpFromInput(explicitCurp, `${subject}\n${bodyText}`);
          if (extractedCurp && extractedCurp === sender.curp.toUpperCase()) {
            const hexCode = crypto.randomBytes(8).toString('hex').toUpperCase();
            const supportCopy = await generateSupportRecoveryEmail({
              fullName: sender.fullName,
              accountEmail: sender.email,
              curp: sender.curp,
              hexCode,
              userMessage: bodyText || subject,
            });

            recoveryChallenges.set(sender.email.toLowerCase(), {
              accountId: sender.id,
              email: sender.email,
              hexCode,
              expiresAt: Date.now() + RECOVERY_TTL_MS,
            });

            aiReply = {
              id: crypto.randomUUID(),
              ownerId: sender.id,
              folder: 'inbox',
              fromEmail: SUPPORT_EMAIL,
              fromName: 'Soporte MSNcorreodigital (IA)',
              toEmail: sender.email,
              subject: supportCopy.subject,
              body: supportCopy.body,
              recoveryHexCode: hexCode,
              curpVerified: true,
              read: false,
              createdAt: new Date(Date.now() + 50).toISOString(),
            };
          } else {
            const guidance = await generateSupportGuidanceEmail({
              fullName: sender.fullName,
              accountEmail: sender.email,
              userMessage: bodyText || subject,
              reason: extractedCurp
                ? 'missing_or_invalid_curp'
                : 'missing_or_invalid_curp',
            });
            aiReply = {
              id: crypto.randomUUID(),
              ownerId: sender.id,
              folder: 'inbox',
              fromEmail: SUPPORT_EMAIL,
              fromName: 'Soporte MSNcorreodigital (IA)',
              toEmail: sender.email,
              subject: guidance.subject,
              body: guidance.body,
              read: false,
              createdAt: new Date(Date.now() + 50).toISOString(),
            };
          }
        } else {
          const aiContent = await generateAiAssistantReply({
            senderName: sender.fullName,
            senderEmail: sender.email,
            recipientEmail: systemAddress,
            subject,
            body: bodyText || '(Archivo adjunto)',
            attachments: attachmentCheck.attachments,
          });

          aiReply = {
            id: crypto.randomUUID(),
            ownerId: sender.id,
            folder: 'inbox',
            fromEmail: systemAddress,
            fromName: aiContent.fromName,
            toEmail: sender.email,
            subject: aiContent.subject,
            body: aiContent.body,
            read: false,
            createdAt: new Date(Date.now() + 50).toISOString(),
          };
        }

        await mutateStore((state) => {
          state.messages.unshift(sentMessage);
          state.messages.unshift(aiReply);
        });

        if (sender.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
          await forwardOwnerIncomingMessage(aiReply, sender.email).catch(
            () => null,
          );
        }

        res.status(201).json({ message: sentMessage, aiReply });
        return;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo obtener respuesta de la inteligencia artificial.';
        const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: message });
        return;
      }
    }

    const userAgent = req.get('user-agent');
    const result = await mutateStore((state) => {
      let recipient = state.accounts.find(
        (acc) => acc.email.toLowerCase() === recipientEmail.toLowerCase(),
      );

      if (!recipient && isOwnerTarget) {
        recipient = ensureOwnerAccount(state, userAgent);
      }

      if (!recipient) {
        return {
          notFound: `No existe ninguna cuenta registrada con ${recipientEmail}.`,
        };
      }

      const now = new Date().toISOString();
      const effectiveTo = isOwnerTarget ? intendedAddress : recipient.email;

      const sentMessage: MailMessage = {
        id: crypto.randomUUID(),
        ownerId: sender.id,
        folder: 'sent',
        fromEmail: sender.email,
        fromName: sender.fullName,
        toEmail: effectiveTo,
        subject,
        body: bodyText || '(Archivo adjunto)',
        attachments: attachmentCheck.attachments,
        read: true,
        createdAt: now,
      };
      state.messages.unshift(sentMessage);

      const inboxMessage: MailMessage = {
        id: crypto.randomUUID(),
        ownerId: recipient.id,
        folder: 'inbox',
        fromEmail: sender.email,
        fromName: sender.fullName,
        toEmail: effectiveTo,
        subject,
        body: bodyText || '(Archivo adjunto)',
        attachments: attachmentCheck.attachments,
        read: false,
        createdAt: now,
      };
      state.messages.unshift(inboxMessage);

      return { sentMessage, inboxMessage };
    });

    if ('notFound' in result) {
      res.status(404).json({ error: result.notFound });
      return;
    }

    const forwarding = isOwnerTarget
      ? await forwardOwnerIncomingMessage(
          result.inboxMessage,
          intendedAddress,
        ).catch(() => null)
      : null;

    res.status(201).json({
      message: result.sentMessage,
      ...(forwarding ? { forwarding } : {}),
    });
  });

  router.patch('/mail/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const msgId = req.params.id;
    const read = req.body?.read !== false;

    const updated = await mutateStore((state) => {
      const msg = state.messages.find(
        (m) => m.id === msgId && m.ownerId === account.id,
      );
      if (!msg) return null;
      msg.read = read;
      return msg;
    });

    if (!updated) {
      res.status(404).json({ error: 'Correo no encontrado.' });
      return;
    }

    res.json({ message: updated });
  });

  router.delete('/mail/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const msgId = req.params.id;

    const removed = await mutateStore((state) => {
      const idx = state.messages.findIndex(
        (m) => m.id === msgId && m.ownerId === account.id,
      );
      if (idx === -1) return false;
      state.messages.splice(idx, 1);
      return true;
    });

    if (!removed) {
      res.status(404).json({ error: 'Correo no encontrado.' });
      return;
    }

    res.json({ ok: true });
  });

  router.get('/apps', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const state = await ensureStore();
    const apps = state.apps.filter(
      (app) =>
        app.ownerId === account.id && !isDeprecatedPlaceholderAppUrl(app.url),
    );
    res.json({ apps });
  });

  router.post('/apps', requireAuth, async (req: AuthenticatedRequest, res) => {
    const account = req.account!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const category =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim()
        : 'Aplicación';
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim()
        : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({
        error: 'El nombre de la app debe tener entre 2 y 80 caracteres.',
      });
      return;
    }

    if (!isSafeHttpUrl(url)) {
      res.status(400).json({
        error: 'La URL de la app debe comenzar con https:// o http://.',
      });
      return;
    }

    const createdApp = await mutateStore((state) => {
      const app: ConnectedApp = {
        id: crypto.randomUUID(),
        ownerId: account.id,
        name,
        url,
        category,
        description:
          description ||
          `Aplicación registrada para acceso con ${account.email}.`,
        linkedEmail: null,
        status: 'unlinked',
        lastAccessedAt: null,
        createdAt: new Date().toISOString(),
      };
      state.apps.push(app);
      return app;
    });

    res.status(201).json({ app: createdApp });
  });

  router.post(
    '/apps/:id/request-access',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const appId = req.params.id;
      const code = String(crypto.randomInt(100000, 999999));

      const result = await mutateStore((state) => {
        const app = state.apps.find(
          (item) => item.id === appId && item.ownerId === account.id,
        );
        if (!app) return null;

        app.status = 'pending_verification';
        app.linkedEmail = account.email;

        const now = new Date().toISOString();
        const verificationMail: MailMessage = {
          id: crypto.randomUUID(),
          ownerId: account.id,
          folder: 'inbox',
          fromEmail: `accesos${EMAIL_DOMAIN}`,
          fromName: `${app.name} · MSNcorreodigital`,
          toEmail: account.email,
          subject: `Código de verificación para acceder a ${app.name}: ${code}`,
          body: `Hola ${account.fullName},\n\nSe solicitó vincular y acceder a "${app.name}" (${app.url}) usando tu cuenta ${account.email}.\n\nTu código de verificación es: ${code}\n\nEste código vence en 10 minutos. Ingrésalo en la pestaña "Mis Apps" para completar el acceso.`,
          verificationCode: code,
          relatedAppName: app.name,
          read: false,
          createdAt: now,
        };
        state.messages.unshift(verificationMail);

        pendingChallenges.set(`${account.id}:${app.id}`, {
          code,
          expiresAt: Date.now() + CHALLENGE_TTL_MS,
        });

        return { app, verificationMail };
      });

      if (!result) {
        res.status(404).json({ error: 'Aplicación no encontrada.' });
        return;
      }

      if (account.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
        await forwardOwnerIncomingMessage(
          result.verificationMail,
          account.email,
        ).catch(() => null);
      }

      res.json({
        app: result.app,
        message: result.verificationMail,
        info: `Se envió un código de verificación a tu bandeja ${account.email}.`,
      });
    },
  );

  router.post(
    '/apps/:id/verify-access',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const appId = req.params.id;
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      const challengeKey = `${account.id}:${appId}`;
      const challenge = pendingChallenges.get(challengeKey);
      if (!challenge || challenge.expiresAt < Date.now()) {
        if (challenge) pendingChallenges.delete(challengeKey);
        res.status(400).json({
          error: 'No hay un código activo o ya expiró. Solicita un nuevo código.',
        });
        return;
      }

      if (challenge.code !== code) {
        res.status(400).json({
          error: 'El código de verificación no coincide. Revisa tu bandeja de correo.',
        });
        return;
      }

      pendingChallenges.delete(challengeKey);

      const updatedApp = await mutateStore((state) => {
        const app = state.apps.find(
          (item) => item.id === appId && item.ownerId === account.id,
        );
        if (!app) return null;
        app.status = 'linked';
        app.linkedEmail = account.email;
        app.lastAccessedAt = new Date().toISOString();
        return app;
      });

      if (!updatedApp) {
        res.status(404).json({ error: 'Aplicación no encontrada.' });
        return;
      }

      res.json({
        app: updatedApp,
        sessionGrant: {
          appId: updatedApp.id,
          appName: updatedApp.name,
          email: account.email,
          grantedAt: updatedApp.lastAccessedAt,
        },
      });
    },
  );

  router.post(
    '/apps/:id/access',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const appId = req.params.id;

      const updatedApp = await mutateStore((state) => {
        const app = state.apps.find(
          (item) => item.id === appId && item.ownerId === account.id,
        );
        if (!app || app.status !== 'linked') return null;
        app.lastAccessedAt = new Date().toISOString();
        return app;
      });

      if (!updatedApp) {
        res.status(400).json({
          error: 'Debes vincular y verificar la app primero con tu correo @msndigital.com.',
        });
        return;
      }

      res.json({
        app: updatedApp,
        sessionGrant: {
          appId: updatedApp.id,
          appName: updatedApp.name,
          email: account.email,
          grantedAt: updatedApp.lastAccessedAt,
        },
      });
    },
  );

  router.post(
    '/apps/:id/revoke',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const account = req.account!;
      const appId = req.params.id;

      pendingChallenges.delete(`${account.id}:${appId}`);

      const updatedApp = await mutateStore((state) => {
        const app = state.apps.find(
          (item) => item.id === appId && item.ownerId === account.id,
        );
        if (!app) return null;
        app.status = 'unlinked';
        app.linkedEmail = null;
        return app;
      });

      if (!updatedApp) {
        res.status(404).json({ error: 'Aplicación no encontrada.' });
        return;
      }

      res.json({ app: updatedApp });
    },
  );

  router.post(
    '/mail/translate',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const subject =
        typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const body =
        typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const targetLang = req.body?.targetLang === 'en' ? 'en' : req.body?.targetLang === 'es' ? 'es' : null;

      if (!targetLang) {
        res.status(400).json({ error: 'Idioma de traducción inválido.' });
        return;
      }
      if (!body || body.length > 5000) {
        res.status(400).json({
          error: 'El texto del correo es inválido para traducir.',
        });
        return;
      }

      try {
        const translated = await translateMailContent({
          subject: subject || 'Sin asunto',
          body,
          targetLang,
        });
        res.json(translated);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo traducir el mensaje.';
        const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: message });
      }
    },
  );

  router.post(
    '/mail/tts',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const text =
        typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const lang = req.body?.lang === 'en' ? 'en' : req.body?.lang === 'es' ? 'es' : null;

      if (!lang) {
        res.status(400).json({ error: 'Idioma de voz inválido.' });
        return;
      }
      if (!text || text.length > 5000) {
        res.status(400).json({
          error: 'El texto del mensaje es inválido para reproducir voz.',
        });
        return;
      }

      try {
        const speech = await generateMailSpeechAudio({ text, lang });
        res.json(speech);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo generar la lectura de voz.';
        const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: message });
      }
    },
  );

  return router;
}

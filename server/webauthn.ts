import crypto from 'crypto';
import type { Request } from 'express';

export interface StoredDeviceLockCredential {
  id: string;
  label: string;
  authType: 'platform_lock' | 'android_bridge';
  jwk:
    | { kty: 'EC'; crv: 'P-256'; x: string; y: string }
    | { kty: 'RSA'; n: string; e: string };
  alg: number;
  signCount: number;
  createdAt: string;
  lastUsedAt?: string | null;
}

export function base64UrlEncode(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

export function resolveRpContext(req: Request): {
  rpId: string;
  expectedHost: string;
} {
  const forwardedHost = req.get('x-forwarded-host');
  const rawHost = (forwardedHost || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const rpId = rawHost.split(':')[0] || 'localhost';
  return { rpId, expectedHost: rawHost };
}

function isAllowedClientOrigin(
  clientOrigin: string,
  rpId: string,
  expectedHost: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(clientOrigin);
  } catch {
    return false;
  }

  const host = parsed.host.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';

  if (isLoopback) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return hostname === rpId && (host === expectedHost || hostname === expectedHost);
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  return hostname === rpId && (host === expectedHost || host === rpId);
}

// Strict CBOR decoder for WebAuthn attestationObject and COSE public keys
function readCborLength(
  buf: Buffer,
  offset: number,
  additionalInfo: number,
): { length: number; nextOffset: number } {
  if (additionalInfo < 24) {
    return { length: additionalInfo, nextOffset: offset };
  }
  if (additionalInfo === 24) {
    if (offset + 1 > buf.length) throw new Error('CBOR truncated uint8');
    return { length: buf.readUInt8(offset), nextOffset: offset + 1 };
  }
  if (additionalInfo === 25) {
    if (offset + 2 > buf.length) throw new Error('CBOR truncated uint16');
    return { length: buf.readUInt16BE(offset), nextOffset: offset + 2 };
  }
  if (additionalInfo === 26) {
    if (offset + 4 > buf.length) throw new Error('CBOR truncated uint32');
    return { length: buf.readUInt32BE(offset), nextOffset: offset + 4 };
  }
  if (additionalInfo === 27) {
    if (offset + 8 > buf.length) throw new Error('CBOR truncated uint64');
    const value = Number(buf.readBigUInt64BE(offset));
    if (!Number.isSafeInteger(value)) throw new Error('CBOR integer overflow');
    return { length: value, nextOffset: offset + 8 };
  }
  throw new Error(`Unsupported CBOR additionalInfo: ${additionalInfo}`);
}

function decodeCborValue(
  buf: Buffer,
  startOffset = 0,
  depth = 0,
): { value: unknown; nextOffset: number } {
  if (depth > 16) throw new Error('CBOR nesting too deep');
  if (startOffset >= buf.length) throw new Error('CBOR unexpected EOF');

  const initialByte = buf[startOffset];
  const majorType = initialByte >> 5;
  const additionalInfo = initialByte & 0x1f;
  let offset = startOffset + 1;

  if (majorType === 0) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    return { value: length, nextOffset };
  }

  if (majorType === 1) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    return { value: -1 - length, nextOffset };
  }

  if (majorType === 2) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    if (nextOffset + length > buf.length) throw new Error('CBOR truncated bytes');
    return {
      value: buf.subarray(nextOffset, nextOffset + length),
      nextOffset: nextOffset + length,
    };
  }

  if (majorType === 3) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    if (nextOffset + length > buf.length) throw new Error('CBOR truncated string');
    return {
      value: buf.subarray(nextOffset, nextOffset + length).toString('utf8'),
      nextOffset: nextOffset + length,
    };
  }

  if (majorType === 4) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    offset = nextOffset;
    const arr: unknown[] = [];
    for (let i = 0; i < length; i += 1) {
      const item = decodeCborValue(buf, offset, depth + 1);
      arr.push(item.value);
      offset = item.nextOffset;
    }
    return { value: arr, nextOffset: offset };
  }

  if (majorType === 5) {
    const { length, nextOffset } = readCborLength(buf, offset, additionalInfo);
    offset = nextOffset;
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < length; i += 1) {
      const keyRes = decodeCborValue(buf, offset, depth + 1);
      const valRes = decodeCborValue(buf, keyRes.nextOffset, depth + 1);
      map.set(keyRes.value, valRes.value);
      offset = valRes.nextOffset;
    }
    return { value: map, nextOffset: offset };
  }

  if (majorType === 6) {
    const { nextOffset } = readCborLength(buf, offset, additionalInfo);
    return decodeCborValue(buf, nextOffset, depth + 1);
  }

  if (majorType === 7) {
    if (additionalInfo === 20) return { value: false, nextOffset: offset };
    if (additionalInfo === 21) return { value: true, nextOffset: offset };
    if (additionalInfo === 22) return { value: null, nextOffset: offset };
    if (additionalInfo === 23) return { value: undefined, nextOffset: offset };
    if (additionalInfo === 25) return { value: 0, nextOffset: offset + 2 };
    if (additionalInfo === 26) return { value: 0, nextOffset: offset + 4 };
    if (additionalInfo === 27) return { value: 0, nextOffset: offset + 8 };
  }

  throw new Error(`Unsupported CBOR major type ${majorType}`);
}

function parseClientData(
  clientDataJsonB64: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  rpId: string,
  expectedHost: string,
): Buffer {
  const clientDataBuf = base64UrlDecode(clientDataJsonB64);
  const parsed = JSON.parse(clientDataBuf.toString('utf8')) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (parsed.type !== expectedType) {
    throw new Error('Tipo de respuesta biométrica/WebAuthn inválido.');
  }
  if (!parsed.challenge || parsed.challenge !== expectedChallenge) {
    throw new Error('El desafío de seguridad expiró o no coincide.');
  }
  if (!parsed.origin || !isAllowedClientOrigin(parsed.origin, rpId, expectedHost)) {
    throw new Error('El origen de autenticación no coincide con este dominio.');
  }

  return clientDataBuf;
}

function coseMapToPublicJwk(coseMap: Map<unknown, unknown>): {
  alg: number;
  jwk: StoredDeviceLockCredential['jwk'];
} {
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);

  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1);
    const xBuf = coseMap.get(-2);
    const yBuf = coseMap.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(xBuf) || !Buffer.isBuffer(yBuf)) {
      throw new Error('Clave pública ECDSA P-256 inválida.');
    }
    const jwk: StoredDeviceLockCredential['jwk'] = {
      kty: 'EC',
      crv: 'P-256',
      x: base64UrlEncode(xBuf),
      y: base64UrlEncode(yBuf),
    };
    crypto.createPublicKey({ key: jwk, format: 'jwk' });
    return { alg: -7, jwk };
  }

  if (kty === 3 && alg === -257) {
    const nBuf = coseMap.get(-1);
    const eBuf = coseMap.get(-2);
    if (!Buffer.isBuffer(nBuf) || !Buffer.isBuffer(eBuf)) {
      throw new Error('Clave pública RSA inválida.');
    }
    const jwk: StoredDeviceLockCredential['jwk'] = {
      kty: 'RSA',
      n: base64UrlEncode(nBuf),
      e: base64UrlEncode(eBuf),
    };
    crypto.createPublicKey({ key: jwk, format: 'jwk' });
    return { alg: -257, jwk };
  }

  throw new Error(
    'Algoritmo de bloqueo de dispositivo no compatible (se requiere ES256 o RS256).',
  );
}

export function verifyWebAuthnRegistration(params: {
  credentialId: string;
  rawId: string;
  clientDataJSON: string;
  attestationObject: string;
  expectedChallenge: string;
  rpId: string;
  expectedHost: string;
  label: string;
}): StoredDeviceLockCredential {
  parseClientData(
    params.clientDataJSON,
    'webauthn.create',
    params.expectedChallenge,
    params.rpId,
    params.expectedHost,
  );

  const attestationBuf = base64UrlDecode(params.attestationObject);
  const { value: attObj } = decodeCborValue(attestationBuf, 0);
  if (!(attObj instanceof Map)) {
    throw new Error('Objeto de atestación inválido.');
  }

  const authData = attObj.get('authData');
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new Error('Datos del autenticador incompletos.');
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = crypto.createHash('sha256').update(params.rpId).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
    throw new Error('El identificador del sitio (RP ID) no coincide.');
  }

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const attestedCredData = (flags & 0x40) !== 0;

  if (!userPresent || !userVerified || !attestedCredData) {
    throw new Error(
      'Debes confirmar la verificación del dispositivo (PIN, huella digital o reconocimiento facial).',
    );
  }

  const signCount = authData.readUInt32BE(33);
  const credIdLen = authData.readUInt16BE(53);
  const credStart = 55;
  const credEnd = credStart + credIdLen;
  if (credEnd >= authData.length) {
    throw new Error('Longitud de credencial inválida.');
  }

  const credIdBuf = authData.subarray(credStart, credEnd);
  const extractedId = base64UrlEncode(credIdBuf);
  if (extractedId !== params.rawId && extractedId !== params.credentialId) {
    throw new Error('El ID de credencial no coincide con la clave atestada.');
  }

  const { value: coseKey } = decodeCborValue(authData, credEnd);
  if (!(coseKey instanceof Map)) {
    throw new Error('Clave pública COSE inválida.');
  }

  const { alg, jwk } = coseMapToPublicJwk(coseKey);

  return {
    id: extractedId,
    label: params.label.trim().slice(0, 80) || 'Bloqueo de pantalla del dispositivo',
    authType: 'platform_lock',
    jwk,
    alg,
    signCount,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
}

export function verifyWebAuthnAssertion(params: {
  storedCredential: StoredDeviceLockCredential;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  expectedChallenge: string;
  rpId: string;
  expectedHost: string;
}): { newSignCount: number } {
  const clientDataBuf = parseClientData(
    params.clientDataJSON,
    'webauthn.get',
    params.expectedChallenge,
    params.rpId,
    params.expectedHost,
  );

  const authDataBuf = base64UrlDecode(params.authenticatorData);
  if (authDataBuf.length < 37) {
    throw new Error('AuthenticatorData inválido.');
  }

  const rpIdHash = authDataBuf.subarray(0, 32);
  const expectedRpHash = crypto.createHash('sha256').update(params.rpId).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
    throw new Error('El dominio de verificación no coincide.');
  }

  const flags = authDataBuf[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) {
    throw new Error(
      'Se requiere verificación de usuario mediante bloqueo de dispositivo (PIN, huella o rostro).',
    );
  }

  const newSignCount = authDataBuf.readUInt32BE(33);
  if (
    (params.storedCredential.signCount > 0 || newSignCount > 0) &&
    newSignCount <= params.storedCredential.signCount
  ) {
    throw new Error('Contador de firma inválido o credencial clonada.');
  }

  const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
  const signedData = Buffer.concat([authDataBuf, clientDataHash]);
  const signatureBuf = base64UrlDecode(params.signature);
  const publicKey = crypto.createPublicKey({
    key: params.storedCredential.jwk,
    format: 'jwk',
  });

  const verified = crypto.verify('sha256', signedData, publicKey, signatureBuf);
  if (!verified) {
    throw new Error('Firma biométrica / PIN del dispositivo inválida.');
  }

  return { newSignCount };
}

export function verifyAndroidBridgeRegistration(params: {
  credentialId: string;
  publicKeySpki: string;
  signature: string;
  expectedChallenge: string;
  rpId: string;
  label: string;
}): StoredDeviceLockCredential {
  if (!params.credentialId || !params.publicKeySpki || !params.signature) {
    throw new Error('Datos de registro Android @JavascriptInterface incompletos.');
  }

  const spkiBuf = base64UrlDecode(params.publicKeySpki);
  const publicKey = crypto.createPublicKey({
    key: spkiBuf,
    format: 'der',
    type: 'spki',
  });
  const exported = publicKey.export({ format: 'jwk' }) as {
    kty?: string;
    crv?: string;
    x?: string;
    y?: string;
    n?: string;
    e?: string;
  };

  let normalizedJwk: StoredDeviceLockCredential['jwk'];
  let alg: number;
  if (exported.kty === 'EC' && exported.crv === 'P-256' && exported.x && exported.y) {
    normalizedJwk = { kty: 'EC', crv: 'P-256', x: exported.x, y: exported.y };
    alg = -7;
  } else if (exported.kty === 'RSA' && exported.n && exported.e) {
    normalizedJwk = { kty: 'RSA', n: exported.n, e: exported.e };
    alg = -257;
  } else {
    throw new Error('La clave pública de Android KeyStore debe ser EC P-256 o RSA.');
  }

  const signedPayload = Buffer.from(`${params.rpId}:${params.expectedChallenge}`, 'utf8');
  const signatureBuf = base64UrlDecode(params.signature);
  const ok = crypto.verify('sha256', signedPayload, publicKey, signatureBuf);
  if (!ok) {
    throw new Error('No se pudo verificar la firma del bloqueo de pantalla Android.');
  }

  return {
    id: params.credentialId.trim().slice(0, 180),
    label: params.label.trim().slice(0, 80) || 'Android WebView (PIN / Huella / Rostro)',
    authType: 'android_bridge',
    jwk: normalizedJwk,
    alg,
    signCount: 0,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
}

export function verifyAndroidBridgeAssertion(params: {
  storedCredential: StoredDeviceLockCredential;
  signature: string;
  expectedChallenge: string;
  rpId: string;
}): void {
  if (params.storedCredential.authType !== 'android_bridge') {
    throw new Error('Esta credencial no corresponde a Android WebView.');
  }
  const signedPayload = Buffer.from(`${params.rpId}:${params.expectedChallenge}`, 'utf8');
  const signatureBuf = base64UrlDecode(params.signature);
  const publicKey = crypto.createPublicKey({
    key: params.storedCredential.jwk,
    format: 'jwk',
  });
  const ok = crypto.verify('sha256', signedPayload, publicKey, signatureBuf);
  if (!ok) {
    throw new Error('Firma de desbloqueo Android inválida.');
  }
}

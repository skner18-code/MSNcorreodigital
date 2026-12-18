interface AndroidLockBridge {
  registerDeviceLock?: (
    challenge: string,
    rpId: string,
    email: string,
    displayName: string,
  ) => string;
  authenticateDeviceLock?: (
    challenge: string,
    rpId: string,
    email: string,
    allowCredentialsJson: string,
  ) => string;
  isSupported?: () => boolean;
}

interface AndroidBridgePayload {
  credentialId?: string;
  publicKeySpki?: string;
  signature?: string;
  pending?: boolean;
  error?: string;
}

declare global {
  interface Window {
    MSNAndroidLock?: AndroidLockBridge;
    AndroidDeviceLock?: AndroidLockBridge;
    __msnAndroidBridgeCallback?: (payloadOrJson: string | AndroidBridgePayload) => void;
  }
}

function getAndroidBridge(): AndroidLockBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = window.MSNAndroidLock ?? window.AndroidDeviceLock;
  if (
    candidate &&
    typeof candidate.registerDeviceLock === 'function' &&
    typeof candidate.authenticateDeviceLock === 'function'
  ) {
    if (typeof candidate.isSupported === 'function' && !candidate.isSupported()) {
      return null;
    }
    return candidate;
  }
  return null;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), '=');
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function parseBridgePayload(raw: string | AndroidBridgePayload): AndroidBridgePayload {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'PENDING') {
      return { pending: true };
    }
    return JSON.parse(trimmed) as AndroidBridgePayload;
  }
  return raw;
}

async function invokeAndroidBridgeMethod(
  invoker: () => string,
): Promise<AndroidBridgePayload> {
  return new Promise<AndroidBridgePayload>((resolve, reject) => {
    let settled = false;
    const prevCallback = window.__msnAndroidBridgeCallback;

    const cleanup = () => {
      window.clearTimeout(timer);
      if (prevCallback) {
        window.__msnAndroidBridgeCallback = prevCallback;
      } else {
        delete window.__msnAndroidBridgeCallback;
      }
    };

    const finish = (payload: AndroidBridgePayload) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (payload.error) {
        reject(new Error(payload.error));
      } else {
        resolve(payload);
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          'Tiempo de espera agotado esperando la confirmación del bloqueo en Android.',
        ),
      );
    }, 60000);

    window.__msnAndroidBridgeCallback = (payloadOrJson) => {
      try {
        finish(parseBridgePayload(payloadOrJson));
      } catch {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error('Respuesta inválida del puente Android @JavascriptInterface.'));
        }
      }
    };

    try {
      const immediateRaw = invoker();
      const parsed = parseBridgePayload(immediateRaw);
      if (!parsed.pending) {
        finish(parsed);
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error('Error al invocar Android WebView.'));
      }
    }
  });
}

export function isWebAuthnAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  );
}

export function isDeviceLockSupported(): boolean {
  return isWebAuthnAvailable() || Boolean(getAndroidBridge());
}

export function formatDeviceLockError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Se canceló o venció el desbloqueo del dispositivo, o el navegador bloqueó la solicitud dentro de esta vista.';
    }
    if (error.name === 'SecurityError') {
      return 'Tu navegador requiere contexto seguro (HTTPS) o abrir la plataforma en una pestaña directa para usar el bloqueo de pantalla.';
    }
    if (error.name === 'InvalidStateError') {
      return 'Este dispositivo ya tiene una credencial vinculada para esta cuenta.';
    }
    if (error.name === 'NotSupportedError') {
      return 'Este dispositivo o navegador no tiene configurado bloqueo de pantalla compatible (PIN, huella o reconocimiento facial).';
    }
  }
  return error instanceof Error
    ? error.message
    : 'No se pudo completar la verificación con el bloqueo de dispositivo.';
}

export async function runDeviceLockRegistration(options: {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  excludeCredentials?: { id: string; type: 'public-key' }[];
}) {
  const androidBridge = getAndroidBridge();
  if (!isWebAuthnAvailable() && androidBridge?.registerDeviceLock) {
    const result = await invokeAndroidBridgeMethod(() =>
      androidBridge.registerDeviceLock!(
        options.challenge,
        options.rp.id,
        options.user.name,
        options.user.displayName,
      ),
    );
    if (!result.credentialId || !result.publicKeySpki || !result.signature) {
      throw new Error(
        'El puente Android @JavascriptInterface no devolvió credentialId, publicKeySpki y signature.',
      );
    }
    return {
      bridgeType: 'android_keystore',
      id: result.credentialId,
      publicKeySpki: result.publicKeySpki,
      signature: result.signature,
    };
  }

  if (!isWebAuthnAvailable()) {
    throw new Error(
      'Tu navegador o WebView no soporta WebAuthn ni tiene activo un puente Android @JavascriptInterface (MSNAndroidLock).',
    );
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rp: options.rp,
    user: {
      id: base64UrlToUint8Array(options.user.id) as BufferSource,
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
      residentKey: 'preferred',
    },
    timeout: 60000,
    attestation: 'none',
    excludeCredentials: (options.excludeCredentials ?? []).map((cred) => ({
      type: 'public-key',
      id: base64UrlToUint8Array(cred.id) as BufferSource,
    })),
  };

  const credential = (await navigator.credentials.create({
    publicKey,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('No se recibió respuesta del bloqueo de pantalla del dispositivo.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
    },
  };
}

export async function runDeviceLockAssertion(options: {
  challenge: string;
  rpId: string;
  email?: string;
  allowCredentials: { id: string; type: 'public-key' }[];
}) {
  const androidBridge = getAndroidBridge();
  if (!isWebAuthnAvailable() && androidBridge?.authenticateDeviceLock) {
    const result = await invokeAndroidBridgeMethod(() =>
      androidBridge.authenticateDeviceLock!(
        options.challenge,
        options.rpId,
        options.email ?? '',
        JSON.stringify(options.allowCredentials.map((item) => item.id)),
      ),
    );
    if (!result.credentialId || !result.signature) {
      throw new Error(
        'El puente Android @JavascriptInterface no devolvió credentialId y signature.',
      );
    }
    return {
      bridgeType: 'android_keystore',
      id: result.credentialId,
      signature: result.signature,
    };
  }

  if (!isWebAuthnAvailable()) {
    throw new Error(
      'Tu navegador o WebView no soporta WebAuthn ni tiene activo un puente Android @JavascriptInterface (MSNAndroidLock).',
    );
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rpId: options.rpId,
    allowCredentials: options.allowCredentials.map((cred) => ({
      type: 'public-key',
      id: base64UrlToUint8Array(cred.id) as BufferSource,
      transports: ['internal'],
    })),
    userVerification: 'required',
    timeout: 60000,
  };

  const assertion = (await navigator.credentials.get({
    publicKey,
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('No se completó el desbloqueo del dispositivo.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  return {
    id: assertion.id,
    rawId: arrayBufferToBase64Url(assertion.rawId),
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      signature: arrayBufferToBase64Url(response.signature),
    },
  };
}

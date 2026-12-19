export const EMAIL_DOMAIN = '@msndigital.com';

export const OWNER_EMAIL = 'scaner18@msndigital.com';
export const OWNER_ALIAS_EMAIL = 'msn@msn.com';
export const OWNER_GOOGLE_EMAIL = 'henrybojorquez24@gmail.com';

export const SUPPORT_EMAIL = 'soportemsn@msndigital.com';
export const SYSTEM_EMAIL = 'sistemadigital@msndigital.com';
export const AI_INFO_EMAIL = 'informaciónIAmsn@msndigital.com';

export const CURP_REGEX = /^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$/;
export const USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/;
export const HEX_16_REGEX = /^[0-9A-F]{16}$/;
export const OWNER_PIN_REGEX = /^\d{6}$/;

export const COUNTRIES_OF_ORIGIN = [
  'México',
  'Estados Unidos',
  'España',
  'Colombia',
  'Argentina',
  'Chile',
  'Perú',
  'Guatemala',
  'Costa Rica',
  'Ecuador',
  'Uruguay',
  'Canadá',
  'Otro',
] as const;

export interface RegistrationFormValues {
  username: string;
  fullName: string;
  birthDate: string;
  curp: string;
  countryOfOrigin: string;
  address: string;
  phone: string;
  password: string;
  confirmPassword: string;
}

export interface LoginHistoryEntry {
  id: string;
  timestamp: string;
  action:
    | 'login'
    | 'device_lock_login'
    | 'owner_quick_login'
    | 'register'
    | 'password_reset';
  userAgent?: string;
}

export interface PublicDeviceLock {
  id: string;
  label: string;
  authType: 'platform_lock' | 'android_bridge';
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface PublicAccount {
  id: string;
  email: string;
  fullName: string;
  birthDate: string;
  curp: string;
  countryOfOrigin: string;
  address: string;
  phone: string;
  avatarDataUrl?: string | null;
  deviceLocks?: PublicDeviceLock[];
  loginHistory?: LoginHistoryEntry[];
  createdAt: string;
}

export interface MailAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video' | 'file';
  dataUrl: string;
}

export interface MailMessage {
  id: string;
  ownerId: string;
  folder: 'inbox' | 'sent' | 'drafts' | 'trash' | 'spam' | 'archive';
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  body: string;
  attachments?: MailAttachment[];
  verificationCode?: string;
  relatedAppName?: string;
  recoveryHexCode?: string;
  curpVerified?: boolean;
  read: boolean;
  createdAt: string;
}

export interface ConnectedApp {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  category: string;
  description: string;
  linkedEmail: string | null;
  status: 'unlinked' | 'pending_verification' | 'linked';
  lastAccessedAt: string | null;
  createdAt: string;
}

export interface FieldValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof RegistrationFormValues, string>>;
  normalizedEmail: string;
  normalizedCurp: string;
  normalizedPhone: string;
}

export interface EcosystemAppLink {
  id: string;
  name: string;
  url: string;
  category: 'Gestión';
  description: string;
  hidden?: boolean;
}

export const ECOSYSTEM_APPS: readonly EcosystemAppLink[] = [
  {
    id: 'sistemobile',
    name: 'Sistemobile',
    url: 'https://sistemobile.ai.studio/',
    category: 'Gestión',
    description: 'Gestión móvil y acceso a tus apps.',
  },
  {
    id: 'sistemobile-dc',
    name: 'Sistemobile DC',
    url: 'https://sistemobile-dc.ai.studio/',
    category: 'Gestión',
    description: 'Panel de gestión DC del ecosistema.',
  },
  {
    id: 'wwsmobile-sxcaner',
    name: 'wwsmobile sxcaner',
    url: 'https://aistudio.google.com/u/2/apps/f0430586-16b2-4f23-ba33-2e75b338c51e?showAssistant=true',
    category: 'Gestión',
    description: 'Escáner/gestión wwsmobile SXcaner.',
    hidden: true,
  },
  {
    id: 'wwsmobile-sx',
    name: 'wwsmobile sx',
    url: 'https://wwsmobile-sx.ai.studio/',
    category: 'Gestión',
    description: 'Gestión wwsmobile SX.',
  },
  {
    id: 'sxcore-ai-sdk',
    name: 'SXcore AI SDK',
    url: 'https://scanrgeminymetastudio-269350978225.us-east1.run.app',
    category: 'Gestión',
    description: 'Núcleo/SDK de IA del ecosistema SXcore.',
  },
  {
    id: 'chatlds-ai-rbot',
    name: 'ChaTLDS AI rBot',
    url: 'https://chatlds-ai-rbot.ai.studio/',
    category: 'Gestión',
    description: 'Chatbot IA del ecosistema.',
  },
  {
    id: 'taurus-digital',
    name: 'Taurus Digital',
    url: 'https://taurus-digital.ai.studio/',
    category: 'Gestión',
    description: 'Gestión digital Taurus.',
  },
  {
    id: 'wwsmobile',
    name: 'WWsmobile',
    url: 'https://wwsmobile.ai.studio',
    category: 'Gestión',
    description: 'Gestión móvil WWsmobile del ecosistema.',
  },
  {
    id: 'sxcaner-company',
    name: 'Sxcaner.company',
    url: 'https://sxcaner-company.ai.studio',
    category: 'Gestión',
    description: 'Sitio/compañía SXcaner del ecosistema.',
  },
  {
    id: 'home-gameta-ai',
    name: 'Home-Gameta AI',
    url: 'https://home-gameta-ai.ai.studio',
    category: 'Gestión',
    description: 'Inicio Gameta AI del ecosistema.',
  },
  {
    id: 'scl-laboratorio-ai',
    name: 'SCL Laboratorio AI',
    url: 'https://scl-laboratorio-ai.ai.studio',
    category: 'Gestión',
    description: 'Laboratorio de IA SCL del ecosistema.',
  },
  {
    id: 'entrada-chatld',
    name: 'Entrada ChaTLD',
    url: 'https://entrada-chatld-gameta.ai.studio',
    category: 'Gestión',
    description: 'Entrada ChaTLD Gameta del ecosistema.',
  },
  {
    id: 'libreria-bio-adn',
    name: 'Librería BIO-ADN',
    url: 'https://librer-a-bio-adn-cmh-ia.ai.studio',
    category: 'Gestión',
    description: 'Librería BIO-ADN del ecosistema.',
  },
  {
    id: 'gameta-gia',
    name: 'Gameta GIA',
    url: 'https://gameta-gia-c-bio-sistemobile.ai.studio',
    category: 'Gestión',
    description: 'Gameta GIA BIO Sistemobile del ecosistema.', }, { id: 'taller-sim-dev', name: 'Taller-SIM dev', url: 'https://taller-sim-dev.ai.studio', category: 'Gestión', description: 'Taller-SIM dev del ecosistema.' }, { id: 'hp-siri-asistente-de-gadrael', name: 'HP Siri asistente de Gadrael', url: 'https://windowsx-lap-bot.ai.studio', category: 'Gestión', description: 'HP Siri asistente de Gadrael del ecosistema.' }, { id: 'chromobilsx', name: 'ChromobilSX', url: 'https://chromobilsx.ai.studio', category: 'Gestión', description: 'ChromobilSX del ecosistema.',
  },
  { id: 'gameta', name: 'GAMETA', url: 'https://gameta.ai.studio', category: 'Gestión', description: 'GAMETA del ecosistema.' },
    { id: 'githublack-sx', name: 'GitHublack-sx', url: 'https://githublack-sx-269350978225.us-east1.run.app', category: 'Gestión', description: 'GitHublack-sx del ecosistema.' },
      { id: 'gameta-browser', name: 'GAMETA Browser', url: 'https://gameta-browser.ai.studio', category: 'Gestión', description: 'GAMETA Browser del ecosistema.' },
  {
    id: 'studio-minomus',
    name: 'Studio Minomus ★',
    url: 'https://studio-minomus.ai.studio',
    category: 'Gestión',
    description: 'Studio Minomus ★ del ecosistema.',
  },
  {
    id: 'wwbookscaner',
    name: 'WWBookscaner',
    url: 'https://wwbookscaner-search.ai.studio',
    category: 'Gestión',
    description: 'Buscador y escáner de libros WWBookscaner del ecosistema.',
  },
  {
    id: 'devil-ai',
    name: 'Devil AI',
    url: 'https://devil-ai-sxcaner.ai.studio',
    category: 'Gestión',
    description: 'Estudio Devil AI del ecosistema SXcaner.',
  },
  {
    id: 'scaner-muse-ai',
    name: 'Scaner muse AI',
    url: 'https://scaner-muse-ai.ai.studio',
    category: 'Gestión',
    description: 'Estudio Scaner Muse AI del ecosistema.',
  },
  {
    id: 'scanerbook-gia',
    name: 'scanerbook GIA',
    url: 'https://scanerbook-gia.ai.studio',
    category: 'Gestión',
    description: 'Libro oficial scanerbook GIA del ecosistema.',
  },
  {
    id: 'leo-new-ai-bot',
    name: 'Leo new AI bot',
    url: 'https://leo-new-ai-bot.ai.studio',
    category: 'Gestión',
    description: 'Bot Leo new AI del ecosistema.',
  },
  {
    id: 'opnibotx-ai',
    name: 'Opnibotx AI',
    url: 'https://opnibotx-ai.ai.studio',
    category: 'Gestión',
    description: 'Estudio Opnibotx AI del ecosistema.',
  },
  {
    id: 'skaner-incognito',
    name: 'Skaner incógnito',
    url: 'https://skaner-inc-gnito.ai.studio',
    category: 'Gestión',
    description: 'Navegador web 3D neón Skaner incógnito del ecosistema.',
  },
  {
    id: 'kwoon-dojo-imperial',
    name: 'Kwoon & Dojo Imperial',
    url: 'https://kwoon-dojo-imperial.ai.studio',
    category: 'Gestión',
    description: 'App inmersiva Kwoon & Dojo Imperial del ecosistema.',
  },
  {
    id: 'novacell-studio',
    name: 'NovaCell Studio',
    url: 'https://novacell-studio.ai.studio',
    category: 'Gestión',
    description: 'Constructor visual de sitios con datos en servidor; Solaris Núcleo 1.618 vive adentro.',
  },
];

export const VISIBLE_ECOSYSTEM_APPS: readonly EcosystemAppLink[] = ECOSYSTEM_APPS.filter(
  (app) => !app.hidden,
);

const DEPRECATED_PLACEHOLDER_APP_HOSTS = new Set([
  'clientes.msndigital.com',
  'facturacion.msndigital.com',
  'panel.msndigital.com',
]);

export function isDeprecatedPlaceholderAppUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return DEPRECATED_PLACEHOLDER_APP_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    const lower = rawUrl.toLowerCase();
    return (
      lower.includes('clientes.msndigital.com') ||
      lower.includes('facturacion.msndigital.com') ||
      lower.includes('panel.msndigital.com')
    );
  }
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function resolveSystemAiAddress(raw: string): string | null {
  const normalized = stripAccents(raw.trim().toLowerCase());
  if (normalized === 'soportemsn@msndigital.com' || normalized === 'soportemsn') {
    return SUPPORT_EMAIL;
  }
  if (normalized === 'sistemadigital@msndigital.com' || normalized === 'sistemadigital') {
    return SYSTEM_EMAIL;
  }
  if (
    normalized === 'informacioniamsn@msndigital.com' ||
    normalized === 'informacioniamsn'
  ) {
    return AI_INFO_EMAIL;
  }
  return null;
}

export function isOwnerAccountEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (
    normalized === OWNER_EMAIL.toLowerCase() ||
    normalized === OWNER_ALIAS_EMAIL.toLowerCase() ||
    normalized === OWNER_GOOGLE_EMAIL.toLowerCase()
  );
}

export function resolveOwnerQuickAlias(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === OWNER_EMAIL ||
    normalized === 'scaner18' ||
    normalized === OWNER_ALIAS_EMAIL ||
    normalized === 'msn' ||
    normalized === 'msndigital' ||
    normalized === 'msndigital@msndigital.com'
  ) {
    return OWNER_EMAIL;
  }
  return null;
}

export function resolveLoginEmail(raw: string): {
  localPart: string;
  email: string;
  domainError: string | null;
  isOwnerShortcut: boolean;
  usedAlias: boolean;
} {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return {
      localPart: '',
      email: '',
      domainError: null,
      isOwnerShortcut: false,
      usedAlias: false,
    };
  }

  const ownerMatch = resolveOwnerQuickAlias(trimmed);
  if (ownerMatch) {
    return {
      localPart: 'scaner18',
      email: ownerMatch,
      domainError: null,
      isOwnerShortcut: true,
      usedAlias: trimmed !== OWNER_EMAIL,
    };
  }

  const normalized = normalizeUsernameInput(raw);
  return {
    ...normalized,
    isOwnerShortcut: false,
    usedAlias: false,
  };
}

export function normalizeUsernameInput(raw: string): {
  localPart: string;
  email: string;
  domainError: string | null;
} {
  const systemMatch = resolveSystemAiAddress(raw);
  if (systemMatch) {
    const [localPart] = systemMatch.split('@');
    return {
      localPart,
      email: systemMatch,
      domainError: null,
    };
  }

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return { localPart: '', email: '', domainError: null };
  }

  if (trimmed.includes('@')) {
    const [localPart, domainPart, ...rest] = trimmed.split('@');
    if (rest.length > 0 || !domainPart) {
      return {
        localPart: trimmed,
        email: '',
        domainError: 'Ingresa solo un nombre de usuario válido para @msndigital.com.',
      };
    }
    if (`@${domainPart}` !== EMAIL_DOMAIN) {
      return {
        localPart,
        email: `${localPart}${EMAIL_DOMAIN}`,
        domainError: `Todas las cuentas de MSNcorreodigital deben terminar en ${EMAIL_DOMAIN}.`,
      };
    }
    return {
      localPart,
      email: `${localPart}${EMAIL_DOMAIN}`,
      domainError: null,
    };
  }

  return {
    localPart: trimmed,
    email: `${trimmed}${EMAIL_DOMAIN}`,
    domainError: null,
  };
}

export function resolveRecipientAddress(raw: string): {
  localPart: string;
  email: string;
  intendedAddress: string;
  isOwnerTarget: boolean;
  domainError: string | null;
} {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return {
      localPart: '',
      email: '',
      intendedAddress: '',
      isOwnerTarget: false,
      domainError: null,
    };
  }

  const ownerMatch = resolveOwnerQuickAlias(trimmed);
  if (ownerMatch) {
    const intendedAddress =
      trimmed === OWNER_ALIAS_EMAIL || trimmed === 'msn'
        ? OWNER_ALIAS_EMAIL
        : OWNER_EMAIL;
    return {
      localPart: 'scaner18',
      email: ownerMatch,
      intendedAddress,
      isOwnerTarget: true,
      domainError: null,
    };
  }

  const normalized = normalizeUsernameInput(raw);
  return {
    ...normalized,
    intendedAddress: normalized.email,
    isOwnerTarget: false,
  };
}

export function normalizePhoneDigits(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeAttachmentDataUrl(dataUrl: string): boolean {
  const trimmed = dataUrl.trim();
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(trimmed);
  if (!match) return false;
  const mime = match[1].toLowerCase();
  if (
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    mime === 'image/svg+xml' ||
    mime.includes('javascript')
  ) {
    return false;
  }
  return (
    mime.startsWith('image/') ||
    mime.startsWith('video/') ||
    mime === 'application/pdf' ||
    mime === 'text/plain' ||
    mime === 'application/json' ||
    mime === 'application/octet-stream' ||
    mime.startsWith('application/vnd.') ||
    mime.startsWith('application/msword') ||
    mime === 'application/zip'
  );
}

export function validateNewPasswordPair(
  password: string,
  confirmPassword: string,
): { valid: boolean; error?: string } {
  if (!password) {
    return { valid: false, error: 'Ingresa una nueva contraseña.' };
  }
  if (password.length < 8) {
    return { valid: false, error: 'La contraseña debe tener al menos 8 caracteres.' };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: 'Incluye al menos una letra y un número en tu contraseña.',
    };
  }
  if (!confirmPassword) {
    return { valid: false, error: 'Confirma tu nueva contraseña.' };
  }
  if (confirmPassword !== password) {
    return { valid: false, error: 'Las contraseñas no coinciden.' };
  }
  return { valid: true };
}

export function validateCurpDateMatch(curp: string, birthDateStr: string): boolean {
  if (!CURP_REGEX.test(curp) || !birthDateStr) return true;
  const curpYear = curp.slice(4, 6);
  const curpMonth = curp.slice(6, 8);
  const curpDay = curp.slice(8, 10);
  const [bYear, bMonth, bDay] = birthDateStr.split('-');
  if (!bYear || !bMonth || !bDay) return true;
  return curpYear === bYear.slice(2) && curpMonth === bMonth && curpDay === bDay;
}

export function validateRegistrationInput(
  values: RegistrationFormValues,
): FieldValidationResult {
  const errors: Partial<Record<keyof RegistrationFormValues, string>> = {};

  const { localPart, email, domainError } = normalizeUsernameInput(values.username);
  if (!localPart) {
    errors.username = 'El nombre de usuario es obligatorio.';
  } else if (domainError) {
    errors.username = domainError;
  } else if (!USERNAME_REGEX.test(localPart)) {
    errors.username =
      'Usa entre 3 y 32 caracteres: letras minúsculas, números, puntos, guiones o guion bajo.';
  } else if (resolveSystemAiAddress(email)) {
    errors.username = 'Esta dirección está reservada para servicios del sistema.';
  } else if (
    email.toLowerCase() === OWNER_EMAIL ||
    localPart === 'msn' ||
    localPart === 'msndigital'
  ) {
    errors.username =
      'Esta dirección está reservada para la cuenta oficial del propietario.';
  }

  const fullName = values.fullName.trim();
  if (!fullName) {
    errors.fullName = 'El nombre completo es obligatorio.';
  } else if (fullName.length < 4 || fullName.split(/\s+/).length < 2) {
    errors.fullName = 'Escribe tu nombre completo (nombre y apellidos).';
  }

  const birthDate = values.birthDate.trim();
  if (!birthDate) {
    errors.birthDate = 'La fecha de nacimiento es obligatoria.';
  } else {
    const parsedDate = new Date(`${birthDate}T00:00:00Z`);
    const now = new Date();
    if (Number.isNaN(parsedDate.getTime())) {
      errors.birthDate = 'Ingresa una fecha de nacimiento válida.';
    } else if (parsedDate > now) {
      errors.birthDate = 'La fecha de nacimiento no puede estar en el futuro.';
    } else {
      const age = (now.getTime() - parsedDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
      if (age < 13) {
        errors.birthDate = 'Debes tener al menos 13 años para registrar una cuenta.';
      } else if (age > 120) {
        errors.birthDate = 'Verifica el año de nacimiento ingresado.';
      }
    }
  }

  const normalizedCurp = values.curp.trim().toUpperCase();
  if (!normalizedCurp) {
    errors.curp = 'La CURP es obligatoria.';
  } else if (!CURP_REGEX.test(normalizedCurp)) {
    errors.curp =
      'Formato de CURP inválido (18 caracteres: 4 letras, 6 dígitos, H/M, 5 letras, 1 alfanumérico, 1 dígito).';
  } else if (values.birthDate && !validateCurpDateMatch(normalizedCurp, values.birthDate)) {
    errors.curp = 'La fecha de nacimiento en la CURP no coincide con la fecha ingresada.';
  }

  const country = values.countryOfOrigin.trim();
  if (!country) {
    errors.countryOfOrigin = 'Selecciona tu país de origen.';
  }

  const address = values.address.trim();
  if (!address) {
    errors.address = 'El domicilio es obligatorio.';
  } else if (address.length < 8) {
    errors.address = 'Ingresa un domicilio completo (calle, número, colonia o ciudad).';
  }

  const normalizedPhone = normalizePhoneDigits(values.phone);
  const digitCount = normalizedPhone.replace(/\D/g, '').length;
  if (!normalizedPhone) {
    errors.phone = 'El número de celular es obligatorio.';
  } else if (digitCount < 10 || digitCount > 15) {
    errors.phone = 'Ingresa un número de celular válido de 10 a 15 dígitos.';
  }

  const password = values.password;
  if (!password) {
    errors.password = 'Crea una contraseña para finalizar el registro.';
  } else if (password.length < 8) {
    errors.password = 'La contraseña debe tener al menos 8 caracteres.';
  } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.password = 'Incluye al menos una letra y un número en tu contraseña.';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Confirma tu contraseña.';
  } else if (values.confirmPassword !== password) {
    errors.confirmPassword = 'Las contraseñas no coinciden.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedEmail: email,
    normalizedCurp,
    normalizedPhone,
  };
}

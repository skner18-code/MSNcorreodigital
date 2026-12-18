import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  AppWindow,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  COUNTRIES_OF_ORIGIN,
  VISIBLE_ECOSYSTEM_APPS,
  EMAIL_DOMAIN,
  normalizeUsernameInput,
  OWNER_ALIAS_EMAIL,
  OWNER_EMAIL,
  OWNER_PIN_REGEX,
  PublicAccount,
  RegistrationFormValues,
  resolveLoginEmail,
  validateRegistrationInput,
} from '../shared/msndigital';
import {
  BackgroundBackdrop,
  BackgroundThemeId,
  loadSavedBackgroundTheme,
  saveBackgroundTheme,
} from './BackgroundBackdrop';
import { BackgroundSelector } from './BackgroundSelector';
import { FuturisticLaserScanner } from './FuturisticLaserScanner';
import { CyberEmblem, MsnMatrixLogoIcon } from './CyberEmblem';
import { PasswordRecoveryFlow } from './PasswordRecoveryFlow';
import { SystemInfoModal } from './SystemInfoModal';
import {
  formatDeviceLockError,
  isDeviceLockSupported,
  runDeviceLockAssertion,
} from '../utils/webauthnClient';

interface SavedSessionItem {
  token: string;
  account: PublicAccount;
}

interface AuthPortalProps {
  initialMode?: 'register' | 'login';
  savedSessions?: SavedSessionItem[];
  onSwitchToSession?: (token: string, account: PublicAccount) => void;
  onAuthenticated: (token: string, account: PublicAccount) => void;
  backgroundTheme?: BackgroundThemeId;
  onChangeBackgroundTheme?: (theme: BackgroundThemeId) => void;
}

const INITIAL_FORM: RegistrationFormValues = {
  username: '',
  fullName: '',
  birthDate: '',
  curp: '',
  countryOfOrigin: 'México',
  address: '',
  phone: '',
  password: '',
  confirmPassword: '',
};

const INPUT_BASE_CLASS =
  'w-full rounded-md border bg-slate-900/85 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-all duration-200 ease-out focus:bg-slate-900 focus:outline-none focus:ring-2';

const INPUT_VALID_CLASS =
  'border-slate-700 hover:border-slate-500 focus:border-cyan-400 focus:ring-cyan-400/25';

const INPUT_ERROR_CLASS =
  'border-rose-500/80 hover:border-rose-400 focus:border-rose-400 focus:ring-rose-400/25';

function FieldError({ message }: { message?: string }) {
  return (
    <AnimatePresence initial={false} mode="wait">
      {message && (
        <motion.p
          key={message}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="mt-1 text-xs text-rose-400"
        >
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

export function AuthPortal({
  initialMode = 'login',
  savedSessions = [],
  onSwitchToSession,
  onAuthenticated,
  backgroundTheme,
  onChangeBackgroundTheme,
}: AuthPortalProps) {
  const [localBackgroundTheme, setLocalBackgroundTheme] =
    useState<BackgroundThemeId>(() => loadSavedBackgroundTheme());
  const activeBackgroundTheme = backgroundTheme ?? localBackgroundTheme;
  const handleSelectBackgroundTheme = (nextTheme: BackgroundThemeId) => {
    setLocalBackgroundTheme(nextTheme);
    saveBackgroundTheme(nextTheme);
    onChangeBackgroundTheme?.(nextTheme);
  };
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const authCardRef = useRef<HTMLDivElement | null>(null);
  const regUsernameInputRef = useRef<HTMLInputElement | null>(null);
  const loginEmailInputRef = useRef<HTMLInputElement | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [form, setForm] = useState<RegistrationFormValues>(INITIAL_FORM);
  const [touched, setTouched] = useState<
    Partial<Record<keyof RegistrationFormValues, boolean>>
  >({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFieldErrors, setServerFieldErrors] = useState<
    Partial<Record<keyof RegistrationFormValues, string>>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [availability, setAvailability] = useState<{
    checking: boolean;
    available: boolean | null;
    email: string;
    error?: string;
  }>({ checking: false, available: null, email: '' });

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isDeviceLockLoggingIn, setIsDeviceLockLoggingIn] = useState(false);

  // Owner quick-access bootstrap state (when OWNER_QUICK_PIN is not yet set in env/store)
  const [ownerPinConfigured, setOwnerPinConfigured] = useState<boolean | null>(null);
  const [ownerClaimOpen, setOwnerClaimOpen] = useState(false);
  const [ownerClaimPin, setOwnerClaimPin] = useState('');
  const [claimingOwnerPin, setClaimingOwnerPin] = useState(false);
  const [systemInfoModalOpen, setSystemInfoModalOpen] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setRecoveryOpen(false);
  }, [initialMode]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/msndigital/owner/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.pinConfigured === 'boolean') {
          setOwnerPinConfigured(data.pinConfigured);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const clientValidation = useMemo(
    () => validateRegistrationInput(form),
    [form],
  );

  const usernameNormalized = useMemo(
    () => normalizeUsernameInput(form.username),
    [form.username],
  );

  const loginEmailResolved = useMemo(
    () => resolveLoginEmail(loginEmail),
    [loginEmail],
  );

  useEffect(() => {
    const raw = form.username.trim();
    if (!raw || usernameNormalized.domainError) {
      setAvailability({
        checking: false,
        available: null,
        email: usernameNormalized.email,
        error: usernameNormalized.domainError ?? undefined,
      });
      return;
    }

    let cancelled = false;
    setAvailability((prev) => ({ ...prev, checking: true, error: undefined }));

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/msndigital/check-availability?username=${encodeURIComponent(raw)}`,
        );
        const data = await res.json();
        if (cancelled) return;
        setAvailability({
          checking: false,
          available: Boolean(data.available),
          email: data.email ?? '',
          error: data.error,
        });
      } catch {
        if (cancelled) return;
        setAvailability({ checking: false, available: null, email: '' });
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [form.username, usernameNormalized.domainError, usernameNormalized.email]);

  const updateField = <K extends keyof RegistrationFormValues>(
    field: K,
    value: RegistrationFormValues[K],
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setServerError(null);
    setServerFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const getFieldError = (field: keyof RegistrationFormValues): string | undefined => {
    if (serverFieldErrors[field]) return serverFieldErrors[field];
    if (submitAttempted || touched[field]) {
      return clientValidation.errors[field];
    }
    return undefined;
  };

  const handleRegisterSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setServerError(null);
    setServerFieldErrors({});

    if (!clientValidation.valid) {
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/msndigital/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (data?.fieldErrors) {
          setServerFieldErrors(data.fieldErrors);
        }
        throw new Error(
          data?.error ?? 'No se pudo crear la cuenta en MSNcorreodigital.',
        );
      }

      onAuthenticated(data.token, data.account);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Error inesperado al registrar la cuenta.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginError(null);

    if (!loginEmailResolved.localPart) {
      setLoginError(
        `Ingresa tu correo @msndigital.com o el acceso rápido ${OWNER_ALIAS_EMAIL}.`,
      );
      return;
    }
    if (loginEmailResolved.domainError) {
      setLoginError(loginEmailResolved.domainError);
      return;
    }
    if (!loginPassword) {
      setLoginError(
        loginEmailResolved.isOwnerShortcut
          ? 'Ingresa el PIN de 6 dígitos o tu contraseña de propietario.'
          : 'Ingresa tu contraseña.',
      );
      return;
    }

    setIsLoggingIn(true);
    try {
      const response = await fetch('/api/msndigital/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await response.json().catch(() => null);

      if (response.status === 409 && data?.needsOwnerPinClaim) {
        setOwnerPinConfigured(false);
        setOwnerClaimOpen(true);
        if (OWNER_PIN_REGEX.test(loginPassword.trim())) {
          setOwnerClaimPin(loginPassword.trim());
        }
        throw new Error(
          data.error ??
            `Confirma y activa tu PIN oficial de 6 dígitos para ${OWNER_EMAIL}.`,
        );
      }

      if (!response.ok) {
        throw new Error(data?.error ?? 'Credenciales incorrectas.');
      }

      onAuthenticated(data.token, data.account);
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleClaimOwnerPin = async () => {
    setLoginError(null);
    const cleanedPin = ownerClaimPin.trim();
    if (!OWNER_PIN_REGEX.test(cleanedPin)) {
      setLoginError(
        'El PIN oficial del propietario debe ser exactamente de 6 dígitos numéricos.',
      );
      return;
    }

    setClaimingOwnerPin(true);
    try {
      const response = await fetch('/api/msndigital/owner/claim-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim() || OWNER_ALIAS_EMAIL,
          pin: cleanedPin,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.error ?? 'No se pudo activar el acceso rápido del propietario.',
        );
      }
      setOwnerPinConfigured(true);
      setOwnerClaimOpen(false);
      onAuthenticated(data.token, data.account);
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'Error al activar el PIN del propietario.',
      );
    } finally {
      setClaimingOwnerPin(false);
    }
  };

  const handleDeviceLockLogin = async () => {
    setLoginError(null);

    if (!loginEmailResolved.localPart) {
      setLoginError(
        `Escribe primero tu correo @msndigital.com o ${OWNER_ALIAS_EMAIL} para usar el bloqueo de pantalla.`,
      );
      return;
    }
    if (loginEmailResolved.domainError) {
      setLoginError(loginEmailResolved.domainError);
      return;
    }
    if (!isDeviceLockSupported()) {
      setLoginError(
        'Tu navegador o dispositivo actual no soporta autenticación por bloqueo de pantalla (WebAuthn).',
      );
      return;
    }

    setIsDeviceLockLoggingIn(true);
    try {
      const optionsRes = await fetch('/api/msndigital/auth/device-lock/login-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim() }),
      });
      const optionsData = await optionsRes.json().catch(() => null);
      if (!optionsRes.ok) {
        throw new Error(
          optionsData?.error ??
            'No hay un bloqueo de dispositivo vinculado para esta cuenta.',
        );
      }

      const assertion = await runDeviceLockAssertion(optionsData);
      const verifyRes = await fetch('/api/msndigital/auth/device-lock/login-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: optionsData.email ?? loginEmail.trim(),
          credential: assertion,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => null);
      if (!verifyRes.ok) {
        throw new Error(
          verifyData?.error ??
            'No se pudo validar el bloqueo de pantalla del dispositivo.',
        );
      }

      onAuthenticated(verifyData.token, verifyData.account);
    } catch (err) {
      setLoginError(formatDeviceLockError(err));
    } finally {
      setIsDeviceLockLoggingIn(false);
    }
  };

  const handleOpenRegisterFromLogo = () => {
    setRecoveryOpen(false);
    setLoginError(null);
    setRecoveryNotice(null);
    setMode('register');
    window.setTimeout(() => {
      authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      regUsernameInputRef.current?.focus();
    }, 120);
  };

  const handleOpenLoginFromButton = () => {
    setRecoveryOpen(false);
    setServerError(null);
    setMode('login');
    window.setTimeout(() => {
      authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      loginEmailInputRef.current?.focus();
    }, 120);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen bg-[#030712] text-slate-100 flex flex-col overflow-x-clip">
        <BackgroundBackdrop theme={activeBackgroundTheme} />
        <FuturisticLaserScanner />
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 z-0 ${
            activeBackgroundTheme === 'circuits'
              ? 'bg-[radial-gradient(circle_at_24%_32%,rgba(6,182,212,0.08),transparent_48%),radial-gradient(circle_at_76%_68%,rgba(168,85,247,0.09),transparent_52%)]'
              : activeBackgroundTheme === 'waves'
                ? 'bg-[radial-gradient(circle_at_24%_32%,rgba(20,241,217,0.08),transparent_48%),radial-gradient(circle_at_76%_68%,rgba(59,130,246,0.08),transparent_52%)]'
                : 'bg-[radial-gradient(circle_at_24%_32%,rgba(0,217,255,0.08),transparent_48%),radial-gradient(circle_at_76%_68%,rgba(0,255,136,0.07),transparent_52%)]'
          }`}
        />

        {/* Top Bar Navigation */}
        <header className="sticky top-0 z-40 overflow-visible bg-slate-950/85 backdrop-blur-md border-b border-slate-800/90">
          <div className="mx-auto max-w-[1280px] px-4 lg:px-6 py-3.5 flex items-center justify-between gap-3 lg:gap-6">
            <a
              href="#inicio"
              className="inline-flex items-center gap-2 text-sm sm:text-base lg:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <MsnMatrixLogoIcon className="h-7 w-7 shrink-0" />
              <span>MSN correo digital SXcaner</span>
            </a>

            <nav
              aria-label="Navegación principal"
              className="hidden md:flex items-center gap-4 lg:gap-6 text-xs lg:text-sm font-medium text-slate-300"
            >
              <button
                type="button"
                onClick={() => setMode('register')}
                className="hover:text-cyan-300 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Crear cuenta
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="hover:text-emerald-300 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Iniciar sesión
              </button>
              <a
                href="#apps-ecosistema"
                className="hover:text-cyan-300 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Apps conectadas
              </a>
            </nav>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <BackgroundSelector
                value={activeBackgroundTheme}
                onChange={handleSelectBackgroundTheme}
                align="right"
              />
              <button
                type="button"
                onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
                className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                {mode === 'register' ? 'Ya tengo cuenta' : 'Crear cuenta'}
              </button>
            </div>
          </div>
        </header>

        <main
          id="inicio"
          className="relative z-10 flex-1 mx-auto w-full max-w-[1280px] px-6 py-6 sm:py-8 space-y-5"
        >
          {/* Esquina del lado izquierdo: botón para crear cuenta y abajo botón Ya tengo cuenta */}
          <div className="flex flex-col items-start gap-2.5">
            {/* Botón con avión de papel apuntando al @ y barrita Crear dirección MSNdigt */}
            <button
              type="button"
              onClick={handleOpenRegisterFromLogo}
              aria-pressed={mode === 'register' && !recoveryOpen}
              aria-label="Crear dirección MSNdigt: abrir registro de nueva cuenta MSNcorreodigital"
              className={`group inline-flex flex-col items-center gap-2 rounded-lg border p-2.5 backdrop-blur-md transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                mode === 'register' && !recoveryOpen
                  ? 'border-emerald-400/80 bg-slate-950/95 shadow-[0_0_24px_rgba(16,185,129,0.22)]'
                  : 'border-cyan-500/50 bg-slate-950/85 hover:border-cyan-300 hover:bg-slate-900/95 shadow-[0_0_18px_rgba(6,182,212,0.16)]'
              }`}
            >
              <svg
                viewBox="0 0 132 52"
                className="h-12 w-32 overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="paperPlaneNeon" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#07ffff" />
                    <stop offset="100%" stopColor="#34d399" />
                  </linearGradient>
                </defs>

                {/* Trayectoria punteada hacia el signo @ */}
                <path
                  d="M 52 29 Q 68 24 80 24"
                  fill="none"
                  stroke="#07ffff"
                  strokeWidth="1.75"
                  strokeDasharray="3 3"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                <path
                  d="M 76 20 L 82 24 L 76 28"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Avión de papel apuntando hacia el @ */}
                <g className="transition-transform duration-200 group-hover:translate-x-1 group-hover:-translate-y-0.5">
                  <polygon
                    points="10,27 56,16 32,31"
                    fill="rgba(7, 255, 255, 0.16)"
                    stroke="url(#paperPlaneNeon)"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <polygon
                    points="32,31 56,16 40,42"
                    fill="rgba(52, 211, 153, 0.22)"
                    stroke="url(#paperPlaneNeon)"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points="26,30 31,42 35,34"
                    fill="none"
                    stroke="#07ffff"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>

                {/* Signo @ destino */}
                <circle
                  cx="104"
                  cy="26"
                  r="17"
                  fill="rgba(16, 185, 129, 0.1)"
                  stroke="#34d399"
                  strokeWidth="1.6"
                  strokeDasharray="6 3"
                />
                <text
                  x="104"
                  y="33.5"
                  textAnchor="middle"
                  fill="#07ffff"
                  fontSize="24"
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  @
                </text>
              </svg>

              {/* Barrita inferior con el nombre */}
              <span className="w-full rounded border border-cyan-400/50 bg-gradient-to-r from-cyan-500/20 to-emerald-500/20 px-3 py-1.5 text-center text-xs font-semibold tracking-wide text-cyan-100 group-hover:text-white whitespace-nowrap transition-colors">
                Crear dirección MSNdigt
              </span>
            </button>

            {/* Abajo de botón para crear cuenta: botón para inicio de sesión "Ya tengo cuenta" */}
            <button
              type="button"
              onClick={handleOpenLoginFromButton}
              aria-pressed={mode === 'login' && !recoveryOpen}
              aria-label="Ya tengo cuenta: entrar al cuadro para acceder a tu cuenta de MSNcorreodigital"
              className={`group inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 backdrop-blur-md transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                mode === 'login' && !recoveryOpen
                  ? 'border-emerald-400 bg-emerald-950/70 text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.3)]'
                  : 'border-slate-700/80 bg-slate-950/85 text-slate-300 hover:border-emerald-400/70 hover:bg-slate-900/95 hover:text-white shadow-[0_0_14px_rgba(16,185,129,0.15)]'
              }`}
            >
              <div className="flex h-6 w-6 items-center justify-center rounded border border-emerald-400/50 bg-emerald-950/80 text-emerald-300 group-hover:scale-110 transition-transform shrink-0">
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <div className="text-left">
                <span className="block text-xs font-semibold text-white group-hover:text-emerald-300 transition-colors">
                  Ya tengo cuenta
                </span>
                <span className="block text-[10px] text-slate-400 font-mono">
                  Acceder a mi correo
                </span>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left Column: Cyber Emblem + Value Proposition */}
            <div className="lg:col-span-5 space-y-6">
              <div className="rounded-lg border border-slate-800/90 bg-slate-950/75 backdrop-blur-md p-5">
                <CyberEmblem />
              </div>

              <div className="space-y-3 bg-slate-950/75 backdrop-blur-md border border-slate-800/80 rounded-lg p-5">
                <p className="text-xs font-medium tracking-wide text-cyan-300">
                  Dominio @msndigital.com · Identidad verificada · Acceso a tus apps
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance leading-tight">
                  Una sola cuenta @msndigital.com para crear y acceder a todas tus aplicaciones
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  MSN correo digital SXcaner centraliza tu buzón electrónico, datos de identidad y códigos de verificación para administrar tus apps desde un mismo entorno.
                </p>

                <div className="border-t border-slate-800 pt-4 space-y-4">
                  <div className="flex items-start gap-3">
                    <Mail
                      className="h-4 w-4 text-cyan-400 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="text-xs font-semibold text-white">
                        1. Dirección única terminada en @msndigital.com
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Elige tu usuario y recibe confirmaciones y códigos de acceso al instante.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <ShieldCheck
                      className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="text-xs font-semibold text-white">
                        2. Registro completo con CURP y contraseña protegida
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Validación de CURP, fecha de nacimiento, país, domicilio y celular.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <AppWindow
                      className="h-4 w-4 text-cyan-400 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="text-xs font-semibold text-white">
                        3. Vinculación y acceso directo a tus aplicaciones
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Registra tus apps y valida accesos con códigos de 6 dígitos en tu bandeja.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <section
                id="apps-ecosistema"
                className="bg-slate-950/75 backdrop-blur-md border border-slate-800/80 rounded-lg p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Aplicaciones integradas al iniciar sesión
                  </h2>
                  <span className="text-[11px] font-mono text-cyan-300">
                    Gestión · MSN es la llave
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {VISIBLE_ECOSYSTEM_APPS.map((ecoApp) => (
                    <a
                      key={ecoApp.id}
                      href={ecoApp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start justify-between gap-2.5 rounded-md border border-slate-800 bg-slate-900/65 hover:border-cyan-400/65 hover:bg-slate-900 px-3 py-2.5 transition-colors group"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-slate-100 group-hover:text-cyan-300 truncate transition-colors">
                            {ecoApp.name}
                          </p>
                          <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                            {ecoApp.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 line-clamp-1">
                          {ecoApp.description}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono truncate">
                          {ecoApp.url}
                        </p>
                      </div>
                      <ExternalLink
                        className="h-3.5 w-3.5 text-cyan-400 group-hover:text-cyan-300 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </section>
            </div>

            {/* Right Column: Registration, Login, or Recovery Card */}
            <div
              ref={authCardRef}
              className="lg:col-span-7 bg-slate-950/88 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 sm:p-8 shadow-2xl space-y-5"
            >
              {savedSessions.length > 0 && onSwitchToSession && (
                <div className="rounded-md border border-cyan-500/30 bg-cyan-950/35 p-3.5 space-y-2">
                  <p className="text-xs font-medium text-cyan-200">
                    Cuentas iniciadas en esta sesión:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {savedSessions.map((item) => (
                      <button
                        key={item.account.id}
                        type="button"
                        onClick={() => onSwitchToSession(item.token, item.account)}
                        className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-white bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors"
                      >
                        {item.account.email}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recoveryOpen ? (
                <PasswordRecoveryFlow
                  initialStep="compose"
                  initialEmail={loginEmail}
                  allowEditFrom
                  onCancel={() => setRecoveryOpen(false)}
                  onRecoveryComplete={(recoveredEmail) => {
                    setRecoveryOpen(false);
                    setMode('login');
                    setLoginEmail(recoveredEmail);
                    setLoginPassword('');
                    setLoginError(null);
                    setRecoveryNotice(
                      `Contraseña restablecida para ${recoveredEmail}. Ingresa tu nueva contraseña para ver la confirmación de sistemadigital@msndigital.com.`,
                    );
                  }}
                />
              ) : (
                <>
                  <div
                    role="tablist"
                    aria-label="Opciones de acceso MSNcorreodigital"
                    className="grid grid-cols-2 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-md mb-6"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'register'}
                      onClick={() => {
                        setMode('register');
                        setLoginError(null);
                        setRecoveryNotice(null);
                      }}
                      className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded transition-all duration-200 whitespace-nowrap ${
                        mode === 'register'
                          ? 'bg-slate-800 text-cyan-300 shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Crear cuenta @msndigital.com
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'login'}
                      onClick={() => {
                        setMode('login');
                        setServerError(null);
                      }}
                      className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded transition-all duration-200 whitespace-nowrap ${
                        mode === 'login'
                          ? 'bg-slate-800 text-emerald-300 shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Iniciar sesión
                    </button>
                  </div>

                  <AnimatePresence mode="wait" initial={false}>
                {mode === 'register' ? (
                  <motion.form
                    key="register-form"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    onSubmit={handleRegisterSubmit}
                    noValidate
                    className="space-y-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-semibold text-white">
                          Registro de nueva cuenta MSN correo digital SXcaner
                        </h2>
                        <p className="text-xs text-slate-400 mt-1">
                          Completa tus datos personales y crea tu contraseña al final para activar tu correo {EMAIL_DOMAIN}.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setServerError(null);
                        }}
                        className="text-xs font-medium text-emerald-300 hover:text-emerald-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                      >
                        Ir a Iniciar sesión
                      </button>
                    </div>

                    {/* 1. Correo @msndigital.com */}
                    <div className="group">
                      <label
                        htmlFor="reg-username"
                        className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                      >
                        Correo deseado (terminación obligatoria @msndigital.com)
                      </label>
                      <div
                        className={`flex rounded-md border bg-slate-900/85 overflow-hidden transition-all duration-200 ease-out focus-within:bg-slate-900 focus-within:ring-2 ${
                          getFieldError('username')
                            ? 'border-rose-500/80 hover:border-rose-400 focus-within:border-rose-400 focus-within:ring-rose-400/25'
                            : 'border-slate-700 hover:border-slate-500 focus-within:border-cyan-400 focus-within:ring-cyan-400/25'
                        }`}
                      >
                        <input
                          ref={regUsernameInputRef}
                          id="reg-username"
                          type="text"
                          autoComplete="username"
                          value={form.username}
                          onChange={(e) => updateField('username', e.target.value)}
                          onBlur={() => setTouched((p) => ({ ...p, username: true }))}
                          placeholder="nombre.apellido"
                          className="flex-1 min-w-0 bg-transparent px-3.5 py-2.5 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
                        />
                        <span className="inline-flex items-center px-3.5 bg-slate-800/90 border-l border-slate-700 text-xs sm:text-sm font-mono font-medium text-cyan-300 whitespace-nowrap select-none">
                          {EMAIL_DOMAIN}
                        </span>
                      </div>
                      <div className="mt-1.5 min-h-[1rem] text-xs">
                        {getFieldError('username') ? (
                          <FieldError message={getFieldError('username')} />
                        ) : availability.checking ? (
                          <p className="text-slate-400">Verificando disponibilidad...</p>
                        ) : availability.available === true && availability.email ? (
                          <p className="text-emerald-400 inline-flex items-center gap-1 font-mono">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Disponible: {availability.email}
                          </p>
                        ) : availability.available === false && availability.email ? (
                          <p className="text-rose-400">
                            {availability.error ??
                              `La dirección ${availability.email} ya está ocupada.`}
                          </p>
                        ) : (
                          <p className="text-slate-400 font-mono">
                            Tu correo será:{' '}
                            <span className="text-slate-200">
                              {usernameNormalized.email || `usuario${EMAIL_DOMAIN}`}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* 2. Nombre completo */}
                    <div className="group">
                      <label
                        htmlFor="reg-fullname"
                        className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                      >
                        Nombre completo
                      </label>
                      <input
                        id="reg-fullname"
                        type="text"
                        autoComplete="name"
                        value={form.fullName}
                        onChange={(e) => updateField('fullName', e.target.value)}
                        onBlur={() => setTouched((p) => ({ ...p, fullName: true }))}
                        placeholder="Ej. María Fernanda López García"
                        className={`${INPUT_BASE_CLASS} ${
                          getFieldError('fullName') ? INPUT_ERROR_CLASS : INPUT_VALID_CLASS
                        }`}
                      />
                      <FieldError message={getFieldError('fullName')} />
                    </div>

                    {/* 3. Fecha de nacimiento & 4. CURP */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="group">
                        <label
                          htmlFor="reg-birthdate"
                          className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                        >
                          Fecha de nacimiento
                        </label>
                        <input
                          id="reg-birthdate"
                          type="date"
                          autoComplete="bday"
                          value={form.birthDate}
                          onChange={(e) => updateField('birthDate', e.target.value)}
                          onBlur={() => setTouched((p) => ({ ...p, birthDate: true }))}
                          className={`${INPUT_BASE_CLASS} font-mono tabular-nums [color-scheme:dark] ${
                            getFieldError('birthDate') ? INPUT_ERROR_CLASS : INPUT_VALID_CLASS
                          }`}
                        />
                        <FieldError message={getFieldError('birthDate')} />
                      </div>

                      <div className="group">
                        <label
                          htmlFor="reg-curp"
                          className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                        >
                          CURP (18 caracteres)
                        </label>
                        <input
                          id="reg-curp"
                          type="text"
                          maxLength={18}
                          value={form.curp}
                          onChange={(e) =>
                            updateField(
                              'curp',
                              e.target.value.toUpperCase().replace(/\s+/g, ''),
                            )
                          }
                          onBlur={() => setTouched((p) => ({ ...p, curp: true }))}
                          placeholder="LOGM950412MDFRRL09"
                          className={`${INPUT_BASE_CLASS} font-mono uppercase tracking-wider ${
                            getFieldError('curp') ? INPUT_ERROR_CLASS : INPUT_VALID_CLASS
                          }`}
                        />
                        <FieldError message={getFieldError('curp')} />
                      </div>
                    </div>

                    {/* 5. País de origen & 7. Número de celular */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="group">
                        <label
                          htmlFor="reg-country"
                          className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                        >
                          País de origen
                        </label>
                        <select
                          id="reg-country"
                          value={form.countryOfOrigin}
                          onChange={(e) => updateField('countryOfOrigin', e.target.value)}
                          onBlur={() =>
                            setTouched((p) => ({ ...p, countryOfOrigin: true }))
                          }
                          className={`${INPUT_BASE_CLASS} ${
                            getFieldError('countryOfOrigin')
                              ? INPUT_ERROR_CLASS
                              : INPUT_VALID_CLASS
                          }`}
                        >
                          {COUNTRIES_OF_ORIGIN.map((country) => (
                            <option
                              key={country}
                              value={country}
                              className="bg-slate-900 text-slate-100"
                            >
                              {country}
                            </option>
                          ))}
                        </select>
                        <FieldError message={getFieldError('countryOfOrigin')} />
                      </div>

                      <div className="group">
                        <label
                          htmlFor="reg-phone"
                          className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                        >
                          Número de celular
                        </label>
                        <input
                          id="reg-phone"
                          type="tel"
                          autoComplete="tel"
                          value={form.phone}
                          onChange={(e) => updateField('phone', e.target.value)}
                          onBlur={() => setTouched((p) => ({ ...p, phone: true }))}
                          placeholder="+52 55 1234 5678"
                          className={`${INPUT_BASE_CLASS} font-mono tabular-nums ${
                            getFieldError('phone') ? INPUT_ERROR_CLASS : INPUT_VALID_CLASS
                          }`}
                        />
                        <FieldError message={getFieldError('phone')} />
                      </div>
                    </div>

                    {/* 6. Domicilio */}
                    <div className="group">
                      <label
                        htmlFor="reg-address"
                        className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                      >
                        Domicilio
                      </label>
                      <input
                        id="reg-address"
                        type="text"
                        autoComplete="street-address"
                        value={form.address}
                        onChange={(e) => updateField('address', e.target.value)}
                        onBlur={() => setTouched((p) => ({ ...p, address: true }))}
                        placeholder="Calle, número exterior/interior, colonia, CP y ciudad"
                        className={`${INPUT_BASE_CLASS} ${
                          getFieldError('address') ? INPUT_ERROR_CLASS : INPUT_VALID_CLASS
                        }`}
                      />
                      <FieldError message={getFieldError('address')} />
                    </div>

                    {/* 8. Crear contraseña (último paso) */}
                    <div className="pt-4 border-t border-slate-800 space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-white">
                          Crear contraseña de acceso
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Último paso para crear tu cuenta MSNcorreodigital. Mínimo 8 caracteres, una letra y un número.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="group">
                          <label
                            htmlFor="reg-password"
                            className="block text-xs font-medium text-slate-300 group-focus-within:text-emerald-300 transition-colors duration-150 mb-1.5"
                          >
                            Contraseña
                          </label>
                          <div className="relative">
                            <input
                              id="reg-password"
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={form.password}
                              onChange={(e) => updateField('password', e.target.value)}
                              onBlur={() => setTouched((p) => ({ ...p, password: true }))}
                              placeholder="Mínimo 8 caracteres"
                              className={`${INPUT_BASE_CLASS} pr-10 ${
                                getFieldError('password')
                                  ? INPUT_ERROR_CLASS
                                  : 'border-slate-700 hover:border-slate-500 focus:border-emerald-400 focus:ring-emerald-400/25'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={
                                showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                              }
                              className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-100 transition-colors"
                            >
                              {showPassword ? (
                                <EyeOff className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Eye className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                          <FieldError message={getFieldError('password')} />
                        </div>

                        <div className="group">
                          <label
                            htmlFor="reg-confirm-password"
                            className="block text-xs font-medium text-slate-300 group-focus-within:text-emerald-300 transition-colors duration-150 mb-1.5"
                          >
                            Confirmar contraseña
                          </label>
                          <div className="relative">
                            <input
                              id="reg-confirm-password"
                              type={showConfirmPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={form.confirmPassword}
                              onChange={(e) =>
                                updateField('confirmPassword', e.target.value)
                              }
                              onBlur={() =>
                                setTouched((p) => ({ ...p, confirmPassword: true }))
                              }
                              placeholder="Repite tu contraseña"
                              className={`${INPUT_BASE_CLASS} pr-10 ${
                                getFieldError('confirmPassword')
                                  ? INPUT_ERROR_CLASS
                                  : 'border-slate-700 hover:border-slate-500 focus:border-emerald-400 focus:ring-emerald-400/25'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                              aria-label={
                                showConfirmPassword
                                  ? 'Ocultar confirmación'
                                  : 'Mostrar confirmación'
                              }
                              className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-100 transition-colors"
                            >
                              {showConfirmPassword ? (
                                <EyeOff className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Eye className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                          <FieldError message={getFieldError('confirmPassword')} />
                        </div>
                      </div>
                    </div>

                    <AnimatePresence>
                      {serverError && (
                        <motion.div
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          role="alert"
                          className="rounded-md border border-rose-500/40 bg-rose-950/60 p-3.5 text-xs text-rose-200 flex items-start gap-2"
                        >
                          <AlertCircle
                            className="h-4 w-4 text-rose-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{serverError}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 active:scale-[0.99] disabled:opacity-50 rounded-md transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Creando cuenta MSNcorreodigital...
                        </>
                      ) : (
                        <>
                          Crear cuenta @msndigital.com
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </motion.form>
                ) : (
                  <motion.form
                    key="login-form"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    onSubmit={handleLoginSubmit}
                    noValidate
                    className="space-y-5"
                  >
                    <div>
                      <h2 className="text-lg font-semibold text-white">
                        Acceder a MSN correo digital SXcaner
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">
                        Inicia sesión con tu correo {EMAIL_DOMAIN} (con tu contraseña o con el bloqueo de pantalla de tu dispositivo). Acceso rápido de propietario: <span className="font-mono text-cyan-300">{OWNER_ALIAS_EMAIL}</span>.
                      </p>
                    </div>

                    {recoveryNotice && (
                      <div
                        role="status"
                        className="rounded-md border border-emerald-500/40 bg-emerald-950/55 p-3.5 text-xs text-emerald-200 flex items-start gap-2"
                      >
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{recoveryNotice}</span>
                      </div>
                    )}

                    <div className="group">
                      <label
                        htmlFor="login-email"
                        className="block text-xs font-medium text-slate-300 group-focus-within:text-cyan-300 transition-colors duration-150 mb-1.5"
                      >
                        Correo @msndigital.com o acceso rápido ({OWNER_ALIAS_EMAIL})
                      </label>
                      <input
                        ref={loginEmailInputRef}
                        id="login-email"
                        type="text"
                        autoComplete="username"
                        value={loginEmail}
                        onChange={(e) => {
                          setLoginEmail(e.target.value);
                          setLoginError(null);
                          setOwnerClaimOpen(false);
                        }}
                        placeholder={`usuario${EMAIL_DOMAIN} o ${OWNER_ALIAS_EMAIL}`}
                        className={`${INPUT_BASE_CLASS} font-mono ${INPUT_VALID_CLASS}`}
                      />
                      {loginEmailResolved.isOwnerShortcut && (
                        <div className="mt-2 rounded-md border border-cyan-500/40 bg-cyan-950/45 px-3 py-2 text-xs text-cyan-200 flex items-start gap-2">
                          <KeyRound
                            className="h-3.5 w-3.5 text-cyan-300 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="font-semibold text-cyan-100">
                              Acceso rápido prioritario del propietario →{' '}
                              <span className="font-mono text-emerald-300">{OWNER_EMAIL}</span>
                            </p>
                            <p className="text-slate-300 mt-0.5">
                              Validación oficial con tu contraseña de 6 dígitos para entrar a {OWNER_EMAIL}.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    {loginEmailResolved.isOwnerShortcut &&
                      ownerPinConfigured === false &&
                      ownerClaimOpen && (
                        <div className="rounded-md border border-emerald-500/40 bg-emerald-950/45 p-4 space-y-3">
                          <div>
                            <p className="text-xs font-semibold text-emerald-200">
                              Activación inicial de PIN de 6 dígitos ({OWNER_EMAIL})
                            </p>
                            <p className="text-xs text-slate-300 mt-0.5">
                              Confirma el PIN oficial de 6 dígitos para habilitar el acceso rápido por {OWNER_ALIAS_EMAIL} en este servidor.
                            </p>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={ownerClaimPin}
                              onChange={(e) =>
                                setOwnerClaimPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="PIN de 6 dígitos"
                              className={`${INPUT_BASE_CLASS} sm:flex-1 font-mono tracking-widest border-emerald-500/50 focus:border-emerald-400 focus:ring-emerald-400/25`}
                            />
                            <button
                              type="button"
                              disabled={claimingOwnerPin}
                              onClick={() => void handleClaimOwnerPin()}
                              className="px-4 py-2.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md whitespace-nowrap disabled:opacity-50"
                            >
                              {claimingOwnerPin
                                ? 'Activando PIN...'
                                : 'Activar y acceder'}
                            </button>
                          </div>
                        </div>
                      )}

                    <div className="group">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-slate-300 group-focus-within:text-emerald-300 transition-colors duration-150 mb-1.5"
                      >
                        {loginEmailResolved.isOwnerShortcut
                          ? 'Contraseña o PIN de 6 dígitos del propietario'
                          : 'Contraseña'}
                      </label>
                      <div className="relative">
                        <input
                          id="login-password"
                          type={showLoginPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => {
                            setLoginPassword(e.target.value);
                            setLoginError(null);
                          }}
                          placeholder={
                            loginEmailResolved.isOwnerShortcut
                              ? 'PIN de 6 dígitos o contraseña'
                              : 'Tu contraseña'
                          }
                          className={`${INPUT_BASE_CLASS} pr-10 border-slate-700 hover:border-slate-500 focus:border-emerald-400 focus:ring-emerald-400/25`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPassword((prev) => !prev)}
                          aria-label={
                            showLoginPassword
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña'
                          }
                          className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-100 transition-colors"
                        >
                          {showLoginPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          Accede con tu contraseña o con el bloqueo de pantalla vinculado.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setLoginError(null);
                            setRecoveryOpen(true);
                          }}
                          className="text-xs font-medium text-cyan-400 hover:text-cyan-300 hover:underline underline-offset-4 transition-colors whitespace-nowrap"
                        >
                          Olvidé mi contraseña
                        </button>
                      </div>
                    </div>

                    <AnimatePresence>
                      {loginError && (
                        <motion.div
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          role="alert"
                          className="rounded-md border border-rose-500/40 bg-rose-950/60 p-3.5 text-xs text-rose-200 flex items-start gap-2"
                        >
                          <AlertCircle
                            className="h-4 w-4 text-rose-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{loginError}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="space-y-3">
                      <button
                        type="submit"
                        disabled={isLoggingIn || isDeviceLockLoggingIn}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 active:scale-[0.99] disabled:opacity-50 rounded-md transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                      >
                        {isLoggingIn ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Verificando acceso...
                          </>
                        ) : (
                          <>
                            {loginEmailResolved.isOwnerShortcut
                              ? `Acceder a ${OWNER_EMAIL}`
                              : 'Iniciar sesión con contraseña'}
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </>
                        )}
                      </button>

                      <div className="relative flex items-center py-0.5">
                        <div className="flex-grow border-t border-slate-800" />
                        <span className="mx-3 text-[11px] uppercase tracking-wider text-slate-400">
                          o segunda forma de acceso
                        </span>
                        <div className="flex-grow border-t border-slate-800" />
                      </div>

                      <button
                        type="button"
                        disabled={isLoggingIn || isDeviceLockLoggingIn}
                        onClick={() => void handleDeviceLockLogin()}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-cyan-200 bg-slate-900/90 hover:bg-slate-800 border border-cyan-500/40 hover:border-cyan-400 rounded-md transition-all duration-150 disabled:opacity-50"
                      >
                        {isDeviceLockLoggingIn ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Esperando desbloqueo del dispositivo...
                          </>
                        ) : (
                          <>
                            <Fingerprint className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                            <Smartphone className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                            Acceder con bloqueo de pantalla (PIN / Huella / Rostro)
                          </>
                        )}
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
                </>
              )}
            </div>
          </div>
        </main>

        {/* Enlace en la parte de abajo en azul para exceder a los detalles de las funciones de la plataforma */}
        <div className="py-6 px-6 text-center border-t border-slate-900 bg-slate-950/85">
          <button
            type="button"
            onClick={() => setSystemInfoModalOpen(true)}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-mono font-semibold text-blue-400 hover:text-blue-300 underline underline-offset-4 transition-colors"
          >
            <span>inf.del sistema</span>
            <span className="text-slate-400">—</span>
            <span>Ver detalles de las funciones de la plataforma, chatbot IA y requisitos de seguridad</span>
          </button>
        </div>

        <SystemInfoModal
          isOpen={systemInfoModalOpen}
          onClose={() => setSystemInfoModalOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}

import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from 'lucide-react';
import { MailMessage, SUPPORT_EMAIL } from '../shared/msndigital';
import { MailComposePanel, MailComposeSubmitPayload } from './MailComposePanel';

export type RecoveryStep =
  | 'compose'
  | 'support_reply'
  | 'enter_code'
  | 'loading_to_reset'
  | 'new_password'
  | 'loading_to_login';

interface PasswordRecoveryFlowProps {
  initialStep?: RecoveryStep;
  initialEmail?: string;
  allowEditFrom?: boolean;
  initialSupportReply?: MailMessage | null;
  onCancel: () => void;
  onRecoveryComplete: (email: string) => void;
}

function GreenProgressScreen({
  title,
  subtitle,
  onComplete,
}: {
  title: string;
  subtitle: string;
  onComplete: () => void;
}) {
  const [progress, setProgress] = useState(8);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const start = performance.now();
    const durationMs = 2100;
    let rafId = 0;
    let timeoutId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
      setProgress(pct);
      if (pct < 100) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        timeoutId = window.setTimeout(() => onCompleteRef.current(), 180);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
    };
  }, []);

  return (
    <div className="bg-slate-950/90 backdrop-blur-md border border-slate-800/90 rounded-lg p-8 space-y-5 text-center">
      <div className="space-y-2">
        <p className="text-lg font-semibold text-white tracking-wide">
          Espere......
        </p>
        <p className="text-xs text-slate-300">{title}</p>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </div>

      <div className="w-full max-w-md mx-auto space-y-2">
        <div
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progreso del sistema"
          className="h-3.5 w-full rounded-full bg-slate-800 border border-slate-700 overflow-hidden"
        >
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-green-400 transition-[width] duration-75 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="text-xs font-mono tabular-nums text-emerald-400">
          {progress}%
        </p>
      </div>
    </div>
  );
}

export function PasswordRecoveryFlow({
  initialStep = 'compose',
  initialEmail = '',
  allowEditFrom = true,
  initialSupportReply = null,
  onCancel,
  onRecoveryComplete,
}: PasswordRecoveryFlowProps) {
  const [step, setStep] = useState<RecoveryStep>(initialStep);
  const [accountEmail, setAccountEmail] = useState(initialEmail);
  const [supportReply, setSupportReply] = useState<MailMessage | null>(
    initialSupportReply,
  );
  const [copiedCode, setCopiedCode] = useState(false);

  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [validatingCode, setValidatingCode] = useState(false);
  const [resetTicket, setResetTicket] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const handleSendRecoveryRequest = async (payload: MailComposeSubmitPayload) => {
    const res = await fetch('/api/msndigital/recovery/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromEmail: payload.fromEmail,
        subject: payload.subject,
        body: payload.body,
        curp: payload.curp,
        attachments: payload.attachments,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(
        data?.error ?? 'No se pudo procesar tu solicitud de recuperación.',
      );
    }
    setAccountEmail(data.email ?? payload.fromEmail);
    setSupportReply(data.replyMessage ?? null);
    setStep('support_reply');
  };

  const handleCopyHexCode = async () => {
    const code = supportReply?.recoveryHexCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleValidateHexCode = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCodeError(null);
    const cleaned = codeInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleaned) {
      setCodeError('Pega el código hexadecimal de 16 dígitos.');
      return;
    }

    setValidatingCode(true);
    try {
      const res = await fetch('/api/msndigital/recovery/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: accountEmail,
          code: cleaned,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'Código de 16 dígitos inválido.');
      }
      setResetTicket(data.resetTicket);
      setAccountEmail(data.email ?? accountEmail);
      setStep('loading_to_reset');
    } catch (err) {
      setCodeError(
        err instanceof Error ? err.message : 'Error al validar el código.',
      );
    } finally {
      setValidatingCode(false);
    }
  };

  const handleCreateNewPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setResetError(null);

    if (newPassword.length < 8) {
      setResetError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setResetError('Incluye al menos una letra y un número en tu nueva contraseña.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Las contraseñas no coinciden.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch('/api/msndigital/recovery/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: accountEmail,
          resetTicket,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo actualizar la contraseña.');
      }
      setStep('loading_to_login');
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Error al crear la nueva contraseña.',
      );
    } finally {
      setSavingPassword(false);
    }
  };

  if (step === 'compose') {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Regresar
        </button>

        <MailComposePanel
          defaultFromEmail={accountEmail}
          allowEditFrom={allowEditFrom}
          defaultToEmail={SUPPORT_EMAIL}
          lockToEmail
          defaultSubject="Olvidé mi contraseña — Validación de CURP"
          defaultBody="Olvidé mi contraseña de MSNcorreodigital. Adjunto mi CURP para recibir mi código de recuperación."
          showCurpHelper
          submitLabel="Enviar solicitud a soportemsn"
          onCancel={onCancel}
          onSubmit={handleSendRecoveryRequest}
        />
      </div>
    );
  }

  if (step === 'support_reply' && supportReply) {
    return (
      <div className="bg-slate-950/88 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-5 text-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <p className="text-xs font-mono text-cyan-300">
              De: {supportReply.fromEmail} · Para: {supportReply.toEmail}
            </p>
            <h2 className="text-base font-semibold text-white mt-1">
              {supportReply.subject}
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            CURP validada
          </span>
        </div>

        <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
          {supportReply.body}
        </div>

        {supportReply.recoveryHexCode && (
          <div className="rounded-md border border-emerald-500/35 bg-emerald-950/35 p-4 space-y-3">
            <p className="text-xs font-medium text-emerald-200">
              Código hexadecimal de 16 dígitos generado por soporte:
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <code className="text-lg sm:text-xl font-mono font-bold tracking-widest tabular-nums text-emerald-300 break-all">
                {supportReply.recoveryHexCode}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyHexCode()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md whitespace-nowrap"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiar código
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-medium text-slate-400 hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => setStep('enter_code')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md transition-all"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Acceder a cambiar contraseña
          </button>
        </div>
      </div>
    );
  }

  if (step === 'enter_code') {
    return (
      <form
        onSubmit={handleValidateHexCode}
        className="bg-slate-950/88 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-5 text-slate-100"
      >
        <div>
          <h2 className="text-base font-semibold text-white">
            Validación de código hexadecimal
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Cuenta: <span className="font-mono text-cyan-300">{accountEmail}</span>
          </p>
        </div>

        <div>
          <label
            htmlFor="recovery-hex-code"
            className="block text-xs font-medium text-slate-200 mb-1.5"
          >
            Escribe el código de 16 dígitos para poder cambiar la contraseña de tu cuenta
          </label>
          <input
            id="recovery-hex-code"
            type="text"
            maxLength={16}
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, ''));
              setCodeError(null);
            }}
            placeholder="A1B2C3D4E5F60718"
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-mono tracking-widest uppercase tabular-nums text-emerald-300 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
          />
        </div>

        {codeError && (
          <div
            role="alert"
            className="rounded-md border border-rose-500/40 bg-rose-950/60 p-3 text-xs text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{codeError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (supportReply ? setStep('support_reply') : onCancel())}
            className="text-xs font-medium text-slate-400 hover:text-white"
          >
            Volver
          </button>
          <button
            type="submit"
            disabled={validatingCode}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
          >
            {validatingCode ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Validando...
              </>
            ) : (
              'Validar código'
            )}
          </button>
        </div>
      </form>
    );
  }

  if (step === 'loading_to_reset') {
    return (
      <GreenProgressScreen
        title="El sistema se está cargando para acceder a la página de crear nueva contraseña"
        subtitle="Verificación hexadecimal completada."
        onComplete={() => setStep('new_password')}
      />
    );
  }

  if (step === 'new_password') {
    return (
      <form
        onSubmit={handleCreateNewPassword}
        className="bg-slate-950/88 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-5 text-slate-100"
      >
        <div>
          <h2 className="text-base font-semibold text-white">
            Crear nueva contraseña
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Ingresa y confirma tu nueva contraseña para <span className="font-mono text-cyan-300">{accountEmail}</span>.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="recovery-new-password"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Nueva contraseña
            </label>
            <div className="relative">
              <input
                id="recovery-new-password"
                type={showNewPass ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres, letra y número"
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3.5 py-2.5 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/25"
              />
              <button
                type="button"
                onClick={() => setShowNewPass((prev) => !prev)}
                aria-label={showNewPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-white"
              >
                {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="recovery-confirm-password"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Confirmar nueva contraseña
            </label>
            <div className="relative">
              <input
                id="recovery-confirm-password"
                type={showConfirmPass ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repite la nueva contraseña"
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3.5 py-2.5 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/25"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPass((prev) => !prev)}
                aria-label={showConfirmPass ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-white"
              >
                {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        {resetError && (
          <div
            role="alert"
            className="rounded-md border border-rose-500/40 bg-rose-950/60 p-3 text-xs text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{resetError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={savingPassword}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
        >
          {savingPassword ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Creando nueva contraseña...
            </>
          ) : (
            'Crear'
          )}
        </button>
      </form>
    );
  }

  return (
    <GreenProgressScreen
      title="Restableciendo contraseña y redirigiendo al inicio de sesión..."
      subtitle="sistemadigital@msndigital.com ha enviado tu correo de confirmación."
      onComplete={() => onRecoveryComplete(accountEmail)}
    />
  );
}

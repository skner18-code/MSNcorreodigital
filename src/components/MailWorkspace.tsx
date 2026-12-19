import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  History,
  Image as ImageIcon,
  Inbox,
  Info,
  KeyRound,
  Languages,
  LayoutGrid,
  Loader2,
  LogOut,
  Mail,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  User,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  AI_INFO_EMAIL,
  ConnectedApp,
  isOwnerAccountEmail,
  isSafeHttpUrl,
  MailMessage,
  OWNER_ALIAS_EMAIL,
  OWNER_EMAIL,
  OWNER_GOOGLE_EMAIL,
  PublicAccount,
  SUPPORT_EMAIL,
  VISIBLE_ECOSYSTEM_APPS,
} from '../shared/msndigital';
import { AppGallery } from './AppGallery';
import { BackgroundBackdrop, BackgroundThemeId } from './BackgroundBackdrop';
import { MsnMatrixLogoIcon } from './CyberEmblem';
import { FuturisticLaserScanner } from './FuturisticLaserScanner';
import { MailComposePanel, MailComposeSubmitPayload } from './MailComposePanel';
import { MsnNeonEnvelopeLogo } from './MsnNeonEnvelopeLogo';
import { PasswordRecoveryFlow, RecoveryStep } from './PasswordRecoveryFlow';
import { SystemInfoModal } from './SystemInfoModal';
import {
  formatDeviceLockError,
  isDeviceLockSupported,
  runDeviceLockRegistration,
} from '../utils/webauthnClient';

export interface RealtimeMailAlert {
  alertId: string;
  message: MailMessage;
  receivedAt: Date;
}

function playMailArrivalChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Chime notes: E5 (659.25Hz), G#5 (830.61Hz), B5 (987.77Hz)
    const notes = [659.25, 830.61, 987.77];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.2, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.6);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 1200);
  } catch {
    // Graceful fallback if autoplay restrictions prevent audio
  }
}

interface SavedSessionItem {
  token: string;
  account: PublicAccount;
}

interface MailWorkspaceProps {
  token: string;
  account: PublicAccount;
  savedSessions: SavedSessionItem[];
  onAccountUpdated: (account: PublicAccount) => void;
  onSwitchAccount: (token: string, account: PublicAccount) => void;
  onCreateAnotherAccount: () => void;
  onLoginAnotherAccount: () => void;
  onLogout: () => void;
  backgroundTheme?: BackgroundThemeId;
}

type WorkspaceView =
  | 'today'
  | 'all_mail'
  | 'compose'
  | 'apps'
  | 'profile'
  | 'history'
  | 'recovery';

type MailFolderFilter = 'all' | 'inbox' | 'sent' | 'verifications';

const OFFICIAL_LOGO_SRC = '/assets/aistudio/IMG_20261123_024137_16493e8c.png';
const MAX_AVATAR_BYTES = 3 * 1024 * 1024;

function isSameLocalCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function MailWorkspace({
  token,
  account,
  savedSessions,
  onAccountUpdated,
  onSwitchAccount,
  onCreateAnotherAccount,
  onLoginAnotherAccount,
  onLogout,
  backgroundTheme = 'matrix',
}: MailWorkspaceProps) {
  const [bgLogoError, setBgLogoError] = useState(false);
  const [activeView, setActiveView] = useState<WorkspaceView>('today');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);

  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [mailFilter, setMailFilter] = useState<MailFolderFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(true);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Real-time incoming email alerts state
  const [realtimeAlerts, setRealtimeAlerts] = useState<RealtimeMailAlert[]>([]);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const initialFetchCompletedRef = useRef<boolean>(false);
  const alertsDrawerRef = useRef<HTMLDivElement | null>(null);

  // Compose state defaults
  const [composeInitialTo, setComposeInitialTo] = useState('');
  const [composeInitialSubject, setComposeInitialSubject] = useState('');

  // Quick reply inside opened message folder
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [quickReplyError, setQuickReplyError] = useState<string | null>(null);

  // Translation (es <-> en) & Text-to-Speech (🔊) state per opened message
  const [messageLangById, setMessageLangById] = useState<Record<string, 'es' | 'en'>>({});
  const [translationCache, setTranslationCache] = useState<
    Record<string, { subject: string; body: string }>
  >({});
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [ttsCache, setTtsCache] = useState<
    Record<string, { audioBase64: string; mimeType: string }>
  >({});
  const [loadingTtsMsgId, setLoadingTtsMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voiceTranslateError, setVoiceTranslateError] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Recovery launch config (when opened from Profile or inbox message)
  const [recoveryConfig, setRecoveryConfig] = useState<{
    step: RecoveryStep;
    reply: MailMessage | null;
  }>({ step: 'compose', reply: null });
  const [copiedCodeMsgId, setCopiedCodeMsgId] = useState<string | null>(null);

  // Register app state
  const [newAppOpen, setNewAppOpen] = useState(false);
  const [newAppName, setNewAppName] = useState('');
  const [newAppUrl, setNewAppUrl] = useState('https://');
  const [newAppCategory, setNewAppCategory] = useState('Gestión');
  const [newAppDescription, setNewAppDescription] = useState('');
  const [creatingApp, setCreatingApp] = useState(false);
  const [appFormError, setAppFormError] = useState<string | null>(null);
  const [systemInfoModalOpen, setSystemInfoModalOpen] = useState(false);

  // App verification code input state
  const [verificationCodes, setVerificationCodes] = useState<Record<string, string>>({});
  const [appBusyId, setAppBusyId] = useState<string | null>(null);
  const [activeAccessGrant, setActiveAccessGrant] = useState<{
    appName: string;
    url: string;
    email: string;
    grantedAt: string;
  } | null>(null);

  // Profile & Avatar & Camera state
  const [revealCurp, setRevealCurp] = useState(false);
  const [editAddress, setEditAddress] = useState(account.address);
  const [editPhone, setEditPhone] = useState(account.phone);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // In-profile password change & device screen-lock state
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [verifyingCurrentPassword, setVerifyingCurrentPassword] = useState(false);
  const [changePasswordTicket, setChangePasswordTicket] = useState<string | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordSectionError, setPasswordSectionError] = useState<string | null>(null);
  const [deviceLockLabel, setDeviceLockLabel] = useState('');
  const [linkingDeviceLock, setLinkingDeviceLock] = useState(false);
  const [removingDeviceLockId, setRemovingDeviceLockId] = useState<string | null>(null);
  const [deviceLockStatus, setDeviceLockStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [testingForwarding, setTestingForwarding] = useState(false);
  const [forwardingTestResult, setForwardingTestResult] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const leftMenuRef = useRef<HTMLDivElement | null>(null);
  const rightMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditAddress(account.address);
    setEditPhone(account.phone);
  }, [account.address, account.phone]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (leftMenuRef.current && !leftMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
      if (rightMenuRef.current && !rightMenuRef.current.contains(target)) {
        setOptionsMenuOpen(false);
      }
      if (alertsDrawerRef.current && !alertsDrawerRef.current.contains(target)) {
        setAlertsDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }),
    [token],
  );

  const fetchWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [mailRes, appsRes] = await Promise.all([
        fetch('/api/msndigital/mail', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/msndigital/apps', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (mailRes.status === 401 || appsRes.status === 401) {
        onLogout();
        return;
      }

      const mailJson = await mailRes.json();
      const appsJson = await appsRes.json();

      if (Array.isArray(mailJson?.messages)) {
        const validMsgs = mailJson.messages.filter(
          (m: unknown): m is MailMessage => Boolean(m && typeof m === 'object' && 'id' in m),
        );
        validMsgs.forEach((m: MailMessage) => knownMessageIdsRef.current.add(m.id));
        setMessages(validMsgs);
        initialFetchCompletedRef.current = true;
        // Los correos que llegan permanecen cerrados como carpeta hasta que el usuario toque una barra.
        setSelectedMessageId(null);
      }
      if (Array.isArray(appsJson?.apps)) {
        setApps(appsJson.apps);
      }
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'No se pudo sincronizar la bandeja y tus aplicaciones.',
      });
    } finally {
      setLoadingData(false);
    }
  }, [onLogout, token]);

  useEffect(() => {
    void fetchWorkspaceData();
  }, [fetchWorkspaceData]);

  // Polling de correo en tiempo real cada 5 segundos
  useEffect(() => {
    const pollInterval = window.setInterval(async () => {
      if (!token || !initialFetchCompletedRef.current) return;
      try {
        const res = await fetch('/api/msndigital/mail', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          onLogout();
          return;
        }
        if (!res.ok) return;
        const mailJson = await res.json().catch(() => null);
        if (!Array.isArray(mailJson?.messages)) return;

        const validMsgs: MailMessage[] = mailJson.messages.filter(
          (m: unknown): m is MailMessage => Boolean(m && typeof m === 'object' && 'id' in m),
        );

        // Detectar mensajes entrantes (inbox) no registrados previamente
        const newIncoming = validMsgs.filter(
          (m) => m.folder === 'inbox' && !knownMessageIdsRef.current.has(m.id),
        );

        // Registrar todos los IDs actuales en el set conocido
        validMsgs.forEach((m) => knownMessageIdsRef.current.add(m.id));

        if (newIncoming.length > 0) {
          playMailArrivalChime();
          const freshAlerts: RealtimeMailAlert[] = newIncoming.map((msg) => ({
            alertId: `alert-${Date.now()}-${msg.id}`,
            message: msg,
            receivedAt: new Date(),
          }));
          setRealtimeAlerts((prev) => [...freshAlerts, ...prev].slice(0, 4));
          setMessages(validMsgs);
        }
      } catch {
        // Omisión silenciosa ante desconexiones transitorias
      }
    }, 5000);

    return () => window.clearInterval(pollInterval);
  }, [onLogout, token]);

  // Auto-cierre gradual de la alerta emergente más antigua tras 12 segundos
  useEffect(() => {
    if (realtimeAlerts.length === 0) return;
    const timeout = window.setTimeout(() => {
      setRealtimeAlerts((prev) => prev.slice(0, -1));
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [realtimeAlerts]);

  const todaysIncomingMessages = useMemo(() => {
    const today = new Date();
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((msg) => {
      if (!msg || msg.folder !== 'inbox') return false;
      if (!isSameLocalCalendarDay(new Date(msg.createdAt), today)) return false;
      if (!q) return true;
      return (
        (msg.subject ?? '').toLowerCase().includes(q) ||
        (msg.fromEmail ?? '').toLowerCase().includes(q) ||
        (msg.body ?? '').toLowerCase().includes(q)
      );
    });
  }, [messages, searchQuery]);

  const allFilteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((msg) => {
      if (!msg) return false;
      if (mailFilter === 'inbox' && msg.folder !== 'inbox') return false;
      if (mailFilter === 'sent' && msg.folder !== 'sent') return false;
      if (mailFilter === 'verifications' && !msg.verificationCode && !msg.recoveryHexCode) {
        return false;
      }
      if (!q) return true;
      return (
        (msg.subject ?? '').toLowerCase().includes(q) ||
        (msg.fromEmail ?? '').toLowerCase().includes(q) ||
        (msg.toEmail ?? '').toLowerCase().includes(q) ||
        (msg.body ?? '').toLowerCase().includes(q)
      );
    });
  }, [mailFilter, messages, searchQuery]);

  const visibleMessages =
    activeView === 'today' ? todaysIncomingMessages : allFilteredMessages;

  const selectedMessage = useMemo(
    () => visibleMessages.find((m) => m.id === selectedMessageId) ?? null,
    [selectedMessageId, visibleMessages],
  );

  const unreadTodayCount = useMemo(() => {
    const today = new Date();
    return messages.filter(
      (m) =>
        Boolean(m) &&
        m.folder === 'inbox' &&
        !m.read &&
        isSameLocalCalendarDay(new Date(m.createdAt), today),
    ).length;
  }, [messages]);

  const stopSpeechPlayback = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    setSpeakingMsgId(null);
  }, []);

  useEffect(() => {
    stopSpeechPlayback();
  }, [activeView, stopSpeechPlayback]);

  useEffect(() => {
    return () => {
      stopSpeechPlayback();
    };
  }, [stopSpeechPlayback]);

  const handleSelectMessage = async (msg: MailMessage) => {
    stopSpeechPlayback();
    setVoiceTranslateError(null);
    setSelectedMessageId(msg.id);
    setReplySubject('');
    setReplyBody('');
    setQuickReplyError(null);
    if (!msg.read) {
      setMessages((prev) =>
        prev.map((item) => (item.id === msg.id ? { ...item, read: true } : item)),
      );
      await fetch(`/api/msndigital/mail/${msg.id}/read`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ read: true }),
      }).catch(() => undefined);
    }
  };

  const handleOpenAlertMessage = (msg: MailMessage, alertId: string) => {
    setRealtimeAlerts((prev) => prev.filter((a) => a.alertId !== alertId));
    setAlertsDrawerOpen(false);
    const isToday = isSameLocalCalendarDay(new Date(msg.createdAt), new Date());
    setActiveView(isToday ? 'today' : 'all_mail');
    if (!isToday) {
      setMailFilter('all');
    }
    void handleSelectMessage(msg);
  };

  const handleDismissAlert = (alertId: string) => {
    setRealtimeAlerts((prev) => prev.filter((a) => a.alertId !== alertId));
  };

  const handleSimulateIncomingAlert = () => {
    const simulatedId = `msg-realtime-${Date.now()}`;
    const simulatedMsg: MailMessage = {
      id: simulatedId,
      ownerId: account.id,
      fromEmail: 'soporte@msndigital.com',
      fromName: 'Soporte MSN Digital',
      toEmail: account.email,
      subject: '⚡ Notificación en tiempo real de MSN Digital',
      body: `Hola ${account.fullName}, este es un mensaje entrante de prueba en tiempo real. Tu cuenta MSNcorreodigital y el detector láser del escáner están sincronizados.`,
      folder: 'inbox',
      read: false,
      createdAt: new Date().toISOString(),
    };

    knownMessageIdsRef.current.add(simulatedId);
    setMessages((prev) => [simulatedMsg, ...prev]);
    playMailArrivalChime();
    setRealtimeAlerts((prev) => [
      {
        alertId: `alert-${Date.now()}-${simulatedId}`,
        message: simulatedMsg,
        receivedAt: new Date(),
      },
      ...prev,
    ]);
  };

  const handleToggleMessageTranslation = async (msg: MailMessage) => {
    stopSpeechPlayback();
    setVoiceTranslateError(null);

    const currentLang = messageLangById[msg.id] ?? 'es';
    const nextLang: 'es' | 'en' = currentLang === 'es' ? 'en' : 'es';
    const cacheKey = `${msg.id}:${nextLang}`;

    if (nextLang === 'es') {
      const looksSpanish =
        /[áéíóúñ¿¡]/i.test(msg.body) ||
        /\b(hola|correo|contraseña|para|mensaje|cuenta|soporte|felicidades|código)\b/i.test(
          msg.body,
        );
      if (looksSpanish || translationCache[cacheKey]) {
        setMessageLangById((prev) => ({ ...prev, [msg.id]: 'es' }));
        return;
      }
    } else if (translationCache[cacheKey]) {
      setMessageLangById((prev) => ({ ...prev, [msg.id]: 'en' }));
      return;
    }

    setTranslatingMsgId(msg.id);
    try {
      const res = await fetch('/api/msndigital/mail/translate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          subject: msg.subject,
          body: msg.body,
          targetLang: nextLang,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data.body !== 'string') {
        throw new Error(data?.error ?? 'No se pudo traducir el mensaje.');
      }

      const translatedSubject =
        typeof data.subject === 'string' && data.subject.trim()
          ? data.subject
          : msg.subject;
      const translatedBody = data.body;

      setTranslationCache((prev) => ({
        ...prev,
        [cacheKey]: {
          subject: translatedSubject,
          body: translatedBody,
        },
      }));
      setMessageLangById((prev) => ({ ...prev, [msg.id]: nextLang }));
    } catch (err) {
      setVoiceTranslateError(
        err instanceof Error ? err.message : 'Error al traducir el correo.',
      );
    } finally {
      setTranslatingMsgId(null);
    }
  };

  const handleToggleSpeakMessage = async (
    msg: MailMessage,
    textToSpeak: string,
    lang: 'es' | 'en',
  ) => {
    setVoiceTranslateError(null);
    if (speakingMsgId === msg.id) {
      stopSpeechPlayback();
      return;
    }

    stopSpeechPlayback();
    const cacheKey = `${msg.id}:${lang}`;
    let cached = ttsCache[cacheKey];

    if (!cached) {
      setLoadingTtsMsgId(msg.id);
      try {
        const res = await fetch('/api/msndigital/mail/tts', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            text: textToSpeak,
            lang,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.audioBase64) {
          throw new Error(data?.error ?? 'No se pudo generar el audio de voz.');
        }
        cached = {
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        };
        setTtsCache((prev) => ({ ...prev, [cacheKey]: cached! }));
      } catch (err) {
        setVoiceTranslateError(
          err instanceof Error ? err.message : 'Error al reproducir voz.',
        );
        setLoadingTtsMsgId(null);
        return;
      } finally {
        setLoadingTtsMsgId(null);
      }
    }

    const audio = new Audio(`data:${cached.mimeType};base64,${cached.audioBase64}`);
    audioPlayerRef.current = audio;
    setSpeakingMsgId(msg.id);
    audio.onended = () => {
      if (audioPlayerRef.current === audio) {
        audioPlayerRef.current = null;
      }
      setSpeakingMsgId(null);
    };
    audio.onerror = () => {
      if (audioPlayerRef.current === audio) {
        audioPlayerRef.current = null;
      }
      setSpeakingMsgId(null);
      setVoiceTranslateError('No se pudo reproducir el audio en el navegador.');
    };
    try {
      await audio.play();
    } catch {
      setSpeakingMsgId(null);
      setVoiceTranslateError('El navegador bloqueó la reproducción automática de audio.');
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    const res = await fetch(`/api/msndigital/mail/${msgId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      if (speakingMsgId === msgId || selectedMessageId === msgId) {
        stopSpeechPlayback();
      }
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      if (selectedMessageId === msgId) {
        setSelectedMessageId(null);
      }
    }
  };

  const handleSendComposedMail = async (payload: MailComposeSubmitPayload) => {
    const res = await fetch('/api/msndigital/mail/send', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        toEmail: payload.toEmail,
        subject: payload.subject,
        body: payload.body,
        curp: payload.curp,
        attachments: payload.attachments,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error ?? 'No se pudo enviar el correo.');
    }

    const newMessages: MailMessage[] = [];
    if (data.aiReply) {
      newMessages.push(data.aiReply);
      knownMessageIdsRef.current.add(data.aiReply.id);
      playMailArrivalChime();
      setRealtimeAlerts((prev) => [
        {
          alertId: `alert-${Date.now()}-${data.aiReply.id}`,
          message: data.aiReply,
          receivedAt: new Date(),
        },
        ...prev,
      ]);
    }
    if (data.message) {
      newMessages.push(data.message);
      knownMessageIdsRef.current.add(data.message.id);
    }

    setMessages((prev) => [...newMessages, ...prev]);
    setSelectedMessageId(null);
    setActiveView('today');
    setFeedbackBanner({
      type: 'success',
      text: data.aiReply
        ? `Correo enviado a ${data.message.toEmail}. La respuesta llegó cerrada en tus mensajes de hoy.`
        : `Correo enviado a ${data.message.toEmail}.`,
    });
  };

  const handleSendQuickReply = async (
    e: FormEvent<HTMLFormElement>,
    targetEmail: string,
  ) => {
    e.preventDefault();
    setQuickReplyError(null);
    const trimmedBody = replyBody.trim();
    if (!trimmedBody) {
      setQuickReplyError('Escribe tu mensaje antes de enviarlo.');
      return;
    }

    setSendingQuickReply(true);
    try {
      const res = await fetch('/api/msndigital/mail/send', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          toEmail: targetEmail,
          subject: replySubject.trim(),
          body: trimmedBody,
          attachments: [],
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo enviar la respuesta.');
      }

      const newMessages: MailMessage[] = [];
      if (data.aiReply) {
        newMessages.push(data.aiReply);
        knownMessageIdsRef.current.add(data.aiReply.id);
        playMailArrivalChime();
        setRealtimeAlerts((prev) => [
          {
            alertId: `alert-${Date.now()}-${data.aiReply.id}`,
            message: data.aiReply,
            receivedAt: new Date(),
          },
          ...prev,
        ]);
      }
      if (data.message) {
        newMessages.push(data.message);
        knownMessageIdsRef.current.add(data.message.id);
      }

      setMessages((prev) => [...newMessages, ...prev]);
      setReplySubject('');
      setReplyBody('');
      setFeedbackBanner({
        type: 'success',
        text: data.aiReply
          ? `Mensaje enviado a ${targetEmail}. La respuesta llegó cerrada en tu bandeja.`
          : `Mensaje enviado a ${targetEmail}.`,
      });
    } catch (err) {
      setQuickReplyError(
        err instanceof Error ? err.message : 'Error al enviar el mensaje.',
      );
    } finally {
      setSendingQuickReply(false);
    }
  };

  const handleCopyRecoveryCode = async (msgId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeMsgId(msgId);
      window.setTimeout(() => setCopiedCodeMsgId(null), 2000);
    } catch {
      setCopiedCodeMsgId(null);
    }
  };

  const saveAvatarDataUrl = async (dataUrl: string | null) => {
    setSavingAvatar(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch('/api/msndigital/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ avatarDataUrl: dataUrl }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo actualizar la foto de perfil.');
      }
      onAccountUpdated(data.account);
      setFeedbackBanner({
        type: 'success',
        text: dataUrl
          ? 'Foto de perfil actualizada correctamente.'
          : 'Foto de perfil eliminada.',
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al guardar la foto.',
      });
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleGalleryPhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) {
      setFeedbackBanner({
        type: 'error',
        text: 'La imagen seleccionada supera los 3 MB permitidos.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      if (result) {
        void saveAvatarDataUrl(result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Tu navegador no permite acceso directo a la cámara aquí. Usa el botón de galería o captura móvil.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);
    } catch {
      setCameraError(
        'No se pudo acceder a la cámara del dispositivo. Verifica los permisos o selecciona una foto desde tu galería.',
      );
    }
  };

  const handleCaptureCameraPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const size = Math.min(video.videoWidth, video.videoHeight, 512);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sx = (video.videoWidth - size) / 2;
    const sy = (video.videoHeight - size) / 2;
    ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopCameraStream();
    void saveAvatarDataUrl(dataUrl);
  };

  const handleVerifyCurrentPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordSectionError(null);
    if (!currentPasswordInput) {
      setPasswordSectionError('Introduce tu contraseña actual con la que accedes a tu cuenta.');
      return;
    }
    setVerifyingCurrentPassword(true);
    try {
      const res = await fetch('/api/msndigital/profile/verify-password', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ currentPassword: currentPasswordInput }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'Contraseña actual incorrecta.');
      }
      setChangePasswordTicket(data.changeTicket);
      setCurrentPasswordInput('');
    } catch (err) {
      setPasswordSectionError(
        err instanceof Error ? err.message : 'No se pudo validar tu contraseña.',
      );
    } finally {
      setVerifyingCurrentPassword(false);
    }
  };

  const handleSaveChangedPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordSectionError(null);
    if (!changePasswordTicket) return;

    setChangingPassword(true);
    try {
      const res = await fetch('/api/msndigital/profile/change-password', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          changeTicket: changePasswordTicket,
          newPassword: newPasswordInput,
          confirmPassword: confirmNewPasswordInput,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo cambiar la contraseña.');
      }
      if (data.account) onAccountUpdated(data.account);
      if (data.systemMessage) {
        setMessages((prev) => [data.systemMessage, ...prev]);
      }
      setChangePasswordTicket(null);
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setFeedbackBanner({
        type: 'success',
        text: 'Contraseña actualizada correctamente. sistemadigital@msndigital.com envió confirmación a tus mensajes de hoy.',
      });
    } catch (err) {
      setPasswordSectionError(
        err instanceof Error ? err.message : 'Error al guardar la nueva contraseña.',
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLinkDeviceLock = async () => {
    setDeviceLockStatus(null);
    if (!isDeviceLockSupported()) {
      setDeviceLockStatus({
        type: 'error',
        text: 'Tu navegador o dispositivo actual no soporta vinculación con bloqueo de pantalla (WebAuthn).',
      });
      return;
    }

    setLinkingDeviceLock(true);
    try {
      const optionsRes = await fetch('/api/msndigital/auth/device-lock/register-options', {
        method: 'POST',
        headers: authHeaders,
      });
      const optionsData = await optionsRes.json().catch(() => null);
      if (!optionsRes.ok) {
        throw new Error(
          optionsData?.error ?? 'No se pudo iniciar la vinculación del dispositivo.',
        );
      }

      const credential = await runDeviceLockRegistration(optionsData);
      const label =
        deviceLockLabel.trim() ||
        (/Android|iPhone|iPad/i.test(navigator.userAgent)
          ? 'Bloqueo móvil (PIN / Huella / Rostro)'
          : 'Bloqueo de pantalla del equipo (PIN / Biometría)');

      const verifyRes = await fetch('/api/msndigital/auth/device-lock/register-verify', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          label,
          credential,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => null);
      if (!verifyRes.ok) {
        throw new Error(
          verifyData?.error ??
            'No se pudo guardar la vinculación del bloqueo de dispositivo.',
        );
      }

      if (verifyData.account) {
        onAccountUpdated(verifyData.account);
      }
      setDeviceLockLabel('');
      setDeviceLockStatus({
        type: 'success',
        text: 'Bloqueo de pantalla vinculado. Ahora puedes iniciar sesión con tu contraseña o con el PIN / huella / rostro de tu dispositivo.',
      });
    } catch (err) {
      setDeviceLockStatus({
        type: 'error',
        text: formatDeviceLockError(err),
      });
    } finally {
      setLinkingDeviceLock(false);
    }
  };

  const handleRemoveDeviceLock = async (credId: string) => {
    setDeviceLockStatus(null);
    setRemovingDeviceLockId(credId);
    try {
      const res = await fetch(
        `/api/msndigital/auth/device-lock/${encodeURIComponent(credId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error ?? 'No se pudo desvincular el bloqueo del dispositivo.',
        );
      }
      if (data.account) {
        onAccountUpdated(data.account);
      }
      setDeviceLockStatus({
        type: 'success',
        text: 'Credencial de bloqueo de dispositivo eliminada.',
      });
    } catch (err) {
      setDeviceLockStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al desvincular dispositivo.',
      });
    } finally {
      setRemovingDeviceLockId(null);
    }
  };

  const handleTestOwnerForwarding = async () => {
    setForwardingTestResult(null);
    setTestingForwarding(true);
    try {
      const res = await fetch('/api/msndigital/owner/forwarding/test', {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo ejecutar la prueba de reenvío.');
      }
      const outcomes = Array.isArray(data?.summary?.outcomes)
        ? (data.summary.outcomes as Array<{
            channel: string;
            sent: boolean;
            detail: string;
          }>)
        : [];
      const sentCount = outcomes.filter((o) => o.sent).length;
      const summaryText = outcomes.map((o) => `${o.channel}: ${o.detail}`).join(' | ');
      setForwardingTestResult({
        type: sentCount > 0 ? 'success' : 'error',
        text:
          sentCount > 0
            ? `Prueba completada (${sentCount}/${outcomes.length} enviados). ${summaryText}`
            : `Prueba ejecutada. Configura las credenciales en Secrets para envío externo: ${summaryText}`,
      });
    } catch (err) {
      setForwardingTestResult({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Error al probar el reenvío automático.',
      });
    } finally {
      setTestingForwarding(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingProfile(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch('/api/msndigital/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          address: editAddress,
          phone: editPhone,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo actualizar el perfil.');
      }
      onAccountUpdated(data.account);
      setFeedbackBanner({
        type: 'success',
        text: 'Domicilio y número de celular actualizados correctamente.',
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al guardar perfil.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateApp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAppFormError(null);

    if (newAppName.trim().length < 2) {
      setAppFormError('Ingresa un nombre válido para la aplicación.');
      return;
    }
    if (!isSafeHttpUrl(newAppUrl)) {
      setAppFormError('La URL debe comenzar con https:// o http://.');
      return;
    }

    setCreatingApp(true);
    try {
      const res = await fetch('/api/msndigital/apps', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: newAppName.trim(),
          url: newAppUrl.trim(),
          category: newAppCategory.trim(),
          description: newAppDescription.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo registrar la app.');
      }
      setApps((prev) => [...prev, data.app]);
      setNewAppOpen(false);
      setNewAppName('');
      setNewAppUrl('https://');
      setNewAppDescription('');
      setFeedbackBanner({
        type: 'success',
        text: `Aplicación "${data.app.name}" registrada. Ya puedes vincularla con ${account.email}.`,
      });
    } catch (err) {
      setAppFormError(
        err instanceof Error ? err.message : 'Error al registrar la app.',
      );
    } finally {
      setCreatingApp(false);
    }
  };

  const handleRequestAppAccess = async (appId: string) => {
    setAppBusyId(appId);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/msndigital/apps/${appId}/request-access`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo generar el código.');
      }
      setApps((prev) => prev.map((a) => (a.id === appId ? data.app : a)));
      if (data.message) {
        setMessages((prev) => [data.message, ...prev]);
      }
      setFeedbackBanner({
        type: 'success',
        text: data.info ?? 'Código de verificación enviado a tus mensajes de hoy.',
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al solicitar acceso.',
      });
    } finally {
      setAppBusyId(null);
    }
  };

  const handleVerifyAppAccess = async (appId: string) => {
    const code = (verificationCodes[appId] ?? '').trim();
    if (!code) {
      setFeedbackBanner({
        type: 'error',
        text: 'Ingresa el código de 6 dígitos recibido en tu bandeja de correo.',
      });
      return;
    }

    setAppBusyId(appId);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/msndigital/apps/${appId}/verify-access`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'Código inválido.');
      }
      setApps((prev) => prev.map((a) => (a.id === appId ? data.app : a)));
      setVerificationCodes((prev) => {
        const next = { ...prev };
        delete next[appId];
        return next;
      });
      setActiveAccessGrant({
        appName: data.app.name,
        url: data.app.url,
        email: account.email,
        grantedAt: data.sessionGrant.grantedAt,
      });
      setFeedbackBanner({
        type: 'success',
        text: `Acceso verificado para "${data.app.name}" con ${account.email}.`,
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error de verificación.',
      });
    } finally {
      setAppBusyId(null);
    }
  };

  const handleOpenLinkedApp = async (app: ConnectedApp) => {
    setAppBusyId(app.id);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/msndigital/apps/${app.id}/access`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? 'No se pudo iniciar acceso.');
      }
      setApps((prev) => prev.map((a) => (a.id === app.id ? data.app : a)));
      setActiveAccessGrant({
        appName: data.app.name,
        url: data.app.url,
        email: account.email,
        grantedAt: data.sessionGrant.grantedAt,
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al abrir acceso.',
      });
    } finally {
      setAppBusyId(null);
    }
  };

  const handleRevokeApp = async (appId: string) => {
    setAppBusyId(appId);
    try {
      const res = await fetch(`/api/msndigital/apps/${appId}/revoke`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.app) {
        setApps((prev) => prev.map((a) => (a.id === appId ? data.app : a)));
        setFeedbackBanner({
          type: 'success',
          text: `Acceso revocado para "${data.app.name}".`,
        });
      }
    } finally {
      setAppBusyId(null);
    }
  };

  const openComposeTo = (toEmail = '', subject = '') => {
    setComposeInitialTo(toEmail);
    setComposeInitialSubject(subject);
    setActiveView('compose');
    setOptionsMenuOpen(false);
    setProfileMenuOpen(false);
  };

  const maskedCurp = `${account.curp.slice(0, 4)}••••••••••${account.curp.slice(-4)}`;
  const otherSavedSessions = savedSessions.filter(
    (item) => item.account.id !== account.id,
  );

  const viewTitleMap: Record<WorkspaceView, string> = {
    today: 'Mensajes nuevos del día',
    all_mail: 'Todos los correos',
    compose: 'Redactar correo',
    apps: 'Mis Apps',
    profile: 'Ajustes del perfil',
    history: 'Historial de inicio de sesión',
    recovery: 'Recuperación de contraseña',
  };

  return (
    <div className="relative min-h-screen bg-[#030712] text-slate-100 flex flex-col overflow-x-hidden">
      {backgroundTheme !== 'matrix' && <BackgroundBackdrop theme={backgroundTheme} />}
      {/* Background futuristic scanner with bottom MSNcorreo light show */}
      <FuturisticLaserScanner />

      {/* Official platform logo as authenticated workspace background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        {!bgLogoError ? (
          <>
            <img
              src={OFFICIAL_LOGO_SRC}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBgLogoError(true)}
              className="h-full w-full max-w-[960px] object-contain opacity-50 scale-105"
            />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(3,7,18,0.28)_0%,rgba(3,7,18,0.74)_72%,rgba(3,7,18,0.92)_100%)]" />
          </>
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_60%_40%,rgba(0,217,255,0.12),rgba(3,7,18,0.96)_65%)]" />
        )}
      </div>

      {/* Top Navigation Bar: Left Profile Circle + Center Brand + Right Options Button */}
      <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/90 px-4 sm:px-6 py-3">
        <div className="mx-auto max-w-[1320px] flex items-center justify-between gap-4">
          {/* Left Corner: Circular Profile Photo Button + Profile Dropdown */}
          <div ref={leftMenuRef} className="relative flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen((prev) => !prev);
                setOptionsMenuOpen(false);
                setShowAccountSwitcher(false);
              }}
              aria-label="Abrir menú de perfil y cuenta"
              aria-expanded={profileMenuOpen}
              className="h-11 w-11 rounded-full border-2 border-cyan-400/70 bg-slate-900 overflow-hidden flex items-center justify-center shrink-0 hover:border-emerald-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              {account.avatarDataUrl ? (
                <img
                  src={account.avatarDataUrl}
                  alt={account.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-cyan-300 tracking-wide">
                  {getInitials(account.fullName)}
                </span>
              )}
            </button>

            <div className="hidden sm:block min-w-0">
              <p className="text-sm font-semibold text-white truncate max-w-[200px]">
                {account.fullName}
              </p>
              <p className="text-xs font-mono text-cyan-300 truncate max-w-[220px]">
                {account.email}
              </p>
            </div>

            {profileMenuOpen && (
              <div className="absolute left-0 top-14 w-72 sm:w-80 rounded-lg border border-slate-700/90 bg-slate-950/96 backdrop-blur-md shadow-2xl p-3 space-y-2 z-40">
                <div className="px-2.5 py-2 border-b border-slate-800">
                  <p className="text-sm font-semibold text-white truncate">
                    {account.fullName}
                  </p>
                  <p className="text-xs font-mono text-cyan-300 truncate">
                    {account.email}
                  </p>
                </div>

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('profile');
                      setProfileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/90 hover:text-cyan-300 rounded-md transition-colors text-left"
                  >
                    <User className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
                    Ajustes del perfil
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('history');
                      setProfileMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/90 hover:text-cyan-300 rounded-md transition-colors text-left"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <History className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      Historial de inicio de sesión
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {account.loginHistory?.length ?? 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAccountSwitcher((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/90 hover:text-cyan-300 rounded-md transition-colors text-left"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Users className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
                      Cambiar de cuenta
                    </span>
                  </button>

                  {showAccountSwitcher && (
                    <div className="ml-3 pl-3 border-l border-slate-800 space-y-1 py-1">
                      {otherSavedSessions.map((item) => (
                        <button
                          key={item.account.id}
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onSwitchAccount(item.token, item.account);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-xs font-mono text-cyan-300 hover:bg-slate-800 rounded truncate"
                        >
                          {item.account.email}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onLoginAnotherAccount();
                        }}
                        className="w-full text-left px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white rounded"
                      >
                        Iniciar sesión con otra cuenta...
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onCreateAnotherAccount();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/90 hover:text-emerald-300 rounded-md transition-colors text-left"
                  >
                    <UserPlus className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    Crear otra cuenta
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-950/60 hover:text-rose-200 rounded-md transition-colors text-left"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Cerrar sesión
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Center Title */}
          <div className="text-center min-w-0">
            <button
              type="button"
              onClick={() => setActiveView('today')}
              className="inline-flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-white hover:text-cyan-300 transition-colors whitespace-nowrap"
            >
              <MsnMatrixLogoIcon className="h-6 w-6 shrink-0" />
              <span>MSN correo digital SXcaner</span>
            </button>
            <p className="text-[11px] text-slate-400 truncate">
              {viewTitleMap[activeView]}
            </p>
          </div>

          {/* Right Corner: Real-time Bell Notifications + Single Button opening the Options Box */}
          <div className="relative flex items-center gap-2">
            {/* Real-time Alerts Notification Bell */}
            <div ref={alertsDrawerRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAlertsDrawerOpen((prev) => !prev);
                  setOptionsMenuOpen(false);
                  setProfileMenuOpen(false);
                }}
                aria-label={`Notificaciones en tiempo real (${realtimeAlerts.length} activas)`}
                className="relative p-2 rounded-md border border-cyan-500/40 bg-slate-900/90 hover:bg-slate-800 text-cyan-300 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                {realtimeAlerts.length > 0 ? (
                  <BellRing className="h-4 w-4 animate-bounce text-cyan-400" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4 text-slate-300" aria-hidden="true" />
                )}
                {realtimeAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-cyan-400 text-[9px] font-extrabold text-slate-950 shadow-[0_0_8px_#07ffff]">
                    {realtimeAlerts.length}
                  </span>
                )}
              </button>

              {alertsDrawerOpen && (
                <div className="absolute right-0 top-11 w-80 sm:w-96 rounded-xl border border-cyan-400/70 bg-slate-950/98 backdrop-blur-md shadow-[0_0_30px_rgba(7,255,255,0.25)] p-3.5 space-y-3 z-40">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping" />
                      <span className="font-mono text-xs font-bold text-cyan-300 tracking-wider uppercase">
                        Alertas en tiempo real
                      </span>
                    </div>
                    {realtimeAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setRealtimeAlerts([])}
                        className="text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        Limpiar todas
                      </button>
                    )}
                  </div>

                  {realtimeAlerts.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400 font-mono">
                      No hay alertas nuevas en tiempo real.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {realtimeAlerts.map((alert) => (
                        <div
                          key={alert.alertId}
                          className="flex items-start gap-2.5 rounded-lg border border-cyan-500/30 bg-slate-900/80 p-2.5 hover:border-cyan-400/60 transition-colors"
                        >
                          <MsnNeonEnvelopeLogo size="sm" />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {alert.message.fromName || alert.message.fromEmail}
                            </p>
                            <p className="text-[11px] font-medium text-cyan-200 truncate">
                              {alert.message.subject || '(Sin asunto)'}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleOpenAlertMessage(alert.message, alert.alertId)}
                              className="mt-1 text-[11px] font-bold text-cyan-400 hover:underline"
                            >
                              Ver correo ahora →
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissAlert(alert.alertId)}
                            aria-label="Descartar alerta"
                            className="text-slate-400 hover:text-white p-1"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        handleSimulateIncomingAlert();
                      }}
                      className="w-full py-1.5 px-2 text-center text-xs font-medium text-cyan-300 hover:text-white bg-cyan-950/40 hover:bg-cyan-900/60 rounded border border-cyan-500/30 transition-colors"
                    >
                      ⚡ Simular correo entrante ahora
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Corner: Single Button opening the Options Box */}
            <div ref={rightMenuRef} className="relative flex items-center">
              <button
                type="button"
                onClick={() => {
                  setOptionsMenuOpen((prev) => !prev);
                  setProfileMenuOpen(false);
                  setAlertsDrawerOpen(false);
                }}
                aria-expanded={optionsMenuOpen}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md transition-all whitespace-nowrap shrink-0"
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                Opciones
              </button>

              {optionsMenuOpen && (
                <div className="absolute right-0 top-13 w-80 sm:w-96 max-h-[85vh] overflow-y-auto rounded-lg border border-slate-700/90 bg-slate-950/96 backdrop-blur-md shadow-2xl p-3 space-y-2 z-40">
                  <p className="px-2 text-xs font-semibold text-slate-300">
                    Elige una opción para abrir
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMessageId(null);
                        setActiveView('today');
                        setOptionsMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-semibold rounded-md transition-colors ${
                        activeView === 'today'
                          ? 'bg-slate-800 text-cyan-300 border border-cyan-500/35'
                          : 'bg-slate-900/80 text-slate-200 hover:bg-slate-800 hover:text-white border border-slate-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Inbox className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                        Mensajes de hoy
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {unreadTodayCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openComposeTo('', '')}
                      className={`w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-md transition-colors ${
                        activeView === 'compose' && composeInitialTo !== AI_INFO_EMAIL
                          ? 'bg-slate-800 text-cyan-300 border border-cyan-500/35'
                          : 'bg-slate-900/80 text-slate-200 hover:bg-slate-800 hover:text-white border border-slate-800'
                      }`}
                    >
                      <Send className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      Redactar correo
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMessageId(null);
                        setActiveView('all_mail');
                        setOptionsMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-semibold rounded-md transition-colors ${
                        activeView === 'all_mail'
                          ? 'bg-slate-800 text-cyan-300 border border-cyan-500/35'
                          : 'bg-slate-900/80 text-slate-200 hover:bg-slate-800 hover:text-white border border-slate-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Mail className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                        Todos los correos
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {messages.length}
                      </span>
                    </button>

                    <AppGallery
                      variant="menu"
                      accountEmail={account.email}
                      apps={apps}
                      appBusyId={appBusyId}
                      verificationCodes={verificationCodes}
                      onVerificationCodeChange={(appId, code) =>
                        setVerificationCodes((prev) => ({
                          ...prev,
                          [appId]: code,
                        }))
                      }
                      onRequestAccess={handleRequestAppAccess}
                      onVerifyAccess={handleVerifyAppAccess}
                      onOpenLinkedApp={(app) => {
                        setOptionsMenuOpen(false);
                        return handleOpenLinkedApp(app);
                      }}
                      onRevokeApp={handleRevokeApp}
                      onOpenFullGallery={() => {
                        setActiveView('apps');
                        setOptionsMenuOpen(false);
                      }}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        openComposeTo(
                          AI_INFO_EMAIL,
                          'Consulta para Información IA MSN',
                        )
                      }
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-md bg-slate-900/80 text-emerald-300 hover:bg-slate-800 border border-slate-800 transition-colors"
                    >
                      <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      Hablar con IA (informaciónIAmsn)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('profile');
                        setOptionsMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-md transition-colors ${
                        activeView === 'profile'
                          ? 'bg-slate-800 text-cyan-300 border border-cyan-500/35'
                          : 'bg-slate-900/80 text-slate-200 hover:bg-slate-800 hover:text-white border border-slate-800'
                      }`}
                    >
                      <User className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                      Ajustes del perfil
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handleSimulateIncomingAlert();
                        setOptionsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-md bg-cyan-950/40 text-cyan-300 hover:bg-cyan-900/60 border border-cyan-500/40 transition-colors"
                    >
                      <Bell className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                      Probar notificación en tiempo real
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSystemInfoModalOpen(true);
                        setOptionsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-md bg-blue-950/40 text-blue-300 hover:bg-blue-900/60 border border-blue-500/40 transition-colors font-mono"
                    >
                      <Info className="h-4 w-4 text-blue-400" aria-hidden="true" />
                      inf.del sistema (Detalles y ayuda IA)
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 mx-auto w-full max-w-[1320px] p-4 sm:p-6 space-y-6">
        {feedbackBanner && (
          <div
            role={feedbackBanner.type === 'error' ? 'alert' : 'status'}
            className={`rounded-md border px-4 py-3 text-xs flex items-center justify-between gap-4 backdrop-blur-md ${
              feedbackBanner.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/75 text-emerald-100'
                : 'border-rose-500/40 bg-rose-950/75 text-rose-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {feedbackBanner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
              )}
              {feedbackBanner.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-slate-300 hover:text-white font-medium"
            >
              Ocultar
            </button>
          </div>
        )}

        {loadingData ? (
          <div className="bg-slate-950/78 backdrop-blur-md border border-slate-800/90 rounded-lg p-12 flex items-center justify-center gap-3 text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-400" aria-hidden="true" />
            Cargando mensajes y servicios...
          </div>
        ) : activeView === 'compose' ? (
          <div className="max-w-3xl mx-auto">
            <MailComposePanel
              key={`${composeInitialTo}:${composeInitialSubject}`}
              defaultFromEmail={account.email}
              defaultToEmail={composeInitialTo}
              defaultSubject={composeInitialSubject}
              onCancel={() => setActiveView('today')}
              onSubmit={handleSendComposedMail}
            />
          </div>
        ) : activeView === 'recovery' ? (
          <div className="max-w-3xl mx-auto">
            <PasswordRecoveryFlow
              key={`${recoveryConfig.step}:${recoveryConfig.reply?.id ?? 'new'}`}
              initialStep={recoveryConfig.step}
              initialEmail={account.email}
              allowEditFrom={false}
              initialSupportReply={recoveryConfig.reply}
              onCancel={() => setActiveView('today')}
              onRecoveryComplete={() => {
                onLogout();
              }}
            />
          </div>
        ) : activeView === 'today' || activeView === 'all_mail' ? (
          <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              {activeView === 'today' ? (
                <div>
                  <h1 className="text-base sm:text-lg font-semibold text-white">
                    Nuevos mensajes de hoy
                  </h1>
                  <p className="text-xs text-slate-400">
                    Solo se muestran los correos recibidos el día de hoy ({new Date().toLocaleDateString()}).
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-1 p-1 bg-slate-950/80 backdrop-blur-md border border-slate-800 rounded-md">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'inbox', label: 'Recibidos' },
                      { id: 'sent', label: 'Enviados' },
                      { id: 'verifications', label: 'Códigos' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMailFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                        mailFilter === tab.id
                          ? 'bg-slate-800 text-cyan-300 shadow-xs'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-3">
                <div className="relative">
                  <Search
                    className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar correos..."
                    aria-label="Buscar correos"
                    className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-700 bg-slate-900/85 text-slate-100 placeholder:text-slate-500 focus:bg-slate-900 focus:border-cyan-400 focus:outline-none w-52 sm:w-64"
                  />
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-300 bg-slate-950/70 px-2.5 py-1.5 rounded border border-slate-800/80">
                  {visibleMessages.length} mensajes
                </span>
              </div>
            </div>

            {/* Mobile Closed Mail Logo Banner (when all folders are closed on small screens) */}
            {!selectedMessage && (
              <div className="lg:hidden bg-slate-950/78 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 flex flex-col items-center text-center space-y-3">
                <MsnNeonEnvelopeLogo size="lg" />
                <p className="text-sm font-semibold text-[#07ffff]">
                  Carpeta de correo MSN
                </p>
                <p className="text-xs text-slate-300">
                  Toca cualquier barra de mensaje para abrirlo, ver quién te lo mandó y responder con asunto opcional.
                </p>
              </div>
            )}

            {/* Split Closed-Folder List & Mail Screen */}
            <div className="grid grid-cols-1 lg:grid-cols-12 bg-slate-950/78 backdrop-blur-md border border-slate-800/90 rounded-lg overflow-hidden min-h-[500px]">
              {/* Lista de correos cerrados como carpetas */}
              <div
                className={`lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-800/90 p-3 space-y-3 ${
                  selectedMessage ? 'hidden lg:block' : 'block'
                }`}
              >
                {visibleMessages.length === 0 ? (
                  <div className="p-6 text-center space-y-4">
                    <MsnNeonEnvelopeLogo size="sm" className="mx-auto" />
                    <p className="text-sm font-medium text-slate-300">
                      {activeView === 'today'
                        ? 'No hay más mensajes recibidos hoy'
                        : 'No hay mensajes en esta vista'}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openComposeTo('', '')}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
                      >
                        Redactar correo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openComposeTo(
                            AI_INFO_EMAIL,
                            'Consulta para Información IA MSN',
                          )
                        }
                        className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-slate-700 hover:bg-slate-900 rounded-md"
                      >
                        Escribir a IA
                      </button>
                    </div>
                  </div>
                ) : (
                  visibleMessages.map((msg) => {
                    const isOpened = selectedMessage?.id === msg.id;
                    const counterpartName =
                      msg.folder === 'sent' ? `Para: ${msg.toEmail}` : msg.fromName;
                    const counterpartEmail =
                      msg.folder === 'sent' ? msg.toEmail : msg.fromEmail;

                    return (
                      <div key={msg.id} className="group">
                        {/* Pestaña superior de carpeta cerrada */}
                        <div className="flex items-center justify-between px-1">
                          <div
                            className={`h-2.5 w-24 rounded-t-md border-t border-x transition-colors ${
                              isOpened
                                ? 'bg-cyan-500/25 border-cyan-400/70'
                                : 'bg-slate-900/90 border-cyan-500/35 group-hover:border-cyan-400/60'
                            }`}
                          />
                          {!msg.read && (
                            <span className="text-[11px] font-semibold text-[#07ffff] tracking-wide">
                              Nuevo
                            </span>
                          )}
                        </div>

                        {/* Barra de carpeta cerrada para tocar y abrir el mensaje */}
                        <button
                          type="button"
                          onClick={() => void handleSelectMessage(msg)}
                          className={`w-full text-left rounded-b-lg rounded-tr-lg border p-3.5 transition-all flex items-center gap-3.5 ${
                            isOpened
                              ? 'bg-cyan-950/45 border-cyan-400/75 shadow-[0_0_16px_rgba(7,255,255,0.14)]'
                              : 'bg-slate-900/80 border-cyan-500/30 hover:bg-slate-900 hover:border-cyan-400/65'
                          }`}
                        >
                          <MsnNeonEnvelopeLogo size="sm" isOpen={isOpened} />

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span
                                className={`truncate ${
                                  !msg.read
                                    ? 'font-semibold text-white'
                                    : 'font-medium text-slate-200'
                                }`}
                              >
                                {counterpartName}
                              </span>
                              <span className="font-mono tabular-nums text-slate-400 shrink-0">
                                {new Date(msg.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <p className="text-xs font-mono text-cyan-300 truncate">
                              {counterpartEmail}
                            </p>

                            <p className="text-xs text-slate-400 truncate">
                              {isOpened
                                ? msg.subject
                                : msg.subject && msg.subject !== 'Sin asunto'
                                  ? `Carpeta cerrada · ${msg.subject}`
                                  : 'Carpeta cerrada · Toca la barra para abrir'}
                            </p>
                          </div>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pantalla del correo: Logo tarjeta azul neón MSN cuando está cerrada, o contenido + respuesta al tocar una barra */}
              <div
                className={`lg:col-span-7 p-6 flex-col ${
                  selectedMessage ? 'flex' : 'hidden lg:flex'
                }`}
              >
                {selectedMessage ? (() => {
                  const activeLang: 'es' | 'en' =
                    messageLangById[selectedMessage.id] ?? 'es';
                  const translatedEntry =
                    translationCache[`${selectedMessage.id}:${activeLang}`];
                  const displayedSubject =
                    translatedEntry?.subject ?? selectedMessage.subject;
                  const displayedBody =
                    translatedEntry?.body ?? selectedMessage.body;
                  const isTranslating = translatingMsgId === selectedMessage.id;
                  const isLoadingTts = loadingTtsMsgId === selectedMessage.id;
                  const isSpeaking = speakingMsgId === selectedMessage.id;

                  return (
                  <div className="space-y-5 flex-1 flex flex-col">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                          <span className="font-semibold text-white">
                            {selectedMessage.fromName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-cyan-300">
                            {selectedMessage.fromEmail}
                          </span>
                          <span aria-hidden="true">→</span>
                          <span className="font-mono text-slate-200">
                            {selectedMessage.toEmail}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-400">
                            {new Date(selectedMessage.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <h2 className="text-lg font-semibold text-white">
                          Asunto: {displayedSubject}
                        </h2>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            stopSpeechPlayback();
                            setSelectedMessageId(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-300 border border-cyan-500/40 bg-slate-900/80 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Cerrar carpeta
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(selectedMessage.id)}
                          aria-label="Eliminar correo"
                          className="p-2 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800/80 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Support Recovery Reply Box (Checkmark + 16-Hex Code + Copy + Acceder button) */}
                    {selectedMessage.curpVerified && selectedMessage.recoveryHexCode && (
                      <div className="rounded-md border border-emerald-500/40 bg-emerald-950/40 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                            CURP validada correctamente
                          </span>
                          <span className="text-xs font-mono text-slate-300">
                            Código hexadecimal de 16 dígitos
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950/75 border border-slate-800 rounded px-3.5 py-2.5">
                          <code className="text-base sm:text-lg font-mono font-bold tracking-widest tabular-nums text-emerald-300 break-all">
                            {selectedMessage.recoveryHexCode}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyRecoveryCode(
                                selectedMessage.id,
                                selectedMessage.recoveryHexCode!,
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md whitespace-nowrap"
                          >
                            {copiedCodeMsgId === selectedMessage.id ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Copiado
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copiar
                              </>
                            )}
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setRecoveryConfig({
                              step: 'enter_code',
                              reply: selectedMessage,
                            });
                            setActiveView('recovery');
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          Acceder a cambiar contraseña
                        </button>
                      </div>
                    )}

                    {/* App 6-digit Verification Code Box */}
                    {selectedMessage.verificationCode && (
                      <div className="rounded-md border border-cyan-500/35 bg-cyan-950/40 p-4 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-medium text-cyan-200">
                            Código de verificación para {selectedMessage.relatedAppName ?? 'tu app'}
                          </p>
                          <p className="mt-1 text-2xl font-mono font-bold tracking-widest tabular-nums text-cyan-300">
                            {selectedMessage.verificationCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const matchingApp = apps.find(
                              (a) => a.name === selectedMessage.relatedAppName,
                            );
                            if (matchingApp) {
                              setVerificationCodes((prev) => ({
                                ...prev,
                                [matchingApp.id]: selectedMessage.verificationCode ?? '',
                              }));
                            }
                            setActiveView('apps');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md whitespace-nowrap"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Usar código en Mis Apps
                        </button>
                      </div>
                    )}

                    {/* Controles en el inicio del texto: arriba "Cambiar traducción" y debajo la bocina 🔊 */}
                    <div className="space-y-3">
                      <div className="inline-flex flex-col items-start gap-2">
                        <button
                          type="button"
                          disabled={isTranslating}
                          onClick={() => void handleToggleMessageTranslation(selectedMessage)}
                          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-cyan-300 border border-cyan-500/40 bg-slate-900/90 hover:bg-slate-800 hover:border-cyan-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                        >
                          {isTranslating ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              Traduciendo...
                            </>
                          ) : (
                            <>
                              <Languages className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                              {activeLang === 'es'
                                ? 'Cambiar traducción · Inglés'
                                : 'Cambiar traducción · Español'}
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isLoadingTts || isTranslating}
                          onClick={() =>
                            void handleToggleSpeakMessage(
                              selectedMessage,
                              displayedBody,
                              activeLang,
                            )
                          }
                          aria-label={
                            isSpeaking
                              ? 'Detener lectura por voz'
                              : activeLang === 'en'
                                ? 'Escuchar mensaje en inglés'
                                : 'Escuchar mensaje en español'
                          }
                          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
                            isSpeaking
                              ? 'text-slate-950 bg-emerald-400 hover:bg-emerald-300'
                              : 'text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300'
                          } disabled:opacity-60`}
                        >
                          {isLoadingTts ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              Preparando voz...
                            </>
                          ) : isSpeaking ? (
                            <>
                              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              Detener voz ({activeLang === 'en' ? 'Inglés' : 'Español'})
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                              {activeLang === 'en'
                                ? 'Escuchar mensaje (Inglés)'
                                : 'Escuchar mensaje (Español)'}
                            </>
                          )}
                        </button>
                      </div>

                      {voiceTranslateError && (
                        <p role="alert" className="text-xs text-rose-400">
                          {voiceTranslateError}
                        </p>
                      )}

                      <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                        {displayedBody}
                      </div>
                    </div>

                    {/* Message Attachments */}
                    {selectedMessage.attachments &&
                      selectedMessage.attachments.length > 0 && (
                        <div className="pt-4 border-t border-slate-800 space-y-3">
                          <p className="text-xs font-semibold text-slate-300">
                            Archivos adjuntos ({selectedMessage.attachments.length})
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {selectedMessage.attachments.map((att) => (
                              <div
                                key={att.id}
                                className="rounded-md border border-slate-800 bg-slate-900/75 p-3 space-y-2"
                              >
                                {att.kind === 'image' && (
                                  <img
                                    src={att.dataUrl}
                                    alt={att.name}
                                    className="w-full max-h-48 object-cover rounded border border-slate-800"
                                  />
                                )}
                                {att.kind === 'video' && (
                                  <video
                                    src={att.dataUrl}
                                    controls
                                    className="w-full max-h-48 rounded border border-slate-800 bg-black"
                                  />
                                )}
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="inline-flex items-center gap-1.5 text-slate-200 truncate">
                                    <FileText className="h-3.5 w-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
                                    <span className="truncate">{att.name}</span>
                                  </span>
                                  <a
                                    href={att.dataUrl}
                                    download={att.name}
                                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 shrink-0"
                                  >
                                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                    Descargar
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {/* Línea de respuesta situada junto al usuario/correo que mandó el mensaje + línea para Asunto opcional */}
                    {(() => {
                      const replyTarget =
                        selectedMessage.folder === 'sent'
                          ? selectedMessage.toEmail
                          : selectedMessage.fromEmail;

                      return (
                        <form
                          onSubmit={(e) => void handleSendQuickReply(e, replyTarget)}
                          className="mt-auto pt-5 border-t border-slate-800 space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                            <div className="sm:col-span-6">
                              <p className="text-xs font-semibold text-slate-300 mb-1">
                                Enviar mensaje a (usuario o correo):
                              </p>
                              <div className="rounded-md border border-slate-800 bg-slate-900/65 px-3 py-2 text-xs sm:text-sm font-mono text-cyan-300 truncate">
                                {replyTarget}
                              </div>
                            </div>

                            <div className="sm:col-span-6">
                              <label
                                htmlFor="quick-reply-subject"
                                className="block text-xs font-semibold text-slate-300 mb-1"
                              >
                                Asunto del mensaje (opcional):
                              </label>
                              <input
                                id="quick-reply-subject"
                                type="text"
                                maxLength={160}
                                value={replySubject}
                                onChange={(e) => setReplySubject(e.target.value)}
                                placeholder="Por si acaso quieres escribir el asunto..."
                                className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                              />
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="quick-reply-body"
                              className="sr-only"
                            >
                              Mensaje para {replyTarget}
                            </label>
                            <textarea
                              id="quick-reply-body"
                              rows={3}
                              value={replyBody}
                              onChange={(e) => {
                                setReplyBody(e.target.value);
                                setQuickReplyError(null);
                              }}
                              placeholder={`Escribe un mensaje para ${replyTarget}...`}
                              className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                            />
                          </div>

                          {quickReplyError && (
                            <p role="alert" className="text-xs text-rose-400">
                              {quickReplyError}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openComposeTo(replyTarget, replySubject)}
                              className="text-xs font-medium text-cyan-300 hover:text-cyan-200 underline underline-offset-4"
                            >
                              Abrir con archivos, fotos o videos adjuntos
                            </button>

                            <button
                              type="submit"
                              disabled={sendingQuickReply}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 disabled:opacity-50 rounded-md whitespace-nowrap"
                            >
                              {sendingQuickReply ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  Enviando...
                                </>
                              ) : (
                                <>
                                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                  Enviar mensaje
                                </>
                              )}
                            </button>
                          </div>
                        </form>
                      );
                    })()}
                  </div>
                  );
                })() : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 space-y-5">
                    <MsnNeonEnvelopeLogo size="lg" />
                    <div className="max-w-md space-y-2">
                      <h2 className="text-base sm:text-lg font-semibold text-[#07ffff] tracking-wide">
                        Carpeta de correo MSN
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                        Los correos que llegan permanecen cerrados en su carpeta. Toca la barra de cualquier mensaje para ver lo que te mandaron, quién te lo envió y responder con asunto opcional.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeView === 'apps' ? (
          <AppGallery
            variant="full"
            accountEmail={account.email}
            apps={apps}
            appBusyId={appBusyId}
            verificationCodes={verificationCodes}
            onVerificationCodeChange={(appId, code) =>
              setVerificationCodes((prev) => ({
                ...prev,
                [appId]: code,
              }))
            }
            onRequestAccess={handleRequestAppAccess}
            onVerifyAccess={handleVerifyAppAccess}
            onOpenLinkedApp={handleOpenLinkedApp}
            onRevokeApp={handleRevokeApp}
            newAppOpen={newAppOpen}
            onToggleNewApp={(open) => {
              setNewAppOpen(open);
              setAppFormError(null);
            }}
            newAppName={newAppName}
            onNewAppNameChange={setNewAppName}
            newAppUrl={newAppUrl}
            onNewAppUrlChange={setNewAppUrl}
            newAppCategory={newAppCategory}
            onNewAppCategoryChange={setNewAppCategory}
            newAppDescription={newAppDescription}
            onNewAppDescriptionChange={setNewAppDescription}
            creatingApp={creatingApp}
            appFormError={appFormError}
            onCreateApp={handleCreateApp}
            activeAccessGrant={activeAccessGrant}
            onDismissAccessGrant={() => setActiveAccessGrant(null)}
          />
        ) : activeView === 'history' ? (
          <div className="max-w-3xl mx-auto bg-slate-950/82 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h1 className="text-base font-semibold text-white">
                  Historial de inicio de sesión
                </h1>
                <p className="text-xs text-slate-400 mt-1">
                  Registro de fecha y hora de accesos y cambios de seguridad en {account.email}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('today')}
                className="text-xs font-medium text-cyan-300 hover:text-cyan-200"
              >
                Volver a mensajes
              </button>
            </div>

            {!account.loginHistory || account.loginHistory.length === 0 ? (
              <p className="text-sm text-slate-400">
                No hay registros de inicio de sesión disponibles aún.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80 text-xs">
                {account.loginHistory.map((entry) => {
                  const dt = new Date(entry.timestamp);
                  const actionLabel =
                    entry.action === 'register'
                      ? 'Creación de cuenta'
                      : entry.action === 'password_reset'
                        ? 'Cambio o restablecimiento de contraseña'
                        : entry.action === 'device_lock_login'
                          ? 'Inicio de sesión con bloqueo de pantalla (PIN / Huella / Rostro)'
                          : entry.action === 'owner_quick_login'
                            ? 'Acceso rápido prioritario del propietario (msn@msn.com)'
                            : 'Inicio de sesión';
                  return (
                    <div
                      key={entry.id}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-semibold text-white">{actionLabel}</p>
                        {entry.userAgent && (
                          <p className="text-slate-400 mt-0.5 truncate max-w-md">
                            {entry.userAgent}
                          </p>
                        )}
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-cyan-300">{dt.toLocaleDateString()}</p>
                        <p className="text-slate-300">{dt.toLocaleTimeString()}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Ajustes del perfil: Foto (galería o cámara), Datos del perfil, y Cambiar Contraseña */
          <div className="space-y-6">
            {/* Profile Photo + Identity Card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-slate-950/80 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-6">
                {/* Foto de perfil (Galería o Cámara) */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-5 border-b border-slate-800 pb-6">
                  <div className="h-24 w-24 rounded-full border-2 border-cyan-400/70 bg-slate-900 overflow-hidden flex items-center justify-center shrink-0">
                    {account.avatarDataUrl ? (
                      <img
                        src={account.avatarDataUrl}
                        alt={account.fullName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xl font-bold text-cyan-300">
                        {getInitials(account.fullName)}
                      </span>
                    )}
                  </div>

                  <div className="space-y-3 flex-1">
                    <div>
                      <h2 className="text-base font-semibold text-white">
                        Foto de perfil
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Elige una foto externa de la galería de tu dispositivo o toma una foto con tu cámara.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md cursor-pointer transition-all">
                        <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        {savingAvatar ? 'Guardando...' : 'Elegir de galería'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => void handleGalleryPhotoUpload(e)}
                          className="sr-only"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleStartCamera()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-100 border border-slate-700 bg-slate-900 hover:bg-slate-800 rounded-md transition-colors"
                      >
                        <Camera className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        Tomar foto
                      </button>

                      <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 bg-slate-900/70 hover:bg-slate-800 rounded-md cursor-pointer">
                        Cámara del dispositivo
                        <input
                          type="file"
                          accept="image/*"
                          capture="user"
                          onChange={(e) => void handleGalleryPhotoUpload(e)}
                          className="sr-only"
                        />
                      </label>

                      {account.avatarDataUrl && (
                        <button
                          type="button"
                          onClick={() => void saveAvatarDataUrl(null)}
                          className="px-3 py-2 text-xs text-rose-300 hover:text-rose-200"
                        >
                          Quitar foto
                        </button>
                      )}
                    </div>

                    {cameraError && (
                      <p className="text-xs text-rose-400">{cameraError}</p>
                    )}
                  </div>
                </div>

                {cameraOpen && (
                  <div className="rounded-md border border-cyan-500/40 bg-slate-900/90 p-4 space-y-3">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full max-w-xs mx-auto rounded-lg border border-slate-700 bg-black"
                    />
                    <div className="flex justify-center gap-3">
                      <button
                        type="button"
                        onClick={handleCaptureCameraPhoto}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        Capturar y guardar foto
                      </button>
                      <button
                        type="button"
                        onClick={stopCameraStream}
                        className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                <h2 className="text-base font-semibold text-white">
                  Identidad registrada en MSN correo digital SXcaner
                </h2>
                <dl className="divide-y divide-slate-800/80 text-sm">
                  <div className="py-3 flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">Correo electrónico</dt>
                    <dd className="font-mono font-semibold text-cyan-300">{account.email}</dd>
                  </div>
                  <div className="py-3 flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">Nombre completo</dt>
                    <dd className="font-medium text-white">{account.fullName}</dd>
                  </div>
                  <div className="py-3 flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">Fecha de nacimiento</dt>
                    <dd className="font-mono tabular-nums text-slate-100">
                      {account.birthDate}
                    </dd>
                  </div>
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <dt className="text-slate-400">CURP</dt>
                    <dd className="flex items-center gap-2 font-mono tabular-nums text-slate-100">
                      <span>{revealCurp ? account.curp : maskedCurp}</span>
                      <button
                        type="button"
                        onClick={() => setRevealCurp((prev) => !prev)}
                        aria-label={revealCurp ? 'Ocultar CURP' : 'Mostrar CURP'}
                        className="text-slate-400 hover:text-white"
                      >
                        {revealCurp ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </dd>
                  </div>
                  <div className="py-3 flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">País de origen</dt>
                    <dd className="text-slate-100">{account.countryOfOrigin}</dd>
                  </div>
                  <div className="py-3 flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">Fecha de creación</dt>
                    <dd className="font-mono tabular-nums text-slate-300">
                      {new Date(account.createdAt).toLocaleString()}
                    </dd>
                  </div>
                </dl>

                {account.email.toLowerCase() === OWNER_EMAIL.toLowerCase() && (
                  <div className="pt-5 border-t border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-cyan-200">
                          Reenvío automático de texto y claves
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Todo mensaje o código enviado a{' '}
                          <span className="font-mono text-slate-200">{OWNER_ALIAS_EMAIL}</span> o{' '}
                          <span className="font-mono text-slate-200">{OWNER_EMAIL}</span> se reenvía automáticamente:
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={testingForwarding}
                        onClick={() => void handleTestOwnerForwarding()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cyan-100 bg-slate-900 hover:bg-slate-800 border border-cyan-500/50 rounded-md disabled:opacity-50 transition-colors"
                      >
                        {testingForwarding ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Probando...
                          </>
                        ) : (
                          <>
                            <Send className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                            Probar reenvío automático
                          </>
                        )}
                      </button>
                    </div>

                    <dl className="divide-y divide-slate-800/70 rounded-md border border-slate-800 bg-slate-900/60 px-3 text-xs">
                      <div className="py-2 flex flex-wrap justify-between gap-2">
                        <dt className="text-slate-400">Correo destino</dt>
                        <dd className="font-mono text-cyan-300">skner18@gmail.com</dd>
                      </div>
                      <div className="py-2 flex flex-wrap justify-between gap-2">
                        <dt className="text-slate-400">WhatsApp</dt>
                        <dd className="font-mono text-emerald-300">
                          +526647576913 · @skMuc_IA_bot
                        </dd>
                      </div>
                      <div className="py-2 flex flex-wrap justify-between gap-2">
                        <dt className="text-slate-400">Telegram</dt>
                        <dd className="font-mono text-cyan-300">@sbx_ai_bot</dd>
                      </div>
                    </dl>

                    {forwardingTestResult && (
                      <p
                        className={`text-xs leading-relaxed ${
                          forwardingTestResult.type === 'success'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {forwardingTestResult.text}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-6">
                {/* Actualizar domicilio y teléfono */}
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-slate-950/80 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-4"
                >
                  <h2 className="text-base font-semibold text-white">
                    Actualizar contacto y domicilio
                  </h2>
                  <div>
                    <label
                      htmlFor="profile-address"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Domicilio
                    </label>
                    <input
                      id="profile-address"
                      type="text"
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="profile-phone"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Número de celular
                    </label>
                    <input
                      id="profile-phone"
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full px-4 py-2.5 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
                  >
                    {savingProfile ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                </form>

                {/* Cambiar contraseña */}
                <div className="bg-slate-950/80 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Cambiar contraseña
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">
                      Solo puedes cambiar tu contraseña confirmando primero tu contraseña actual válida, o solicitando un código a soporte.
                    </p>
                  </div>

                  {!changePasswordTicket ? (
                    <form onSubmit={handleVerifyCurrentPassword} className="space-y-3">
                      <div>
                        <label
                          htmlFor="current-password"
                          className="block text-xs font-medium text-slate-300 mb-1.5"
                        >
                          Contraseña actual con la que accedes
                        </label>
                        <input
                          id="current-password"
                          type="password"
                          value={currentPasswordInput}
                          onChange={(e) => {
                            setCurrentPasswordInput(e.target.value);
                            setPasswordSectionError(null);
                          }}
                          placeholder="Introduce tu contraseña actual"
                          className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                        />
                      </div>

                      {passwordSectionError && (
                        <p className="text-xs text-rose-400">{passwordSectionError}</p>
                      )}

                      <button
                        type="submit"
                        disabled={verifyingCurrentPassword}
                        className="w-full px-4 py-2.5 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
                      >
                        {verifyingCurrentPassword
                          ? 'Verificando contraseña...'
                          : 'Confirmar contraseña actual'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleSaveChangedPassword} className="space-y-3">
                      <p className="text-xs font-medium text-emerald-400 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Contraseña actual verificada. Crea tu nueva contraseña:
                      </p>
                      <div>
                        <label
                          htmlFor="profile-new-password"
                          className="block text-xs font-medium text-slate-300 mb-1"
                        >
                          Nueva contraseña
                        </label>
                        <input
                          id="profile-new-password"
                          type="password"
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          placeholder="Mínimo 8 caracteres, letra y número"
                          className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="profile-confirm-password"
                          className="block text-xs font-medium text-slate-300 mb-1"
                        >
                          Confirmar nueva contraseña
                        </label>
                        <input
                          id="profile-confirm-password"
                          type="password"
                          value={confirmNewPasswordInput}
                          onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                          placeholder="Repite la nueva contraseña"
                          className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
                        />
                      </div>

                      {passwordSectionError && (
                        <p className="text-xs text-rose-400">{passwordSectionError}</p>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setChangePasswordTicket(null);
                            setNewPasswordInput('');
                            setConfirmNewPasswordInput('');
                          }}
                          className="px-3 py-2 text-xs text-slate-300 border border-slate-700 rounded-md hover:bg-slate-900"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={changingPassword}
                          className="flex-1 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md"
                        >
                          {changingPassword
                            ? 'Actualizando...'
                            : 'Guardar nueva contraseña'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Renglón debajo de cambiar contraseña: vinculación con el bloqueo de pantalla del dispositivo */}
                  <div className="pt-4 border-t border-slate-800 space-y-3">
                    <div>
                      <p className="text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
                        <Fingerprint className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                        Realizar contraseña vinculada a la pantalla de bloqueo de tu dispositivo
                      </p>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        Vincula el sistema de bloqueo de tu celular o dispositivo (PIN, huella digital o reconocimiento facial) para acceder de dos maneras: con la contraseña que escribiste al crear tu correo o desbloqueando la pantalla de tu dispositivo.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={deviceLockLabel}
                        onChange={(e) => setDeviceLockLabel(e.target.value)}
                        placeholder="Nombre del dispositivo (ej. Mi celular)"
                        maxLength={60}
                        className="flex-1 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={linkingDeviceLock}
                        onClick={() => void handleLinkDeviceLock()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-cyan-100 bg-slate-900 hover:bg-slate-800 border border-cyan-500/50 hover:border-cyan-400 rounded-md whitespace-nowrap disabled:opacity-50 transition-colors"
                      >
                        {linkingDeviceLock ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Vinculando...
                          </>
                        ) : (
                          <>
                            <Smartphone className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                            Vincular bloqueo (PIN / Huella / Rostro)
                          </>
                        )}
                      </button>
                    </div>

                    {deviceLockStatus && (
                      <p
                        className={`text-xs ${
                          deviceLockStatus.type === 'success'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {deviceLockStatus.text}
                      </p>
                    )}

                    {account.deviceLocks && account.deviceLocks.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-medium text-slate-300">
                          Dispositivos vinculados ({account.deviceLocks.length}):
                        </p>
                        <div className="space-y-1.5">
                          {account.deviceLocks.map((lock) => (
                            <div
                              key={lock.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-100 truncate">
                                  {lock.label}
                                </p>
                                <p className="text-[11px] text-slate-400 font-mono">
                                  Vinculado: {new Date(lock.createdAt).toLocaleDateString()}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={removingDeviceLockId === lock.id}
                                onClick={() => void handleRemoveDeviceLock(lock.id)}
                                className="text-[11px] font-medium text-rose-400 hover:text-rose-300 shrink-0 disabled:opacity-50"
                              >
                                {removingDeviceLockId === lock.id ? 'Quitando...' : 'Quitar'}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Enlace azul a soportemsn@msndigital.com abajo */}
                  <div className="pt-3 border-t border-slate-800 space-y-1">
                    <p className="text-xs text-slate-400">
                      ¿Olvidaste tu contraseña actual? Envía un mensaje con tu CURP a soporte:
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryConfig({ step: 'compose', reply: null });
                        setActiveView('recovery');
                      }}
                      className="text-xs font-mono font-semibold text-blue-400 hover:text-blue-300 underline underline-offset-4 transition-colors"
                    >
                      {SUPPORT_EMAIL}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {isOwnerAccountEmail(account.email) && (
              <section
                id="apps-ecosistema"
                className="bg-slate-950/80 backdrop-blur-md border border-cyan-500/35 rounded-lg p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-semibold text-white">
                      Aplicaciones integradas al iniciar sesión
                    </h2>
                    <p className="text-xs text-slate-400">
                      Visible solo en la cuenta del propietario ({OWNER_EMAIL} / {OWNER_ALIAS_EMAIL} · sincronizada con {OWNER_GOOGLE_EMAIL}).
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-cyan-300">
                    Gestión · MSN es la llave
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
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
            )}
          </div>
        )}
      </main>

      {/* Notificaciones flotantes de nuevo correo entrante en tiempo real */}
      <aside
        aria-live="polite"
        aria-label="Alertas de correo entrante en tiempo real"
        className="fixed top-20 right-4 sm:right-6 z-50 flex flex-col gap-3 pointer-events-none max-w-sm sm:max-w-md w-full"
      >
        {realtimeAlerts.map((alert) => (
          <div
            key={alert.alertId}
            role="status"
            className="pointer-events-auto rounded-xl border-2 border-cyan-400 bg-slate-950/95 p-4 shadow-[0_0_28px_rgba(7,255,255,0.45)] backdrop-blur-md transition-all duration-300 animate-in fade-in slide-in-from-top-4"
          >
            <div className="flex items-start gap-3">
              {/* Tarjeta de correo azul neón con letras MSN en medio y radar ping */}
              <div className="relative shrink-0 pt-0.5">
                <MsnNeonEnvelopeLogo size="sm" />
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-cyan-500 shadow-[0_0_8px_#07ffff]" />
                </span>
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider text-cyan-300 uppercase">
                    <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
                    Nuevo correo entrante
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">
                    {alert.receivedAt.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>

                <p className="text-xs font-semibold text-white truncate">
                  De:{' '}
                  <span className="text-cyan-200">
                    {alert.message.fromName
                      ? `${alert.message.fromName} (${alert.message.fromEmail})`
                      : alert.message.fromEmail}
                  </span>
                </p>

                <p className="text-xs font-medium text-slate-200 truncate">
                  Asunto:{' '}
                  <span className="text-slate-100 font-semibold">
                    {alert.message.subject || '(Sin asunto)'}
                  </span>
                </p>

                <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed bg-slate-900/70 p-2 rounded border border-slate-800">
                  {alert.message.body || '(Mensaje sin contenido de texto)'}
                </p>

                <div className="mt-2.5 flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleOpenAlertMessage(alert.message, alert.alertId)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-cyan-400/80 bg-cyan-950/90 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-900 hover:text-white hover:border-cyan-300 shadow-[0_0_14px_rgba(7,255,255,0.3)] transition-all"
                  >
                    <Mail className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                    Ver correo ahora
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDismissAlert(alert.alertId)}
                    className="rounded px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Descartar
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleDismissAlert(alert.alertId)}
                aria-label="Cerrar notificación de correo"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </aside>

      <SystemInfoModal
        isOpen={systemInfoModalOpen}
        onClose={() => setSystemInfoModalOpen(false)}
        isOwner={isOwnerAccountEmail(account.email)}
      />
    </div>
  );
}

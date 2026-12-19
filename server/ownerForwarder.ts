import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  OWNER_ALIAS_EMAIL,
  OWNER_EMAIL,
} from '../src/shared/msndigital.ts';
import type { MailMessage } from '../src/shared/msndigital.ts';

export const FORWARD_TARGET_EMAIL =
  process.env.FORWARD_TARGET_EMAIL?.trim() || 'skner18@gmail.com';
export const FORWARD_WHATSAPP_PHONE =
  process.env.FORWARD_WHATSAPP_PHONE?.trim() || '+526647576913';
export const FORWARD_WHATSAPP_BOT =
  process.env.FORWARD_WHATSAPP_BOT?.trim() || '@skMuc_IA_bot';
export const FORWARD_TELEGRAM_BOT =
  process.env.FORWARD_TELEGRAM_BOT?.trim() || '@sbx_ai_bot';

export interface ForwardChannelOutcome {
  channel: 'email' | 'whatsapp' | 'telegram' | 'webhook';
  target: string;
  sent: boolean;
  provider: string;
  detail: string;
}

export interface ForwardDispatchSummary {
  triggered: boolean;
  intendedRecipient: string;
  extractedCode: string | null;
  outcomes: ForwardChannelOutcome[];
}

let cachedSmtpTransporter: Transporter | null = null;
let cachedSmtpSignature = '';
let cachedTelegramChatId: string | null = null;

export function isOwnerInboxTarget(address: string): boolean {
  const normalized = address.trim().toLowerCase();
  return (
    normalized === OWNER_EMAIL.toLowerCase() ||
    normalized === OWNER_ALIAS_EMAIL.toLowerCase()
  );
}

export function extractVerificationOrKey(
  message: Pick<MailMessage, 'subject' | 'body' | 'verificationCode' | 'recoveryHexCode'>,
): string | null {
  if (message.verificationCode && message.verificationCode.trim()) {
    return message.verificationCode.trim();
  }
  if (message.recoveryHexCode && message.recoveryHexCode.trim()) {
    return message.recoveryHexCode.trim();
  }

  const combined = `${message.subject}\n${message.body}`;

  // 16-char uppercase hexadecimal recovery key
  const hex16 = combined.match(/\b[0-9A-F]{16}\b/);
  if (hex16) {
    return hex16[0];
  }

  // Explicitly delimited key/code/PIN/OTP/token (e.g. "Clave: 839201" or "Código=ABCD12")
  const explicitDelimitedMatch = combined.match(
    /(?:clave|c[oó]digo|pin|token|otp|key|verificaci[oó]n|acceso)\s*[:=#]\s*([A-Za-z0-9_-]{4,32})/i,
  );
  if (explicitDelimitedMatch && explicitDelimitedMatch[1]) {
    return explicitDelimitedMatch[1];
  }

  // Space-separated code containing at least one digit (avoids false positives like "Acceso temporal")
  const spacedCodeMatch = combined.match(
    /(?:clave|c[oó]digo|pin|token|otp|key|verificaci[oó]n|acceso)\s+([A-Za-z0-9_-]*\d[A-Za-z0-9_-]{3,31})/i,
  );
  if (spacedCodeMatch && spacedCodeMatch[1]) {
    return spacedCodeMatch[1];
  }

  // Standalone 6 to 8 digit verification code
  const numericOtp = combined.match(/\b\d{6,8}\b/);
  if (numericOtp) {
    return numericOtp[0];
  }

  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatForwardPlainText(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
): string {
  const lines: string[] = [
    `Nuevo mensaje en MSNcorreodigital (${intendedRecipient})`,
    `De: ${message.fromName} <${message.fromEmail}>`,
    `Para: ${intendedRecipient} (buzón ${OWNER_EMAIL})`,
    `Asunto: ${message.subject}`,
  ];

  if (extractedCode) {
    lines.push(`Clave / Código detectado: ${extractedCode}`);
  }

  lines.push('', 'Mensaje:', message.body || '(Sin contenido de texto)');

  if (Array.isArray(message.attachments) && message.attachments.length > 0) {
    const names = message.attachments.map((a) => a.name).join(', ');
    lines.push('', `Adjuntos (${message.attachments.length}): ${names}`);
  }

  lines.push('', `Fecha: ${message.createdAt}`);
  return lines.join('\n');
}

function formatForwardHtml(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
): string {
  const safeFrom = `${escapeHtml(message.fromName)} &lt;${escapeHtml(message.fromEmail)}&gt;`;
  const safeTo = escapeHtml(intendedRecipient);
  const safeSubject = escapeHtml(message.subject);
  const safeBody = escapeHtml(message.body || '(Sin contenido de texto)').replace(
    /\n/g,
    '<br />',
  );
  const codeBlock = extractedCode
    ? `<div style="margin:12px 0;padding:12px;border-radius:6px;background:#0f172a;color:#67e8f9;font-family:monospace;font-size:16px;"><strong>Clave / Código:</strong> ${escapeHtml(extractedCode)}</div>`
    : '';
  const attachmentsBlock =
    Array.isArray(message.attachments) && message.attachments.length > 0
      ? `<p style="font-size:12px;color:#475569;">Adjuntos (${message.attachments.length}): ${escapeHtml(
          message.attachments.map((a) => a.name).join(', '),
        )}</p>`
      : '';

  return `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:640px;color:#0f172a;line-height:1.5;">
  <h2 style="margin:0 0 8px;font-size:16px;">Reenvío automático MSNcorreodigital</h2>
  <p style="margin:0 0 4px;font-size:13px;"><strong>Para:</strong> ${safeTo} (${escapeHtml(OWNER_EMAIL)})</p>
  <p style="margin:0 0 4px;font-size:13px;"><strong>De:</strong> ${safeFrom}</p>
  <p style="margin:0 0 12px;font-size:13px;"><strong>Asunto:</strong> ${safeSubject}</p>
  ${codeBlock}
  <div style="padding:12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;font-size:14px;">${safeBody}</div>
  ${attachmentsBlock}
  <p style="margin:12px 0 0;font-size:11px;color:#64748b;">Recibido: ${escapeHtml(message.createdAt)}</p>
</div>`;
}

const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const TELEGRAM_BOT_TOKEN_REGEX = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;

function parseValidHttpUrl(raw?: string): string | null {
  const value = raw?.trim() ?? '';
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function isValidSmtpHost(host: string): boolean {
  const trimmed = host.trim();
  if (!trimmed) return false;
  return HOSTNAME_REGEX.test(trimmed) || IPV4_REGEX.test(trimmed);
}

function isValidTelegramBotToken(token: string): boolean {
  return TELEGRAM_BOT_TOKEN_REGEX.test(token.trim());
}

function getSmtpTransporter(): { transporter: Transporter; from: string } | null {
  const user = process.env.SMTP_USER?.trim() ?? '';
  const pass = process.env.SMTP_PASS?.trim() ?? '';
  const rawHost = process.env.SMTP_HOST?.trim() ?? '';
  const host =
    rawHost || (user.endsWith('@gmail.com') ? 'smtp.gmail.com' : '');

  if (!host || !user || !pass || !isValidSmtpHost(host)) {
    return null;
  }

  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? parsedPort
      : 465;
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === 'true'
      : port === 465;

  const signature = `${host}:${port}:${secure}:${user}`;
  if (!cachedSmtpTransporter || cachedSmtpSignature !== signature) {
    cachedSmtpTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
    cachedSmtpSignature = signature;
  }

  const from =
    process.env.SMTP_FROM?.trim() || `MSNcorreodigital <${user}>`;
  return { transporter: cachedSmtpTransporter, from };
}

async function sendEmailForward(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
  plainText: string,
): Promise<ForwardChannelOutcome> {
  const subjectPrefix = extractedCode
    ? `[MSN Clave ${extractedCode}] `
    : `[MSN → ${intendedRecipient}] `;
  const fullSubject = `${subjectPrefix}${message.subject}`.slice(0, 200);
  const html = formatForwardHtml(message, intendedRecipient, extractedCode);

  // 1. SMTP via Nodemailer (e.g. Gmail SMTP App Password)
  const smtp = getSmtpTransporter();
  if (smtp) {
    try {
      const attachments = Array.isArray(message.attachments)
        ? message.attachments
            .map((att) => {
              const match = /^data:([^;]+);base64,(.+)$/i.exec(att.dataUrl);
              if (!match) return null;
              return {
                filename: att.name,
                content: Buffer.from(match[2], 'base64'),
                contentType: att.mimeType || match[1],
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
        : [];

      await smtp.transporter.sendMail({
        from: smtp.from,
        to: FORWARD_TARGET_EMAIL,
        subject: fullSubject,
        text: plainText,
        html,
        attachments,
      });

      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: true,
        provider: 'smtp',
        detail: `Reenviado por SMTP a ${FORWARD_TARGET_EMAIL}.`,
      };
    } catch (error) {
      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: false,
        provider: 'smtp',
        detail:
          error instanceof Error ? error.message : 'Error al enviar por SMTP.',
      };
    }
  }

  // 2. Resend HTTPS API
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const from =
        process.env.RESEND_FROM?.trim() ||
        'MSNcorreodigital <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [FORWARD_TARGET_EMAIL],
          subject: fullSubject,
          text: plainText,
          html,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          channel: 'email',
          target: FORWARD_TARGET_EMAIL,
          sent: false,
          provider: 'resend',
          detail: `Resend HTTP ${res.status}: ${errBody.slice(0, 160)}`,
        };
      }
      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: true,
        provider: 'resend',
        detail: `Reenviado por Resend a ${FORWARD_TARGET_EMAIL}.`,
      };
    } catch (error) {
      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: false,
        provider: 'resend',
        detail:
          error instanceof Error ? error.message : 'Error al enviar por Resend.',
      };
    }
  }

  // 3. Dedicated Email Forward Webhook (Apps Script / Zapier / Make)
  const rawEmailWebhook = process.env.FORWARD_EMAIL_WEBHOOK_URL?.trim() ?? '';
  const emailWebhook = parseValidHttpUrl(rawEmailWebhook);
  if (emailWebhook) {
    try {
      const res = await fetch(emailWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: FORWARD_TARGET_EMAIL,
          intendedRecipient,
          fromEmail: message.fromEmail,
          fromName: message.fromName,
          subject: fullSubject,
          body: message.body,
          extractedCode,
          text: plainText,
          html,
          createdAt: message.createdAt,
        }),
        signal: AbortSignal.timeout(8000),
      });
      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: res.ok,
        provider: 'email_webhook',
        detail: res.ok
          ? `Enviado al webhook de correo hacia ${FORWARD_TARGET_EMAIL}.`
          : `Webhook HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        channel: 'email',
        target: FORWARD_TARGET_EMAIL,
        sent: false,
        provider: 'email_webhook',
        detail:
          error instanceof Error ? error.message : 'Error en webhook de correo.',
      };
    }
  }

  const rawSmtpHost = process.env.SMTP_HOST?.trim() ?? '';
  const issues: string[] = [];
  if (rawSmtpHost && !isValidSmtpHost(rawSmtpHost)) {
    issues.push('SMTP_HOST no es un dominio válido (ej. smtp.gmail.com)');
  }
  if (rawEmailWebhook && !emailWebhook) {
    issues.push('FORWARD_EMAIL_WEBHOOK_URL no es una URL http(s) válida');
  }

  return {
    channel: 'email',
    target: FORWARD_TARGET_EMAIL,
    sent: false,
    provider: 'unconfigured',
    detail:
      issues.length > 0
        ? `Configuración inválida en Secrets: ${issues.join('; ')}.`
        : 'Falta configurar SMTP_USER/SMTP_PASS, RESEND_API_KEY o FORWARD_EMAIL_WEBHOOK_URL en Secrets.',
  };
}

async function resolveTelegramChatId(
  botToken: string,
): Promise<{ chatId: string | null; authError: boolean }> {
  const configured = process.env.TELEGRAM_CHAT_ID?.trim();
  if (configured) return { chatId: configured, authError: false };
  if (cachedTelegramChatId) return { chatId: cachedTelegramChatId, authError: false };

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getUpdates?limit=25`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (res.status === 401 || res.status === 404) {
      return { chatId: null, authError: true };
    }
    if (!res.ok) return { chatId: null, authError: false };
    const data = (await res.json()) as {
      ok?: boolean;
      result?: Array<{
        message?: { chat?: { id?: number | string } };
        channel_post?: { chat?: { id?: number | string } };
      }>;
    };
    const updates = Array.isArray(data.result) ? data.result : [];
    for (let i = updates.length - 1; i >= 0; i -= 1) {
      const chatId =
        updates[i]?.message?.chat?.id ?? updates[i]?.channel_post?.chat?.id;
      if (chatId !== undefined && chatId !== null) {
        cachedTelegramChatId = String(chatId);
        return { chatId: cachedTelegramChatId, authError: false };
      }
    }
  } catch {
    return { chatId: null, authError: false };
  }

  return { chatId: null, authError: false };
}

async function sendTelegramForward(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
  plainText: string,
): Promise<ForwardChannelOutcome> {
  const rawBotToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const hasValidBotToken = Boolean(rawBotToken && isValidTelegramBotToken(rawBotToken));
  if (hasValidBotToken) {
    const { chatId, authError } = await resolveTelegramChatId(rawBotToken);
    if (authError) {
      return {
        channel: 'telegram',
        target: FORWARD_TELEGRAM_BOT,
        sent: false,
        provider: 'unconfigured',
        detail: `TELEGRAM_BOT_TOKEN fue rechazado por Telegram (401/404). Genera o verifica el token de ${FORWARD_TELEGRAM_BOT} en @BotFather y actualízalo en Settings > Secrets.`,
      };
    }
    if (!chatId) {
      return {
        channel: 'telegram',
        target: FORWARD_TELEGRAM_BOT,
        sent: false,
        provider: 'telegram_bot_api',
        detail: `Configura TELEGRAM_CHAT_ID o envía /start a ${FORWARD_TELEGRAM_BOT} para detectar el chat.`,
      };
    }

    try {
      const res = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(rawBotToken)}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: plainText.slice(0, 4096),
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) {
        if (res.status === 401 || res.status === 404) {
          return {
            channel: 'telegram',
            target: FORWARD_TELEGRAM_BOT,
            sent: false,
            provider: 'unconfigured',
            detail: `TELEGRAM_BOT_TOKEN inválido o revocado (HTTP ${res.status}). Actualízalo en Settings > Secrets desde @BotFather.`,
          };
        }
        const errBody = await res.text().catch(() => '');
        return {
          channel: 'telegram',
          target: FORWARD_TELEGRAM_BOT,
          sent: false,
          provider: 'telegram_bot_api',
          detail: `Telegram HTTP ${res.status}: ${errBody.slice(0, 160)}`,
        };
      }
      return {
        channel: 'telegram',
        target: `${FORWARD_TELEGRAM_BOT} (chat ${chatId})`,
        sent: true,
        provider: 'telegram_bot_api',
        detail: `Enviado por ${FORWARD_TELEGRAM_BOT}.`,
      };
    } catch (error) {
      return {
        channel: 'telegram',
        target: FORWARD_TELEGRAM_BOT,
        sent: false,
        provider: 'telegram_bot_api',
        detail:
          error instanceof Error ? error.message : 'Error al enviar por Telegram.',
      };
    }
  }

  const rawTelegramWebhook = process.env.TELEGRAM_WEBHOOK_URL?.trim() ?? '';
  const telegramWebhook = parseValidHttpUrl(rawTelegramWebhook);
  if (telegramWebhook) {
    try {
      const res = await fetch(telegramWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot: FORWARD_TELEGRAM_BOT,
          phone: FORWARD_WHATSAPP_PHONE,
          intendedRecipient,
          fromEmail: message.fromEmail,
          fromName: message.fromName,
          subject: message.subject,
          body: message.body,
          extractedCode,
          text: plainText,
          createdAt: message.createdAt,
        }),
        signal: AbortSignal.timeout(8000),
      });
      return {
        channel: 'telegram',
        target: FORWARD_TELEGRAM_BOT,
        sent: res.ok,
        provider: 'telegram_webhook',
        detail: res.ok
          ? `Enviado al webhook de ${FORWARD_TELEGRAM_BOT}.`
          : `Webhook HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        channel: 'telegram',
        target: FORWARD_TELEGRAM_BOT,
        sent: false,
        provider: 'telegram_webhook',
        detail:
          error instanceof Error ? error.message : 'Error en webhook de Telegram.',
      };
    }
  }

  const issues: string[] = [];
  if (rawBotToken && !hasValidBotToken) {
    issues.push(
      'TELEGRAM_BOT_TOKEN no tiene formato válido (debe venir de @BotFather, ej. 123456789:AA...)',
    );
  }
  if (rawTelegramWebhook && !telegramWebhook) {
    issues.push('TELEGRAM_WEBHOOK_URL no es una URL http(s) válida');
  }

  return {
    channel: 'telegram',
    target: FORWARD_TELEGRAM_BOT,
    sent: false,
    provider: 'unconfigured',
    detail:
      issues.length > 0
        ? `Configuración inválida en Secrets: ${issues.join('; ')}.`
        : `Falta configurar TELEGRAM_BOT_TOKEN (y TELEGRAM_CHAT_ID) o TELEGRAM_WEBHOOK_URL para ${FORWARD_TELEGRAM_BOT}.`,
  };
}

async function sendWhatsAppForward(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
  plainText: string,
): Promise<ForwardChannelOutcome> {
  const digitsOnlyPhone = FORWARD_WHATSAPP_PHONE.replace(/\D/g, '');
  const targetLabel = `${FORWARD_WHATSAPP_PHONE} (${FORWARD_WHATSAPP_BOT})`;

  // 1. Custom WhatsApp / @skMuc_IA_bot Webhook
  const rawWhatsappWebhook = process.env.WHATSAPP_WEBHOOK_URL?.trim() ?? '';
  const whatsappWebhook = parseValidHttpUrl(rawWhatsappWebhook);
  if (whatsappWebhook) {
    try {
      const res = await fetch(whatsappWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: FORWARD_WHATSAPP_PHONE,
          phoneDigits: digitsOnlyPhone,
          bot: FORWARD_WHATSAPP_BOT,
          intendedRecipient,
          fromEmail: message.fromEmail,
          fromName: message.fromName,
          subject: message.subject,
          body: message.body,
          extractedCode,
          text: plainText,
          createdAt: message.createdAt,
        }),
        signal: AbortSignal.timeout(8000),
      });
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: res.ok,
        provider: 'whatsapp_webhook',
        detail: res.ok
          ? `Enviado a ${targetLabel}.`
          : `Webhook WhatsApp HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: false,
        provider: 'whatsapp_webhook',
        detail:
          error instanceof Error ? error.message : 'Error en webhook de WhatsApp.',
      };
    }
  }

  // 2. Meta WhatsApp Cloud API
  const waToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (waToken && waPhoneId) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: digitsOnlyPhone,
            type: 'text',
            text: { body: plainText.slice(0, 4096) },
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          channel: 'whatsapp',
          target: targetLabel,
          sent: false,
          provider: 'whatsapp_cloud',
          detail: `Meta WhatsApp HTTP ${res.status}: ${errBody.slice(0, 160)}`,
        };
      }
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: true,
        provider: 'whatsapp_cloud',
        detail: `Enviado por WhatsApp Cloud API a ${targetLabel}.`,
      };
    } catch (error) {
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: false,
        provider: 'whatsapp_cloud',
        detail:
          error instanceof Error ? error.message : 'Error en WhatsApp Cloud API.',
      };
    }
  }

  // 3. Twilio WhatsApp API
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const form = new URLSearchParams({
        To: FORWARD_WHATSAPP_PHONE.startsWith('whatsapp:')
          ? FORWARD_WHATSAPP_PHONE
          : `whatsapp:${FORWARD_WHATSAPP_PHONE}`,
        From: twilioFrom.startsWith('whatsapp:')
          ? twilioFrom
          : `whatsapp:${twilioFrom}`,
        Body: plainText.slice(0, 1600),
      });
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          channel: 'whatsapp',
          target: targetLabel,
          sent: false,
          provider: 'twilio_whatsapp',
          detail: `Twilio HTTP ${res.status}: ${errBody.slice(0, 160)}`,
        };
      }
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: true,
        provider: 'twilio_whatsapp',
        detail: `Enviado por Twilio WhatsApp a ${targetLabel}.`,
      };
    } catch (error) {
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: false,
        provider: 'twilio_whatsapp',
        detail:
          error instanceof Error ? error.message : 'Error en Twilio WhatsApp.',
      };
    }
  }

  // 4. CallMeBot WhatsApp API
  const callMeBotKey = process.env.CALLMEBOT_API_KEY?.trim();
  if (callMeBotKey) {
    try {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(
        digitsOnlyPhone,
      )}&text=${encodeURIComponent(plainText.slice(0, 1800))}&apikey=${encodeURIComponent(
        callMeBotKey,
      )}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: res.ok,
        provider: 'callmebot',
        detail: res.ok
          ? `Enviado por CallMeBot a ${targetLabel}.`
          : `CallMeBot HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        channel: 'whatsapp',
        target: targetLabel,
        sent: false,
        provider: 'callmebot',
        detail:
          error instanceof Error ? error.message : 'Error en CallMeBot WhatsApp.',
      };
    }
  }

  return {
    channel: 'whatsapp',
    target: targetLabel,
    sent: false,
    provider: 'unconfigured',
    detail:
      rawWhatsappWebhook && !whatsappWebhook
        ? 'Configuración inválida en Secrets: WHATSAPP_WEBHOOK_URL no es una URL http(s) válida.'
        : 'Falta configurar WHATSAPP_WEBHOOK_URL, WHATSAPP_CLOUD_TOKEN/WHATSAPP_PHONE_NUMBER_ID, Twilio o CALLMEBOT_API_KEY en Secrets.',
  };
}

async function sendUnifiedWebhookForward(
  message: MailMessage,
  intendedRecipient: string,
  extractedCode: string | null,
  plainText: string,
): Promise<ForwardChannelOutcome | null> {
  const rawWebhookUrl = process.env.FORWARD_WEBHOOK_URL?.trim() ?? '';
  if (!rawWebhookUrl) return null;

  const webhookUrl = parseValidHttpUrl(rawWebhookUrl);
  if (!webhookUrl) {
    return {
      channel: 'webhook',
      target: 'FORWARD_WEBHOOK_URL',
      sent: false,
      provider: 'unconfigured',
      detail:
        'Configuración inválida en Secrets: FORWARD_WEBHOOK_URL no es una URL http(s) válida.',
    };
  }

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'msndigital.owner_message_received',
        intendedRecipient,
        ownerInbox: OWNER_EMAIL,
        destinations: {
          email: FORWARD_TARGET_EMAIL,
          whatsappPhone: FORWARD_WHATSAPP_PHONE,
          whatsappBot: FORWARD_WHATSAPP_BOT,
          telegramBot: FORWARD_TELEGRAM_BOT,
        },
        message: {
          id: message.id,
          fromEmail: message.fromEmail,
          fromName: message.fromName,
          toEmail: message.toEmail,
          subject: message.subject,
          body: message.body,
          extractedCode,
          text: plainText,
          createdAt: message.createdAt,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return {
      channel: 'webhook',
      target: webhookUrl,
      sent: res.ok,
      provider: 'forward_webhook',
      detail: res.ok
        ? 'Enviado al webhook unificado.'
        : `Webhook HTTP ${res.status}`,
    };
  } catch (error) {
    return {
      channel: 'webhook',
      target: webhookUrl,
      sent: false,
      provider: 'forward_webhook',
      detail:
        error instanceof Error ? error.message : 'Error en webhook unificado.',
    };
  }
}

export function getOwnerForwardingConfiguration() {
  const emailConfigured = Boolean(
    getSmtpTransporter() ||
      process.env.RESEND_API_KEY?.trim() ||
      parseValidHttpUrl(process.env.FORWARD_EMAIL_WEBHOOK_URL),
  );
  const whatsappConfigured = Boolean(
    parseValidHttpUrl(process.env.WHATSAPP_WEBHOOK_URL) ||
      (process.env.WHATSAPP_CLOUD_TOKEN?.trim() &&
        process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()) ||
      (process.env.TWILIO_ACCOUNT_SID?.trim() &&
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        process.env.TWILIO_WHATSAPP_FROM?.trim()) ||
      process.env.CALLMEBOT_API_KEY?.trim(),
  );
  const telegramConfigured = Boolean(
    isValidTelegramBotToken(process.env.TELEGRAM_BOT_TOKEN ?? '') ||
      parseValidHttpUrl(process.env.TELEGRAM_WEBHOOK_URL),
  );
  const webhookConfigured = Boolean(
    parseValidHttpUrl(process.env.FORWARD_WEBHOOK_URL),
  );

  return {
    triggers: [OWNER_ALIAS_EMAIL, OWNER_EMAIL],
    destinations: {
      email: FORWARD_TARGET_EMAIL,
      whatsappPhone: FORWARD_WHATSAPP_PHONE,
      whatsappBot: FORWARD_WHATSAPP_BOT,
      telegramBot: FORWARD_TELEGRAM_BOT,
    },
    channels: {
      emailConfigured,
      whatsappConfigured,
      telegramConfigured,
      webhookConfigured,
    },
  };
}

export async function forwardOwnerIncomingMessage(
  message: MailMessage,
  intendedRecipient: string = message.toEmail,
): Promise<ForwardDispatchSummary> {
  const effectiveTarget = intendedRecipient || message.toEmail;
  if (
    !isOwnerInboxTarget(effectiveTarget) &&
    !isOwnerInboxTarget(message.toEmail)
  ) {
    return {
      triggered: false,
      intendedRecipient: effectiveTarget,
      extractedCode: null,
      outcomes: [],
    };
  }

  const extractedCode = extractVerificationOrKey(message);
  const plainText = formatForwardPlainText(
    message,
    effectiveTarget,
    extractedCode,
  );

  const [emailOutcome, whatsappOutcome, telegramOutcome, webhookOutcome] =
    await Promise.all([
      sendEmailForward(message, effectiveTarget, extractedCode, plainText),
      sendWhatsAppForward(message, effectiveTarget, extractedCode, plainText),
      sendTelegramForward(message, effectiveTarget, extractedCode, plainText),
      sendUnifiedWebhookForward(message, effectiveTarget, extractedCode, plainText),
    ]);

  const outcomes = [
    emailOutcome,
    whatsappOutcome,
    telegramOutcome,
    ...(webhookOutcome ? [webhookOutcome] : []),
  ];

  for (const outcome of outcomes) {
    if (!outcome.sent && outcome.provider !== 'unconfigured') {
      console.warn(
        `[owner-forward] ${outcome.channel} (${outcome.provider}) failed:`,
        outcome.detail,
      );
    }
  }

  return {
    triggered: true,
    intendedRecipient: effectiveTarget,
    extractedCode,
    outcomes,
  };
}

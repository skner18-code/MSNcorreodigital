import { GoogleGenAI, Type } from '@google/genai';
import type { Part } from '@google/genai';
import {
  AI_INFO_EMAIL,
  SUPPORT_EMAIL,
  SYSTEM_EMAIL,
} from '../src/shared/msndigital.ts';
import type { MailAttachment } from '../src/shared/msndigital.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateSupportRecoveryEmail(params: {
  fullName: string;
  accountEmail: string;
  curp: string;
  hexCode: string;
  userMessage: string;
}): Promise<{ subject: string; body: string }> {
  const ai = getGeminiClient();
  const prompt = `Redacta la respuesta oficial por correo electrónico de ${SUPPORT_EMAIL} para el usuario ${params.fullName} (${params.accountEmail}).
El usuario escribió: "${params.userMessage}" y su CURP (${params.curp}) fue validada correctamente en el sistema.
Debes incluir exactamente el código hexadecimal de 16 dígitos: ${params.hexCode}.
Indica claramente en español que su CURP ha sido verificada con éxito, muestra el código hexadecimal de 16 dígitos (${params.hexCode}) e indícale que copie ese código y haga clic en el botón "Acceder a cambiar contraseña" para pegarlo, validar el código y crear su nueva contraseña.
Responde únicamente con el cuerpo del correo en texto claro (sin asunto ni encabezados markdown).`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Eres el agente oficial de soporte automatizado de MSNcorreodigital (soportemsn@msndigital.com). Respondes en español claro, cordial y preciso. Nunca alteres ni inventes el código hexadecimal proporcionado.',
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('La IA de soporte no devolvió contenido.');
  }

  return {
    subject: 'CURP validada — Código de recuperación de 16 dígitos',
    body: text.includes(params.hexCode)
      ? text
      : `${text}\n\nCódigo hexadecimal de 16 dígitos: ${params.hexCode}`,
  };
}

export async function generateSupportGuidanceEmail(params: {
  fullName: string;
  accountEmail: string;
  userMessage: string;
  reason: 'missing_or_invalid_curp' | 'general_support';
}): Promise<{ subject: string; body: string }> {
  const ai = getGeminiClient();
  const contextLine =
    params.reason === 'missing_or_invalid_curp'
      ? 'El usuario solicitó ayuda o recuperación de contraseña pero no incluyó una CURP válida coincidente con su cuenta. Pídele amablemente que responda indicando "Olvidé mi contraseña" junto con su CURP exacta de 18 caracteres registrada.'
      : 'El usuario envió una consulta general a soporte. Respóndele de forma útil y recuérdale que para recuperar su contraseña debe enviar su CURP de 18 caracteres.';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Usuario: ${params.fullName} (${params.accountEmail})\nMensaje recibido: "${params.userMessage}"\nInstrucción: ${contextLine}`,
    config: {
      systemInstruction:
        'Eres el agente de inteligencia artificial de soportemsn@msndigital.com en la plataforma MSNcorreodigital. Responde en español conciso y claro en formato de correo electrónico (solo el cuerpo del mensaje).',
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('La IA de soporte no devolvió respuesta.');
  }

  return {
    subject:
      params.reason === 'missing_or_invalid_curp'
        ? 'Se requiere tu CURP válida para continuar — Soporte MSNcorreodigital'
        : 'Respuesta de Soporte MSNcorreodigital',
    body: text,
  };
}

export async function generateSystemPasswordChangedEmail(params: {
  fullName: string;
  accountEmail: string;
  method: 'recovery' | 'profile';
}): Promise<{ subject: string; body: string }> {
  const ai = getGeminiClient();
  const methodDesc =
    params.method === 'recovery'
      ? 'mediante el código hexadecimal de 16 dígitos de recuperación validado por soporte'
      : 'desde los ajustes de seguridad de su perfil';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Redacta el correo oficial de ${SYSTEM_EMAIL} para ${params.fullName} (${params.accountEmail}) confirmando que su contraseña se restableció correctamente ${methodDesc}. Debe incluir la frase exacta "¡Felicidades! Ya tiene una nueva contraseña" y recordar brevemente que ya puede acceder con seguridad a su cuenta y aplicaciones en MSNcorreodigital. Responde únicamente con el cuerpo del correo en español.`,
    config: {
      systemInstruction:
        'Eres el servicio automatizado de notificaciones de sistema sistemadigital@msndigital.com en MSNcorreodigital. Redacta mensajes claros, breves y en español.',
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('El servicio de notificaciones IA no devolvió respuesta.');
  }

  const hasPhrase = text.toLowerCase().includes('felicidades');
  return {
    subject: '¡Felicidades! Ya tiene una nueva contraseña — MSNcorreodigital',
    body: hasPhrase ? text : `¡Felicidades! Ya tiene una nueva contraseña.\n\n${text}`,
  };
}

export async function generateAiAssistantReply(params: {
  senderName: string;
  senderEmail: string;
  recipientEmail: string;
  subject: string;
  body: string;
  attachments?: MailAttachment[];
}): Promise<{ subject: string; body: string; fromName: string }> {
  const ai = getGeminiClient();

  const parts: Part[] = [];

  if (Array.isArray(params.attachments)) {
    for (const att of params.attachments) {
      if (att.kind === 'image') {
        const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(att.dataUrl);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          });
        }
      }
    }
  }

  const nonImageSummary =
    params.attachments && params.attachments.length > 0
      ? `\nArchivos adjuntos recibidos: ${params.attachments
          .map((a) => `${a.name} (${a.mimeType})`)
          .join(', ')}`
      : '';

  parts.push({
    text: `Correo recibido de ${params.senderName} (${params.senderEmail}) para ${params.recipientEmail}.\nAsunto: ${params.subject}\nMensaje:\n${params.body}${nonImageSummary}`,
  });

  const isSystemAddress = params.recipientEmail === SYSTEM_EMAIL;
  const systemInstruction = isSystemAddress
    ? 'Eres sistemadigital@msndigital.com, el asistente automatizado de notificaciones y estado de cuenta de MSNcorreodigital. Responde en español como respuesta de correo electrónico.'
    : `Eres ${AI_INFO_EMAIL}, la inteligencia artificial conversacional e informativa integrada en el correo MSNcorreodigital. Responde preguntas, ayuda en cualquier tema o conversa de forma amable, clara y completa en español como respuesta a un correo electrónico.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction,
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('La inteligencia artificial no devolvió contenido.');
  }

  return {
    subject: params.subject.toLowerCase().startsWith('re:')
      ? params.subject
      : `Re: ${params.subject}`,
    body: text,
    fromName: isSystemAddress
      ? 'Sistema Digital MSNcorreodigital (IA)'
      : 'Información IA MSN',
  };
}

function formatFriendlyAiError(error: unknown, fallback: string): Error {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (raw.includes('GEMINI_API_KEY')) {
    return new Error(raw);
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return new Error(
      'El servicio de traducción o voz está saturado temporalmente. Intenta de nuevo en unos segundos.',
    );
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return new Error(
      'Se alcanzó temporalmente el límite de solicitudes de IA. Intenta de nuevo en un momento.',
    );
  }
  return new Error(raw && !raw.startsWith('{') ? raw : fallback);
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function translateMailContent(params: {
  subject: string;
  body: string;
  targetLang: 'en' | 'es';
}): Promise<{ subject: string; body: string; lang: 'en' | 'es' }> {
  const ai = getGeminiClient();
  const langLabel = params.targetLang === 'en' ? 'English' : 'Spanish';

  let response;
  const buildRequest = (model: string) => ({
    model,
    contents: `Translate the following email subject and body accurately into ${langLabel}.
Preserve all email addresses, URLs, CURP identifiers, verification codes, 16-digit hexadecimal codes, numbers, and paragraph breaks exactly as they appear.
If the text is already in ${langLabel}, return a clean, natural version in ${langLabel}.

Subject:
${params.subject}

Body:
${params.body}`,
    config: {
      systemInstruction: `You are a precise email translator for MSNcorreodigital. Return valid JSON with "subject" and "body" translated into ${langLabel}.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          subject: { type: Type.STRING },
          body: { type: Type.STRING },
        },
        required: ['subject', 'body'],
      },
    },
  });

  try {
    try {
      response = await withTransientRetry(
        () => ai.models.generateContent(buildRequest('gemini-4-hydrogen')),
        1,
      );
    } catch (primaryErr) {
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr ?? '');
      if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
        response = await withTransientRetry(
          () => ai.models.generateContent(buildRequest('gemini-3.1-flash-lite')),
          1,
        );
      } else {
        throw primaryErr;
      }
    }
  } catch (err) {
    throw formatFriendlyAiError(err, 'No se pudo traducir el mensaje en este momento.');
  }

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('No se recibió respuesta del traductor.');
  }

  let parsed: { subject?: unknown; body?: unknown };
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('No se pudo interpretar la traducción generada.');
  }

  const translatedBody =
    typeof parsed.body === 'string' && parsed.body.trim()
      ? parsed.body.trim()
      : '';
  const translatedSubject =
    typeof parsed.subject === 'string' && parsed.subject.trim()
      ? parsed.subject.trim()
      : params.subject;

  if (!translatedBody) {
    throw new Error('El traductor no devolvió texto traducido.');
  }

  return {
    subject: translatedSubject,
    body: translatedBody,
    lang: params.targetLang,
  };
}

export async function generateMailSpeechAudio(params: {
  text: string;
  lang: 'en' | 'es';
}): Promise<{ audioBase64: string; mimeType: string; lang: 'en' | 'es' }> {
  const ai = getGeminiClient();
  const cleanText = params.text.trim().slice(0, 4000);
  if (!cleanText) {
    throw new Error('No hay texto para convertir a voz.');
  }

  let response;
  try {
    response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style:
                    params.lang === 'en'
                      ? 'Clear, natural English narrator reading an email message aloud'
                      : 'Clear, natural Latin American Spanish narrator reading an email message aloud',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      }),
    );
  } catch (err) {
    throw formatFriendlyAiError(err, 'No se pudo generar el audio de voz para este mensaje.');
  }

  const inlinePart = response.candidates?.[0]?.content?.parts?.find(
    (part) => part.inlineData?.data,
  );
  const audioBase64 = inlinePart?.inlineData?.data;
  const mimeType = inlinePart?.inlineData?.mimeType || 'audio/wav';

  if (!audioBase64) {
    throw new Error('No se pudo generar el audio de voz para este mensaje.');
  }

  return {
    audioBase64,
    mimeType,
    lang: params.lang,
  };
}

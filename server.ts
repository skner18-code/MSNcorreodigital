import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { validateTelemetryPayload } from './src/shared/telemetry.ts';
import { createMsndigitalRouter } from './server/msndigitalRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use('/api/msndigital', createMsndigitalRouter());

  async function analyzeWithGemini(telemetry: ReturnType<typeof validateTelemetryPayload>['data']) {
    const ai = getGeminiClient();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analiza esta telemetría numérica y calcula con exactitud matemática: promedio (media aritmética de muestras), maximo, minimo, variacion (maximo - minimo), desviacion_respecto_nominal (promedio - frecuencia_hz), estado ("Nominal" si la variación es <= 1% de frecuencia_hz y desviación <= 0.5%; "Drifting" si es moderada; "Critical" si supera 2% de variación o muestra un pico atípico severo) y una conclusion_logica concisa basada exclusivamente en los datos observados. Datos: ${JSON.stringify(telemetry)}`,
      config: {
        systemInstruction:
          'Eres un algoritmo de análisis lógico de telemetría científica. Responde exclusivamente con datos verificables derivados de los números recibidos, sin inventar métricas ni contexto externo.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            promedio: { type: Type.NUMBER },
            maximo: { type: Type.NUMBER },
            minimo: { type: Type.NUMBER },
            variacion: { type: Type.NUMBER },
            desviacion_respecto_nominal: { type: Type.NUMBER },
            estado: {
              type: Type.STRING,
              enum: ['Nominal', 'Drifting', 'Critical'],
            },
            conclusion_logica: { type: Type.STRING },
          },
          required: [
            'promedio',
            'maximo',
            'minimo',
            'variacion',
            'desviacion_respecto_nominal',
            'estado',
            'conclusion_logica',
          ],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Gemini API returned an empty response.');
    }

    return JSON.parse(rawText);
  }

  app.post('/api/analyze-telemetry', async (req, res) => {
    const validation = validateTelemetryPayload(req.body);
    if (!validation.valid || !validation.data) {
      res.status(400).json({
        error: 'Telemetry payload failed structural validation.',
        issues: validation.issues,
      });
      return;
    }

    const telemetry = validation.data;

    try {
      const analysis = await analyzeWithGemini(telemetry);
      res.json({
        analysis,
        telemetry,
        analyzedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unexpected error while analyzing telemetry.';
      const statusCode = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('empty response')
          ? 502
          : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/analyze', async (req, res) => {
    const validation = validateTelemetryPayload(req.body);
    if (!validation.valid || !validation.data) {
      res.status(400).json({
        error: 'Telemetry payload failed structural validation.',
        issues: validation.issues,
      });
      return;
    }

    const telemetry = validation.data;

    try {
      const analysis = await analyzeWithGemini(telemetry);
      res.json({
        ...analysis,
        rango: analysis.variacion,
        conclusion: analysis.conclusion_logica,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unexpected error while analyzing telemetry.';
      const statusCode = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('empty response')
          ? 502
          : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Telemetry server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

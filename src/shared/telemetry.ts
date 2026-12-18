export interface TelemetryPayload {
  frecuencia_hz: number;
  constante_phi: number;
  muestras: number[];
  timestamp: string;
}

export interface TelemetryAnalysisResult {
  promedio: number;
  maximo: number;
  minimo: number;
  variacion: number;
  desviacion_respecto_nominal: number;
  estado: 'Nominal' | 'Drifting' | 'Critical';
  conclusion_logica: string;
}

export interface TelemetryValidationIssue {
  field: string;
  message: string;
}

export interface TelemetryValidationResult {
  valid: boolean;
  data: TelemetryPayload | null;
  issues: TelemetryValidationIssue[];
}

export interface TelemetryMetrics {
  count: number;
  mean: number;
  max: number;
  min: number;
  variation: number;
  nominalDelta: number;
}

export interface TelemetryPreset {
  id: string;
  label: string;
  payload: TelemetryPayload | { frecuencia_hz: number; phi: number; muestras: number[] };
}

const ALLOWED_KEYS = new Set([
  'frecuencia_hz',
  'constante_phi',
  'phi',
  'muestras',
  'timestamp',
]);

export function createTelemetryPresets(): TelemetryPreset[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'nominal',
      label: '466.13 Hz Nominal',
      payload: {
        frecuencia_hz: 466.13,
        constante_phi: 1.618,
        muestras: [466.1, 466.2, 466.13, 465.9, 466.4],
        timestamp: now,
      },
    },
    {
      id: 'drift',
      label: 'Harmonic Drift',
      payload: {
        frecuencia_hz: 466.13,
        constante_phi: 1.618,
        muestras: [466.15, 466.48, 466.82, 467.14, 467.55, 467.91, 468.22],
        timestamp: now,
      },
    },
    {
      id: 'spike',
      label: 'Transient Spike',
      payload: {
        frecuencia_hz: 512.0,
        constante_phi: 1.61803,
        muestras: [511.8, 512.1, 511.95, 524.6, 512.05, 511.9, 512.02],
        timestamp: now,
      },
    },
    {
      id: 'compact',
      label: 'Compact (phi)',
      payload: {
        frecuencia_hz: 466.13,
        phi: 1.618,
        muestras: [466.1, 466.2, 466.13, 465.9, 466.4],
      },
    },
  ];
}

export function validateTelemetryPayload(input: unknown): TelemetryValidationResult {
  const issues: TelemetryValidationIssue[] = [];

  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      data: null,
      issues: [
        {
          field: 'root',
          message: 'Root JSON value must be an object with telemetry fields.',
        },
      ],
    };
  }

  const record = input as Record<string, unknown>;

  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) {
      issues.push({
        field: key,
        message: `Unexpected field "${key}". Allowed fields: frecuencia_hz, constante_phi (or phi), muestras, timestamp.`,
      });
    }
  }

  const freq = record.frecuencia_hz;
  if (typeof freq !== 'number' || !Number.isFinite(freq) || freq <= 0) {
    issues.push({
      field: 'frecuencia_hz',
      message: 'Must be a finite positive number (e.g. 466.13).',
    });
  }

  const hasConstantePhi = 'constante_phi' in record;
  const hasPhi = 'phi' in record;
  let resolvedPhi: number | null = null;

  if (!hasConstantePhi && !hasPhi) {
    issues.push({
      field: 'constante_phi / phi',
      message: 'Provide either "constante_phi" or "phi" as a finite positive number (e.g. 1.618).',
    });
  } else {
    if (hasConstantePhi) {
      const val = record.constante_phi;
      if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
        issues.push({
          field: 'constante_phi',
          message: 'Must be a finite positive number (e.g. 1.618).',
        });
      } else {
        resolvedPhi = val;
      }
    }
    if (hasPhi) {
      const val = record.phi;
      if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
        issues.push({
          field: 'phi',
          message: 'Must be a finite positive number (e.g. 1.618).',
        });
      } else if (resolvedPhi === null) {
        resolvedPhi = val;
      }
    }
  }

  const samples = record.muestras;
  if (!Array.isArray(samples)) {
    issues.push({
      field: 'muestras',
      message: 'Must be a non-empty array of finite numbers.',
    });
  } else if (samples.length === 0) {
    issues.push({
      field: 'muestras',
      message: 'Array must contain at least 1 numeric sample.',
    });
  } else if (samples.length > 500) {
    issues.push({
      field: 'muestras',
      message: 'Array cannot exceed 500 samples per analysis request.',
    });
  } else {
    const invalidIndices: number[] = [];
    for (let i = 0; i < samples.length; i += 1) {
      const value = samples[i];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        invalidIndices.push(i);
      }
    }
    if (invalidIndices.length > 0) {
      const preview = invalidIndices.slice(0, 5).join(', ');
      issues.push({
        field: 'muestras',
        message: `All elements must be finite numbers. Invalid value at index: ${preview}${invalidIndices.length > 5 ? '…' : ''}.`,
      });
    }
  }

  let resolvedTimestamp = new Date().toISOString();
  if ('timestamp' in record && record.timestamp !== undefined) {
    const ts = record.timestamp;
    if (typeof ts !== 'string' || ts.trim() === '') {
      issues.push({
        field: 'timestamp',
        message: 'When provided, must be a valid ISO-8601 date string (e.g. "2026-11-12T22:00:00.000Z").',
      });
    } else {
      const parsedTime = Date.parse(ts);
      if (Number.isNaN(parsedTime)) {
        issues.push({
          field: 'timestamp',
          message: 'Timestamp string is not a valid ISO-8601 date.',
        });
      } else {
        resolvedTimestamp = ts;
      }
    }
  }

  if (issues.length > 0 || resolvedPhi === null) {
    return { valid: false, data: null, issues };
  }

  return {
    valid: true,
    data: {
      frecuencia_hz: freq as number,
      constante_phi: resolvedPhi,
      muestras: samples as number[],
      timestamp: resolvedTimestamp,
    },
    issues: [],
  };
}

export function validateTelemetryJsonString(rawText: string): TelemetryValidationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      valid: false,
      data: null,
      issues: [
        {
          field: 'json',
          message: 'Telemetry JSON input cannot be empty.',
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntax error';
    return {
      valid: false,
      data: null,
      issues: [
        {
          field: 'json',
          message: `Invalid JSON syntax: ${detail}`,
        },
      ],
    };
  }

  return validateTelemetryPayload(parsed);
}

export function computeTelemetryMetrics(payload: TelemetryPayload): TelemetryMetrics {
  const samples = payload.muestras;
  const count = samples.length;
  let sum = 0;
  let max = -Infinity;
  let min = Infinity;

  for (const val of samples) {
    sum += val;
    if (val > max) max = val;
    if (val < min) min = val;
  }

  const mean = sum / count;
  const variation = max - min;
  const nominalDelta = mean - payload.frecuencia_hz;

  return {
    count,
    mean,
    max,
    min,
    variation,
    nominalDelta,
  };
}

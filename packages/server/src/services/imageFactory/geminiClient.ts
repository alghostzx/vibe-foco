const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  requestTimeoutMs?: number;
}

export interface GenerateImageOptions {
  aspectRatio?: '4:3' | '5:4' | '16:9' | '1:1';
  imageSize?: '1K' | '2K' | '4K';
}

export interface GeneratedImageResult {
  buffer: Buffer;
  mimeType: string;
}

export class GeminiApiError extends Error {
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(message: string, statusCode: number, retryable: boolean) {
    super(message);
    this.name = 'GeminiApiError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: {
          mimeType?: string;
          data?: string;
        };
      }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1] ? fenced[1].trim() : trimmed;
}

export class GeminiClient {
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly requestTimeoutMs: number;

  constructor(options: GeminiClientOptions) {
    this.apiKey = options.apiKey.trim();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 180_000;
  }

  get isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  private async postGenerateContent(
    model: string,
    body: Record<string, unknown>,
  ): Promise<GeminiGenerateContentResponse> {
    if (!this.apiKey) {
      throw new GeminiApiError(
        'GEMINI_API_KEY não configurada no servidor.',
        400,
        false,
      );
    }

    const normalizedModel = model.replace(/^models\//, '');
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normalizedModel)}:generateContent`;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        const data = (await res.json().catch(() => ({}))) as GeminiGenerateContentResponse;

        if (!res.ok) {
          const msg = data.error?.message || `Gemini API HTTP ${res.status}`;
          const retryable = res.status === 429 || res.status >= 500;
          const err = new GeminiApiError(msg, res.status, retryable);
          if (!retryable || attempt === this.maxRetries) {
            throw err;
          }
          lastError = err;
          await sleep(1500 * Math.pow(2, attempt));
          continue;
        }

        return data;
      } catch (err) {
        clearTimeout(timeout);
        if (err instanceof GeminiApiError && !err.retryable) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === this.maxRetries) {
          throw lastError;
        }
        await sleep(1500 * Math.pow(2, attempt));
      }
    }

    throw lastError ?? new Error('Falha inesperada ao chamar Gemini API.');
  }

  async generateJson<T>(
    model: string,
    systemInstruction: string,
    userPrompt: string,
    temperature = 0.85,
  ): Promise<T> {
    const response = await this.postGenerateContent(model, {
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!text) {
      const reason = response.candidates?.[0]?.finishReason ?? 'UNKNOWN';
      throw new GeminiApiError(
        `Gemini retornou resposta JSON vazia (finishReason=${reason}).`,
        502,
        true,
      );
    }

    try {
      return JSON.parse(stripMarkdownJsonFence(text)) as T;
    } catch (err) {
      throw new GeminiApiError(
        `Não foi possível interpretar JSON do Gemini: ${(err as Error).message}`,
        502,
        false,
      );
    }
  }

  async generateImage(
    model: string,
    prompt: string,
    options: GenerateImageOptions = {},
  ): Promise<GeneratedImageResult> {
    const aspectRatio = options.aspectRatio ?? '4:3';
    const imageSize = options.imageSize ?? '4K';

    const response = await this.postGenerateContent(model, {
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio,
          imageSize,
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const imagePart = parts.find((p) => p.inlineData?.data);

    if (!imagePart?.inlineData?.data) {
      const reason = response.candidates?.[0]?.finishReason ?? 'UNKNOWN';
      const fallbackText = parts
        .map((p) => p.text ?? '')
        .join(' ')
        .trim();
      throw new GeminiApiError(
        `Gemini não retornou imagem (finishReason=${reason}${fallbackText ? `: ${fallbackText.slice(0, 160)}` : ''}).`,
        502,
        false,
      );
    }

    return {
      buffer: Buffer.from(imagePart.inlineData.data, 'base64'),
      mimeType: imagePart.inlineData.mimeType || 'image/png',
    };
  }
}

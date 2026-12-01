export class DoorayCliError extends Error {
  /** 429 응답의 Retry-After. 없으면 지수 백오프를 쓴다. */
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    public readonly exitCode: number,
    options?: { cause?: unknown; retryAfterMs?: number },
  ) {
    super(message, options);
    this.name = "DoorayCliError";
    if (options?.retryAfterMs != null) this.retryAfterMs = options.retryAfterMs;
  }
}

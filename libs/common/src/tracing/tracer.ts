/**
 * Minimal distributed tracing implementation. Spans are kept in memory and
 * can be exported to a collector endpoint. This is a sandbox substitute for
 * OpenTelemetry: same span model (traceId, spanId, parentSpanId, name,
 * attributes, start/end times), no external dependency.
 *
 * A global tracer is shared across the gateway, worker, ledger and SOAP
 * simulator so that a single payment flow produces one trace with multiple
 * spans.
 */
export interface SpanAttributes {
  [key: string]: string | number | boolean;
}

export interface SpanContext {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
}

export interface SpanOptions {
  readonly parent?: SpanContext;
  readonly attributes?: SpanAttributes;
}

/**
 * A single span within a trace. Finished spans are handed to the exporter.
 */
export class Span {
  private ended = false;
  readonly startTime = Date.now();
  private endTime?: number;
  readonly attributes: SpanAttributes;

  constructor(
    readonly traceId: string,
    readonly spanId: string,
    readonly parentSpanId: string | undefined,
    readonly name: string,
    private readonly exporter: SpanExporter,
    attributes: SpanAttributes = {},
  ) {
    this.attributes = { ...attributes };
  }

  setAttribute(key: string, value: string | number | boolean): void {
    if (this.ended) {
      return;
    }
    this.attributes[key] = value;
  }

  end(): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    this.endTime = Date.now();
    this.exporter.exportSpan(this);
  }

  toJSON(): Record<string, unknown> {
    return {
      traceId: this.traceId,
      spanId: this.spanId,
      parentSpanId: this.parentSpanId,
      name: this.name,
      attributes: this.attributes,
      startTime: this.startTime,
      endTime: this.endTime,
      durationMs:
        this.endTime !== undefined ? this.endTime - this.startTime : undefined,
    };
  }
}

/**
 * Exports finished spans. By default spans are logged as JSON; override with
 * a real OTLP exporter in production.
 */
export interface SpanExporter {
  exportSpan(span: Span): void;
}

/**
 * In-memory exporter that keeps the last N spans for testing.
 */
export class InMemorySpanExporter implements SpanExporter {
  private readonly spans: Span[] = [];
  private readonly maxSpans: number;

  constructor(maxSpans = 1_000) {
    this.maxSpans = maxSpans;
  }

  exportSpan(span: Span): void {
    this.spans.push(span);
    if (this.spans.length > this.maxSpans) {
      this.spans.shift();
    }
  }

  getSpans(): readonly Span[] {
    return [...this.spans];
  }

  clear(): void {
    this.spans.length = 0;
  }
}

/**
 * Tracer creates spans with a shared trace context. The `activeSpan` is the
 * span currently being processed; child spans link to it via parentSpanId.
 */
export class Tracer {
  private readonly exporter: SpanExporter;
  private activeSpan: Span | null = null;

  constructor(exporter?: SpanExporter) {
    this.exporter = exporter ?? new InMemorySpanExporter();
  }

  getExporter(): SpanExporter {
    return this.exporter;
  }

  /**
   * Start a new span. If there is an active span, the new span becomes its
   * child. Returns the span; call `.end()` when the operation finishes.
   */
  startSpan(name: string, options: SpanOptions = {}): Span {
    const parent = options.parent ?? this.activeSpan;
    const traceId = parent?.traceId ?? randomId(16);
    const spanId = randomId(8);

    const span = new Span(
      traceId,
      spanId,
      parent?.spanId,
      name,
      this.exporter,
      options.attributes,
    );

    this.activeSpan = span;
    return span;
  }

  /**
   * Run a function within a span's context. The span is ended automatically
   * when the function resolves or rejects.
   */
  async runInSpan<T>(
    name: string,
    fn: (span: Span) => Promise<T> | T,
    options: SpanOptions = {},
  ): Promise<T> {
    const span = this.startSpan(name, options);

    try {
      const result = await fn(span);
      span.end();
      return result;
    } catch (error) {
      span.setAttribute('error', true);
      span.setAttribute(
        'error.message',
        error instanceof Error ? error.message : String(error),
      );
      span.end();
      throw error;
    } finally {
      // Restore the previous active span.
      this.activeSpan = options.parent ? this.activeSpan : null;
    }
  }

  /**
   * Return the current trace context for propagation across process
   * boundaries (HTTP headers).
   */
  getContext(): SpanContext | undefined {
    if (this.activeSpan === null) {
      return undefined;
    }
    return {
      traceId: this.activeSpan.traceId,
      spanId: this.activeSpan.spanId,
      parentSpanId: this.activeSpan.parentSpanId,
    };
  }

  setContext(context: SpanContext | undefined): void {
    if (context === undefined) {
      this.activeSpan = null;
      return;
    }
    // Rehydrate a span from the context; children link back to it.
    this.activeSpan = new Span(
      context.traceId,
      randomId(8),
      context.parentSpanId,
      'remote',
      this.exporter,
    );
  }
}

function randomId(bytes: number): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

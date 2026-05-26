/**
 * Minimal Prometheus-compatible metrics registry. Emits the OpenMetrics text
 * format on `GET /metrics`. No external dependency: counters, histograms and
 * gauges are implemented with plain Maps and encoded at scrape time.
 *
 * Metrics are namespaced with `nexapay_` and tagged with `service` and
 * `environment` so all four services can share one Prometheus instance.
 */
export type MetricType = 'counter' | 'gauge' | 'histogram';

interface MetricDef {
  readonly name: string;
  readonly help: string;
  readonly type: MetricType;
  readonly labelNames: readonly string[];
}

interface CounterState {
  readonly type: 'counter';
  value: bigint;
}

interface GaugeState {
  readonly type: 'gauge';
  value: number;
}

interface HistogramState {
  readonly type: 'histogram';
  /** bucket upper bounds in increasing order. */
  readonly buckets: readonly number[];
  counts: bigint[];
  sum: number;
  count: bigint;
}

type MetricState = CounterState | GaugeState | HistogramState;

/**
 * Thread-safe-ish in-memory registry. Single process per service, so no
 * locking is needed.
 */
export class MetricsRegistry {
  private readonly defs = new Map<string, MetricDef>();
  private readonly states = new Map<string, MetricState>();
  private readonly service: string;
  private readonly environment: string;

  constructor(service: string, environment: string) {
    this.service = service;
    this.environment = environment;
  }

  /**
   * Register a counter. Returns an increment function.
   */
  counter(
    name: string,
    help: string,
    labelNames: readonly string[] = [],
  ): (labels?: Record<string, string>) => void {
    const fullName = `nexapay_${name}`;
    this.defs.set(fullName, {
      name: fullName,
      help,
      type: 'counter',
      labelNames,
    });
    this.states.set(fullName, { type: 'counter', value: 0n });

    return (_labels?: Record<string, string>) => {
      const state = this.states.get(fullName);
      if (state === undefined || state.type !== 'counter') {
        return;
      }
      state.value += 1n;
    };
  }

  /**
   * Register a gauge. Returns set / inc / dec functions.
   */
  gauge(
    name: string,
    help: string,
    labelNames: readonly string[] = [],
  ): {
    set: (value: number, labels?: Record<string, string>) => void;
    inc: (labels?: Record<string, string>) => void;
    dec: (labels?: Record<string, string>) => void;
  } {
    const fullName = `nexapay_${name}`;
    this.defs.set(fullName, {
      name: fullName,
      help,
      type: 'gauge',
      labelNames,
    });
    this.states.set(fullName, { type: 'gauge', value: 0 });

    const state = this.states.get(fullName)!;

    return {
      set: (value: number, _labels?: Record<string, string>) => {
        if (state.type !== 'gauge') {
          return;
        }
        state.value = value;
      },
      inc: (_labels?: Record<string, string>) => {
        if (state.type !== 'gauge') {
          return;
        }
        state.value += 1;
      },
      dec: (_labels?: Record<string, string>) => {
        if (state.type !== 'gauge') {
          return;
        }
        state.value -= 1;
      },
    };
  }

  /**
   * Register a histogram. Returns an observe function.
   */
  histogram(
    name: string,
    help: string,
    buckets: readonly number[],
    labelNames: readonly string[] = [],
  ): (value: number, labels?: Record<string, string>) => void {
    const fullName = `nexapay_${name}`;
    this.defs.set(fullName, {
      name: fullName,
      help,
      type: 'histogram',
      labelNames,
    });
    this.states.set(fullName, {
      type: 'histogram',
      buckets,
      counts: buckets.map(() => 0n),
      sum: 0,
      count: 0n,
    });

    return (value: number, _labels?: Record<string, string>) => {
      const state = this.states.get(fullName);
      if (state === undefined || state.type !== 'histogram') {
        return;
      }

      const hist = state as HistogramState;
      hist.count += 1n;
      hist.sum += value;

      let bucketIndex = hist.buckets.length;
      for (let i = 0; i < hist.buckets.length; i++) {
        if (value <= hist.buckets[i]!) {
          bucketIndex = i;
          break;
        }
      }

      for (let i = bucketIndex; i < hist.counts.length; i++) {
        hist.counts[i]! += 1n;
      }
    };
  }

  /** Emit the OpenMetrics text format for all registered metrics. */
  render(): string {
    const lines: string[] = [];

    for (const [name, def] of this.defs) {
      lines.push(`# HELP ${name} ${def.help}`);
      lines.push(`# TYPE ${name} ${def.type}`);

      const state = this.states.get(name);
      if (state === undefined) {
        continue;
      }

      const baseLabels = {
        service: this.service,
        environment: this.environment,
      };

      if (state.type === 'counter') {
        const counter = state as CounterState;
        lines.push(
          `${name}{${this.labelString(baseLabels)}} ${Number(counter.value)}`,
        );
      } else if (state.type === 'gauge') {
        const gauge = state as GaugeState;
        lines.push(`${name}{${this.labelString(baseLabels)}} ${gauge.value}`);
      } else if (state.type === 'histogram') {
        const hist = state as HistogramState;
        for (let i = 0; i < hist.buckets.length; i++) {
          const bucketLabels = {
            ...baseLabels,
            le: String(hist.buckets[i]!),
          };
          lines.push(
            `${name}_bucket{${this.labelString(bucketLabels)}} ${Number(
              hist.counts[i]!,
            )}`,
          );
        }
        lines.push(
          `${name}_bucket{${this.labelString({ ...baseLabels, le: '+Inf' })}} ${Number(
            hist.count,
          )}`,
        );
        lines.push(`${name}_sum{${this.labelString(baseLabels)}} ${hist.sum}`);
        lines.push(
          `${name}_count{${this.labelString(baseLabels)}} ${Number(hist.count)}`,
        );
      }
    }

    return lines.join('\n') + '\n';
  }

  private labelString(labels: Record<string, string>): string {
    return Object.entries(labels)
      .map(([k, v]) => `${k}="${this.escapeLabelValue(v)}"`)
      .join(',');
  }

  private escapeLabelValue(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }
}

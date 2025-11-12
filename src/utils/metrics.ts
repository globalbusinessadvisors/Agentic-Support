/**
 * Enterprise-grade metrics and observability
 */

export interface Metric {
  name: string;
  value: number;
  labels?: Record<string, string>;
  timestamp: Date;
}

export interface Counter {
  inc(labels?: Record<string, string>): void;
  get(labels?: Record<string, string>): number;
}

export interface Gauge {
  set(value: number, labels?: Record<string, string>): void;
  inc(labels?: Record<string, string>): void;
  dec(labels?: Record<string, string>): void;
  get(labels?: Record<string, string>): number;
}

export interface Histogram {
  observe(value: number, labels?: Record<string, string>): void;
  get(labels?: Record<string, string>): HistogramData;
}

export interface HistogramData {
  count: number;
  sum: number;
  min: number;
  max: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
}

class MetricStore {
  private counters: Map<string, Map<string, number>> = new Map();
  private gauges: Map<string, Map<string, number>> = new Map();
  private histograms: Map<string, Map<string, number[]>> = new Map();

  createCounter(name: string): Counter {
    if (!this.counters.has(name)) {
      this.counters.set(name, new Map());
    }

    const counterMap = this.counters.get(name)!;

    return {
      inc: (labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        const current = counterMap.get(key) || 0;
        counterMap.set(key, current + 1);
      },
      get: (labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        return counterMap.get(key) || 0;
      }
    };
  }

  createGauge(name: string): Gauge {
    if (!this.gauges.has(name)) {
      this.gauges.set(name, new Map());
    }

    const gaugeMap = this.gauges.get(name)!;

    return {
      set: (value: number, labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        gaugeMap.set(key, value);
      },
      inc: (labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        const current = gaugeMap.get(key) || 0;
        gaugeMap.set(key, current + 1);
      },
      dec: (labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        const current = gaugeMap.get(key) || 0;
        gaugeMap.set(key, current - 1);
      },
      get: (labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        return gaugeMap.get(key) || 0;
      }
    };
  }

  createHistogram(name: string): Histogram {
    if (!this.histograms.has(name)) {
      this.histograms.set(name, new Map());
    }

    const histogramMap = this.histograms.get(name)!;

    return {
      observe: (value: number, labels?: Record<string, string>) => {
        const key = this.serializeLabels(labels);
        const values = histogramMap.get(key) || [];
        values.push(value);
        histogramMap.set(key, values);
      },
      get: (labels?: Record<string, string>): HistogramData => {
        const key = this.serializeLabels(labels);
        const values = histogramMap.get(key) || [];

        if (values.length === 0) {
          return {
            count: 0,
            sum: 0,
            min: 0,
            max: 0,
            mean: 0,
            p50: 0,
            p95: 0,
            p99: 0
          };
        }

        const sorted = [...values].sort((a, b) => a - b);
        const sum = values.reduce((a, b) => a + b, 0);

        return {
          count: values.length,
          sum,
          min: sorted[0],
          max: sorted[sorted.length - 1],
          mean: sum / values.length,
          p50: this.percentile(sorted, 0.5),
          p95: this.percentile(sorted, 0.95),
          p99: this.percentile(sorted, 0.99)
        };
      }
    };
  }

  getAllMetrics(): Record<string, any> {
    const metrics: Record<string, any> = {};

    // Counters
    this.counters.forEach((counterMap, name) => {
      metrics[name] = {};
      counterMap.forEach((value, labels) => {
        metrics[name][labels || 'default'] = value;
      });
    });

    // Gauges
    this.gauges.forEach((gaugeMap, name) => {
      metrics[name] = {};
      gaugeMap.forEach((value, labels) => {
        metrics[name][labels || 'default'] = value;
      });
    });

    // Histograms
    this.histograms.forEach((histogramMap, name) => {
      metrics[name] = {};
      histogramMap.forEach((values, labels) => {
        const sorted = [...values].sort((a, b) => a - b);
        const sum = values.reduce((a, b) => a + b, 0);
        metrics[name][labels || 'default'] = {
          count: values.length,
          sum,
          min: sorted[0],
          max: sorted[sorted.length - 1],
          mean: sum / values.length,
          p50: this.percentile(sorted, 0.5),
          p95: this.percentile(sorted, 0.95),
          p99: this.percentile(sorted, 0.99)
        };
      });
    });

    return metrics;
  }

  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
  }

  private serializeLabels(labels?: Record<string, string>): string {
    if (!labels || Object.keys(labels).length === 0) {
      return '';
    }
    return JSON.stringify(labels);
  }

  private percentile(sorted: number[], p: number): number {
    const index = Math.ceil(sorted.length * p) - 1;
    return sorted[Math.max(0, index)];
  }
}

// Global metrics store
const store = new MetricStore();

// Application metrics
export const metrics = {
  // Request metrics
  httpRequestsTotal: store.createCounter('http_requests_total'),
  httpRequestDuration: store.createHistogram('http_request_duration_ms'),
  httpRequestErrors: store.createCounter('http_request_errors'),

  // Email metrics
  emailsReceived: store.createCounter('emails_received_total'),
  emailsProcessed: store.createCounter('emails_processed_total'),
  emailProcessingDuration: store.createHistogram('email_processing_duration_ms'),
  emailProcessingErrors: store.createCounter('email_processing_errors'),

  // GitHub metrics
  githubIssuesCreated: store.createCounter('github_issues_created_total'),
  githubIssuesUpdated: store.createCounter('github_issues_updated_total'),
  githubApiCalls: store.createCounter('github_api_calls_total'),
  githubApiErrors: store.createCounter('github_api_errors_total'),
  githubApiDuration: store.createHistogram('github_api_duration_ms'),

  // Agent metrics
  agentDecisionsTotal: store.createCounter('agent_decisions_total'),
  agentDecisionDuration: store.createHistogram('agent_decision_duration_ms'),
  agentConfidenceScore: store.createHistogram('agent_confidence_score'),
  agentHumanReviews: store.createCounter('agent_human_reviews_total'),
  agentAutoReplies: store.createCounter('agent_auto_replies_total'),

  // Database metrics
  databaseQueriesTotal: store.createCounter('database_queries_total'),
  databaseQueryDuration: store.createHistogram('database_query_duration_ms'),
  databaseErrors: store.createCounter('database_errors_total'),
  databaseConnections: store.createGauge('database_connections_active'),

  // System metrics
  activeRequests: store.createGauge('active_requests'),
  memoryUsage: store.createGauge('memory_usage_bytes'),
  cpuUsage: store.createGauge('cpu_usage_percent'),
  uptime: store.createGauge('uptime_seconds'),

  // Custom metrics
  createCounter(name: string): Counter {
    return store.createCounter(name);
  },
  createGauge(name: string): Gauge {
    return store.createGauge(name);
  },
  createHistogram(name: string): Histogram {
    return store.createHistogram(name);
  },

  // Get all metrics
  getAll(): Record<string, any> {
    return store.getAllMetrics();
  },

  // Reset all metrics
  reset(): void {
    store.reset();
  }
};

/**
 * Measure execution time of a function
 */
export async function measureTime<T>(
  histogram: Histogram,
  fn: () => Promise<T>,
  labels?: Record<string, string>
): Promise<T> {
  const start = Date.now();
  try {
    const result = await fn();
    const duration = Date.now() - start;
    histogram.observe(duration, labels);
    return result;
  } catch (error) {
    const duration = Date.now() - start;
    histogram.observe(duration, { ...labels, error: 'true' });
    throw error;
  }
}

/**
 * Track active operations
 */
export async function trackActive<T>(
  gauge: Gauge,
  fn: () => Promise<T>,
  labels?: Record<string, string>
): Promise<T> {
  gauge.inc(labels);
  try {
    return await fn();
  } finally {
    gauge.dec(labels);
  }
}

/**
 * Collect system metrics
 */
export function collectSystemMetrics(): void {
  const memUsage = process.memoryUsage();
  metrics.memoryUsage.set(memUsage.heapUsed, { type: 'heap' });
  metrics.memoryUsage.set(memUsage.rss, { type: 'rss' });
  metrics.memoryUsage.set(memUsage.external, { type: 'external' });

  metrics.uptime.set(process.uptime());
}

/**
 * Start periodic system metrics collection
 */
export function startMetricsCollection(intervalMs: number = 60000): ReturnType<typeof setInterval> {
  collectSystemMetrics();
  return setInterval(collectSystemMetrics, intervalMs);
}

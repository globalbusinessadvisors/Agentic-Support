/**
 * Enterprise-grade health check system
 */

import BetterSqlite3 from 'better-sqlite3';
import { Octokit } from 'octokit';
import { config } from '../config/environment';

export interface HealthCheckResult {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: Date;
  uptime: number;
  checks: HealthCheck[];
  version?: string;
  environment?: string;
}

export interface HealthCheck {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  message?: string;
  responseTime?: number;
  details?: any;
}

export class HealthCheckService {
  private startTime: Date = new Date();

  /**
   * Perform all health checks
   */
  async checkHealth(): Promise<HealthCheckResult> {
    const checks: HealthCheck[] = [];

    // Run all checks in parallel
    const [
      databaseCheck,
      githubCheck,
      memoryCheck,
      diskCheck
    ] = await Promise.allSettled([
      this.checkDatabase(),
      this.checkGitHub(),
      this.checkMemory(),
      this.checkDisk()
    ]);

    // Collect results
    if (databaseCheck.status === 'fulfilled') checks.push(databaseCheck.value);
    if (githubCheck.status === 'fulfilled') checks.push(githubCheck.value);
    if (memoryCheck.status === 'fulfilled') checks.push(memoryCheck.value);
    if (diskCheck.status === 'fulfilled') checks.push(diskCheck.value);

    // Handle rejected checks
    if (databaseCheck.status === 'rejected') {
      checks.push({
        name: 'database',
        status: 'fail',
        message: 'Health check threw exception',
        details: { error: databaseCheck.reason }
      });
    }

    // Determine overall status
    const failedChecks = checks.filter(c => c.status === 'fail').length;
    const warnChecks = checks.filter(c => c.status === 'warn').length;

    let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
    if (failedChecks > 0) {
      overallStatus = 'unhealthy';
    } else if (warnChecks > 0) {
      overallStatus = 'degraded';
    }

    return {
      status: overallStatus,
      timestamp: new Date(),
      uptime: this.getUptime(),
      checks,
      version: process.env.npm_package_version || '1.0.0',
      environment: config.nodeEnv as string
    };
  }

  /**
   * Check database connectivity and performance
   */
  private async checkDatabase(): Promise<HealthCheck> {
    const start = Date.now();

    try {
      // Import database dynamically to avoid circular dependency
      const { Database } = await import('../database/schema');
      const db = new Database();

      // Test query
      const result = db.db.prepare('SELECT 1 as test').get() as any;

      // Check WAL mode
      const walMode = db.db.pragma('journal_mode', { simple: true });

      // Get database size
      const pageCount = db.db.pragma('page_count', { simple: true }) as number;
      const pageSize = db.db.pragma('page_size', { simple: true }) as number;
      const dbSize = pageCount * pageSize;

      // Get table counts
      const emailCount = db.db.prepare('SELECT COUNT(*) as count FROM email_messages').get() as any;
      const issueCount = db.db.prepare('SELECT COUNT(*) as count FROM github_issue_mappings').get() as any;

      const responseTime = Date.now() - start;

      return {
        name: 'database',
        status: result?.test === 1 ? 'pass' : 'fail',
        message: 'Database is operational',
        responseTime,
        details: {
          walMode,
          sizeBytes: dbSize,
          sizeMB: (dbSize / 1024 / 1024).toFixed(2),
          emailMessages: emailCount.count,
          issueMappings: issueCount.count
        }
      };
    } catch (error: any) {
      return {
        name: 'database',
        status: 'fail',
        message: `Database check failed: ${error.message}`,
        responseTime: Date.now() - start,
        details: { error: error.message }
      };
    }
  }

  /**
   * Check GitHub API connectivity
   */
  private async checkGitHub(): Promise<HealthCheck> {
    const start = Date.now();

    try {
      if (!config.github.token) {
        return {
          name: 'github',
          status: 'warn',
          message: 'GitHub token not configured',
          responseTime: Date.now() - start
        };
      }

      const octokit = new Octokit({ auth: config.github.token });

      // Check API rate limit
      const { data: rateLimit } = await octokit.rest.rateLimit.get();

      const remaining = rateLimit.resources.core.remaining;
      const limit = rateLimit.resources.core.limit;
      const resetTime = new Date(rateLimit.resources.core.reset * 1000);

      const responseTime = Date.now() - start;

      // Warn if rate limit is getting low
      const status = remaining < limit * 0.1 ? 'warn' : 'pass';

      return {
        name: 'github',
        status,
        message: status === 'warn'
          ? 'GitHub API rate limit is low'
          : 'GitHub API is accessible',
        responseTime,
        details: {
          rateLimit: {
            remaining,
            limit,
            resetAt: resetTime.toISOString()
          }
        }
      };
    } catch (error: any) {
      return {
        name: 'github',
        status: 'fail',
        message: `GitHub API check failed: ${error.message}`,
        responseTime: Date.now() - start,
        details: { error: error.message }
      };
    }
  }

  /**
   * Check memory usage
   */
  private async checkMemory(): Promise<HealthCheck> {
    const memUsage = process.memoryUsage();
    const heapUsedPercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;

    let status: 'pass' | 'warn' | 'fail' = 'pass';
    let message = 'Memory usage is normal';

    if (heapUsedPercent > 90) {
      status = 'fail';
      message = 'Memory usage is critically high';
    } else if (heapUsedPercent > 75) {
      status = 'warn';
      message = 'Memory usage is elevated';
    }

    return {
      name: 'memory',
      status,
      message,
      details: {
        heapUsedMB: (memUsage.heapUsed / 1024 / 1024).toFixed(2),
        heapTotalMB: (memUsage.heapTotal / 1024 / 1024).toFixed(2),
        heapUsedPercent: heapUsedPercent.toFixed(2),
        rssMB: (memUsage.rss / 1024 / 1024).toFixed(2),
        externalMB: (memUsage.external / 1024 / 1024).toFixed(2)
      }
    };
  }

  /**
   * Check disk space (for database directory)
   */
  private async checkDisk(): Promise<HealthCheck> {
    try {
      // Note: This is a simplified check. In production, you'd use a library like 'diskusage'
      // For now, we'll just check if we can write to the database directory
      const fs = require('fs');
      const path = require('path');
      const dbDir = path.dirname(config.database.path);

      // Check if directory is writable
      fs.accessSync(dbDir, fs.constants.W_OK);

      return {
        name: 'disk',
        status: 'pass',
        message: 'Disk is writable',
        details: {
          databasePath: config.database.path,
          directory: dbDir
        }
      };
    } catch (error: any) {
      return {
        name: 'disk',
        status: 'fail',
        message: `Disk check failed: ${error.message}`,
        details: { error: error.message }
      };
    }
  }

  /**
   * Get uptime in seconds
   */
  private getUptime(): number {
    return Math.floor((Date.now() - this.startTime.getTime()) / 1000);
  }

  /**
   * Simple readiness check (for Kubernetes/Docker)
   */
  async checkReadiness(): Promise<boolean> {
    try {
      const health = await this.checkHealth();
      return health.status !== 'unhealthy';
    } catch {
      return false;
    }
  }

  /**
   * Simple liveness check (for Kubernetes/Docker)
   */
  async checkLiveness(): Promise<boolean> {
    try {
      // Liveness check is simpler - just check if the process is responsive
      return true;
    } catch {
      return false;
    }
  }
}

export const healthCheck = new HealthCheckService();

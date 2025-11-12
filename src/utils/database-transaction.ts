/**
 * Enterprise-grade database transaction management
 */

import BetterSqlite3 from 'better-sqlite3';
import { retry, isTemporaryError } from './retry';

export interface TransactionOptions {
  immediate?: boolean;
  retryOnBusy?: boolean;
  maxRetries?: number;
}

/**
 * Execute a function within a database transaction
 * Automatically handles commit/rollback and retry logic
 */
export async function withTransaction<T>(
  db: BetterSqlite3.Database,
  fn: () => T,
  options: TransactionOptions = {}
): Promise<T> {
  const {
    retryOnBusy = true,
    maxRetries = 3
  } = options;

  const executeTransaction = async (): Promise<T> => {
    const transaction = db.transaction(fn);
    return Promise.resolve(transaction());
  };

  if (retryOnBusy) {
    return retry(executeTransaction, {
      maxAttempts: maxRetries,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      retryableErrors: (error: any) => {
        return (
          error.code === 'SQLITE_BUSY' ||
          error.code === 'SQLITE_LOCKED' ||
          isTemporaryError(error)
        );
      },
      onRetry: (attempt, error) => {
        console.warn(`Transaction retry ${attempt}/${maxRetries} due to: ${error.message}`);
      }
    });
  }

  return executeTransaction();
}

/**
 * Execute multiple operations in a single transaction
 */
export function executeInTransaction(
  db: BetterSqlite3.Database,
  operations: Array<() => void>
): void {
  const transactionFn = () => {
    for (const operation of operations) {
      operation();
    }
  };

  const transaction = db.transaction(transactionFn);
  transaction();
}

/**
 * Batch insert with transaction support
 */
export function batchInsert(
  db: BetterSqlite3.Database,
  query: string,
  records: any[][],
  batchSize: number = 100
): number {
  let totalInserted = 0;

  const stmt = db.prepare(query);
  const insert = db.transaction((batch: any[][]) => {
    for (const record of batch) {
      stmt.run(...record);
      totalInserted++;
    }
  });

  // Process in batches
  for (let i = 0; i < records.length; i += batchSize) {
    const batch = records.slice(i, i + batchSize);
    insert(batch);
  }

  return totalInserted;
}

/**
 * Batch update with transaction support
 */
export function batchUpdate(
  db: BetterSqlite3.Database,
  query: string,
  records: any[][],
  batchSize: number = 100
): number {
  let totalUpdated = 0;

  const stmt = db.prepare(query);
  const update = db.transaction((batch: any[][]) => {
    for (const record of batch) {
      const info = stmt.run(...record);
      totalUpdated += info.changes;
    }
  });

  // Process in batches
  for (let i = 0; i < records.length; i += batchSize) {
    const batch = records.slice(i, i + batchSize);
    update(batch);
  }

  return totalUpdated;
}

/**
 * Execute a query with automatic retry on busy/locked errors
 */
export async function executeWithRetry<T>(
  fn: () => T | Promise<T>,
  maxRetries: number = 3
): Promise<T> {
  return retry(async () => Promise.resolve(await fn()), {
    maxAttempts: maxRetries,
    initialDelayMs: 50,
    maxDelayMs: 500,
    retryableErrors: (error: any) => {
      return (
        error.code === 'SQLITE_BUSY' ||
        error.code === 'SQLITE_LOCKED'
      );
    },
    onRetry: (attempt, error) => {
      console.warn(`Database operation retry ${attempt}/${maxRetries}: ${error.message}`);
    }
  });
}

/**
 * Create a savepoint for nested transactions
 */
export class SavePoint {
  private released = false;

  constructor(
    private db: BetterSqlite3.Database,
    private name: string
  ) {
    this.db.prepare(`SAVEPOINT ${this.name}`).run();
  }

  /**
   * Commit the savepoint
   */
  release(): void {
    if (!this.released) {
      this.db.prepare(`RELEASE SAVEPOINT ${this.name}`).run();
      this.released = true;
    }
  }

  /**
   * Rollback to the savepoint
   */
  rollback(): void {
    if (!this.released) {
      this.db.prepare(`ROLLBACK TO SAVEPOINT ${this.name}`).run();
      this.released = true;
    }
  }
}

/**
 * Execute a function within a savepoint
 */
export async function withSavepoint<T>(
  db: BetterSqlite3.Database,
  name: string,
  fn: () => T | Promise<T>
): Promise<T> {
  const savepoint = new SavePoint(db, name);

  try {
    const result = await fn();
    savepoint.release();
    return result;
  } catch (error) {
    savepoint.rollback();
    throw error;
  }
}

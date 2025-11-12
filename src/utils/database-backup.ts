/**
 * Enterprise-grade database backup and restore functionality
 */

import BetterSqlite3 from 'better-sqlite3';
import * as fs from 'fs-extra';
import * as path from 'path';
import { createGzip, createGunzip } from 'zlib';
import { pipeline } from 'stream/promises';
import { createReadStream, createWriteStream } from 'fs';

export interface BackupOptions {
  compress?: boolean;
  includeTimestamp?: boolean;
  retention?: number; // Number of backups to keep
}

export interface BackupMetadata {
  filename: string;
  path: string;
  size: number;
  timestamp: Date;
  compressed: boolean;
}

export class DatabaseBackupManager {
  private backupDir: string;

  constructor(backupDir: string) {
    this.backupDir = backupDir;
    fs.ensureDirSync(this.backupDir);
  }

  /**
   * Create a backup of the database
   */
  async backup(
    db: BetterSqlite3.Database,
    dbPath: string,
    options: BackupOptions = {}
  ): Promise<BackupMetadata> {
    const {
      compress = true,
      includeTimestamp = true,
      retention
    } = options;

    // Generate backup filename
    const timestamp = includeTimestamp
      ? `-${new Date().toISOString().replace(/[:.]/g, '-')}`
      : '';
    const dbName = path.basename(dbPath, '.db');
    const extension = compress ? '.db.gz' : '.db';
    const backupFilename = `${dbName}${timestamp}${extension}`;
    const backupPath = path.join(this.backupDir, backupFilename);

    // Use SQLite backup API for consistent snapshot
    const tempBackupPath = `${backupPath}.tmp`;
    await this.createSnapshot(db, tempBackupPath.replace('.gz', ''));

    // Compress if requested
    if (compress) {
      await this.compressFile(
        tempBackupPath.replace('.gz', ''),
        backupPath
      );
      await fs.remove(tempBackupPath.replace('.gz', ''));
    } else {
      await fs.move(tempBackupPath, backupPath);
    }

    // Get backup file stats
    const stats = await fs.stat(backupPath);

    // Apply retention policy
    if (retention && retention > 0) {
      await this.applyRetention(retention);
    }

    return {
      filename: backupFilename,
      path: backupPath,
      size: stats.size,
      timestamp: new Date(),
      compressed: compress
    };
  }

  /**
   * Restore database from backup
   */
  async restore(
    backupPath: string,
    targetDbPath: string
  ): Promise<void> {
    // Check if backup exists
    if (!await fs.pathExists(backupPath)) {
      throw new Error(`Backup file not found: ${backupPath}`);
    }

    // Check if backup is compressed
    const isCompressed = backupPath.endsWith('.gz');

    // Create target directory if it doesn't exist
    const targetDir = path.dirname(targetDbPath);
    await fs.ensureDir(targetDir);

    // Decompress if needed
    if (isCompressed) {
      await this.decompressFile(backupPath, targetDbPath);
    } else {
      await fs.copy(backupPath, targetDbPath, { overwrite: true });
    }

    // Verify restored database
    try {
      const restoredDb = new BetterSqlite3(targetDbPath, { readonly: true });
      const result = restoredDb.prepare('SELECT 1 as test').get();
      restoredDb.close();

      if (!result) {
        throw new Error('Database verification failed');
      }
    } catch (error: any) {
      throw new Error(`Restored database is invalid: ${error.message}`);
    }
  }

  /**
   * List all available backups
   */
  async listBackups(): Promise<BackupMetadata[]> {
    const files = await fs.readdir(this.backupDir);
    const backups: BackupMetadata[] = [];

    for (const filename of files) {
      if (filename.endsWith('.db') || filename.endsWith('.db.gz')) {
        const filepath = path.join(this.backupDir, filename);
        const stats = await fs.stat(filepath);

        backups.push({
          filename,
          path: filepath,
          size: stats.size,
          timestamp: stats.mtime,
          compressed: filename.endsWith('.gz')
        });
      }
    }

    // Sort by timestamp, newest first
    return backups.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }

  /**
   * Delete old backups based on retention policy
   */
  async applyRetention(keepCount: number): Promise<number> {
    const backups = await this.listBackups();

    if (backups.length <= keepCount) {
      return 0;
    }

    const toDelete = backups.slice(keepCount);
    let deletedCount = 0;

    for (const backup of toDelete) {
      await fs.remove(backup.path);
      deletedCount++;
    }

    return deletedCount;
  }

  /**
   * Get total size of all backups
   */
  async getTotalBackupSize(): Promise<number> {
    const backups = await this.listBackups();
    return backups.reduce((sum, backup) => sum + backup.size, 0);
  }

  /**
   * Clean up old backups older than specified days
   */
  async cleanupOldBackups(olderThanDays: number): Promise<number> {
    const backups = await this.listBackups();
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - olderThanDays);

    let deletedCount = 0;

    for (const backup of backups) {
      if (backup.timestamp < cutoffDate) {
        await fs.remove(backup.path);
        deletedCount++;
      }
    }

    return deletedCount;
  }

  /**
   * Create a database snapshot using SQLite backup API
   */
  private async createSnapshot(
    sourceDb: BetterSqlite3.Database,
    targetPath: string
  ): Promise<void> {
    // Ensure target directory exists
    await fs.ensureDir(path.dirname(targetPath));

    // Use SQLite backup API for consistent snapshot
    await sourceDb.backup(targetPath);
  }

  /**
   * Compress a file using gzip
   */
  private async compressFile(
    sourcePath: string,
    targetPath: string
  ): Promise<void> {
    const source = createReadStream(sourcePath);
    const destination = createWriteStream(targetPath);
    const gzip = createGzip({ level: 9 }); // Maximum compression

    await pipeline(source, gzip, destination);
  }

  /**
   * Decompress a gzip file
   */
  private async decompressFile(
    sourcePath: string,
    targetPath: string
  ): Promise<void> {
    const source = createReadStream(sourcePath);
    const destination = createWriteStream(targetPath);
    const gunzip = createGunzip();

    await pipeline(source, gunzip, destination);
  }
}

/**
 * Schedule automatic backups
 */
export class BackupScheduler {
  private intervalId?: ReturnType<typeof setInterval>;

  constructor(
    private manager: DatabaseBackupManager,
    private db: BetterSqlite3.Database,
    private dbPath: string
  ) {}

  /**
   * Start automatic backup schedule
   */
  start(intervalMs: number, options: BackupOptions = {}): void {
    this.stop(); // Stop any existing schedule

    this.intervalId = setInterval(async () => {
      try {
        const metadata = await this.manager.backup(this.db, this.dbPath, options);
        console.log(`Automatic backup created: ${metadata.filename} (${this.formatBytes(metadata.size)})`);
      } catch (error: any) {
        console.error('Automatic backup failed:', error.message);
      }
    }, intervalMs);

    console.log(`Backup scheduler started (interval: ${intervalMs}ms)`);
  }

  /**
   * Stop automatic backup schedule
   */
  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = undefined;
      console.log('Backup scheduler stopped');
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';

    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
  }
}

/**
 * Export database to JSON (for data migration/inspection)
 */
export async function exportToJson(
  db: BetterSqlite3.Database,
  outputPath: string
): Promise<void> {
  const tables = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `).all() as any[];

  const exportData: Record<string, any[]> = {};

  for (const table of tables) {
    const tableName = table.name;
    const rows = db.prepare(`SELECT * FROM ${tableName}`).all();
    exportData[tableName] = rows;
  }

  await fs.writeJson(outputPath, exportData, { spaces: 2 });
}

/**
 * Import database from JSON
 */
export async function importFromJson(
  db: BetterSqlite3.Database,
  inputPath: string
): Promise<void> {
  const data = await fs.readJson(inputPath);

  const insert = db.transaction(() => {
    for (const [tableName, rows] of Object.entries(data)) {
      const rowsArray = rows as any[];
      if (!rowsArray || rowsArray.length === 0) continue;

      const columns = Object.keys(rowsArray[0]);
      const placeholders = columns.map(() => '?').join(', ');
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO ${tableName} (${columns.join(', ')}) VALUES (${placeholders})`
      );

      for (const row of rowsArray) {
        const values = columns.map(col => (row as any)[col]);
        stmt.run(...values);
      }
    }
  });

  insert();
}

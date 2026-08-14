import { DatabaseSync, backup } from "node:sqlite";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { initializeSchema } from "./schema";

export interface SqlRunResult {
  success: true;
  meta: { changes: number; last_row_id: number | bigint };
}

export interface SqlAllResult<T> {
  success: true;
  results: T[];
}

type SqlValue = null | number | bigint | string | Uint8Array;

export class SqlStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly values: SqlValue[] = [],
  ) {}

  bind(...values: unknown[]): SqlStatement {
    return new SqlStatement(this.db, this.sql, values as SqlValue[]);
  }

  async run(): Promise<SqlRunResult> {
    return this.runSync();
  }

  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.values) as T | undefined) ?? null;
  }

  async all<T>(): Promise<SqlAllResult<T>> {
    return {
      success: true,
      results: this.db.prepare(this.sql).all(...this.values) as T[],
    };
  }

  runSync(): SqlRunResult {
    const result = this.db.prepare(this.sql).run(...this.values);
    return {
      success: true,
      meta: {
        changes: Number(result.changes),
        last_row_id: result.lastInsertRowid,
      },
    };
  }
}

export class SqlDatabase {
  private database: DatabaseSync;

  constructor(public readonly filePath: string) {
    this.database = this.open(filePath);
  }

  prepare(sql: string): SqlStatement {
    return new SqlStatement(this.database, sql);
  }

  async batch(statements: SqlStatement[]): Promise<SqlRunResult[]> {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.runSync());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  exec(sql: string): void {
    this.database.exec(sql);
  }

  close(): void {
    this.database.close();
  }

  async createBackup(destination: string): Promise<void> {
    await mkdir(dirname(destination), { recursive: true });
    await backup(this.database, destination, { rate: 100 });
  }

  async replaceFromBackup(source: string, recoveryDestination: string): Promise<void> {
    validateBackup(source);
    await this.createBackup(recoveryDestination);
    this.close();
    try {
      await copyFile(source, this.filePath);
      this.database = this.open(this.filePath);
    } catch (error) {
      await copyFile(recoveryDestination, this.filePath);
      this.database = this.open(this.filePath);
      throw error;
    }
  }

  private open(filePath: string): DatabaseSync {
    const database = new DatabaseSync(filePath, {
      enableForeignKeyConstraints: true,
      timeout: 5_000,
    });
    database.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    initializeSchema(database);
    return database;
  }
}

function validateBackup(filePath: string): void {
  const candidate = new DatabaseSync(filePath, { readOnly: true });
  try {
    const integrity = candidate.prepare("PRAGMA integrity_check").get() as Record<string, unknown>;
    if (!Object.values(integrity).includes("ok")) {
      throw new Error("备份文件校验失败，未恢复任何数据。");
    }
    const tables = candidate
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('leads', 'drafts', 'activities', 'suppressions', 'discovery_runs', 'app_settings')")
      .all() as Array<{ name: string }>;
    if (tables.length < 6) throw new Error("这不是有效的 FEITELI Lead Desk 备份文件。");
  } finally {
    candidate.close();
  }
}

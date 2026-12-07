import { DatabaseSync } from 'node:sqlite';
import Decimal from 'decimal.js';
import type {
  ReimbursementInput,
  ReimbursementItem,
  ReimbursementStatus,
  ReimbursementSummary,
} from '../shared/types';

export class ReimbursementStore {
  private readonly db: DatabaseSync;

  constructor(filePath: string) {
    const db = new DatabaseSync(filePath);
    try {
      db.exec(`
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS reimbursements (
          id TEXT PRIMARY KEY NOT NULL,
          created_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed')),
          item_count INTEGER NOT NULL CHECK (item_count > 0),
          total_amount TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS reimbursement_items (
          reimbursement_id TEXT NOT NULL REFERENCES reimbursements(id),
          position INTEGER NOT NULL,
          file_name TEXT NOT NULL,
          page_index INTEGER NOT NULL,
          page_count INTEGER NOT NULL,
          category_label TEXT NOT NULL,
          amount TEXT NOT NULL,
          layout_mode TEXT NOT NULL,
          PRIMARY KEY (reimbursement_id, position)
        ) STRICT;
      `);
    } catch (error) {
      db.close();
      throw error;
    }
    this.db = db;
  }

  save({ id, items }: ReimbursementInput): void {
    const total = items.reduce((sum, item) => sum.plus(item.amount), new Decimal(0)).toFixed(2);
    const insertRecord = this.db.prepare(`
      INSERT INTO reimbursements (id, created_at, item_count, total_amount)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (id) DO NOTHING
    `);
    const insertItem = this.db.prepare(`
      INSERT INTO reimbursement_items (
        reimbursement_id, position, file_name, page_index, page_count, category_label, amount, layout_mode
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const { changes } = insertRecord.run(id, new Date().toISOString(), items.length, total);
      if (changes > 0) {
        items.forEach((item, position) => {
          insertItem.run(
            id,
            position,
            item.fileName,
            item.pageIndex,
            item.pageCount,
            item.categoryLabel,
            new Decimal(item.amount).toFixed(2),
            item.layoutMode,
          );
        });
      }
      this.db.exec('COMMIT');
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  list(): ReimbursementSummary[] {
    return this.db
      .prepare(
        `
        SELECT id, created_at AS createdAt, status, item_count AS itemCount, total_amount AS totalAmount
        FROM reimbursements
        ORDER BY created_at DESC, rowid DESC
      `,
      )
      .all() as unknown as ReimbursementSummary[];
  }

  getItems(id: string): ReimbursementItem[] {
    return this.db
      .prepare(
        `
        SELECT file_name AS fileName, page_index AS pageIndex, page_count AS pageCount,
          category_label AS categoryLabel, amount, layout_mode AS layoutMode
        FROM reimbursement_items
        WHERE reimbursement_id = ?
        ORDER BY position
      `,
      )
      .all(id) as unknown as ReimbursementItem[];
  }

  updateStatus(id: string, status: ReimbursementStatus): void {
    const { changes } = this.db
      .prepare('UPDATE reimbursements SET status = ? WHERE id = ?')
      .run(status, id);
    if (changes === 0) throw new Error('报销记录不存在');
  }

  close(): void {
    this.db.close();
  }
}

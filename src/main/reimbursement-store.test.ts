import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { ReimbursementInput } from '../shared/types';
import { ReimbursementStore } from './reimbursement-store';

function sampleRecord(): ReimbursementInput {
  const first = {
    fileName: 'synthetic.pdf',
    pageIndex: 0,
    pageCount: 2,
    categoryLabel: '办公用品',
    amount: '0.10',
    layoutMode: 'standard_2up' as const,
  };
  return { id: crypto.randomUUID(), items: [first, { ...first, pageIndex: 1, amount: '0.20' }] };
}

describe('ReimbursementStore', () => {
  it('retains ordered details, exact amounts and updated status when reopened', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'invoice-reimbursements-'));
    const filePath = path.join(directory, 'reimbursements.sqlite');
    const input = sampleRecord();
    try {
      const store = new ReimbursementStore(filePath);
      try {
        store.save(input);
        store.updateStatus(input.id, 'completed');
        store.save(input);
      } finally {
        store.close();
      }
      const reopened = new ReimbursementStore(filePath);
      try {
        expect(reopened.list()).toMatchObject([
          { id: input.id, status: 'completed', itemCount: 2, totalAmount: '0.30' },
        ]);
        expect(reopened.getItems(input.id)).toEqual(input.items);
      } finally {
        reopened.close();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rolls back the record and all its items if a write fails', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'invoice-reimbursement-rollback-'));
    const filePath = path.join(directory, 'reimbursements.sqlite');
    const store = new ReimbursementStore(filePath);
    try {
      const db = new DatabaseSync(filePath);
      try {
        db.exec(`
          CREATE TRIGGER fail_second_item BEFORE INSERT ON reimbursement_items
          WHEN NEW.position = 1
          BEGIN
            SELECT RAISE(ABORT, 'simulated write failure');
          END;
        `);
      } finally {
        db.close();
      }
      const input = sampleRecord();
      expect(() => store.save(input)).toThrow('simulated write failure');
      expect(store.list()).toEqual([]);
      expect(store.getItems(input.id)).toEqual([]);
    } finally {
      store.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

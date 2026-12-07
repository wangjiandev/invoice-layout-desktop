import Decimal from 'decimal.js';
import {
  invoiceCategories,
  type InvoiceCategory,
  type InvoiceItem,
  type InvoiceStatistics,
} from './types';

const MONEY_PATTERN = /^\d+(?:\.\d{1,2})?$/;

export function parseMoney(value: string | null): Decimal | null {
  if (value === null || !MONEY_PATTERN.test(value.trim())) return null;

  try {
    const amount = new Decimal(value);
    return amount.isNegative() ? null : amount;
  } catch {
    return null;
  }
}

export function normalizeMoney(value: string): string | null {
  const amount = parseMoney(value.trim());
  return amount?.toDecimalPlaces(2).toFixed(2) ?? null;
}

export function calculateStatistics(items: InvoiceItem[]): InvoiceStatistics {
  const categories = new Map<InvoiceCategory, { count: number; amount: Decimal }>(
    invoiceCategories.map((category) => [category, { count: 0, amount: new Decimal(0) }]),
  );
  let valuedCount = 0;
  for (const item of items) {
    const subtotal = categories.get(item.category) ?? { count: 0, amount: new Decimal(0) };
    subtotal.count += 1;
    const amount = parseMoney(item.amount);
    if (amount !== null) {
      subtotal.amount = subtotal.amount.plus(amount);
      valuedCount += 1;
    }
    categories.set(item.category, subtotal);
  }

  const byCategory = Array.from(categories, ([category, { count, amount }]) => ({
    category,
    count,
    amount: amount.toFixed(2),
  }));
  const totalAmount = byCategory.reduce(
    (sum, statistic) => sum.plus(statistic.amount),
    new Decimal(0),
  );

  return {
    totalCount: items.length,
    valuedCount,
    totalAmount: totalAmount.toFixed(2),
    byCategory,
  };
}

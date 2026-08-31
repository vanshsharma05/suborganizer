import { describe, expect, it } from 'vitest';
import { toCSV, monthlyReport, exportFilename, type ExportRow } from './export-data';

const row = (over: Partial<ExportRow> = {}): ExportRow => ({
  kind: 'expense', name: 'Swiggy', amount: 1200, currency: 'INR',
  category: 'Food', date: '2026-08-12', ...over,
});

describe('toCSV', () => {
  it('writes a header and a row per entry', () => {
    const lines = toCSV([row(), row({ name: 'Netflix', kind: 'subscription' })])
      .trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('Type');
    expect(lines[1]).toContain('Swiggy');
  });

  it('escapes quotes and commas rather than breaking the row', () => {
    const csv = toCSV([row({ name: 'Bob "Cafe", Delhi' })]);
    expect(csv).toContain('"Bob ""Cafe"", Delhi"');
    expect(csv.trim().split('\r\n')).toHaveLength(2);
  });

  // Merchant names come from scanned email, which is to say from strangers, and
  // a cell starting with = is executable in Excel, Sheets and LibreOffice.
  it('defuses spreadsheet formulas', () => {
    for (const evil of ['=HYPERLINK("http://x","c")', '+1+1', '-1+1', '@SUM(A1)']) {
      const csv = toCSV([row({ name: evil })]);
      expect(csv).toContain('"\'' + evil.replace(/"/g, '""'));
    }
  });

  it('is still valid with no rows', () => {
    expect(toCSV([]).trim().split('\r\n')).toHaveLength(1);
  });
});

describe('monthlyReport', () => {
  const fmt = (n: number): string => 'Rs' + Math.round(n);
  const base = {
    monthLabel: 'August 2026', spent: 18000, subscriptionCost: 2400, total: 20400,
    byCategory: [['Food', 9000], ['Shopping', 6000]] as [string, number][],
    topMerchants: [['Swiggy', 5000]] as [string, number][],
    transactionCount: 34, budget: null as number | null,
  };

  it('leads with the total', () => {
    expect(monthlyReport(base, fmt).split('\n')[2]).toContain('Rs20400');
  });

  it('says by how much the budget was missed', () => {
    expect(monthlyReport({ ...base, budget: 18000 }, fmt)).toContain('over by Rs2400');
  });

  it('says when it was met', () => {
    expect(monthlyReport({ ...base, budget: 25000 }, fmt)).toContain('under by Rs4600');
  });

  it('leaves the budget line out entirely when none is set', () => {
    expect(monthlyReport(base, fmt)).not.toContain('Budget');
  });

  it('does not divide by zero in an empty month', () => {
    const text = monthlyReport(
      {
        ...base, spent: 0, subscriptionCost: 0, total: 0,
        byCategory: [['Food', 0]], transactionCount: 0,
      },
      fmt,
    );
    expect(text).not.toContain('NaN');
  });
});

describe('exportFilename', () => {
  it('sorts chronologically and carries no spaces', () => {
    expect(exportFilename('all', '2026-08')).toBe('suborganizer-all-2026-08.csv');
  });
});

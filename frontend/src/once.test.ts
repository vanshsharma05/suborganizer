import { describe, expect, it } from 'vitest';
import { once } from './once';

type Row = { id: string; amount: number };

/** A server that can lose its answers. */
function server() {
  const rows = new Map<string, Row>();
  let lose = 0;
  let made = 0;
  const save = (amount: number) => once<Row>({
    table: 'expenses', input: { amount }, newId: () => `id${++made}`,
    insert: async ([id]) => {
      if (rows.has(id)) return { data: null, error: { code: '23505', message: 'taken' } };
      rows.set(id, { id, amount });
      if (lose > 0) {
        lose -= 1;
        return { data: null, error: { message: 'Network request failed' } };
      }
      return { data: rows.get(id)!, error: null };
    },
    read: async ([id]) => ({ data: rows.get(id) ?? null, error: null }),
  });
  return { rows, save, loseNext: () => { lose += 1; } };
}

describe('once', () => {
  it('does not add a second row when the first answer was lost', async () => {
    const s = server();
    s.loseNext();
    expect((await s.save(20)).error).not.toBeNull();
    expect((await s.save(20)).data).toMatchObject({ amount: 20 });
    expect(s.rows.size).toBe(1);
  });
  it('gives two taps at the same moment one row', async () => {
    const s = server();
    const [a, b] = await Promise.all([s.save(30), s.save(30)]);
    expect(a.data?.id).toBe(b.data?.id);
    expect(s.rows.size).toBe(1);
  });
  it('lets the same thing be bought again later', async () => {
    const s = server();
    await s.save(40);
    await s.save(40);
    expect(s.rows.size).toBe(2);
  });
});

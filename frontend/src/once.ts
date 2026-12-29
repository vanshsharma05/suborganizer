/**
 * Saves a new row exactly once.
 *
 * On a bad connection a save can reach the server while its answer is lost, and
 * the person tries again. The app picks the row's id itself and keeps it until
 * the save is known to have worked, so the second try finds the first one's row
 * instead of adding another.
 */

/** What Postgres answers when the id is already there. */
const TAKEN = '23505';

/** Ids of saves that have not been confirmed, by what was being saved. */
const waiting = new Map<string, string[]>();

export async function once<T>({ table, input, count = 1, newId, insert, read }: {
  table: string;
  input: unknown;
  count?: number;
  newId: () => string;
  /** Rejects with the server's own error, so its code can be read. */
  insert: (ids: string[]) => PromiseLike<{ data: T | null; error: { code?: string; message: string } | null }>;
  read: (ids: string[]) => PromiseLike<{ data: T | null; error: { code?: string; message: string } | null }>;
}): Promise<{ data: T | null; error: { code?: string; message: string } | null }> {
  const key = `${table}:${JSON.stringify(input)}`;
  const ids = waiting.get(key) ?? Array.from({ length: count }, newId);
  waiting.set(key, ids);

  let answer = await insert(ids);
  if (answer.error?.code === TAKEN) {
    // Nothing under that id means something else clashed, and that is an error.
    const saved = await read(ids);
    if (saved.data) answer = saved;
  }
  // Kept after a failure, for the next try. Let go once it is saved.
  if (!answer.error) waiting.delete(key);
  return answer;
}

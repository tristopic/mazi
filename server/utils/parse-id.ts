/** The largest id a PostgreSQL integer column can hold. */
export const MAX_ID = 2_147_483_647;

/**
 * The one way an id from an address is read: plain digits, or nothing.
 *
 * A check and the handler behind it must read the same number. `parseInt`
 * makes 0 of «0x2» and `Number` makes 2, so a text was checked as one and
 * served as the other.
 */
export function parseId(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return undefined;
  const id = Number(value);
  return id <= MAX_ID ? id : undefined;
}

import pg from 'pg';

const NUMERIC_OIDS = new Set([20, 21, 23, 700, 701, 1700]);
const DATE_OIDS = new Set([1082, 1114, 1184]);

/**
 * Type parsers for SQL executed in the sandbox and stored as canonical values.
 * Numeric and date/time values stay as PostgreSQL text so that bigint/numeric
 * precision is preserved and comparisons are deterministic.
 */
export const rawPgTypes = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (NUMERIC_OIDS.has(oid) || DATE_OIDS.has(oid)) {
      return (value: string) => value;
    }
    return pg.types.getTypeParser(oid, format);
  },
};

export { pg };

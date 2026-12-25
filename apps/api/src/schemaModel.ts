import {
  COLUMN_TYPES,
  type ColumnDef,
  type ColumnType,
  type DatasetDraft,
  type SchemaModel,
  type SeedCell,
  type TableDef,
} from './models.js';

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,29}$/;
const RESERVED = new Set([
  'all', 'and', 'any', 'as', 'asc', 'between', 'by', 'case', 'cast', 'check', 'collate',
  'column', 'constraint', 'create', 'cross', 'current_date', 'current_time',
  'current_timestamp', 'default', 'delete', 'desc', 'distinct', 'do', 'drop', 'else',
  'end', 'except', 'exists', 'false', 'fetch', 'for', 'foreign', 'from', 'full', 'grant',
  'group', 'having', 'in', 'inner', 'insert', 'intersect', 'into', 'is', 'join', 'lateral',
  'left', 'like', 'limit', 'not', 'null', 'offset', 'on', 'only', 'or', 'order', 'outer',
  'over', 'partition', 'primary', 'references', 'returning', 'right', 'select', 'set',
  'some', 'table', 'then', 'to', 'true', 'union', 'unique', 'update', 'user', 'using',
  'values', 'when', 'where', 'window', 'with',
]);

const SQL_TYPES: Record<ColumnType, string> = {
  integer: 'integer',
  bigint: 'bigint',
  numeric: 'numeric',
  text: 'text',
  boolean: 'boolean',
  date: 'date',
  timestamptz: 'timestamptz',
};

export function quoteIdent(identifier: string): string {
  if (!identifier || identifier.includes('\0')) {
    throw new ModelError('Некорректный идентификатор');
  }
  return `"${identifier.replaceAll('"', '""')}"`;
}

function qualified(schemaName: string, tableName: string): string {
  return `${quoteIdent(schemaName)}.${quoteIdent(tableName)}`;
}

function validateIdentifier(name: string, what: string): void {
  if (!IDENTIFIER.test(name) || RESERVED.has(name)) {
    throw new ModelError(`${what} «${name}»: нужно имя в lower_snake_case без зарезервированных слов`);
  }
}

export function validateSchemaModel(schema: SchemaModel): void {
  if (!Array.isArray(schema.tables) || schema.tables.length < 2 || schema.tables.length > 4) {
    throw new ModelError('В схеме должно быть от 2 до 4 таблиц');
  }

  const tableMap = new Map<string, TableDef>();
  for (const table of schema.tables) {
    validateIdentifier(table.name, 'Таблица');
    if (tableMap.has(table.name)) throw new ModelError(`Таблица «${table.name}» описана дважды`);
    if (!Array.isArray(table.columns) || table.columns.length < 1 || table.columns.length > 10) {
      throw new ModelError(`В таблице «${table.name}» должно быть от 1 до 10 колонок`);
    }
    tableMap.set(table.name, table);
  }

  for (const table of schema.tables) {
    if (typeof table.description !== 'string' || !table.description.trim()) {
      throw new ModelError(`У таблицы «${table.name}» нет описания`);
    }
    const columnNames = new Set<string>();
    let pkCount = 0;

    for (const column of table.columns) {
      validateIdentifier(column.name, 'Колонка');
      if (columnNames.has(column.name)) {
        throw new ModelError(`Колонка «${table.name}.${column.name}» описана дважды`);
      }
      columnNames.add(column.name);
      if (!COLUMN_TYPES.includes(column.type)) {
        throw new ModelError(`Неподдерживаемый тип колонки «${table.name}.${column.name}»`);
      }
      if (column.primaryKey) {
        pkCount += 1;
        if (column.nullable) throw new ModelError('Первичный ключ не может быть NULL');
        if (column.type !== 'integer' && column.type !== 'bigint') {
          throw new ModelError('Первичный ключ должен иметь тип integer или bigint');
        }
      }
      if (column.references) {
        const target = tableMap.get(column.references.table);
        if (!target) {
          throw new ModelError(`Внешний ключ ссылается на неизвестную таблицу «${column.references.table}»`);
        }
        if (target.name === table.name) {
          throw new ModelError('Самоссылающиеся внешние ключи в этом тренажёре не поддерживаются');
        }
        const targetColumn = target.columns.find((item) => item.name === column.references!.column);
        if (!targetColumn || !targetColumn.primaryKey) {
          throw new ModelError('Внешний ключ должен ссылаться на первичный ключ другой таблицы');
        }
        if (
          !['integer', 'bigint'].includes(column.type) ||
          !['integer', 'bigint'].includes(targetColumn.type)
        ) {
          throw new ModelError('Внешний ключ должен иметь целочисленный тип');
        }
      }
    }

    if (pkCount !== 1) {
      throw new ModelError(`В таблице «${table.name}» должен быть ровно один первичный ключ`);
    }
  }

  // Also rejects FK cycles.
  topologicalTables(schema);
}

/** Tables ordered so that every referenced parent comes before its children. */
export function topologicalTables(schema: SchemaModel): TableDef[] {
  const byName = new Map(schema.tables.map((table) => [table.name, table]));
  const parents = new Map<string, Set<string>>();
  const children = new Map<string, Set<string>>();

  for (const table of schema.tables) {
    parents.set(table.name, new Set());
    children.set(table.name, new Set());
  }

  for (const table of schema.tables) {
    for (const column of table.columns) {
      if (!column.references) continue;
      const parent = tableMapName(byName, column.references.table);
      parents.get(table.name)!.add(parent);
      children.get(parent)!.add(table.name);
    }
  }

  const queue = schema.tables
    .filter((table) => parents.get(table.name)!.size === 0)
    .map((table) => table.name);
  const ordered: TableDef[] = [];

  while (queue.length > 0) {
    const name = queue.shift()!;
    ordered.push(byName.get(name)!);
    for (const child of children.get(name)!) {
      const pending = parents.get(child)!;
      pending.delete(name);
      if (pending.size === 0) queue.push(child);
    }
  }

  if (ordered.length !== schema.tables.length) {
    throw new ModelError('Внешние ключи образуют цикл между таблицами');
  }

  return ordered;
}

function tableMapName(map: Map<string, TableDef>, name: string): string {
  if (!map.has(name)) throw new ModelError(`Неизвестная таблица «${name}»`);
  return name;
}

export function compileSchemaSql(schema: SchemaModel, schemaName: string): string[] {
  const statements: string[] = [];

  for (const table of schema.tables) {
    const pk = table.columns.find((column) => column.primaryKey)!;
    const definitions: string[] = [];

    for (const column of table.columns) {
      definitions.push(
        `${quoteIdent(column.name)} ${SQL_TYPES[column.type]}${column.nullable ? '' : ' NOT NULL'}`,
      );
    }
    definitions.push(`PRIMARY KEY (${quoteIdent(pk.name)})`);
    for (const column of table.columns) {
      if (column.unique && !column.primaryKey) {
        definitions.push(`UNIQUE (${quoteIdent(column.name)})`);
      }
    }

    statements.push(
      `CREATE TABLE ${qualified(schemaName, table.name)} (\n  ${definitions.join(',\n  ')}\n)`,
    );
  }

  let fkIndex = 0;
  for (const table of schema.tables) {
    for (const column of table.columns) {
      if (!column.references) continue;
      const constraint = `fk_${table.name.slice(0, 20)}_${column.name.slice(0, 20)}_${fkIndex++}`;
      statements.push(
        `ALTER TABLE ${qualified(schemaName, table.name)} ` +
          `ADD CONSTRAINT ${quoteIdent(constraint)} FOREIGN KEY (${quoteIdent(column.name)}) ` +
          `REFERENCES ${qualified(schemaName, column.references.table)}(${quoteIdent(column.references.column)})`,
      );
    }
  }

  return statements;
}

const INTEGER_RE = /^-?\d+$/;
const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMPTZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function coerceCell(column: ColumnDef, raw: SeedCell, context = ''): unknown {
  if (raw === null) {
    if (!column.nullable) {
      throw new ModelError(`${context}: колонка ${column.name} не может быть NULL`);
    }
    return null;
  }
  if (typeof raw !== 'string') {
    throw new ModelError(`${context}: значение колонки ${column.name} должно быть строкой или null`);
  }

  switch (column.type) {
    case 'integer':
    case 'bigint':
      if (!INTEGER_RE.test(raw)) {
        throw new ModelError(`${context}: «${raw}» не целое число для ${column.name}`);
      }
      return raw;
    case 'numeric':
      if (!NUMERIC_RE.test(raw)) {
        throw new ModelError(`${context}: «${raw}» не число для ${column.name}`);
      }
      return raw;
    case 'boolean': {
      const normalized = raw.toLowerCase();
      if (normalized !== 'true' && normalized !== 'false') {
        throw new ModelError(`${context}: «${raw}» не boolean для ${column.name}`);
      }
      return normalized === 'true';
    }
    case 'date': {
      if (!DATE_RE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
        throw new ModelError(`${context}: «${raw}» не дата YYYY-MM-DD для ${column.name}`);
      }
      const parsed = new Date(`${raw}T00:00:00Z`);
      if (parsed.toISOString().slice(0, 10) !== raw) {
        throw new ModelError(`${context}: несуществующая дата «${raw}» для ${column.name}`);
      }
      return raw;
    }
    case 'timestamptz':
      if (!TIMESTAMPTZ_RE.test(raw) || Number.isNaN(Date.parse(raw))) {
        throw new ModelError(`${context}: «${raw}» не ISO 8601 timestamp с часовым поясом для ${column.name}`);
      }
      return raw;
    case 'text':
      return raw;
  }
}

export function validateDatasetDraft(schema: SchemaModel, dataset: DatasetDraft): void {
  if (typeof dataset.name !== 'string' || !dataset.name.trim() || dataset.name.length > 40) {
    throw new ModelError('У набора данных нет корректного имени');
  }
  if (typeof dataset.description !== 'string' || !dataset.description.trim()) {
    throw new ModelError(`У набора данных «${dataset.name}» нет описания`);
  }
  if (dataset.visibility !== 'visible' && dataset.visibility !== 'hidden') {
    throw new ModelError('Неизвестный тип набора данных');
  }
  if (!Array.isArray(dataset.rows)) throw new ModelError('rows должен быть массивом');

  const tableMap = new Map(schema.tables.map((table) => [table.name, table]));
  const counts = new Map<string, number>();
  for (const table of schema.tables) counts.set(table.name, 0);

  dataset.rows.forEach((row, index) => {
    const table = tableMap.get(row.table);
    if (!table) {
      throw new ModelError(`Набор «${dataset.name}»: неизвестная таблица «${row.table}»`);
    }
    if (!Array.isArray(row.values) || row.values.length !== table.columns.length) {
      throw new ModelError(
        `Набор «${dataset.name}», строка ${index + 1}: у таблицы ${table.name} должно быть ${table.columns.length} значений`,
      );
    }
    row.values.forEach((value, columnIndex) => {
      coerceCell(
        table.columns[columnIndex]!,
        value,
        `Набор «${dataset.name}», таблица ${table.name}, строка ${index + 1}`,
      );
    });
    const next = (counts.get(table.name) ?? 0) + 1;
    counts.set(table.name, next);
    if (next > 12) {
      throw new ModelError(`Набор «${dataset.name}»: слишком много строк в таблице ${table.name}`);
    }
  });

  if (dataset.visibility === 'visible') {
    for (const table of schema.tables) {
      const count = counts.get(table.name) ?? 0;
      if (count < 1) {
        throw new ModelError(`Видимый набор должен содержать строки таблицы ${table.name}`);
      }
      if (count > 10) {
        throw new ModelError(`В видимом наборе слишком много строк таблицы ${table.name}`);
      }
    }
  }
}

export function validateDatasets(schema: SchemaModel, datasets: DatasetDraft[]): void {
  if (!Array.isArray(datasets) || datasets.length < 3 || datasets.length > 4) {
    throw new ModelError('Нужно 3 или 4 набора данных: один видимый и 2–3 скрытых');
  }
  const visible = datasets.filter((dataset) => dataset.visibility === 'visible');
  const hidden = datasets.filter((dataset) => dataset.visibility === 'hidden');
  if (visible.length !== 1) throw new ModelError('Нужен ровно один видимый набор данных');
  if (hidden.length < 2) throw new ModelError('Нужно минимум два скрытых набора данных');

  const names = new Set<string>();
  for (const dataset of datasets) {
    if (names.has(dataset.name)) throw new ModelError(`Имя набора «${dataset.name}» повторяется`);
    names.add(dataset.name);
    validateDatasetDraft(schema, dataset);
  }

  const totalRows = datasets.reduce((sum, dataset) => sum + dataset.rows.length, 0);
  if (totalRows > 160) throw new ModelError('Слишком большой объём тестовых данных');
}

export interface InsertStatement {
  text: string;
  values: unknown[];
}

export function buildInsertStatements(
  schema: SchemaModel,
  rows: DatasetDraft['rows'],
  schemaName: string,
): InsertStatement[] {
  const byTable = new Map<string, DatasetDraft['rows']>();
  for (const table of schema.tables) byTable.set(table.name, []);
  for (const row of rows) {
    const bucket = byTable.get(row.table);
    if (!bucket) throw new ModelError(`Неизвестная таблица «${row.table}»`);
    bucket.push(row);
  }

  const statements: InsertStatement[] = [];
  for (const table of topologicalTables(schema)) {
    const tableRows = byTable.get(table.name) ?? [];
    const columnsSql = table.columns.map((column) => quoteIdent(column.name)).join(', ');
    for (const row of tableRows) {
      const values = table.columns.map((column, index) =>
        coerceCell(column, row.values[index]!, `Таблица ${table.name}`),
      );
      const placeholders = table.columns.map((_, index) => `$${index + 1}`).join(', ');
      statements.push({
        text: `INSERT INTO ${qualified(schemaName, table.name)} (${columnsSql}) VALUES (${placeholders})`,
        values,
      });
    }
  }
  return statements;
}

export function tableByName(schema: SchemaModel, name: string): TableDef {
  const table = schema.tables.find((item) => item.name === name);
  if (!table) throw new ModelError(`Неизвестная таблица «${name}»`);
  return table;
}

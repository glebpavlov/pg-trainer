import test from 'node:test';
import assert from 'node:assert/strict';
import type { DatasetDraft, SchemaModel } from '../src/models.js';
import {
  buildInsertStatements,
  compileSchemaSql,
  ModelError,
  topologicalTables,
  validateDatasets,
  validateSchemaModel,
} from '../src/schemaModel.js';

function schema(orderFirst = false): SchemaModel {
  const customers = {
    name: 'customers',
    description: 'Клиенты',
    columns: [
      { name: 'id', type: 'integer' as const, nullable: false, primaryKey: true, unique: false, references: null },
      { name: 'name', type: 'text' as const, nullable: false, primaryKey: false, unique: false, references: null },
    ],
  };
  const orders = {
    name: 'orders',
    description: 'Заказы',
    columns: [
      { name: 'id', type: 'integer' as const, nullable: false, primaryKey: true, unique: false, references: null },
      {
        name: 'customer_id',
        type: 'integer' as const,
        nullable: false,
        primaryKey: false,
        unique: false,
        references: { table: 'customers', column: 'id' },
      },
      { name: 'total', type: 'numeric' as const, nullable: false, primaryKey: false, unique: false, references: null },
    ],
  };
  return { tables: orderFirst ? [orders, customers] : [customers, orders] };
}

function datasets(): DatasetDraft[] {
  return [
    {
      name: 'visible',
      visibility: 'visible',
      description: 'Базовый пример',
      rows: [
        { table: 'customers', values: ['1', 'Анна'] },
        { table: 'orders', values: ['10', '1', '100.50'] },
      ],
    },
    {
      name: 'hidden_one',
      visibility: 'hidden',
      description: 'Нет заказов',
      rows: [{ table: 'customers', values: ['2', 'Борис'] }],
    },
    {
      name: 'hidden_two',
      visibility: 'hidden',
      description: 'Пустая таблица',
      rows: [],
    },
  ];
}

test('schema compiles to quoted DDL with primary keys and external keys', () => {
  const statements = compileSchemaSql(schema(true), 's_test');
  assert.equal(statements.length, 3);
  assert.match(statements[0]!, /CREATE TABLE "s_test"\."orders"/);
  assert.match(statements[0]!, /PRIMARY KEY \("id"\)/);
  assert.match(statements[2]!, /FOREIGN KEY \("customer_id"\) REFERENCES "s_test"\."customers"\("id"\)/);
});

test('referenced parent tables are inserted before children regardless of declaration order', () => {
  const inserts = buildInsertStatements(schema(true), datasets()[0]!.rows, 's_test');
  assert.equal(inserts.length, 2);
  assert.match(inserts[0]!.text, /INSERT INTO "s_test"\."customers"/);
  assert.deepEqual(inserts[0]!.values, ['1', 'Анна']);
  assert.match(inserts[1]!.text, /INSERT INTO "s_test"\."orders"/);
  assert.deepEqual(inserts[1]!.values, ['10', '1', '100.50']);
});

test('dataset validation requires one visible set and at least two hidden sets', () => {
  validateSchemaModel(schema());
  validateDatasets(schema(), datasets());
  assert.equal(topologicalTables(schema(true))[0]!.name, 'customers');

  assert.throws(
    () => validateDatasets(schema(), datasets().slice(0, 2)),
    /Нужно 3 или 4 набора данных/,
  );
  const withEmptyVisible = datasets();
  withEmptyVisible[0]!.rows = [];
  assert.throws(() => validateDatasets(schema(), withEmptyVisible), /Видимый набор/);
});

test('schema validation rejects missing primary keys, reserved names, cycles and self references', () => {
  const noPk = schema();
  noPk.tables[0]!.columns[0]!.primaryKey = false;
  assert.throws(() => validateSchemaModel(noPk), ModelError);

  const reserved = schema();
  reserved.tables[0]!.name = 'user';
  assert.throws(() => validateSchemaModel(reserved), /зарезервированных/);

  const selfRef = schema();
  selfRef.tables[0]!.columns[1] = {
    ...selfRef.tables[0]!.columns[1]!,
    type: 'integer',
    references: { table: 'customers', column: 'id' },
  };
  assert.throws(() => validateSchemaModel(selfRef), /Самоссылающиеся/);

  const cycle = schema();
  cycle.tables[0]!.columns.push({
    name: 'favorite_order_id',
    type: 'integer',
    nullable: true,
    primaryKey: false,
    unique: false,
    references: { table: 'orders', column: 'id' },
  });
  assert.throws(() => validateSchemaModel(cycle), /цикл/i);
});

test('cell coercion checks types and NULL constraints', () => {
  const drafts = datasets();
  drafts[0]!.rows[0]!.values = ['1', null];
  assert.throws(() => validateDatasets(schema(), drafts), /не может быть NULL/);

  const badNumeric = datasets();
  badNumeric[0]!.rows[1]!.values = ['10', '1', 'сто'];
  assert.throws(() => validateDatasets(schema(), badNumeric), /не число/);
});

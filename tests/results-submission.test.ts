import assert from 'node:assert/strict';
import { test } from 'node:test';
import Papa from 'papaparse';
import {
  applyInferredHeaders,
  inferColumnRoles,
  mergeSplitNameColumns,
  unresolvedRoles,
} from '../src/lib/column-inference';
import {
  buildCanonicalCsv,
  findUnrecognizedCategories,
  validateResultsData,
} from '../src/lib/results-submission';

test('suggests male categories for Open results without changing other suggestions', () => {
  const corrections = findUnrecognizedCategories({
    headers: ['Category'],
    rows: [
      ['Open'],
      ['Open v50'],
      ['Open v50'],
      ['open V40'],
      ['Non-binary v50'],
      ['Female v50'],
      ['M50'],
    ],
  });

  assert.deepEqual(corrections, [
    { raw: 'Open v50', count: 2, suggestion: 'M50' },
    { raw: 'Open', count: 1, suggestion: 'M' },
    { raw: 'open V40', count: 1, suggestion: 'M40' },
    { raw: 'Non-binary v50', count: 1, suggestion: 'NB50' },
    { raw: 'Female v50', count: 1, suggestion: 'F50' },
  ]);
});

test('preserves Team and Leg through inference and canonical CSV, stripping a common leg prefix', () => {
  const data = {
    headers: ['Pos', 'Name', 'Club', 'Category', 'Time', 'Team Name', 'Stage'],
    rows: [
      ['1', 'Alice', 'Club A', 'F', '30:00', 'Club A, first team', 'Leg-1'],
      ['2', 'Bob', 'Club A', 'M', '31:00', 'Club A, first team', 'Leg-2'],
      ['3', 'Carol', 'Club B', 'F', '32:00', 'Club B', 'leg-1'],
      ['4', 'Dan', 'Club B', 'M', '33:00', 'Club B', 'leg-2'],
      ['5', 'Eve', 'Club C', 'F', '34:00', 'Club C', 'Leg-1'],
    ],
  };
  const roleMap = inferColumnRoles(data);
  assert.deepEqual(unresolvedRoles(roleMap), []);
  const inferred = applyInferredHeaders(data, roleMap);
  assert.deepEqual(validateResultsData(inferred), []);
  assert.deepEqual(Papa.parse(buildCanonicalCsv(inferred)).data, [
    ['Position', 'Name', 'Club', 'Category', 'Time', 'Team', 'Leg'],
    ['1', 'Alice', 'Club A', 'F', '30:00', 'Club A, first team', '1'],
    ['2', 'Bob', 'Club A', 'M', '31:00', 'Club A, first team', '2'],
    ['3', 'Carol', 'Club B', 'F', '32:00', 'Club B', '1'],
    ['4', 'Dan', 'Club B', 'M', '33:00', 'Club B', '2'],
    ['5', 'Eve', 'Club C', 'F', '34:00', 'Club C', '1'],
  ]);
});

test('retains existing Team-as-Club inference without dropping the Team column', () => {
  const data = {
    headers: ['Position', 'Name', 'Team', 'Category', 'Time'],
    rows: [['1', 'Alice', 'Hill Club', 'F', '30:00']],
  };
  const inferred = applyInferredHeaders(data, inferColumnRoles(data));
  assert.deepEqual(unresolvedRoles(inferColumnRoles(data)), []);
  assert.deepEqual(Papa.parse(buildCanonicalCsv(inferred)).data, [
    ['Position', 'Name', 'Club', 'Category', 'Time', 'Team'],
    ['1', 'Alice', 'Hill Club', 'F', '30:00', 'Hill Club'],
  ]);
});

test('preserves teams and missing optional cells in short rows with split names', () => {
  const data = mergeSplitNameColumns({
    headers: ['Position', 'First', 'Surname', 'Team', 'Category', 'Time', 'Leg'],
    rows: [
      ['1', 'Alice', 'Hill', 'Team A', 'F', '30:00'],
      ['2', 'Bob', 'Hill', 'Team A', 'M', '31:00', 'Leg-2'],
    ],
  });
  const inferred = applyInferredHeaders(data, inferColumnRoles(data));
  assert.deepEqual(Papa.parse<string[]>(buildCanonicalCsv(inferred)).data, [
    ['Position', 'Name', 'Club', 'Category', 'Time', 'Team', 'Leg'],
    ['1', 'Alice Hill', 'Team A', 'F', '30:00', 'Team A', ''],
    ['2', 'Bob Hill', 'Team A', 'M', '31:00', 'Team A', '2'],
  ]);
});

test('keeps canonical output unchanged for results without optional columns', () => {
  const data = {
    headers: ['Position', 'Name', 'Club', 'Category', 'Time'],
    rows: [['1', 'Alice', 'Hill Club', 'F', '30:00']],
  };
  const inferred = applyInferredHeaders(data, inferColumnRoles(data));
  assert.deepEqual(validateResultsData(inferred), []);
  assert.deepEqual(Papa.parse(buildCanonicalCsv(inferred)).data, [
    data.headers, data.rows[0],
  ]);
});

test('accepts Leg without Team and preserves unusual numeric values for review', () => {
  const data = {
    headers: ['Position', 'Name', 'Club', 'Category', 'Time', 'Leg'],
    rows: [
      ['1', 'Alice', 'Hill Club', 'F', '30:00', 'Leg-1'],
      ['2', 'Bob', 'Hill Club', 'M', '31:00', '-2'],
    ],
  };
  const issues = validateResultsData(data);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].level, 'warning');
  assert.match(issues[0].message, /-2/);
  const rows = Papa.parse<string[]>(buildCanonicalCsv(data)).data;
  assert.deepEqual(rows[0], data.headers);
  assert.deepEqual(rows.slice(1).map((row) => row[5]), ['1', '-2']);
});

test('warns about suspicious teams and legs without discarding their values', () => {
  const data = {
    headers: ['Position', 'Name', 'Club', 'Category', 'Time', 'Team', 'Leg'],
    rows: [
      ['1', 'Alice', 'Club A', 'F', '30:00', 'A', 'Leg-1'],
      ['2', 'Bob', 'Club A', 'M', '31:00', 'A', 'Leg-X'],
      ['3', 'Carol', 'Club B', 'F', '32:00', 'B', 'Leg-0'],
      ['4', 'Dan', 'Club C', 'M', '33:00', 'C', ''],
      ['5', 'Eve', 'Club D', 'F', '34:00', '', 'Leg-100'],
    ],
  };
  const issues = validateResultsData(data);
  assert.ok(issues.every((issue) => issue.level === 'warning'));
  assert.ok(
    issues.some((issue) =>
      /Most teams have only one runner/.test(issue.message)
    )
  );
  assert.ok(
    issues.some((issue) => issue.row === 3 && /Leg-X/.test(issue.message))
  );
  assert.ok(
    issues.some((issue) => issue.row === 4 && /Leg-0/.test(issue.message))
  );
  assert.ok(
    issues.some((issue) => issue.row === 5 && /Missing leg/.test(issue.message))
  );
  assert.ok(
    issues.some(
      (issue) => issue.row === 6 && /Missing team/.test(issue.message)
    )
  );
  assert.ok(
    issues.some((issue) => issue.row === 6 && /Leg-100/.test(issue.message))
  );
  const rows = Papa.parse<string[]>(buildCanonicalCsv(data)).data;
  assert.deepEqual(
    rows.slice(1).map((row) => row[6]),
    ['1', 'Leg-X', '0', '', '100']
  );
});

test('warns when team sizes have no majority or a team exceeds the usual size', () => {
  const data = {
    headers: ['Position', 'Name', 'Club', 'Category', 'Time', 'Team'],
    rows: [
      ['1', 'Alice', 'A', 'F', '30:00', 'A'],
      ['2', 'Bob', 'A', 'M', '31:00', 'A'],
      ['3', 'Carol', 'B', 'F', '32:00', 'B'],
      ['4', 'Dan', 'C', 'M', '33:00', 'C'],
      ['5', 'Eve', 'C', 'F', '34:00', 'C'],
      ['6', 'Fred', 'C', 'M', '35:00', 'C'],
    ],
  };
  assert.ok(
    validateResultsData(data).some((issue) =>
      /Team sizes vary/.test(issue.message)
    )
  );
  data.rows.push(
    ['7', 'Gail', 'D', 'F', '36:00', 'D'],
    ['8', 'Henry', 'D', 'M', '37:00', 'D'],
    ['9', 'Isla', 'E', 'F', '38:00', 'E'],
    ['10', 'John', 'E', 'M', '39:00', 'E']
  );
  assert.ok(
    validateResultsData(data).some((issue) =>
      /more than the usual 2 runners/.test(issue.message)
    )
  );
});

test('warns for singleton teams and inconsistent prefixes but preserves leg labels', () => {
  const data = {
    headers: ['Position', 'Name', 'Club', 'Category', 'Time', 'Team', 'Leg'],
    rows: [
      ['1', 'Alice', 'A', 'F', '30:00', 'A', 'Leg-1'],
      ['2', 'Bob', 'B', 'M', '31:00', 'B', 'Stage-2'],
    ],
  };
  const issues = validateResultsData(data);
  assert.ok(issues.some((issue) => /only one runner/.test(issue.message)));
  assert.equal(
    issues.filter((issue) => /Unusual leg/.test(issue.message)).length,
    2
  );
  const rows = Papa.parse<string[]>(buildCanonicalCsv(data)).data;
  assert.deepEqual(
    rows.slice(1).map((row) => row[6]),
    ['Leg-1', 'Stage-2']
  );
});

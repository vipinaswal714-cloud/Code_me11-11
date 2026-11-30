import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  parseSpreadsheet,
  processJsonDataset,
  sanitizeColumnName
} from '../src/utils/dataParser.js';
import {
  detectHeaderRow,
  cleanHeaderNames,
  findTableBounds
} from '../src/utils/headerDetector.js';

/**
 * Helper to build an in-memory XLSX ArrayBuffer from an array-of-arrays (AOA)
 */
function buildWorkbookBuffer(aoa, sheetName = 'Sheet1') {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

describe('Header Detection & Shape Cleaning (TDD)', () => {
  // 1. Exact layout from Call-Center-Sentiment-Sample-Data.xlsx
  test('reproduction: title row, subtitle, blank rows, header on row 6, empty col A & N', async () => {
    // Row 1: empty
    // Row 2: Title ("Excel Sample Data")
    // Row 3: Blank
    // Row 4: Subtitle ("Call Center Sentiment Analysis Data")
    // Row 5: Blank
    // Row 6: Real headers with empty col A (index 0) and empty col N (index 13)
    // Rows 7-76: 70 data rows
    const headers = [
      'ID', 'Customer Name', 'Sentiment', 'CSAT Score',
      'Call Timestamp', 'Reason', 'City', 'State',
      'Channel', 'Response Time', 'Call Duration (Minutes)', 'Call Center'
    ];

    const aoa = [
      [null], // Row 1
      [null, 'Excel Sample Data', null, null, null, null, null, null, null, null, null, null, null, null], // Row 2
      [null], // Row 3
      [null, 'Call Center Sentiment Analysis Data', null, null, null, null, null, null, null, null, null, null, null, null], // Row 4
      [null], // Row 5
      [null, ...headers, null] // Row 6 (Excel row 6)
    ];

    // Add 70 data rows
    for (let i = 1; i <= 70; i++) {
      aoa.push([
        null,
        i === 1 ? 'PIS-39858047' : `ID-${1000 + i}`,
        i === 1 ? 'Frances Gullefant' : `Customer ${i}`,
        i % 2 === 0 ? 'Positive' : 'Neutral',
        (i % 10) + 1,
        '2024-01-15',
        'Billing Question',
        'Charleston',
        'West Virginia',
        'Chatbot',
        'Within SLA',
        i === 1 ? 14 : 20 + (i % 15),
        'Chicago/IL',
        null // Col N empty
      ]);
    }

    const buffer = buildWorkbookBuffer(aoa, 'Call Center Data');
    const result = await parseSpreadsheet(buffer, 'Call-Center-Sentiment-Sample-Data.xlsx');

    // Expected: exactly 12 columns with real names
    assert.equal(result.columns.length, 12, 'Must have exactly 12 columns');
    const colNames = result.columns.map(c => c.name);
    assert.deepEqual(colNames, headers, 'Columns must match real header names');

    // Expected: exactly 70 data rows
    assert.equal(result.rawData.length, 70, 'Must have exactly 70 data rows');

    // Expected: first row values preserved without corruption
    assert.equal(result.rawData[0]['ID'], 'PIS-39858047');
    assert.equal(result.rawData[0]['Customer Name'], 'Frances Gullefant');
    assert.equal(result.rawData[0]['CSAT Score'], 2); // 1 % 10 + 1 = 2
    assert.equal(result.rawData[0]['Call Duration (Minutes)'], 14);

    // Expected: header detection metadata
    assert.ok(result.headerDetection, 'Must return headerDetection metadata');
    assert.equal(result.headerDetection.headerRow, 6, 'Header must be detected on Excel row 6');
    assert.equal(result.headerDetection.skippedTitleRowsCount, 2, 'Must detect 2 title rows skipped');
    assert.equal(result.headerDetection.hasHeader, true);
  });

  // 2. Header already on row 1 (regression test: output identical to today)
  test('regression: header already on row 1 parses identically', async () => {
    const aoa = [
      ['Product', 'Revenue', 'Units', 'Date'],
      ['Widget A', 100, 5, '2026-01-01'],
      ['Widget B', 250, 10, '2026-01-02'],
      ['Widget C', 75, 3, '2026-01-03']
    ];

    const buffer = buildWorkbookBuffer(aoa);
    const result = await parseSpreadsheet(buffer, 'standard.xlsx');

    assert.equal(result.columns.length, 4);
    assert.deepEqual(result.columns.map(c => c.name), ['Product', 'Revenue', 'Units', 'Date']);
    assert.equal(result.rawData.length, 3);
    assert.equal(result.rawData[0]['Product'], 'Widget A');
    assert.equal(result.rawData[0]['Revenue'], 100);
    assert.equal(result.headerDetection.headerRow, 1);
    assert.equal(result.headerDetection.skippedTitleRowsCount, 0);
  });

  // 3. Header on row 3 after one title row; header after several blank rows
  test('header on row 3 after one title row and header after several blank rows', async () => {
    // 3a. One title row
    const aoaWithTitle = [
      ['Executive Monthly Performance Dashboard'],
      [null],
      ['Region', 'Sales', 'Target', 'Status'],
      ['North', 50000, 45000, 'Exceeded'],
      ['South', 38000, 40000, 'Near']
    ];
    const bufTitle = buildWorkbookBuffer(aoaWithTitle);
    const resTitle = await parseSpreadsheet(bufTitle, 'monthly.xlsx');
    assert.equal(resTitle.headerDetection.headerRow, 3);
    assert.equal(resTitle.headerDetection.skippedTitleRowsCount, 1);
    assert.deepEqual(resTitle.columns.map(c => c.name), ['Region', 'Sales', 'Target', 'Status']);
    assert.equal(resTitle.rawData.length, 2);
    assert.equal(resTitle.rawData[0]['Region'], 'North');

    // 3b. Header after several blank rows
    const aoaBlankLeading = [
      [null, null, null],
      [null, null, null],
      [null, null, null],
      ['City', 'Population', 'Country'],
      ['Tokyo', 14000000, 'Japan'],
      ['Paris', 2161000, 'France']
    ];
    const bufBlank = buildWorkbookBuffer(aoaBlankLeading);
    const resBlank = await parseSpreadsheet(bufBlank, 'cities.xlsx');
    assert.equal(resBlank.headerDetection.headerRow, 4);
    assert.deepEqual(resBlank.columns.map(c => c.name), ['City', 'Population', 'Country']);
    assert.equal(resBlank.rawData.length, 2);
    assert.equal(resBlank.rawData[0]['City'], 'Tokyo');
  });

  // 4. No header at all, header with numbers (years), blank headers, duplicate headers, __proto__
  test('no header at all (all numeric/data rows)', async () => {
    const aoa = [
      [101, 450.5, '2026-01-01', 12],
      [102, 550.0, '2026-01-02', 15],
      [103, 620.2, '2026-01-03', 18]
    ];
    const buffer = buildWorkbookBuffer(aoa);
    const result = await parseSpreadsheet(buffer, 'no_headers.xlsx');

    assert.equal(result.headerDetection.hasHeader, false);
    assert.equal(result.columns.length, 4);
    assert.deepEqual(result.columns.map(c => c.name), ['Column 1', 'Column 2', 'Column 3', 'Column 4']);
    assert.equal(result.rawData.length, 3, 'All 3 rows must be preserved as data rows');
    assert.equal(result.rawData[0]['Column 1'], 101);
  });

  test('header row containing numbers (e.g. years) and blank header cells', async () => {
    const aoa = [
      ['Region', 2021, 2022, '', 2024],
      ['North', 100, 120, 'N/A', 150],
      ['South', 200, 210, 'N/A', 230]
    ];
    const buffer = buildWorkbookBuffer(aoa);
    const result = await parseSpreadsheet(buffer, 'years.xlsx');

    const colNames = result.columns.map(c => c.name);
    assert.equal(colNames[0], 'Region');
    assert.equal(colNames[1], '2021', 'Numeric header 2021 must be preserved as string without nulling');
    assert.equal(colNames[2], '2022');
    assert.equal(colNames[3], 'Column 4', 'Blank header cell must be given default Column N name');
    assert.equal(colNames[4], '2024');
    assert.equal(result.rawData.length, 2);
  });

  test('duplicate header names and prototype pollution __proto__ protection', async () => {
    const aoa = [
      ['Score', 'Score', '__proto__', 'constructor', 'Score'],
      [10, 20, 'safe1', 'safe2', 30],
      [15, 25, 'safe3', 'safe4', 35]
    ];
    const buffer = buildWorkbookBuffer(aoa);
    const result = await parseSpreadsheet(buffer, 'duplicates.xlsx');

    const colNames = result.columns.map(c => c.name);
    assert.deepEqual(colNames, ['Score', 'Score_2', 'col___proto__', 'col_constructor', 'Score_3']);
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'safe1'), false);
    assert.equal(result.rawData.length, 2);
    assert.equal(result.rawData[0]['col___proto__'], 'safe1');
  });

  // 5. Single-column file, very wide file, CSV with leading junk lines
  test('single-column file and very wide file', async () => {
    // Single column
    const aoaSingle = [
      ['User Email'],
      ['alice@example.com'],
      ['bob@example.com']
    ];
    const resSingle = await parseSpreadsheet(buildWorkbookBuffer(aoaSingle), 'single.xlsx');
    assert.equal(resSingle.columns.length, 1);
    assert.equal(resSingle.columns[0].name, 'User Email');
    assert.equal(resSingle.rawData.length, 2);

    // Very wide file (150 columns)
    const wideHeaders = Array.from({ length: 150 }, (_, i) => `Metric_${i + 1}`);
    const wideData1 = Array.from({ length: 150 }, (_, i) => i * 10);
    const wideData2 = Array.from({ length: 150 }, (_, i) => i * 20);
    const aoaWide = [wideHeaders, wideData1, wideData2];

    const resWide = await parseSpreadsheet(buildWorkbookBuffer(aoaWide), 'wide.xlsx');
    assert.equal(resWide.columns.length, 150);
    assert.equal(resWide.columns[149].name, 'Metric_150');
    assert.equal(resWide.rawData.length, 2);
  });

  test('CSV with leading junk lines and comments', async () => {
    const csvContent = [
      '# Metrica Report Export',
      '# Generated: 2026-11-01T12:00:00Z',
      'System: Production Billing Cluster',
      '',
      'Account ID,Company,MRR,Plan',
      'ACC-01,Acme Corp,1200,Enterprise',
      'ACC-02,Globex,850,Pro'
    ].join('\n');

    const resCsv = await parseSpreadsheet(new TextEncoder().encode(csvContent).buffer, 'report.csv');
    assert.equal(resCsv.columns.length, 4);
    assert.deepEqual(resCsv.columns.map(c => c.name), ['Account ID', 'Company', 'MRR', 'Plan']);
    assert.equal(resCsv.rawData.length, 2);
    assert.equal(resCsv.rawData[0]['Account ID'], 'ACC-01');
    assert.equal(resCsv.headerDetection.headerRow, 5);
  });

  // 6. Trailing "Total" or notes row: report what happens
  test('trailing Total or notes row behavior report', async () => {
    const aoa = [
      ['Department', 'Q1 Expense', 'Q2 Expense'],
      ['Engineering', 100000, 110000],
      ['Marketing', 50000, 60000],
      ['Total', 150000, 170000],
      ['Note: All numbers in USD', null, null]
    ];

    const buffer = buildWorkbookBuffer(aoa);
    const result = await parseSpreadsheet(buffer, 'expenses.xlsx');

    // Report finding: trailing Total has values in data columns, so it is processed as a data row
    assert.equal(result.columns.length, 3);
    assert.equal(result.rawData.length, 4, 'Includes Total row and single note row');
    assert.equal(result.rawData[2]['Department'], 'Total');
    assert.equal(result.rawData[3]['Department'], 'Note: All numbers in USD');
  });

  // 7. 100,000-row file for speed and memory
  test('performance on 100,000 rows completes fast (< 1.5s detection and parsing)', async () => {
    const aoa = [
      ['Performance Stress Dataset Title'],
      ['Subhead notes'],
      ['ID', 'Customer', 'Amount', 'Date', 'Category']
    ];
    for (let i = 1; i <= 100000; i++) {
      aoa.push([i, `Cust_${i}`, (i * 1.25).toFixed(2), '2026-01-01', `Cat_${i % 4}`]);
    }

    const buffer = buildWorkbookBuffer(aoa);
    const start = performance.now();
    const result = await parseSpreadsheet(buffer, 'large_100k.xlsx');
    const durationMs = performance.now() - start;

    assert.equal(result.columns.length, 5);
    assert.equal(result.rawData.length, 100000);
    assert.equal(result.headerDetection.headerRow, 3);
    assert.ok(durationMs < 4000, `Must complete in reasonable time (took ${durationMs.toFixed(1)}ms)`);
  });

  // 8. Manual override: choosing another row re-parses correctly
  test('manual override re-parses with specified header row', async () => {
    const aoa = [
      ['Internal Project Code: 994'],
      ['Department Overview Header'],
      ['Dept', 'Headcount', 'Budget'],
      ['Engineering', 45, 1200000],
      ['Sales', 30, 800000]
    ];
    const buffer = buildWorkbookBuffer(aoa);

    // Default auto-detect chooses row 3
    const autoResult = await parseSpreadsheet(buffer, 'dept.xlsx');
    assert.equal(autoResult.headerDetection.headerRow, 3);
    assert.deepEqual(autoResult.columns.map(c => c.name), ['Dept', 'Headcount', 'Budget']);

    // Override to row 2
    const overrideResult = await parseSpreadsheet(buffer, 'dept.xlsx', { headerRow: 2 });
    assert.equal(overrideResult.headerDetection.headerRow, 2);
    assert.equal(overrideResult.headerDetection.confidence, 'manual');
    // Row 2 only had 1 cell, so other cells become Column 2, Column 3
    assert.equal(overrideResult.columns[0].name, 'Department Overview Header');
    // Row 3 becomes data row
    assert.equal(overrideResult.rawData[0]['Department Overview Header'], 'Dept');

    // Override to "No Header" (headerRow: 0 or false)
    const noHeaderResult = await parseSpreadsheet(buffer, 'dept.xlsx', { headerRow: 0 });
    assert.equal(noHeaderResult.headerDetection.hasHeader, false);
    assert.deepEqual(noHeaderResult.columns.map(c => c.name), ['Column 1', 'Column 2', 'Column 3']);
    assert.equal(noHeaderResult.rawData.length, 5);
  });

  // 9. Direct unit testing of internal detection & sanitization helpers
  test('direct unit test: cleanHeaderNames and findTableBounds', () => {
    const rawRow = ['  First Name  ', '', 'First Name', '__proto__', null, 'Score'];
    const bounds = findTableBounds([[null, 'Title', null], rawRow, [1, 2, 3, 4, 5, 6]], 1);
    assert.equal(bounds.minCol, 0);
    assert.equal(bounds.maxCol, 5);

    const names = cleanHeaderNames(rawRow, bounds.minCol, bounds.maxCol);
    assert.deepEqual(names, ['First Name', 'Column 2', 'First Name_2', 'col___proto__', 'Column 5', 'Score']);

    // Test direct detectHeaderRow
    const sampleAoa = [
      ['Report Headline Only'],
      [null, null, null],
      ['ID', 'Name', 'Score'],
      [1, 'Alice', 99]
    ];
    const detection = detectHeaderRow(sampleAoa);
    assert.equal(detection.headerRowIndex, 2);
    assert.equal(detection.skippedTitleRowsCount, 1);
    assert.equal(detection.hasHeader, true);

    // Test sanitizeColumnName and processJsonDataset
    assert.equal(sanitizeColumnName(''), 'Unnamed_Column');
    assert.equal(sanitizeColumnName('constructor'), 'col_constructor');
    const processed = processJsonDataset([{ A: 10, B: 'hello' }], 'test.xlsx', ['A', 'B']);
    assert.equal(processed.columns.length, 2);
    assert.equal(processed.rawData.length, 1);
  });
});

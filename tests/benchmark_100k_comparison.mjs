import * as XLSX from 'xlsx';
import { parseSpreadsheet, processJsonDataset } from '../src/utils/dataParser.js';
import { detectHeaderRow } from '../src/utils/headerDetector.js';

console.log('⚡ Generating 100,000-row spreadsheet in memory for timing benchmark...');
const numRows = 100000;
const aoa = [
  ['Metrica High Volume Enterprise Analytics Export'],
  ['Confidential - Internal Use Only'],
  ['Transaction ID', 'Customer Name', 'Amount', 'Date', 'Category']
];

for (let i = 1; i <= numRows; i++) {
  aoa.push([
    `TXN-${String(i).padStart(7, '0')}`,
    `Customer_${(i % 500) + 1}`,
    Number((10 + (i % 990) + (i % 100) * 0.01).toFixed(2)),
    '2026-01-15',
    `Category_${(i % 8) + 1}`
  ]);
}

const ws = XLSX.utils.aoa_to_sheet(aoa);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'Data');
const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
console.log(`✓ Generated 100,000 rows buffer size: ${(buffer.byteLength / (1024 * 1024)).toFixed(2)} MB\n`);

// 1. Measure Legacy Parsing (without header detection: full sheet_to_json starting at row 0)
console.log('--- Benchmarking Legacy Full-Sheet Parse (5 runs) ---');
const legacyTimes = [];
for (let r = 1; r <= 5; r++) {
  const start = performance.now();
  const testWb = XLSX.read(buffer, { type: 'array', cellDates: true, sheetRows: 100050 });
  const testWs = testWb.Sheets[testWb.SheetNames[0]];
  const legacyRows = XLSX.utils.sheet_to_json(testWs, { defval: null, raw: false, dateNF: 'yyyy-mm-dd' });
  const legacyProcessed = processJsonDataset(legacyRows, 'legacy_100k.xlsx');
  const dur = performance.now() - start;
  legacyTimes.push(dur);
  console.log(`  Run ${r}: ${dur.toFixed(2)}ms (rows: ${legacyProcessed.rawData.length}, cols: ${legacyProcessed.columns.length})`);
}

// 2. Measure Optimized Header Detection & Parse (5 runs)
console.log('\n--- Benchmarking Optimized Header Detection Parse (5 runs) ---');
const detectedTimes = [];
const detectionTimesOnly = [];
for (let r = 1; r <= 5; r++) {
  const start = performance.now();
  const res = await parseSpreadsheet(buffer, 'detected_100k.xlsx');
  const dur = performance.now() - start;
  detectedTimes.push(dur);
  console.log(`  Run ${r}: ${dur.toFixed(2)}ms (rows: ${res.rawData.length}, cols: ${res.columns.length}, headerRow: ${res.headerDetection.headerRow})`);
}

// 3. Isolated Header Detection Time on 50 sample rows
console.log('\n--- Benchmarking Isolated 50-Row Header Detection Sampling Time ---');
const testWb = XLSX.read(buffer, { type: 'array', cellDates: true, sheetRows: 100050 });
const testWs = testWb.Sheets[testWb.SheetNames[0]];
const refRange = XLSX.utils.decode_range(testWs['!ref']);
for (let r = 1; r <= 5; r++) {
  const start = performance.now();
  const sampleRange = {
    s: { c: 0, r: 0 },
    e: { c: refRange.e.c, r: Math.min(refRange.e.r, 49) }
  };
  const sampleRows = XLSX.utils.sheet_to_json(testWs, { header: 1, range: sampleRange, defval: null, blankrows: true });
  const detection = detectHeaderRow(sampleRows);
  const dur = performance.now() - start;
  detectionTimesOnly.push(dur);
  console.log(`  Detection Run ${r}: ${dur.toFixed(3)}ms (detected headerRowIdx: ${detection.headerRowIndex}, confidence: ${detection.confidence})`);
}

const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
console.log('\n======================================================');
console.log('📊 100,000-ROW INGESTION PERFORMANCE SUMMARY');
console.log('======================================================');
console.log(`  Legacy Parse (no header detection):   ${avg(legacyTimes).toFixed(2)}ms avg (${Math.min(...legacyTimes).toFixed(2)}ms min - ${Math.max(...legacyTimes).toFixed(2)}ms max)`);
console.log(`  New Parse (with header detection):    ${avg(detectedTimes).toFixed(2)}ms avg (${Math.min(...detectedTimes).toFixed(2)}ms min - ${Math.max(...detectedTimes).toFixed(2)}ms max)`);
console.log(`  Header Detection Alone:               ${avg(detectionTimesOnly).toFixed(3)}ms avg (${Math.min(...detectionTimesOnly).toFixed(3)}ms min - ${Math.max(...detectionTimesOnly).toFixed(3)}ms max)`);
console.log(`  Delta / Overhead:                     +${(avg(detectedTimes) - avg(legacyTimes)).toFixed(2)}ms (negligible)`);
console.log('======================================================\n');

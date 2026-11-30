/**
 * Metrica Header Detection & Spreadsheet Shape Cleaning
 *
 * Automatically detects the true table header row in spreadsheets containing:
 * - Solitary title rows
 * - Subtitles and notes
 * - Blank separator rows
 * - Empty leading/trailing columns
 * - Headless datasets (all numeric/data)
 *
 * Reads only the first 50 rows for sub-millisecond detection, followed by single-pass parsing.
 */

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Checks whether a single cell value is considered non-empty.
 */
export function isCellNonEmpty(val) {
  if (val === null || val === undefined) return false;
  const str = String(val).trim();
  return str !== '';
}

/**
 * Normalizes string for unique comparison (case-insensitive, trimmed)
 */
function normalizeHeaderKey(val) {
  return String(val ?? '').trim().toLowerCase();
}

/**
 * Checks if a value looks like a number or date (typical of data cells rather than headers)
 */
function isNumericOrDate(val) {
  if (val === null || val === undefined || val === '') return false;
  if (val instanceof Date) return true;
  if (typeof val === 'number') return !isNaN(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    // Currency or percentage or formatted number
    const numCand = trimmed.replace(/^[$\u20AC\u00A3\u00A5]/, '').replace(/%$/, '').replace(/,/g, '').trim();
    if (numCand !== '' && !isNaN(Number(numCand))) return true;
    // Date string
    if ((trimmed.includes('-') || trimmed.includes('/') || trimmed.includes('.')) && !isNaN(Date.parse(trimmed))) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the horizontal bounds of the table (minCol to maxCol)
 * Drops fully empty leading and trailing columns across header and preview rows.
 */
export function findTableBounds(sampleRows, startRowIdx = 0) {
  if (!sampleRows || sampleRows.length === 0) {
    return { minCol: 0, maxCol: 0, leadingColsDropped: 0, trailingColsDropped: 0 };
  }

  let minCol = Infinity;
  let maxCol = -1;
  const inspectLimit = Math.min(sampleRows.length, startRowIdx + 50);

  for (let r = startRowIdx; r < inspectLimit; r++) {
    const row = sampleRows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (isCellNonEmpty(row[c])) {
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
      }
    }
  }

  if (minCol === Infinity || maxCol === -1) {
    return { minCol: 0, maxCol: 0, leadingColsDropped: 0, trailingColsDropped: 0 };
  }

  const sampleMaxLen = Math.max(...sampleRows.map(r => (Array.isArray(r) ? r.length : 0)));
  const leadingColsDropped = minCol;
  const trailingColsDropped = Math.max(0, sampleMaxLen - 1 - maxCol);

  return {
    minCol,
    maxCol,
    leadingColsDropped,
    trailingColsDropped
  };
}

/**
 * Produces safe, unique, and non-empty column names.
 * - Trims whitespace
 * - Gives empty cells names like 'Column 5'
 * - Prevents Prototype Pollution (__proto__, constructor, prototype -> col_*)
 * - Resolves duplicates: 'Score' -> 'Score_2', 'Score_3'
 * - NEVER passes header text through numeric or date normalizers
 */
export function cleanHeaderNames(rawHeaderRow, minCol = 0, maxCol = (rawHeaderRow?.length ? rawHeaderRow.length - 1 : 0)) {
  const cleanNames = [];
  const seenNames = new Map(); // normalizedName -> count

  const safeHeaderRow = Array.isArray(rawHeaderRow) ? rawHeaderRow : [];

  for (let c = minCol; c <= maxCol; c++) {
    const colNumber = c - minCol + 1;
    let rawVal = safeHeaderRow[c];

    let baseName = '';
    if (rawVal !== null && rawVal !== undefined) {
      baseName = String(rawVal).trim();
    }

    // Default name for blank header cells
    if (!baseName) {
      baseName = `Column ${colNumber}`;
    }

    // Prototype pollution protection
    if (DANGEROUS_OBJECT_KEYS.has(baseName.toLowerCase())) {
      baseName = `col_${baseName}`;
    }

    // Uniqueness resolution
    const lookupKey = baseName.toLowerCase();
    if (!seenNames.has(lookupKey)) {
      seenNames.set(lookupKey, 1);
      cleanNames.push(baseName);
    } else {
      let count = seenNames.get(lookupKey) + 1;
      let uniqueCandidate = `${baseName}_${count}`;
      while (seenNames.has(uniqueCandidate.toLowerCase())) {
        count++;
        uniqueCandidate = `${baseName}_${count}`;
      }
      seenNames.set(lookupKey, count);
      seenNames.set(uniqueCandidate.toLowerCase(), 1);
      cleanNames.push(uniqueCandidate);
    }
  }

  return cleanNames;
}

/**
 * Scores a candidate row for header likelihood
 */
function scoreRow(row, r, sampleRows, maxNonEmptyCols) {
  if (!Array.isArray(row)) return { score: -Infinity, reason: 'not-array' };

  const nonEmptyIndices = [];
  const nonEmptyVals = [];
  for (let c = 0; c < row.length; c++) {
    if (isCellNonEmpty(row[c])) {
      nonEmptyIndices.push(c);
      nonEmptyVals.push(row[c]);
    }
  }

  const count = nonEmptyVals.length;
  if (count === 0) {
    return { score: -Infinity, reason: 'blank-row' };
  }

  // Single cell titles/subtitles when widest row has multiple cells
  if (maxNonEmptyCols > 1 && count === 1) {
    return {
      score: -Infinity,
      reason: 'solitary-title',
      titleText: String(nonEmptyVals[0]).trim()
    };
  }

  const fillRatio = maxNonEmptyCols > 0 ? (count / maxNonEmptyCols) : 1;

  // Text vs Numeric/Date breakdown
  let textCount = 0;
  let numCount = 0;
  for (let i = 0; i < count; i++) {
    const v = nonEmptyVals[i];
    const isYear = (typeof v === 'number' && v >= 1900 && v <= 2150) ||
      (typeof v === 'string' && /^(19|20)\d{2}$/.test(v.trim()));
    if (isYear) {
      // 4-digit years (e.g. 2021, 2022) are standard column headers (financial cohorts / annual reports)
      textCount++;
    } else if (isNumericOrDate(v)) {
      numCount++;
    } else {
      textCount++;
    }
  }

  const textRatio = count > 0 ? (textCount / count) : 0;
  const numRatio = count > 0 ? (numCount / count) : 0;

  // Uniqueness ratio (headers are rarely duplicate words)
  const uniqueKeys = new Set(nonEmptyVals.map(normalizeHeaderKey));
  const uniqueRatio = count > 0 ? (uniqueKeys.size / count) : 0;

  // Evaluate up to 5 following non-empty rows for data characteristics
  let followingDataScore = 0;
  let followingRowCount = 0;
  let followingAvgCols = 0;

  for (let nextR = r + 1; nextR < Math.min(sampleRows.length, r + 7); nextR++) {
    const nextRow = sampleRows[nextR];
    if (!Array.isArray(nextRow)) continue;
    const nextNonEmpty = nextRow.filter(isCellNonEmpty);
    if (nextNonEmpty.length === 0) continue; // skip blank

    followingRowCount++;
    followingAvgCols += nextNonEmpty.length;

    // Check if next row has numbers or dates
    const nextNumCount = nextNonEmpty.filter(isNumericOrDate).length;
    followingDataScore += (nextNumCount / nextNonEmpty.length);
  }

  if (followingRowCount > 0) {
    followingDataScore = followingDataScore / followingRowCount;
    followingAvgCols = followingAvgCols / followingRowCount;
  }

  // Column count consistency bonus (following data rows have similar width)
  let consistencyBonus = 0;
  if (followingRowCount > 0 && Math.abs(count - followingAvgCols) <= 2) {
    consistencyBonus = 15;
  }

  // Calculate composite score
  let score = 0;
  score += fillRatio * 30; // 0-30 points for filling table width
  score += textRatio * 35; // 0-35 points for being mostly text
  score += uniqueRatio * 25; // 0-25 points for unique names
  score += (followingDataScore * 20); // 0-20 points if followed by numbers/dates
  score += consistencyBonus; // 15 points

  // Penalty if candidate row is predominantly numeric or dates
  if (numRatio > 0.6) {
    score -= 40;
  }

  return {
    score,
    fillRatio,
    textRatio,
    numRatio,
    uniqueRatio,
    followingDataScore,
    nonEmptyCount: count
  };
}

/**
 * Auto-detects the header row from sample rows (first up to 50 rows)
 *
 * @param {Array<Array<any>>} sampleRows
 * @param {Object} [options]
 * @param {number} [options.headerRow] - 1-based override row (e.g. 6), or 0 for no header
 * @returns {Object} Detection metadata and bounds
 */
export function detectHeaderRow(sampleRows, options = {}) {
  if (!sampleRows || sampleRows.length === 0) {
    return {
      headerRowIndex: -1,
      dataStartRowIndex: 0,
      hasHeader: false,
      confidence: 'fallback',
      skippedTitles: [],
      skippedTitleRowsCount: 0,
      minCol: 0,
      maxCol: 0,
      leadingColsDropped: 0,
      trailingColsDropped: 0,
      cleanHeaders: [],
      previewRows: []
    };
  }

  const sampleLimit = Math.min(sampleRows.length, 50);

  // Measure widest row in the sample
  let maxNonEmptyCols = 0;
  for (let r = 0; r < sampleLimit; r++) {
    const row = sampleRows[r];
    if (!Array.isArray(row)) continue;
    const count = row.filter(isCellNonEmpty).length;
    if (count > maxNonEmptyCols) maxNonEmptyCols = count;
  }

  // Handle explicit manual override if provided
  if (options.headerRow !== undefined && options.headerRow !== null) {
    const reqRow = Number(options.headerRow);
    const baseOffset = options.baseRowOffset || 0;
    if (reqRow === 0 || reqRow === -1) {
      // Force "No Header"
      const bounds = findTableBounds(sampleRows, 0);
      const cleanHeaders = cleanHeaderNames([], bounds.minCol, bounds.maxCol);
      return {
        headerRowIndex: -1,
        dataStartRowIndex: 0,
        hasHeader: false,
        confidence: 'manual',
        skippedTitles: [],
        skippedTitleRowsCount: 0,
        minCol: bounds.minCol,
        maxCol: bounds.maxCol,
        leadingColsDropped: bounds.leadingColsDropped,
        trailingColsDropped: bounds.trailingColsDropped,
        cleanHeaders,
        previewRows: sampleRows.slice(0, 15)
      };
    } else if (reqRow > 0) {
      const targetIdx = reqRow - 1 - baseOffset; // Convert 1-based to sample array index
      const targetRow = sampleRows[targetIdx] || [];
      const bounds = findTableBounds(sampleRows, targetIdx);
      const cleanHeaders = cleanHeaderNames(targetRow, bounds.minCol, bounds.maxCol);
      return {
        headerRowIndex: targetIdx,
        dataStartRowIndex: targetIdx + 1,
        hasHeader: true,
        confidence: 'manual',
        skippedTitles: [],
        skippedTitleRowsCount: Math.max(0, targetIdx),
        minCol: bounds.minCol,
        maxCol: bounds.maxCol,
        leadingColsDropped: bounds.leadingColsDropped,
        trailingColsDropped: bounds.trailingColsDropped,
        cleanHeaders,
        previewRows: sampleRows.slice(0, 15)
      };
    }
  }

  // Collect skipped titles and candidate scores
  const skippedTitles = [];
  const candidateScores = [];
  let firstNonEmptyRowIdx = -1;

  for (let r = 0; r < sampleLimit; r++) {
    const row = sampleRows[r];
    const scored = scoreRow(row, r, sampleRows, maxNonEmptyCols);

    if (scored.reason === 'solitary-title') {
      skippedTitles.push(scored.titleText);
    }

    if (scored.score !== -Infinity) {
      if (firstNonEmptyRowIdx === -1) firstNonEmptyRowIdx = r;
      candidateScores.push({ rowIdx: r, ...scored });
    }
  }

  // Check if file clearly has NO header (e.g. first non-empty row is all numbers/dates with 0 text cells)
  if (candidateScores.length > 0) {
    const firstCand = candidateScores[0];
    const isPurelyHeadless = (firstCand.numRatio >= 0.8 && firstCand.textRatio === 0) ||
      (firstCand.numRatio >= 0.6 && firstCand.textRatio === 0 && firstCand.followingDataScore >= 0.6);
    if (isPurelyHeadless) {
      // Headless file
      const bounds = findTableBounds(sampleRows, firstCand.rowIdx);
      const cleanHeaders = cleanHeaderNames([], bounds.minCol, bounds.maxCol);
      return {
        headerRowIndex: -1,
        dataStartRowIndex: firstCand.rowIdx,
        hasHeader: false,
        confidence: 'high',
        skippedTitles,
        skippedTitleRowsCount: skippedTitles.length,
        minCol: bounds.minCol,
        maxCol: bounds.maxCol,
        leadingColsDropped: bounds.leadingColsDropped,
        trailingColsDropped: bounds.trailingColsDropped,
        cleanHeaders,
        previewRows: sampleRows.slice(0, 15)
      };
    }
  }

  // Pick candidate with highest score
  let bestCandidate = null;
  for (let i = 0; i < candidateScores.length; i++) {
    const cand = candidateScores[i];
    if (!bestCandidate || cand.score > bestCandidate.score) {
      bestCandidate = cand;
    }
  }

  let chosenRowIdx = -1;
  let confidence = 'high';

  if (bestCandidate && bestCandidate.score >= 40) {
    chosenRowIdx = bestCandidate.rowIdx;
    confidence = bestCandidate.score >= 70 ? 'high' : 'medium';
  } else if (firstNonEmptyRowIdx !== -1) {
    // Fallback to first non-empty row
    chosenRowIdx = firstNonEmptyRowIdx;
    confidence = 'fallback';
  }

  if (chosenRowIdx === -1) {
    // Empty sheet
    return {
      headerRowIndex: -1,
      dataStartRowIndex: 0,
      hasHeader: false,
      confidence: 'fallback',
      skippedTitles: [],
      skippedTitleRowsCount: 0,
      minCol: 0,
      maxCol: 0,
      leadingColsDropped: 0,
      trailingColsDropped: 0,
      cleanHeaders: [],
      previewRows: []
    };
  }

  const chosenRow = sampleRows[chosenRowIdx] || [];
  const bounds = findTableBounds(sampleRows, chosenRowIdx);
  const cleanHeaders = cleanHeaderNames(chosenRow, bounds.minCol, bounds.maxCol);

  // Count skipped title rows that occurred before the chosen header row
  const titleRowsBeforeHeader = skippedTitles.length;

  return {
    headerRowIndex: chosenRowIdx,
    dataStartRowIndex: chosenRowIdx + 1,
    hasHeader: true,
    confidence,
    skippedTitles,
    skippedTitleRowsCount: titleRowsBeforeHeader,
    minCol: bounds.minCol,
    maxCol: bounds.maxCol,
    leadingColsDropped: bounds.leadingColsDropped,
    trailingColsDropped: bounds.trailingColsDropped,
    cleanHeaders,
    previewRows: sampleRows.slice(0, 15)
  };
}

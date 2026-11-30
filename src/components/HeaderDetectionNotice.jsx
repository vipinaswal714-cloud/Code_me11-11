import React, { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  SlidersHorizontal,
  X,
  Check,
  Info
} from 'lucide-react';

/**
 * Notice banner displayed in Studio when a dataset with header detection metadata is active.
 */
export function HeaderNoticeBanner({ headerDetection, onChangeClick, onDismiss }) {
  if (!headerDetection) return null;

  const isManual = headerDetection.confidence === 'manual';
  const hasHeader = headerDetection.hasHeader;
  const headerRow = headerDetection.headerRow;
  const skippedCount = headerDetection.skippedTitleRowsCount || 0;

  let message = '';
  if (isManual) {
    message = hasHeader
      ? `Header set to row ${headerRow} (manual override)`
      : `No header row selected (using generated column names)`;
  } else if (!hasHeader) {
    message = `No header row detected (generated column names: Column 1, Column 2...)`;
  } else if (skippedCount > 0) {
    message = `Header detected on row ${headerRow} (${skippedCount} title row${skippedCount > 1 ? 's' : ''} skipped)`;
  } else {
    message = `Header detected on row ${headerRow}`;
  }

  return (
    <div
      role="region"
      aria-label="Spreadsheet header detection notice"
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-glass-border bg-white/70 dark:bg-slate-900/70 backdrop-blur-md shadow-sm text-xs text-glass-primary transition-all duration-200"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-6 h-6 rounded-lg bg-metrica-500/10 dark:bg-metrica-500/20 text-metrica-600 dark:text-metrica-400 flex items-center justify-center shrink-0">
          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
        </div>
        <p className="truncate font-medium text-slate-700 dark:text-slate-200">
          {message}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onChangeClick}
          aria-label="Change detected header row"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-metrica-500/15 hover:bg-metrica-500/25 text-metrica-700 dark:text-metrica-300 border border-metrica-500/30 transition-colors focus:outline-none focus:ring-2 focus:ring-metrica-500/40"
        >
          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
          <span>Change</span>
        </button>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss header notice"
            className="p-1 rounded-lg text-glass-muted hover:text-glass-primary hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus:outline-none focus:ring-2 focus:ring-metrica-500/40"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Accessible Modal Dialog allowing users to manually pick a header row or choose no header.
 */
export function HeaderOverrideModal({
  isOpen,
  headerDetection,
  onClose,
  onApplyHeaderRow
}) {
  const [selectedRow, setSelectedRow] = useState(() => {
    if (!headerDetection) return 1;
    return headerDetection.hasHeader ? (headerDetection.headerRow || 1) : 0;
  });

  const dialogRef = useRef(null);

  // Synchronize initial selection when modal opens
  useEffect(() => {
    if (headerDetection) {
      setSelectedRow(headerDetection.hasHeader ? (headerDetection.headerRow || 1) : 0);
    }
  }, [headerDetection, isOpen]);

  // Trap focus and close on Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !headerDetection) return null;

  const previewRows = Array.isArray(headerDetection.previewRows)
    ? headerDetection.previewRows
    : [];

  // Determine max cols in preview for table header rendering
  const maxCols = Math.max(
    1,
    ...previewRows.map(r => (Array.isArray(r) ? r.length : 0))
  );

  const handleApply = () => {
    onApplyHeaderRow(selectedRow);
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm animate-fade-in"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="header-override-title"
        className="relative w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-glass-border rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-glass-border bg-white/50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-metrica-500/10 dark:bg-metrica-500/20 text-metrica-600 dark:text-metrica-400 flex items-center justify-center">
              <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="header-override-title"
                className="text-base sm:text-lg font-bold text-glass-primary"
              >
                Select Table Header Row
              </h2>
              <p className="text-xs text-glass-muted mt-0.5">
                Choose which row contains column names, or pick &quot;No header row&quot; if data starts immediately.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-glass-muted hover:text-glass-primary hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus:outline-none focus:ring-2 focus:ring-metrica-500/40"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Option: No Header */}
          <div
            onClick={() => setSelectedRow(0)}
            className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
              selectedRow === 0
                ? 'border-metrica-500 bg-metrica-500/10 dark:bg-metrica-500/15 ring-2 ring-metrica-500/30'
                : 'border-glass-border bg-white/40 dark:bg-slate-800/40 hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <div className="flex items-center gap-3">
              <input
                type="radio"
                id="header-option-none"
                name="header-row-selection"
                value="0"
                checked={selectedRow === 0}
                onChange={() => setSelectedRow(0)}
                className="w-4 h-4 text-metrica-600 focus:ring-metrica-500 border-glass-border"
              />
              <label htmlFor="header-option-none" className="cursor-pointer text-xs sm:text-sm font-semibold text-glass-primary">
                No header row (First row is data)
              </label>
            </div>
            <span className="text-[11px] text-glass-muted">
              Auto-generates Column 1, Column 2, etc.
            </span>
          </div>

          {/* Interactive Row Preview Table */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-glass-primary uppercase tracking-wider">
                First {previewRows.length} Rows from Spreadsheet
              </h3>
              <span className="text-xs text-glass-muted">
                Click any row or radio button to set as header
              </span>
            </div>

            <div className="overflow-x-auto max-h-[360px] border border-glass-border rounded-xl divide-y divide-glass-border bg-white/50 dark:bg-slate-800/30">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800/80 sticky top-0 z-10 border-b border-glass-border text-glass-muted font-semibold">
                  <tr>
                    <th scope="col" className="py-2.5 px-3 w-16 text-center">Select</th>
                    <th scope="col" className="py-2.5 px-3 w-20 text-center">Row #</th>
                    <th scope="col" className="py-2.5 px-3 w-32">Role</th>
                    {Array.from({ length: Math.min(maxCols, 8) }, (_, i) => (
                      <th key={i} scope="col" className="py-2.5 px-3 whitespace-nowrap">
                        Col {i + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-glass-border font-mono text-[11px]">
                  {previewRows.map((row, idx) => {
                    const rowNumber = idx + 1;
                    const isSelected = selectedRow === rowNumber;
                    const isSkipped = selectedRow > 0 && rowNumber < selectedRow;
                    const isDataRow = selectedRow === 0 || rowNumber > selectedRow;

                    let rowBg = 'hover:bg-black/5 dark:hover:bg-white/5';
                    if (isSelected) {
                      rowBg = 'bg-metrica-500/15 dark:bg-metrica-500/25 border-l-4 border-l-metrica-500 font-semibold';
                    } else if (isSkipped) {
                      rowBg = 'opacity-60 bg-slate-100/50 dark:bg-slate-900/50';
                    }

                    return (
                      <tr
                        key={rowNumber}
                        onClick={() => setSelectedRow(rowNumber)}
                        className={`transition-colors cursor-pointer ${rowBg}`}
                      >
                        <td className="py-2 px-3 text-center">
                          <input
                            type="radio"
                            id={`row-radio-${rowNumber}`}
                            name="header-row-selection"
                            value={rowNumber}
                            checked={isSelected}
                            onChange={() => setSelectedRow(rowNumber)}
                            aria-label={`Select Row ${rowNumber} as header`}
                            className="w-3.5 h-3.5 text-metrica-600 focus:ring-metrica-500 border-glass-border cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3 text-center text-glass-muted font-sans font-medium">
                          Row {rowNumber}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-sans">
                          {isSelected ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold bg-metrica-500/20 text-metrica-700 dark:text-metrica-300">
                              <Check className="w-3 h-3" /> Selected Header
                            </span>
                          ) : isSkipped ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] text-glass-muted bg-black/5 dark:bg-white/5">
                              Skipped Title / Blank
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] text-emerald-700 dark:text-emerald-400 bg-emerald-500/10">
                              Data Row {selectedRow === 0 ? rowNumber : rowNumber - selectedRow}
                            </span>
                          )}
                        </td>
                        {Array.from({ length: Math.min(maxCols, 8) }, (_, cIdx) => {
                          const val = Array.isArray(row) ? row[cIdx] : null;
                          const displayVal = val !== null && val !== undefined ? String(val) : '';
                          return (
                            <td key={cIdx} className="py-2 px-3 whitespace-nowrap text-glass-primary max-w-[160px] truncate">
                              {displayVal ? (
                                <span>{displayVal}</span>
                              ) : (
                                <span className="text-glass-muted/40 italic">null</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-t border-glass-border bg-white/50 dark:bg-slate-800/50">
          <div className="text-xs text-glass-muted flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Re-parsing does not upload data to any server.</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-glass-border text-glass-primary hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus:outline-none focus:ring-2 focus:ring-metrica-500/40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-metrica-600 hover:bg-metrica-500 text-white shadow-md shadow-metrica-600/25 transition-all focus:outline-none focus:ring-2 focus:ring-metrica-500/50"
            >
              Apply Header Row
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default HeaderNoticeBanner;

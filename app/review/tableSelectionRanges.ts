import {
    isUtf16Boundary,
    isWellFormedUtf16,
} from "./textOffsets";

import type { ReviewTable, ReviewTableCell } from "./types";
import { hasExactSelectionSource } from "./selectionUtils";
import { buildTableRenderRows } from "./reviewTableTopology";

export type SelectedTableCellRange = {
    cell: ReviewTableCell;
    start: number;
    end: number;
};

export function buildSelectedTableCellRanges(
    cells: ReviewTableCell[],
    startCellId: string,
    endCellId: string,
    getStartOffset: () => number,
    getEndOffset: () => number,
): SelectedTableCellRange[] | null {
    const orderedCells = [...cells].sort(
        (left, right) =>
            left.rowIndex - right.rowIndex ||
            left.colIndex - right.colIndex,
    );

    const cellIds = new Set(
        orderedCells.map((cell) => cell.cellId),
    );

    if (cellIds.size !== orderedCells.length) {
        return null;
    }

    const startCellIndex = orderedCells.findIndex(
        (cell) => cell.cellId === startCellId,
    );

    const endCellIndex = orderedCells.findIndex(
        (cell) => cell.cellId === endCellId,
    );

    if (startCellIndex < 0 || endCellIndex < 0) {
        return null;
    }

    const startCell = orderedCells[startCellIndex];
    const endCell = orderedCells[endCellIndex];

    let startOffset: number;
    let endOffset: number;

    try {
        startOffset = getStartOffset();
        endOffset = getEndOffset();
    } catch {
        return null;
    }

    if (
        !isUtf16Boundary(startCell.text, startOffset) ||
        !isUtf16Boundary(endCell.text, endOffset)
    ) {
        return null;
    }

    const isReversed = startCellIndex > endCellIndex;

    const firstCellIndex = Math.min(
        startCellIndex,
        endCellIndex,
    );

    const lastCellIndex = Math.max(
        startCellIndex,
        endCellIndex,
    );

    const sameCell = firstCellIndex === lastCellIndex;

    const firstOffset = sameCell
        ? Math.min(startOffset, endOffset)
        : isReversed
            ? endOffset
            : startOffset;

    const lastOffset = sameCell
        ? Math.max(startOffset, endOffset)
        : isReversed
            ? startOffset
            : endOffset;

    const selectedCells = orderedCells.slice(
        firstCellIndex,
        lastCellIndex + 1,
    );

    const ranges: SelectedTableCellRange[] = [];

    for (const [index, cell] of selectedCells.entries()) {
        const sourceText = cell.text;

        if (!isWellFormedUtf16(sourceText)) {
            return null;
        }

        const start = index === 0
            ? firstOffset
            : 0;

        const end = index === selectedCells.length - 1
            ? lastOffset
            : sourceText.length;

        if (
            !isUtf16Boundary(sourceText, start) ||
            !isUtf16Boundary(sourceText, end) ||
            end < start
        ) {
            return null;
        }

        // Empty cells, whitespace-only ranges and
        // zero-length endpoint selections are valid
        // traversal boundaries, not redaction decisions.
        if (
            start === end ||
            !sourceText.slice(start, end).trim()
        ) {
            continue;
        }

        ranges.push({
            cell,
            start,
            end,
        });
    }

    return ranges;
}


/**
 * Verify that selected DOM cells correspond exactly to
 * the original canonical table cells in reading order.
 */
export function verifySelectedTableCells(
    table: ReviewTable,
    pageNumber: number,
    range: Range,
    startElement: HTMLElement,
    endElement: HTMLElement,
): ReviewTableCell[] | null {
    try {
        const tableElement = startElement.closest("table");

        if (
            !tableElement ||
            tableElement !== endElement.closest("table") ||
            !startElement.contains(range.startContainer) ||
            !endElement.contains(range.endContainer)
        ) {
            return null;
        }

        const canonicalCells = buildTableRenderRows(table)
            .flatMap(({ slots }) =>
                slots.flatMap(slot =>
                    slot.kind === "cell" ? [slot.cell] : []
                )
            );

        // The existing range builder sorts by row/column.
        // Its order must agree with the actual rendered order.
        const ordered = [...canonicalCells].sort(
            (left, right) =>
                left.rowIndex - right.rowIndex ||
                left.colIndex - right.colIndex,
        );

        if (ordered.some(
            (cell, index) => cell !== canonicalCells[index],
        )) {
            return null;
        }

        if (ordered.some((cell, index) =>
            index > 0 &&
            cell.rowIndex === ordered[index - 1].rowIndex &&
            cell.colIndex === ordered[index - 1].colIndex
        )) {
            return null;
        }

        const domCells = Array.from(
            tableElement.querySelectorAll<HTMLElement>(
                "[data-table-id][data-cell-id]",
            ),
        );

        if (canonicalCells.length !== domCells.length) {
            return null;
        }

        const seen = new Set<string>();

        for (const [index, cell] of canonicalCells.entries()) {
            const element = domCells[index];

            if (
                !cell.cellId ||
                seen.has(cell.cellId) ||
                cell.tableId !== table.tableId ||
                element.dataset.cellId !== cell.cellId ||
                element.dataset.tableId !== table.tableId ||
                element.dataset.pageNumber !== String(pageNumber) ||
                element.closest("table") !== tableElement
            ) {
                return null;
            }

            seen.add(cell.cellId);
        }

        const first = domCells.indexOf(startElement);
        const last = domCells.indexOf(endElement);

        if (first < 0 || last < first) {
            return null;
        }

        const selected = canonicalCells.slice(first, last + 1);

        for (const [index, cell] of selected.entries()) {
            const element = domCells[first + index];

            if (
                !range.intersectsNode(element) ||
                !hasExactSelectionSource(element, cell.text)
            ) {
                return null;
            }
        }

        return selected;
    } catch {
        return null;
    }
}

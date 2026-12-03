import {
    isValidUtf16Range,
    isWellFormedUtf16,
} from "./textOffsets";

import type { ContentRange } from "./contentRangeUtils";

import type {
    ManualTableCellDecision,
    ManualTextDecision,
    ReviewPageData,
} from "./types";

type SearchableManualDecision =
    | ManualTextDecision
    | ManualTableCellDecision;


function getSourceText(
    pages: ReviewPageData[],
    range: ContentRange,
): string | null {
    const matchingPages = pages.filter(
        (page) =>
            page.pageNumber === range.pageNumber,
    );

    if (matchingPages.length !== 1) {
        return null;
    }

    const page = matchingPages[0];

    if (range.kind === "text") {
        const items = page.textItems.filter(
            (item) => item.itemId === range.itemId,
        );

        return items.length === 1
            ? items[0].text
            : null;
    }

    if (range.kind !== "table_cell") {
        return null;
    }

    const tables = page.tables.filter(
        (table) =>
            table.tableId === range.tableId,
    );

    if (tables.length !== 1) {
        return null;
    }

    const table = tables[0];

    const cells = table.rows
        .flatMap((row) => row.cells)
        .filter(
            (cell) =>
                cell.cellId === range.cellId,
        );

    if (
        cells.length !== 1 ||
        cells[0].tableId !== table.tableId
    ) {
        return null;
    }

    return cells[0].text;
}


export function buildManualSelectionsFromContentRanges(
    ranges: ContentRange[],
    pages: ReviewPageData[],
    documentId: string,
    createId: () => string,
): SearchableManualDecision[] {
    if (!documentId) {
        return [];
    }

    const verified: Array<{
        range: ContentRange;
        text: string;
    }> = [];

    // Establish complete and unambiguous source
    // coverage before allocating any decision IDs.
    for (const range of ranges) {
        const sourceText = getSourceText(
            pages,
            range,
        );

        if (
            sourceText === null ||
            typeof sourceText !== "string" ||
            !isWellFormedUtf16(sourceText) ||
            !isValidUtf16Range(
                sourceText,
                range.start,
                range.end,
            )
        ) {
            return [];
        }

        const text = sourceText.slice(
            range.start,
            range.end,
        );

        // Exact reconstruction must preserve non-empty
        // whitespace fragments left by disclosure.
        // Physical versus synthetic whitespace is verified
        // by the core PDF resolver during export.

        verified.push({ range, text });
    }

    return verified.map<SearchableManualDecision>(
        ({ range, text }) => {
            if (range.kind === "text") {
                return {
                    id: createId(),
                    documentId,
                    kind: "text",
                    pageNumber: range.pageNumber,
                    itemId: range.itemId,
                    start: range.start,
                    end: range.end,
                    text,
                };
            }

            return {
                id: createId(),
                documentId,
                kind: "table_cell",
                pageNumber: range.pageNumber,
                tableId: range.tableId,
                cellId: range.cellId,
                start: range.start,
                end: range.end,
                text,
            };
        },
    );
}

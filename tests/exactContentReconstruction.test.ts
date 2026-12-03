import { describe, expect, it, vi } from "vitest";

import {
    buildManualSelectionsFromContentRanges,
} from "../app/review/buildManualSelectionsFromContentRanges";

import type {
    ContentRange,
} from "../app/review/contentRangeUtils";

import type {
    ReviewPageData,
} from "../app/review/types";


function makePage(): ReviewPageData {
    return {
        pageNumber: 1,
        pageId: "page_1",
        offsetEncoding: "utf16-v1",
        textItems: [
            {
                itemId: "item_1",
                text: "Alice Bob",
                renderText: "Alice Bob",
                bbox: null,
            },
        ],
        tables: [
            {
                tableId: "table_1",
                bbox: null,
                rows: [
                    {
                        rowIndex: 0,
                        cells: [
                            {
                                cellId: "cell_1",
                                tableId: "table_1",
                                rowIndex: 0,
                                colIndex: 0,
                                text: "Carol",
                                renderText: "Carol",
                                bbox: null,
                                isHeader: false,
                                isNumeric: false,
                            },
                        ],
                    },
                ],
            },
        ],
        images: [],
    };
}


const textRange: ContentRange = {
    kind: "text",
    pageNumber: 1,
    itemId: "item_1",
    tableId: null,
    cellId: null,
    start: 0,
    end: 5,
};


const tableRange: ContentRange = {
    kind: "table_cell",
    pageNumber: 1,
    itemId: null,
    tableId: "table_1",
    cellId: "cell_1",
    start: 0,
    end: 5,
};


function reconstruct(
    pages: ReviewPageData[],
    ranges: ContentRange[],
) {
    return buildManualSelectionsFromContentRanges(
        ranges,
        pages,
        "document_1",
        () => "synthetic_id",
    );
}


describe("Exact atomic content reconstruction", () => {
    it("reconstructs mixed text and table targets", () => {
        expect(
            reconstruct(
                [makePage()],
                [textRange, tableRange],
            ),
        ).toMatchObject([
            {
                kind: "text",
                itemId: "item_1",
                text: "Alice",
            },
            {
                kind: "table_cell",
                cellId: "cell_1",
                text: "Carol",
            },
        ]);
    });

    it("rejects duplicate page identities", () => {
        expect(
            reconstruct(
                [makePage(), makePage()],
                [textRange],
            ),
        ).toEqual([]);
    });

    it("rejects duplicate text-item identities", () => {
        const page = makePage();

        page.textItems.push({
            ...page.textItems[0],
        });

        expect(
            reconstruct([page], [textRange]),
        ).toEqual([]);
    });

    it("rejects duplicate table identities", () => {
        const page = makePage();

        page.tables.push({
            ...page.tables[0],
        });

        expect(
            reconstruct([page], [tableRange]),
        ).toEqual([]);
    });

    it("rejects duplicate cell identities", () => {
        const page = makePage();
        const row = page.tables[0].rows[0];

        row.cells.push({
            ...row.cells[0],
        });

        expect(
            reconstruct([page], [tableRange]),
        ).toEqual([]);
    });

    it("rejects inconsistent cell ownership", () => {
        const page = makePage();

        page.tables[0].rows[0].cells[0].tableId =
            "different_table";

        expect(
            reconstruct([page], [tableRange]),
        ).toEqual([]);
    });

    it("rejects the complete operation when a target is missing", () => {
        const page = makePage();

        page.tables = [];

        const createId = vi.fn(() => "unused");

        expect(
            buildManualSelectionsFromContentRanges(
                [textRange, tableRange],
                [page],
                "document_1",
                createId,
            ),
        ).toEqual([]);

        expect(createId).not.toHaveBeenCalled();
    });

    it("preserves exact whitespace-only reconstruction", () => {
        const whitespaceRange: ContentRange = {
            ...textRange,
            start: 5,
            end: 6,
        };

        const createId = vi.fn()
            .mockReturnValueOnce("first")
            .mockReturnValueOnce("second");

        const result = buildManualSelectionsFromContentRanges(
            [textRange, whitespaceRange],
            [makePage()],
            "document_1",
            createId,
        );

        expect(result).toHaveLength(2);

        expect(result[1]).toMatchObject({
            start: 5,
            end: 6,
        });

        const whitespace = result[1];

        if (!whitespace || whitespace.kind !== "text") {
            throw new Error("Expected a text whitespace decision");
        }

        expect(whitespace.text).toHaveLength(1);
        expect(whitespace.text.trim()).toBe("");
        expect(createId).toHaveBeenCalledTimes(2);
    });

    it("rejects malformed Unicode even outside the requested range", () => {
        const page = makePage();

        page.textItems[0].text = "Alice\ud800";

        expect(
            reconstruct([page], [textRange]),
        ).toEqual([]);
    });
});

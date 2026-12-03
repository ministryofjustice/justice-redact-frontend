import { describe, expect, it } from "vitest";

import { findInDocument } from "../app/review/findInDocument";
import type { ReviewPageData } from "../app/review/types";

function fixture(): ReviewPageData {
    return {
        pageNumber: 1,
        offsetEncoding: "utf16-v1",
        textItems: [
            {
                itemId: "last",
                text: "Alice Delta",
                renderText: "Alice Delta",
                bbox: null,
            },
            {
                itemId: "first",
                text: "Alpha Alice Beta",
                renderText: "Alpha Alice Beta",
                bbox: null,
            },
        ],
        tables: [{
            tableId: "table",
            bbox: null,
            rowCount: 1,
            columnCount: 1,
            rows: [{
                rowIndex: 0,
                cells: [{
                    cellId: "cell",
                    tableId: "table",
                    rowIndex: 0,
                    colIndex: 0,
                    rowSpan: 1,
                    colSpan: 1,
                    text: "Alice Gamma",
                    renderText: "Alice Gamma",
                    bbox: null,
                    isHeader: false,
                    isNumeric: false,
                }],
            }],
        }],
        images: [],
        searchOrder: [
            { kind: "text", itemId: "first" },
            { kind: "table", tableId: "table" },
            { kind: "text", itemId: "last" },
        ],
    };
}

describe("canonical semantic document search", () => {
    it("returns text and table matches in Review order", () => {
        const results = findInDocument([fixture()], "Alice");

        expect(results.map(result =>
            result.itemId ?? result.cellId
        )).toEqual(["first", "cell", "last"]);

        expect(new Set(results.map(result => result.id)).size).toBe(3);
    });

    it("retains exact original character ranges", () => {
        const results = findInDocument([fixture()], "Alice");

        expect(results.map(result =>
            result.segments.map(segment => [
                segment.start,
                segment.end,
            ])
        )).toEqual([
            [[6, 11]],
            [[0, 5]],
            [[0, 5]],
        ]);
    });

    it("does not join ordinary text across an intervening table", () => {
        expect(
            findInDocument([fixture()], "Beta Alice"),
        ).toEqual([]);
    });

    it("retains adjacent cross-item text matching", () => {
        const page = fixture();

        page.searchOrder = [
            { kind: "text", itemId: "first" },
            { kind: "text", itemId: "last" },
            { kind: "table", tableId: "table" },
        ];

        const results = findInDocument([page], "Beta Alice");

        expect(results).toHaveLength(1);
        expect(results[0].segments.map(segment =>
            segment.itemId
        )).toEqual(["first", "last"]);
    });

    it("does not mutate canonical page contents", () => {
        const page = fixture();
        const before = JSON.stringify(page);

        findInDocument([page], "Alice");

        expect(JSON.stringify(page)).toBe(before);
    });

    it("rejects incomplete supplied search order", () => {
        const page = fixture();
        page.searchOrder?.pop();

        expect(() =>
            findInDocument([page], "Alice"),
        ).toThrow();
    });

    it("retains matching across consecutive semantic pages", () => {
        const first = fixture();
        const second = fixture();

        first.tables = [];
        first.textItems = [first.textItems[1]];
        first.searchOrder = [
            { kind: "text", itemId: "first" },
        ];

        second.pageNumber = 2;
        second.tables = [];
        second.textItems = [second.textItems[0]];
        second.searchOrder = [
            { kind: "text", itemId: "last" },
        ];

        const results = findInDocument(
            [second, first],
            "Beta Alice",
        );

        expect(results).toHaveLength(1);
        expect(results[0].segments.map(segment =>
            segment.pageNumber
        )).toEqual([1, 2]);
    });

    it("does not match across missing document pages", () => {
        const first = fixture();
        const third = fixture();

        first.tables = [];
        first.textItems = [first.textItems[1]];
        first.searchOrder = [
            { kind: "text", itemId: "first" },
        ];

        third.pageNumber = 3;
        third.tables = [];
        third.textItems = [third.textItems[0]];
        third.searchOrder = [
            { kind: "text", itemId: "last" },
        ];

        expect(
            findInDocument([first, third], "Beta Alice"),
        ).toEqual([]);
    });
});

import { describe, expect, it } from "vitest";

import { buildTableRenderRows } from "../app/review/reviewTableTopology";
import type { ReviewTable, ReviewTableCell } from "../app/review/types";

function cell(
    id: string,
    rowIndex: number,
    colIndex: number,
    rowSpan = 1,
    colSpan = 1,
): ReviewTableCell {
    return {
        cellId: id,
        tableId: "table",
        rowIndex,
        colIndex,
        rowSpan,
        colSpan,
        text: id,
        renderText: id,
        bbox: null,
        isHeader: false,
        isNumeric: false,
    };
}

function fixture(): ReviewTable {
    return {
        tableId: "table",
        bbox: null,
        rowCount: 2,
        columnCount: 3,
        rows: [
            {
                rowIndex: 0,
                cells: [
                    cell("vertical", 0, 0, 2),
                    cell("horizontal", 0, 1, 1, 2),
                ],
            },
            {
                rowIndex: 1,
                cells: [cell("remaining", 1, 1)],
            },
        ],
    };
}

describe("buildTableRenderRows", () => {
    it("renders each merged cell only once", () => {
        const table = fixture();
        const result = buildTableRenderRows(table);

        expect(result[0].slots).toEqual([
            { kind: "cell", cell: table.rows[0].cells[0] },
            { kind: "cell", cell: table.rows[0].cells[1] },
        ]);

        expect(result[1].slots).toEqual([
            { kind: "cell", cell: table.rows[1].cells[0] },
            { kind: "gap", colIndex: 2 },
        ]);
    });

    it("preserves original canonical cell objects", () => {
        const table = fixture();
        const result = buildTableRenderRows(table);
        const first = result[0].slots[0];

        if (first.kind !== "cell") {
            throw new Error("Expected canonical cell");
        }

        expect(first.cell).toBe(table.rows[0].cells[0]);
    });

    it("rejects overlapping canonical cells", () => {
        const table = fixture();

        table.rows[1].cells.push(cell("overlap", 1, 0));

        expect(() => buildTableRenderRows(table)).toThrow();
    });

    it("rejects spans extending beyond the table", () => {
        const table = fixture();

        table.rows[0].cells[0].rowSpan = 3;

        expect(() => buildTableRenderRows(table)).toThrow();
    });

    it("rejects duplicate canonical identities", () => {
        const table = fixture();

        table.rows[1].cells[0].cellId = "vertical";

        expect(() => buildTableRenderRows(table)).toThrow();
    });

    it("rejects incomplete row metadata", () => {
        const table = fixture();

        table.rows.pop();

        expect(() => buildTableRenderRows(table)).toThrow();
    });

    it("rejects inconsistent table ownership", () => {
        const table = fixture();

        table.rows[0].cells[0].tableId = "other-table";

        expect(() => buildTableRenderRows(table)).toThrow();
    });

    it("retains rows entirely covered by earlier cells", () => {
        const table = fixture();

        table.rows[0].cells = [cell("merged", 0, 0, 2, 3)];
        table.rows[1].cells = [];

        const result = buildTableRenderRows(table);

        expect(result[0].slots).toHaveLength(1);
        expect(result[1].slots).toEqual([]);
    });

    it("rejects partial table dimensions", () => {
        const table = fixture();

        delete table.columnCount;

        expect(() => buildTableRenderRows(table)).toThrow();
    });
});

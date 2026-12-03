// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
    verifySelectedTableCells,
    buildSelectedTableCellRanges,
} from "../app/review/tableSelectionRanges";

import { getTextOffsetWithinItem } from "../app/review/selectionUtils";

import type {
    ReviewTable,
    ReviewTableCell,
} from "../app/review/types";

function fixture() {
    const cells: ReviewTableCell[] = [
        "Alice", "Middle", "Bob",
    ].map((text, index) => ({
        cellId: `cell-${index}`,
        tableId: "table",
        rowIndex: 0,
        colIndex: index,
        rowSpan: 1,
        colSpan: 1,
        text,
        renderText: text,
        bbox: null,
        isHeader: false,
        isNumeric: false,
    }));

    const table: ReviewTable = {
        tableId: "table",
        bbox: null,
        rowCount: 1,
        columnCount: 3,
        rows: [{ rowIndex: 0, cells }],
    };

    const element = document.createElement("table");
    const row = element.insertRow();

    const elements = cells.map(cell => {
        const td = row.insertCell();

        td.dataset.pageNumber = "1";
        td.dataset.tableId = "table";
        td.dataset.cellId = cell.cellId;
        td.textContent = cell.text;

        return td;
    });

    const range = document.createRange();

    range.setStart(elements[0].firstChild!, 1);
    range.setEnd(elements[2].firstChild!, 2);

    function verify() {
        return verifySelectedTableCells(
            table,
            1,
            range,
            elements[0],
            elements[2],
        );
    }

    return { table, cells, elements, row, range, verify };
}

describe("verified table DOM selections", () => {
    it("preserves exact canonical cells and endpoint ranges", () => {
        const { cells, elements, range, verify } = fixture();

        const selected = verify();

        expect(selected).toEqual(cells);

        const result = buildSelectedTableCellRanges(
            selected!,
            cells[0].cellId,
            cells[2].cellId,
            () => getTextOffsetWithinItem(
                elements[0],
                range.startContainer,
                range.startOffset,
                cells[0].text,
            ),
            () => getTextOffsetWithinItem(
                elements[2],
                range.endContainer,
                range.endOffset,
                cells[2].text,
            ),
        );

        expect(result?.map(({ start, end }) => [start, end]))
            .toEqual([[1, 5], [0, 6], [0, 2]]);
    });

    it("rejects altered intermediate cell text", () => {
        const { elements, verify } = fixture();

        elements[1].textContent = "Modify";

        expect(verify()).toBeNull();
    });

    it("rejects missing canonical cells", () => {
        const { elements, verify } = fixture();

        elements[1].remove();

        expect(verify()).toBeNull();
    });

    it("rejects duplicated rendered cell identities", () => {
        const { elements, verify } = fixture();

        elements[1].dataset.cellId = elements[0].dataset.cellId;

        expect(verify()).toBeNull();
    });

    it("rejects incorrect cell ownership", () => {
        const { elements, verify } = fixture();

        elements[1].dataset.tableId = "other-table";

        expect(verify()).toBeNull();
    });

    it("rejects a cell from another page", () => {
        const { elements, verify } = fixture();

        elements[1].dataset.pageNumber = "2";

        expect(verify()).toBeNull();
    });

    it("rejects reordered DOM cells", () => {
        const { row, elements, verify } = fixture();

        row.insertBefore(elements[1], elements[0]);

        expect(verify()).toBeNull();
    });

    it("rejects invalid table endpoint offsets atomically", () => {
        const { cells } = fixture();

        expect(buildSelectedTableCellRanges(
            cells,
            cells[0].cellId,
            cells[2].cellId,
            () => Number.NaN,
            () => 2,
        )).toBeNull();
    });
});

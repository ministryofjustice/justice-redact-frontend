import type {
    ReviewTable,
    ReviewTableCell,
    ReviewTableRow,
} from "./types";

const MAX_GRID_SLOTS = 100_000;

export type ReviewTableRenderSlot =
    | { kind: "cell"; cell: ReviewTableCell }
    | { kind: "gap"; colIndex: number };

export type ReviewTableRenderRow = {
    row: ReviewTableRow;
    slots: ReviewTableRenderSlot[];
};

function positiveInteger(value: unknown): value is number {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0
    );
}

function invalidTopology(): never {
    throw new Error("Invalid canonical Review table topology.");
}

export function buildTableRenderRows(
    table: ReviewTable,
): ReviewTableRenderRow[] {
    const { rowCount, columnCount } = table;

    // Legacy tables have no explicit grid dimensions.
    // Preserve their existing rendering behaviour.
    if (rowCount === undefined && columnCount === undefined) {
        return table.rows.map(row => ({
            row,
            slots: row.cells.map(cell => {
                if (
                    (cell.rowSpan ?? 1) !== 1 ||
                    (cell.colSpan ?? 1) !== 1
                ) {
                    return invalidTopology();
                }

                return { kind: "cell" as const, cell };
            }),
        }));
    }

    if (
        !positiveInteger(rowCount) ||
        !positiveInteger(columnCount) ||
        rowCount * columnCount > MAX_GRID_SLOTS ||
        table.rows.length !== rowCount
    ) {
        return invalidTopology();
    }

    const occupancy = new Uint8Array(rowCount * columnCount);
    const anchors = new Map<number, ReviewTableCell>();
    const rows = new Map<number, ReviewTableRow>();
    const cellIds = new Set<string>();

    for (const row of table.rows) {
        const rowIndex = row.rowIndex;

        if (
            !Number.isSafeInteger(rowIndex) ||
            rowIndex < 0 ||
            rowIndex >= rowCount ||
            rows.has(rowIndex)
        ) {
            return invalidTopology();
        }

        rows.set(rowIndex, row);

        for (const cell of row.cells) {
            const { colIndex, rowSpan, colSpan } = cell;

            if (
                cell.tableId !== table.tableId ||
                cell.rowIndex !== rowIndex ||
                typeof cell.cellId !== "string" ||
                !cell.cellId ||
                cellIds.has(cell.cellId) ||
                !Number.isSafeInteger(colIndex) ||
                colIndex < 0 ||
                !positiveInteger(rowSpan) ||
                !positiveInteger(colSpan) ||
                rowIndex + rowSpan > rowCount ||
                colIndex + colSpan > columnCount
            ) {
                return invalidTopology();
            }

            cellIds.add(cell.cellId);

            anchors.set(
                rowIndex * columnCount + colIndex,
                cell,
            );

            for (let r = rowIndex; r < rowIndex + rowSpan; r++) {
                for (let c = colIndex; c < colIndex + colSpan; c++) {
                    const index = r * columnCount + c;

                    if (occupancy[index]) {
                        return invalidTopology();
                    }

                    occupancy[index] = 1;
                }
            }
        }
    }

    const result: ReviewTableRenderRow[] = [];

    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const row = rows.get(rowIndex);

        if (!row) {
            return invalidTopology();
        }

        const slots: ReviewTableRenderSlot[] = [];

        for (let colIndex = 0; colIndex < columnCount; colIndex++) {
            const index = rowIndex * columnCount + colIndex;
            const cell = anchors.get(index);

            if (cell) {
                slots.push({ kind: "cell", cell });
            } else if (!occupancy[index]) {
                // Presentation only. This is not a canonical cell
                // and must never receive a redaction target ID.
                slots.push({ kind: "gap", colIndex });
            }
        }

        result.push({ row, slots });
    }

    return result;
}

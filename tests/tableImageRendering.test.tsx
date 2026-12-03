// @vitest-environment jsdom

import {
    cleanup,
    render,
    screen,
    within,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import PageContent from "../app/review/components/PageContent";

import type {
    ManualDecision,
    ReviewBBox,
    ReviewImage,
    ReviewPageData,
    ReviewTable,
} from "../app/review/types";

afterEach(cleanup);

function bbox(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
): ReviewBBox {
    return { x0, y0, x1, y1 };
}

function makeImage(
    number: number,
    bounds: ReviewBBox | null,
): ReviewImage {
    return {
        imageId: `image-${number}`,
        imageNumber: number,
        imageRecordId: null,
        imageUrl: `/image-${number}.png`,
        alt: "Document image",
        bbox: bounds,
    };
}

function makeTable(
    tableId = "table-1",
    xOffset = 0,
): ReviewTable {
    return {
        tableId,
        bbox: bbox(xOffset, 0, xOffset + 200, 60),
        rows: [
            { rowIndex: 0, y0: 0, y1: 30 },
            { rowIndex: 1, y0: 30, y1: 60 },
        ].map(({ rowIndex, y0, y1 }) => ({
            rowIndex,
            cells: [
                {
                    cellId: `${tableId}-cell-${rowIndex}`,
                    tableId,
                    rowIndex,
                    colIndex: 0,
                    text: `Row ${rowIndex + 1}`,
                    renderText: `Row ${rowIndex + 1}`,
                    bbox: bbox(
                        xOffset,
                        y0,
                        xOffset + 200,
                        y1,
                    ),
                    isHeader: false,
                    isNumeric: false,
                },
            ],
        })),
    };
}

function renderPage(
    images: ReviewImage[],
    tables = [makeTable()],
    manualSelections: ManualDecision[] = [],
) {
    const page: ReviewPageData = {
        pageNumber: 1,
        textItems: [],
        tables,
        images,
    };

    return render(
        <PageContent
            page={page}
            findings={[]}
            manualSelections={manualSelections}
            isPreviewMode={false}
            isRedactMode={true}
            onToggleImageRedaction={vi.fn()}
            onAddImageArea={vi.fn()}
            onRemoveImageArea={vi.fn()}
        />,
    );
}

function imageHeading(number: number) {
    return screen.getByRole("heading", {
        name: `Image ${number}`,
        level: 2,
    });
}

describe("Table image rendering completeness", () => {
    it("renders multiple images assigned to the same table row", () => {
        const { container } = renderPage([
            makeImage(4, bbox(10, 2, 70, 25)),
            makeImage(5, bbox(80, 2, 150, 25)),
        ]);

        const firstRow = screen.getAllByRole("row")[0];

        expect(
            within(firstRow).getByRole("heading", {
                name: "Image 4",
            }),
        ).toBeTruthy();

        expect(
            within(firstRow).getByRole("heading", {
                name: "Image 5",
            }),
        ).toBeTruthy();

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(2);
    });

    it("renders an image overlapping multiple rows only once", () => {
        const { container } = renderPage([
            makeImage(6, bbox(10, 5, 150, 45)),
        ]);

        const rows = screen.getAllByRole("row");

        expect(rows[0].contains(imageHeading(6))).toBe(true);
        expect(rows[1].contains(imageHeading(6))).toBe(false);

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(1);
    });

    it("renders an image overlapping multiple tables only once", () => {
        const { container } = renderPage(
            [
                makeImage(7, bbox(310, 2, 390, 25)),
            ],
            [
                makeTable("table-left", 0),
                makeTable("table-right", 300),
            ],
        );

        const tables = screen.getAllByRole("table");

        expect(tables[0].contains(imageHeading(7))).toBe(false);
        expect(tables[1].contains(imageHeading(7))).toBe(true);

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(1);
    });

    it("preserves images that do not overlap any table row", () => {
        const { container } = renderPage([
            makeImage(8, bbox(10, 100, 150, 160)),
            makeImage(9, bbox(10, 2, 150, 25)),
        ]);

        const table = screen.getByRole("table");

        expect(table.contains(imageHeading(8))).toBe(false);
        expect(table.contains(imageHeading(9))).toBe(true);

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(2);
    });

    it("preserves an image with missing bounding-box metadata", () => {
        renderPage([
            makeImage(10, null),
        ]);

        expect(imageHeading(10)).toBeTruthy();

        expect(
            screen.getByRole("table").contains(
                imageHeading(10),
            ),
        ).toBe(false);
    });

    it("maintains a consistent image column across table rows", () => {
        renderPage([
            makeImage(11, bbox(10, 35, 150, 55)),
        ]);

        const rows = screen.getAllByRole("row");

        expect(rows[0].children.length).toBe(2);
        expect(rows[1].children.length).toBe(2);

        expect(rows[0].contains(imageHeading(11))).toBe(false);
        expect(rows[1].contains(imageHeading(11))).toBe(true);
    });

    it("does not create an additional column for tables without images", () => {
        renderPage([]);

        const rows = screen.getAllByRole("row");

        expect(rows[0].children.length).toBe(1);
        expect(rows[1].children.length).toBe(1);
    });

    it("preserves separate redaction decisions for images in the same row", () => {
        renderPage(
            [
                makeImage(12, bbox(10, 2, 70, 25)),
                makeImage(13, bbox(80, 2, 150, 25)),
            ],
            [makeTable()],
            [
                {
                    id: "area-1",
                    areaId: "area-1",
                    areaNumber: 1,
                    documentId: "document-1",
                    kind: "image_area",
                    pageNumber: 1,
                    imageId: "image-12",
                    rect: {
                        x0: 0.1,
                        y0: 0.1,
                        x1: 0.5,
                        y1: 0.5,
                    },
                },
                {
                    id: "whole-image-13",
                    documentId: "document-1",
                    kind: "image",
                    pageNumber: 1,
                    imageId: "image-13",
                },
            ],
        );

        const firstPanel = imageHeading(12).closest(
            ".jr-review-image-panel",
        ) as HTMLElement;

        const secondPanel = imageHeading(13).closest(
            ".jr-review-image-panel",
        ) as HTMLElement;

        expect(
            within(firstPanel).getByRole("button", {
                name: "Redaction area 1",
            }),
        ).toBeTruthy();

        expect(
            firstPanel.querySelector(".jr-image-area--whole"),
        ).toBeNull();

        expect(
            secondPanel.querySelector(".jr-image-area--whole"),
        ).not.toBeNull();

        expect(
            within(secondPanel).queryByRole("button", {
                name: "Redaction area 1",
            }),
        ).toBeNull();
    });
});

function makeSemanticBookingTable(): ReviewTable {
    const tableId = "booking-table";
    const yEdges = [131.04, 244.56, 351.2, 466.64];

    return {
        tableId,
        rowCount: 3,
        columnCount: 2,
        bbox: bbox(
            72.205714,
            yEdges[0],
            539.76,
            yEdges[3],
        ),
        rows: [0, 1, 2].map(rowIndex => ({
            rowIndex,
            cells: [0, 1].map(colIndex => {
                const text = colIndex === 0
                    ? rowIndex === 0 ? "" : " "
                    : `Booking metadata ${rowIndex + 1}`;

                return {
                    cellId: `${tableId}-${rowIndex}-${colIndex}`,
                    tableId,
                    rowIndex,
                    colIndex,
                    rowSpan: 1,
                    colSpan: 1,
                    text,
                    renderText: text,
                    bbox: bbox(
                        colIndex === 0
                            ? 72.205714
                            : 196.32,
                        yEdges[rowIndex],
                        colIndex === 0
                            ? 196.32
                            : 539.76,
                        yEdges[rowIndex + 1],
                    ),
                    isHeader: false,
                    isNumeric: false,
                };
            }),
        })),
    };
}

function bookingImages(): ReviewImage[] {
    return [
        makeImage(
            1,
            bbox(77.65, 131.28, 190.75, 244.38),
        ),
        makeImage(
            2,
            bbox(77.65, 244.88, 190.77, 348.43),
        ),
        makeImage(
            3,
            bbox(77.65, 351.92, 190.05, 464.32),
        ),
    ];
}

function renderSemanticBookingPage(
    images: ReviewImage[],
    table = makeSemanticBookingTable(),
    manualSelections: ManualDecision[] = [],
    isPreviewMode = false,
    additionalTables: ReviewTable[] = [],
) {
    const page: ReviewPageData = {
        pageNumber: 1,
        offsetEncoding: "utf16-v1",
        textItems: [],
        tables: [table, ...additionalTables],
        images,
        layout: {
            version: 1,
            blocks: [
                {
                    kind: "table",
                    tableId: table.tableId,
                },
                ...images.map(image => ({
                    kind: "image" as const,
                    imageId: image.imageId,
                })),
                ...additionalTables.map(value => ({
                    kind: "table" as const,
                    tableId: value.tableId,
                })),
            ],
        },
    };

    return render(
        <PageContent
            page={page}
            findings={[]}
            manualSelections={manualSelections}
            isPreviewMode={isPreviewMode}
            isRedactMode={!isPreviewMode}
            onToggleImageRedaction={vi.fn()}
            onAddImageArea={vi.fn()}
            onRemoveImageArea={vi.fn()}
        />,
    );
}

describe("Canonical semantic table image placement", () => {
    it("restores the original P4R15 three-row two-column table", () => {
        const { container } = renderSemanticBookingPage(
            bookingImages(),
        );

        const table = screen.getByRole("table");
        const rows = within(table).getAllByRole("row");

        expect(rows).toHaveLength(3);

        rows.forEach((row, index) => {
            expect(row.children).toHaveLength(2);

            const imageCell = row.children[0];
            const metadataCell = row.children[1];

            expect(
                imageCell.contains(imageHeading(index + 1)),
            ).toBe(true);

            expect(
                metadataCell.textContent,
            ).toContain(
                `Booking metadata ${index + 1}`,
            );

            expect(
                imageCell.getAttribute("data-cell-id"),
            ).toBe(`booking-table-${index}-0`);

            expect(
                imageCell.querySelector(
                    ".jr-review-table-cell-images",
                )?.hasAttribute(
                    "data-selection-offset-ignore",
                ),
            ).toBe(true);
        });

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(3);

        expect(
            container.querySelectorAll(
                "[data-cell-id]",
            ),
        ).toHaveLength(6);

        expect(
            container.querySelectorAll(
                ".jr-review-image-wrapper",
            ),
        ).toHaveLength(0);
    });

    it("does not associate an image crossing two cells", () => {
        renderSemanticBookingPage([
            makeImage(
                1,
                bbox(100, 160, 240, 200),
            ),
        ]);

        expect(
            screen.getByRole("table").contains(
                imageHeading(1),
            ),
        ).toBe(false);

        expect(imageHeading(1)).toBeTruthy();
    });

    it("does not associate an image crossing two rows", () => {
        renderSemanticBookingPage([
            makeImage(
                1,
                bbox(80, 220, 180, 280),
            ),
        ]);

        expect(
            screen.getByRole("table").contains(
                imageHeading(1),
            ),
        ).toBe(false);
    });

    it("preserves an image independently when its cell contains text", () => {
        const table = makeSemanticBookingTable();

        table.rows[0].cells[0].text = "Existing text";
        table.rows[0].cells[0].renderText = "Existing text";

        renderSemanticBookingPage(
            [bookingImages()[0]],
            table,
        );

        expect(
            screen.getByRole("table").contains(
                imageHeading(1),
            ),
        ).toBe(false);

        expect(
            screen.getByRole("table").textContent,
        ).toContain("Existing text");
    });

    it("does not choose between overlapping table candidates", () => {
        const competing = makeTable("competing");

        competing.bbox = bbox(
            75, 140, 180, 220,
        );

        renderSemanticBookingPage(
            [bookingImages()[0]],
            makeSemanticBookingTable(),
            [],
            false,
            [competing],
        );

        expect(
            screen.getAllByRole("table").every(
                table => !table.contains(imageHeading(1)),
            ),
        ).toBe(true);
    });

    it("preserves a merged image cell without introducing another column", () => {
        const table = makeSemanticBookingTable();

        const merged = table.rows[0].cells[0];

        merged.rowSpan = 2;
        merged.bbox = bbox(
            72.205714,
            131.04,
            196.32,
            351.2,
        );

        table.rows[1].cells =
            table.rows[1].cells.filter(
                cell => cell.colIndex !== 0,
            );

        renderSemanticBookingPage(
            bookingImages(),
            table,
        );

        const rows = screen.getAllByRole("row");

        expect(rows[0].children).toHaveLength(2);
        expect(rows[1].children).toHaveLength(1);
        expect(rows[2].children).toHaveLength(2);

        const imageCell = rows[0].children[0];

        expect(
            imageCell.getAttribute("rowspan"),
        ).toBe("2");

        expect(
            imageCell.contains(imageHeading(1)),
        ).toBe(true);

        expect(
            imageCell.contains(imageHeading(2)),
        ).toBe(true);

        expect(
            rows[2].contains(imageHeading(3)),
        ).toBe(true);
    });

    it("preserves independent whole-image and area redactions inside cells", () => {
        renderSemanticBookingPage(
            bookingImages(),
            makeSemanticBookingTable(),
            [
                {
                    id: "whole-image",
                    documentId: "document-1",
                    kind: "image",
                    pageNumber: 1,
                    imageId: "image-1",
                },
                {
                    id: "area-decision",
                    documentId: "document-1",
                    kind: "image_area",
                    pageNumber: 1,
                    imageId: "image-2",
                    areaId: "area-1",
                    areaNumber: 1,
                    rect: {
                        x0: 0.1,
                        y0: 0.1,
                        x1: 0.5,
                        y1: 0.5,
                    },
                },
            ],
        );

        const rows = screen.getAllByRole("row");

        expect(
            rows[0].querySelector(
                ".jr-image-area--whole",
            ),
        ).not.toBeNull();

        expect(
            within(rows[1]).getByRole("button", {
                name: "Redaction area 1",
            }),
        ).toBeTruthy();

        expect(
            rows[2].querySelector(".jr-image-area"),
        ).toBeNull();
    });

    it("preserves image placement and redactions in Preview mode", () => {
        const { container } = renderSemanticBookingPage(
            bookingImages(),
            makeSemanticBookingTable(),
            [
                {
                    id: "whole-image",
                    documentId: "document-1",
                    kind: "image",
                    pageNumber: 1,
                    imageId: "image-2",
                },
            ],
            true,
        );

        const rows = screen.getAllByRole("row");

        expect(rows).toHaveLength(3);

        rows.forEach((row, index) => {
            expect(row.children).toHaveLength(2);

            expect(
                row.contains(imageHeading(index + 1)),
            ).toBe(true);
        });

        expect(
            rows[1].querySelector(
                ".jr-image-area--whole.jr-image-area--preview",
            ),
        ).not.toBeNull();

        expect(
            container.querySelectorAll(
                ".jr-review-image-panel",
            ),
        ).toHaveLength(3);
    });
});

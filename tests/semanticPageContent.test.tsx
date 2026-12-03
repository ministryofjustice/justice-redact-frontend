// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import PageContent from "../app/review/components/PageContent";
import type {
    ReviewPageData,
    ReviewTableCell,
    ReviewTextItem,
} from "../app/review/types";

function textItem(id: string, text: string): ReviewTextItem {
    return {
        itemId: id,
        text,
        renderText: text,
        bbox: null,
    };
}

function tableCell(id: string, text: string): ReviewTableCell {
    return {
        cellId: id,
        tableId: "table",
        rowIndex: 0,
        colIndex: 0,
        rowSpan: 2,
        colSpan: 2,
        text,
        renderText: text,
        bbox: null,
        isHeader: false,
        isNumeric: false,
    };
}

function fixture(): ReviewPageData {
    return {
        pageNumber: 1,
        offsetEncoding: "utf16-v1",
        textItems: [
            textItem("bullet2", "• Second"),
            textItem("value", "C"),
            textItem("heading", "Subject information"),
            textItem("label", "Category:"),
            textItem("bullet1", "• First"),
        ],
        tables: [{
            tableId: "table",
            bbox: null,
            rowCount: 2,
            columnCount: 2,
            rows: [
                {
                    rowIndex: 0,
                    cells: [tableCell("merged", "Merged content")],
                },
                {
                    rowIndex: 1,
                    cells: [],
                },
            ],
        }],
        images: [],
        layout: {
            version: 1,
            blocks: [
                {
                    kind: "text",
                    itemId: "heading",
                    role: "heading",
                    headingLevel: 2,
                },
                {
                    kind: "group",
                    role: "field_group",
                    children: [
                        { kind: "text", itemId: "label", role: "label" },
                        { kind: "text", itemId: "value", role: "value" },
                    ],
                },
                { kind: "table", tableId: "table" },
                {
                    kind: "group",
                    role: "list",
                    listStyle: "unordered",
                    children: ["bullet1", "bullet2"].map(itemId => ({
                        kind: "group",
                        role: "list_item",
                        children: [{
                            kind: "text",
                            itemId,
                            role: "paragraph",
                        }],
                    })),
                },
            ],
        },
    };
}

function renderPage(page: ReviewPageData, preview = false) {
    return render(
        <PageContent
            page={page}
            findings={[]}
            manualSelections={[]}
            isPreviewMode={preview}
            isRedactMode={!preview}
            onToggleImageRedaction={() => {}}
        />,
    );
}

describe("semantic PageContent", () => {
    it("renders actual semantic headings, fields and lists", () => {
        const { container } = renderPage(fixture());

        expect(
            container.querySelector('[data-item-id="heading"] h3'),
        ).not.toBeNull();

        expect(
            container.querySelector('dt [data-item-id="label"]'),
        ).not.toBeNull();

        expect(
            container.querySelector('dd [data-item-id="value"]'),
        ).not.toBeNull();

        expect(
            container.querySelectorAll("ul > li"),
        ).toHaveLength(2);
    });

    it("uses canonical layout order rather than source array order", () => {
        const { container } = renderPage(fixture());

        const targets = Array.from(
            container.querySelectorAll("[data-item-id], [data-cell-id]"),
        ).map(node =>
            node.getAttribute("data-item-id") ??
            node.getAttribute("data-cell-id")
        );

        expect(targets).toEqual([
            "heading",
            "label",
            "value",
            "merged",
            "bullet1",
            "bullet2",
        ]);
    });

    it("renders one original merged cell with its verified spans", () => {
        const { container } = renderPage(fixture());

        const cells = container.querySelectorAll('[data-cell-id="merged"]');

        expect(cells).toHaveLength(1);
        expect(cells[0].getAttribute("rowspan")).toBe("2");
        expect(cells[0].getAttribute("colspan")).toBe("2");

        expect(container.querySelectorAll("tbody > tr")).toHaveLength(2);
    });

    it("preserves the same canonical targets in Preview mode", () => {
        const { container } = renderPage(fixture(), true);

        expect(container.querySelectorAll("[data-item-id]")).toHaveLength(5);
        expect(container.querySelectorAll("[data-cell-id]")).toHaveLength(1);
    });
});

function horizontalFixture(): ReviewPageData {
    return {
        pageNumber: 1,
        offsetEncoding: "utf16-v1",
        textItems: [
            textItem("right-value", "Visitor request"),
            textItem("left-label", "Status"),
            textItem("right-label", "Application Type"),
            textItem("left-value", "DECLINED"),
        ],
        tables: [],
        images: [],
        layout: {
            version: 1,
            blocks: [{
                kind: "group",
                role: "row",
                children: [
                    {
                        kind: "group",
                        role: "field_group",
                        children: [
                            {
                                kind: "text",
                                itemId: "left-label",
                                role: "label",
                            },
                            {
                                kind: "text",
                                itemId: "left-value",
                                role: "value",
                            },
                        ],
                    },
                    {
                        kind: "group",
                        role: "field_group",
                        children: [
                            {
                                kind: "text",
                                itemId: "right-label",
                                role: "label",
                            },
                            {
                                kind: "text",
                                itemId: "right-value",
                                role: "value",
                            },
                        ],
                    },
                ],
            }],
        },
    };
}

describe("horizontal semantic field rendering", () => {
    it("preserves field associations and canonical reading order", () => {
        const { container } = renderPage(horizontalFixture());

        const row = container.querySelector(
            '[data-layout-role="row"]',
        );

        expect(row).not.toBeNull();

        const tracks = row!.querySelectorAll(
            ".jr-review-horizontal-track",
        );

        expect(tracks).toHaveLength(2);

        expect(
            Array.from(tracks).map(track =>
                Array.from(
                    track.querySelectorAll("[data-item-id]"),
                ).map(target =>
                    target.getAttribute("data-item-id"),
                ),
            ),
        ).toEqual([
            ["left-label", "left-value"],
            ["right-label", "right-value"],
        ]);

        expect(
            tracks[0].querySelector(
                'dt [data-item-id="left-label"]',
            ),
        ).not.toBeNull();

        expect(
            tracks[0].querySelector(
                'dd [data-item-id="left-value"]',
            ),
        ).not.toBeNull();
    });

    it("preserves horizontal canonical targets in Preview mode", () => {
        const { container } = renderPage(
            horizontalFixture(),
            true,
        );

        expect(
            Array.from(
                container.querySelectorAll("[data-item-id]"),
            ).map(target =>
                target.getAttribute("data-item-id"),
            ),
        ).toEqual([
            "left-label",
            "left-value",
            "right-label",
            "right-value",
        ]);

        expect(
            container.querySelector('[data-layout-role="row"]'),
        ).not.toBeNull();
    });
});


function combinedField(
    id: string,
    label: string,
    value: string,
    x: number,
    y: number,
    right: number,
    displacedWhitespace = false,
): ReviewTextItem {
    const parts = [
        {
            text: label,
            isBold: true,
            bbox: {
                x0: x,
                y0: y,
                x1: x + 40,
                y1: y + 12,
            },
        },
        {
            text: "\n",
            isBold: false,
            bbox: null,
        },
        {
            text: value,
            isBold: false,
            bbox: {
                x0: x,
                y0: y + 16,
                x1: right,
                y1: y + 28,
            },
        },
    ];

    if (displacedWhitespace) {
        parts.push({
            text: "\n ",
            isBold: true,
            bbox: {
                x0: 72,
                y0: y + 32,
                x1: 76,
                y1: y + 44,
            },
        });
    }

    let offset = 0;

    const textSpans = parts.map(part => {
        const start = offset;
        offset += part.text.length;

        return {
            ...part,
            start,
            end: offset,
            fontName: "Arial",
            fontSize: 12,
        };
    });

    const text = parts.map(part => part.text).join("");

    return {
        itemId: id,
        text,
        renderText: text,
        textSpans,
        bbox: {
            x0: displacedWhitespace ? 72 : x,
            y0: y,
            x1: Math.max(x + 40, right),
            y1: y + (displacedWhitespace ? 44 : 28),
        },
    };
}

function combinedFieldFixture(): ReviewPageData {
    const items = [
        combinedField(
            "activity-1", "Activity", "Submitted",
            77, 100, 205,
        ),
        combinedField(
            "date-1", "Date", "13 April 2026",
            361, 100, 508,
        ),
        combinedField(
            "activity-2", "Activity", "Approved",
            77, 150, 202,
        ),
        combinedField(
            "date-2", "Date", "14 April 2026",
            361, 150, 501, true,
        ),
    ];

    return {
        pageNumber: 2,
        offsetEncoding: "utf16-v1",
        textItems: items,
        tables: [],
        images: [],
        layout: {
            version: 1,
            blocks: [0, 2].map(index => ({
                kind: "group" as const,
                role: "row" as const,
                children: items.slice(index, index + 2).map(item => ({
                    kind: "text" as const,
                    role: "paragraph" as const,
                    itemId: item.itemId,
                })),
            })),
        },
    };
}

describe("combined field row presentation", () => {
    it("keeps repeated columns aligned despite displaced whitespace", () => {
        const { container } = renderPage(combinedFieldFixture());

        const rows = Array.from(
            container.querySelectorAll<HTMLElement>(
                ".jr-review-field-row",
            ),
        );

        expect(rows).toHaveLength(2);

        const widths = (row: HTMLElement) =>
            Array.from(row.children).map(
                child => (child as HTMLElement).style.flexGrow,
            );

        expect(widths(rows[0])).toEqual(widths(rows[1]));

        expect(Number(widths(rows[0])[0])).toBeGreaterThan(
            Number(widths(rows[0])[1]),
        );
    });

    it("adds separators without creating new table redaction targets", () => {
        const { container } = renderPage(combinedFieldFixture());

        const rows = Array.from(
            container.querySelectorAll<HTMLElement>(
                ".jr-review-field-row",
            ),
        );

        expect(rows).toHaveLength(2);

        rows.forEach(row => {
            expect(row.style.borderBottom).not.toBe("");
        });

        expect(
            container.querySelectorAll("[data-item-id]"),
        ).toHaveLength(4);

        expect(
            container.querySelectorAll("[data-cell-id]"),
        ).toHaveLength(0);

        expect(
            container.querySelectorAll("table"),
        ).toHaveLength(0);
    });

    it("retains identical original text identities and offsets in Preview", () => {
        const page = combinedFieldFixture();
        const original = JSON.stringify(page);

        const { container } = renderPage(page, true);

        const ids = Array.from(
            container.querySelectorAll("[data-item-id]"),
        ).map(node => node.getAttribute("data-item-id"));

        expect(ids).toEqual(
            page.textItems.map(item => item.itemId),
        );

        expect(
            container.querySelectorAll(".jr-review-field-row"),
        ).toHaveLength(2);

        expect(JSON.stringify(page)).toBe(original);
    });
});

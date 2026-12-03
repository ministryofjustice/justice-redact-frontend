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

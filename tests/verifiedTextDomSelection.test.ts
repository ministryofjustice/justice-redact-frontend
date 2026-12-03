// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";

import {
    resolveSelectedTextRanges,
} from "../app/review/textSelectionRanges";

import type { ReviewPageData } from "../app/review/types";

afterEach(() => {
    document.body.replaceChildren();
});

function fixture() {
    const page: ReviewPageData = {
        pageNumber: 1,
        textItems: ["Alice", "Middle", "Bob"].map((text, index) => ({
            itemId: `item-${index}`,
            text,
            renderText: text,
            bbox: null,
        })),
        tables: [],
        images: [],
        offsetEncoding: "utf16-v1",
    };

    const root = document.createElement("div");
    document.body.append(root);

    const elements = page.textItems.map(item => {
        const element = document.createElement("div");

        element.className = "jr-review-block redactable";
        element.dataset.pageNumber = "1";
        element.dataset.itemId = item.itemId;
        element.textContent = item.text;

        root.append(element);

        return element;
    });

    const range = document.createRange();

    range.setStart(elements[0].firstChild!, 1);
    range.setEnd(elements[2].firstChild!, 2);

    return { page, root, elements, range };
}

describe("verified text DOM selections", () => {
    it("preserves exact ranges in DOM reading order", () => {
        const { page, range } = fixture();

        // The underlying array order is intentionally different.
        page.textItems.reverse();

        expect(resolveSelectedTextRanges(range, [page]))
            .toMatchObject({
                kind: "apply",
                spans: [
                    {
                        pageNumber: 1,
                        itemId: "item-0",
                        start: 1,
                        end: 5,
                    },
                    {
                        pageNumber: 1,
                        itemId: "item-1",
                        start: 0,
                        end: 6,
                    },
                    {
                        pageNumber: 1,
                        itemId: "item-2",
                        start: 0,
                        end: 2,
                    },
                ],
            });
    });

    it("rejects a missing canonical endpoint", () => {
        const { page, root, range } = fixture();

        range.setStart(root, 0);

        expect(resolveSelectedTextRanges(range, [page]))
            .toEqual({ kind: "clear" });
    });

    it("rejects altered intermediate text", () => {
        const { page, elements, range } = fixture();

        elements[1].textContent = "Modify";

        expect(resolveSelectedTextRanges(range, [page]))
            .toEqual({ kind: "clear" });
    });

    it("rejects duplicate canonical item references", () => {
        const { page, elements, range } = fixture();

        elements[1].dataset.itemId = "item-0";

        expect(resolveSelectedTextRanges(range, [page]))
            .toEqual({ kind: "clear" });
    });

    it("rejects a mixed table and ordinary text selection", () => {
        const { page, root, elements, range } = fixture();

        const table = document.createElement("table");
        const cell = table.insertRow().insertCell();

        cell.dataset.tableId = "table";
        cell.dataset.cellId = "cell";
        cell.textContent = "Table content";

        root.insertBefore(table, elements[1]);

        expect(resolveSelectedTextRanges(range, [page]))
            .toEqual({ kind: "clear" });
    });
});

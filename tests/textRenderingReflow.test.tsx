// @vitest-environment jsdom

import React from "react";

import {
    cleanup,
    render,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";

import {
    getSoftTextLineBreakOffsets,
} from "../app/review/textLineBreaks";

import {
    renderStyledTextSegments,
} from "../app/review/textRendering";

import {
    getTextOffsetWithinItem,
} from "../app/review/selectionUtils";

import {
    resolveSelectedTextRanges,
} from "../app/review/textSelectionRanges";

import {
    findInDocument,
} from "../app/review/findInDocument";

import {
    buildContentRangesFromFindResults,
} from "../app/review/buildContentRangesFromFindResults";

import {
    buildManualSelectionsFromContentRanges,
} from "../app/review/buildManualSelectionsFromContentRanges";

import type {
    ReviewPageData,
} from "../app/review/types";

import {
    makeExampleReflowItem,
} from "./fixtures/textReflow";

describe("responsive text rendering contracts", () => {
    afterEach(cleanup);

    function setup(
        reflow = true,
        redacted = false,
        preview = false,
    ) {
        const item = makeExampleReflowItem();

        const start = item.text.indexOf("Monday");
        const end =
            start + "Monday\nmorning".length;

        const manualSelections = redacted
            ? [{
                id: "manual-1",
                start,
                end,
                redactionGroupId: "group-1",
            }]
            : [];

        const page: ReviewPageData = {
            pageNumber: 1,
            textItems: [item],
            tables: [],
            images: [],
        };

        const view = render(
            <div
                className="jr-review-block redactable"
                data-page-number="1"
                data-item-id={item.itemId}
            >
                <p>
                    <span data-selection-offset-ignore>
                        Accessibility-only content
                    </span>

                    <span
                        aria-hidden="true"
                        data-testid="visible-source"
                    >
                        {renderStyledTextSegments(
                            item.textSpans!,
                            [],
                            manualSelections,
                            preview,
                            reflow
                                ? getSoftTextLineBreakOffsets(item)
                                : undefined,
                        )}
                    </span>
                </p>
            </div>,
        );

        return {
            item,
            page,
            start,
            end,
            view,
            visible: view.getByTestId(
                "visible-source",
            ),
            wrapper: view.container.firstElementChild as HTMLElement,
        };
    }

    it("retains every original source character", () => {
        const { item, visible } = setup();

        expect(visible.textContent).toBe(item.text);

        const breaks = visible.querySelectorAll(
            ".jr-text-soft-break",
        );

        expect(breaks).toHaveLength(2);

        for (const element of breaks) {
            expect(element.textContent).toBe("\n");

            expect(
                element.hasAttribute(
                    "data-selection-offset-ignore",
                ),
            ).toBe(false);
        }
    });

    it("does not alter DOM text when responsive presentation is disabled", () => {
        const { visible, item } = setup(false);

        expect(visible.textContent).toBe(item.text);

        expect(
            visible.querySelectorAll(
                ".jr-text-soft-break",
            ),
        ).toHaveLength(0);
    });

    it("preserves source text in preview mode", () => {
        const { visible, item } = setup(
            true,
            true,
            true,
        );

        expect(visible.textContent).toBe(item.text);
    });

    it("preserves manual redaction ancestry across a soft newline", () => {
        const {
            visible,
            item,
            start,
            end,
        } = setup(true, true);

        const redaction = visible.querySelector(
            '[data-manual-id="manual-1"]',
        )!;

        expect(redaction).not.toBeNull();

        expect(redaction.textContent).toBe(
            item.text.slice(start, end),
        );

        expect(
            redaction.getAttribute(
                "data-redaction-group-id",
            ),
        ).toBe("group-1");

        expect(
            redaction.querySelector(
                ".jr-text-soft-break",
            )?.textContent,
        ).toBe("\n");
    });

    it("preserves manual offsets despite the additional inline element", () => {
        const {
            visible,
            wrapper,
            start,
            end,
        } = setup(true, true);

        const redaction = visible.querySelector(
            '[data-manual-id="manual-1"]',
        )!;

        expect(
            getTextOffsetWithinItem(
                wrapper,
                redaction,
                0,
            ),
        ).toBe(start);

        expect(
            getTextOffsetWithinItem(
                wrapper,
                redaction,
                redaction.childNodes.length,
            ),
        ).toBe(end);
    });

    it("resolves a selection spanning a soft newline to the original range", () => {
        const {
            visible,
            page,
            item,
            start,
            end,
        } = setup(true, true);

        const redaction = visible.querySelector(
            '[data-manual-id="manual-1"]',
        )!;

        const range = document.createRange();
        range.selectNodeContents(redaction);

        const result = resolveSelectedTextRanges(
            range,
            [page],
        );

        expect(result.kind).toBe("apply");

        if (result.kind !== "apply") {
            throw new Error(
                "Expected a resolved text selection.",
            );
        }

        expect(result.spans).toEqual([{
            pageNumber: 1,
            itemId: item.itemId,
            start,
            end,
        }]);
    });

    it("retains exact search match offsets across a physical PDF newline", () => {
        const {
            page,
            item,
            start,
            end,
        } = setup();

        const results = findInDocument(
            [page],
            "Monday morning",
        );

        expect(results).toHaveLength(1);

        expect(results[0].segments).toEqual([{
            kind: "text",
            pageNumber: 1,
            itemId: item.itemId,
            tableId: null,
            cellId: null,
            start,
            end,
        }]);
    });

    it("creates bulk redaction decisions using the unmodified canonical source", () => {
        const {
            page,
            item,
            start,
            end,
        } = setup();

        const results = findInDocument(
            [page],
            "Monday morning",
        );

        const ranges =
            buildContentRangesFromFindResults(
                results,
            );

        const decisions =
            buildManualSelectionsFromContentRanges(
                ranges,
                [page],
                "synthetic-document",
                () => "synthetic-decision",
            );

        expect(decisions).toEqual([{
            id: "synthetic-decision",
            documentId: "synthetic-document",
            kind: "text",
            pageNumber: 1,
            itemId: item.itemId,
            start,
            end,
            text: "Monday\nmorning",
        }]);
    });
});

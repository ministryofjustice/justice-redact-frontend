import { describe, expect, it } from "vitest";

import { getSoftTextLineBreakOffsets } from "../app/review/textLineBreaks";
import type { ReviewTextItem } from "../app/review/types";

function item(x0: number, x1: number): ReviewTextItem {
    const first = "An ordinary line of narrative text";
    const next = "continuing with additional narrative information";

    return {
        itemId: "item",
        text: first + "\n" + next,
        renderText: first + "\n" + next,
        bbox: { x0: 0, x1: 100, y0: 0, y1: 22 },
        textSpans: [
            {
                text: first,
                start: 0,
                end: first.length,
                bbox: { x0, x1, y0: 0, y1: 10 },
                fontName: "Test",
                fontSize: 10,
                isBold: false,
            },
            {
                text: "\n",
                start: first.length,
                end: first.length + 1,
                bbox: null,
                fontName: null,
                fontSize: null,
                isBold: false,
            },
            {
                text: next,
                start: first.length + 1,
                end: first.length + 1 + next.length,
                bbox: { x0: 0, x1: 100, y0: 12, y1: 22 },
                fontName: "Test",
                fontSize: 10,
                isBold: false,
            },
        ],
    };
}

describe("soft-line-break width threshold", () => {
    it("rejects a short line despite compatible alignment", () => {
        expect(
            getSoftTextLineBreakOffsets(item(4, 91)).size,
        ).toBe(0);
    });

    it("allows a sufficiently wide compatible continuation", () => {
        const source = item(0, 95);

        expect(
            getSoftTextLineBreakOffsets(source).has(
                source.text.indexOf("\n"),
            ),
        ).toBe(true);
    });
});

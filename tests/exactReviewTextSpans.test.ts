import { describe, expect, it } from "vitest";

import { hasExactReviewTextSpans } from "../app/review/reviewTextSpans";
import { getOffsetPreservingDisplayText } from "../app/review/textRendering";
import type { ReviewTextSpan } from "../app/review/types";

function span(
    text: string,
    start: number,
    end = start + text.length,
): ReviewTextSpan {
    return {
        text,
        start,
        end,
        bbox: null,
        fontName: "Test",
        fontSize: 10,
        isBold: false,
    };
}

describe("exact canonical styled text", () => {
    it("accepts complete contiguous spans", () => {
        expect(hasExactReviewTextSpans(
            "Alice Bob",
            [span("Alice", 0), span(" Bob", 5)],
        )).toBe(true);
    });

    it("rejects missing characters between spans", () => {
        expect(hasExactReviewTextSpans(
            "Alice Bob",
            [span("Alice", 0), span("Bob", 6)],
        )).toBe(false);
    });

    it("rejects an incomplete final span", () => {
        expect(hasExactReviewTextSpans(
            "Alice Bob",
            [span("Alice", 0)],
        )).toBe(false);
    });

    it("rejects overlapping spans", () => {
        expect(hasExactReviewTextSpans(
            "Alice",
            [span("Ali", 0), span("ice", 2)],
        )).toBe(false);
    });

    it("rejects substituted text at the same offsets", () => {
        expect(hasExactReviewTextSpans(
            "Alice",
            [span("David", 0)],
        )).toBe(false);
    });

    it("preserves complete supplementary Unicode characters", () => {
        expect(hasExactReviewTextSpans(
            "A😀B",
            [
                span("A", 0),
                span("😀", 1),
                span("B", 3),
            ],
        )).toBe(true);
    });

    it("rejects a split supplementary Unicode character", () => {
        const emoji = "😀";

        expect(hasExactReviewTextSpans(
            emoji,
            [
                span(emoji.slice(0, 1), 0),
                span(emoji.slice(1), 1),
            ],
        )).toBe(false);
    });

    it("preserves offsets when styling quotation marks", () => {
        const text = "Alice's notes 😀";
        const display = getOffsetPreservingDisplayText(text);

        expect(display.length).toBe(text.length);
        expect(display.slice(6)).toBe(text.slice(6));
    });
});

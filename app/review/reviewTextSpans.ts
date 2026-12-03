import { isValidUtf16Range } from "./textOffsets";
import type { ReviewTextSpan } from "./types";

export function hasExactReviewTextSpans(
    text: string,
    spans: ReviewTextSpan[] | undefined,
): spans is ReviewTextSpan[] {
    if (!Array.isArray(spans) || spans.length === 0) {
        return false;
    }

    let cursor = 0;

    for (const span of spans) {
        if (
            span.start !== cursor ||
            !isValidUtf16Range(text, span.start, span.end) ||
            span.text !== text.slice(span.start, span.end)
        ) {
            return false;
        }

        cursor = span.end;
    }

    return cursor === text.length;
}

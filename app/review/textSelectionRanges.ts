import { isValidUtf16Range } from "./textOffsets";

import {
    getClosestElementWithAttribute,
    getTextOffsetWithinItem,
    hasExactSelectionSource,
} from "./selectionUtils";

import type {
    ManualSpan,
    ReviewPageData,
} from "./types";

export type TextSelectionResolution =
    | { kind: "ignore" }
    | { kind: "clear" }
    | {
        kind: "apply";
        page: ReviewPageData;
        spans: ManualSpan[];
    };

export function resolveSelectedTextRanges(
    range: Range,
    visiblePages: ReviewPageData[],
): TextSelectionResolution {
    const intersectedElements = Array.from(
        range.startContainer.ownerDocument!.querySelectorAll<HTMLElement>(
            ".jr-review-block.redactable[data-page-number][data-item-id]",
        ),
    ).filter((element) => {
        try {
            return range.intersectsNode(element);
        } catch {
            return false;
        }
    });

    if (intersectedElements.length === 0) {
        return { kind: "ignore" };
    }

    const pageNumbers = new Set(
        intersectedElements
            .map((element) => element.dataset.pageNumber)
            .filter(
                (pageNumber): pageNumber is string =>
                    Boolean(pageNumber),
            ),
    );

    if (pageNumbers.size !== 1) {
        return { kind: "clear" };
    }

    const pageNumberValue =
        Array.from(pageNumbers)[0];

    if (!pageNumberValue) {
        return { kind: "clear" };
    }

    const pageNumber = Number(pageNumberValue);

    const page = visiblePages.find(
        (candidate) =>
            candidate.pageNumber === pageNumber,
    );

    if (!page) {
        return { kind: "clear" };
    }

    const startElement = getClosestElementWithAttribute(
        range.startContainer,
        "data-item-id",
    );

    const endElement = getClosestElementWithAttribute(
        range.endContainer,
        "data-item-id",
    );

    // Both endpoints must belong to actual canonical text
    // elements participating in this selection.
    if (
        !startElement ||
        !endElement ||
        !intersectedElements.includes(startElement) ||
        !intersectedElements.includes(endElement)
    ) {
        return { kind: "clear" };
    }

    // Mixed text/table selections are not supported.
    // Never silently redact only part of such a selection.
    const tableCells = range.startContainer.ownerDocument!
        .querySelectorAll("[data-table-id][data-cell-id]");

    if (Array.from(tableCells).some(cell => range.intersectsNode(cell))) {
        return { kind: "clear" };
    }

    const seenItemIds = new Set<string>();

    const spans: ManualSpan[] = [];
    let invalidSelection = false;

    intersectedElements.forEach((element) => {
        const itemId = element.dataset.itemId;

        if (
            !itemId ||
            seenItemIds.has(itemId) ||
            element.dataset.pageNumber !== String(pageNumber)
        ) {
            invalidSelection = true;
            return;
        }

        seenItemIds.add(itemId);

        const matches = page.textItems.filter(
            candidate => candidate.itemId === itemId,
        );

        const item = matches[0];

        if (matches.length !== 1 || !item) {
            invalidSelection = true;
            return;
        }

        const sourceText = item.text;

        let start = 0;
        if (!hasExactSelectionSource(element, sourceText)) {
            invalidSelection = true;
            return;
        }

        let end = sourceText.length;

        if (startElement === element) {
            start = getTextOffsetWithinItem(
                element,
                range.startContainer,
                range.startOffset,
                sourceText,
            );
        }

        if (endElement === element) {
            end = getTextOffsetWithinItem(
                element,
                range.endContainer,
                range.endOffset,
                sourceText,
            );
        }

        if (
            !Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start < 0 ||
            end > sourceText.length ||
            end < start
        ) {
            invalidSelection = true;
            return;
        }

        const normalisedStart = start;
        const normalisedEnd = end;

        if (normalisedStart === normalisedEnd) {
            return;
        }

        if (!isValidUtf16Range(
            sourceText,
            normalisedStart,
            normalisedEnd,
        )) {
            invalidSelection = true;
            return;
        }

        if (
            !sourceText
                .slice(normalisedStart, normalisedEnd)
                .trim()
        ) {
            return;
        }

        spans.push({
            pageNumber,
            itemId,
            start: normalisedStart,
            end: normalisedEnd,
        });
    });

    if (invalidSelection) {
        return { kind: "clear" };
    }

    if (spans.length === 0) {
        return { kind: "ignore" };
    }

    return {
        kind: "apply",
        page,
        spans,
    };
}

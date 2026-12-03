import type { ManualSpan } from "./types";

export function mergeSpans(spans: ManualSpan[]) {
    const sorted = spans
        .filter((span) => span.end > span.start)
        .slice()
        .sort((a, b) => a.start - b.start || a.end - b.end);

    const merged: Array<{ start: number; end: number }> = [];

    for (const span of sorted) {
        const last = merged[merged.length - 1];

        if (!last) {
            merged.push({
                start: span.start,
                end: span.end,
            });
            continue;
        }

        if (span.start <= last.end) {
            last.end = Math.max(
                last.end,
                span.end
            );
            continue;
        }

        merged.push({
            start: span.start,
            end: span.end,
        });
    }

    return merged;
}

export function getClosestElementWithAttribute(
    node: Node | null,
    attribute: string
): HTMLElement | null {
    let current: Node | null = node;

    while (current) {
        if (
            current instanceof HTMLElement &&
            current.hasAttribute(attribute)
        ) {
            return current;
        }

        current = current.parentNode;
    }

    return null;
}

export function getSelectionSourceTextLength(
    range: Range
): number {
    const fragment = range.cloneContents();

    fragment
        .querySelectorAll(
            "[data-selection-offset-ignore]"
        )
        .forEach((element) => {
            element.remove();
        });

    return fragment.textContent?.length ?? 0;
}

/**
 * Obtain selectable DOM text, excluding accessibility-only
 * announcements and other explicitly ignored content.
 */
export function getSelectionSourceText(container: HTMLElement): string {
    const clone = container.cloneNode(true) as HTMLElement;

    clone.querySelectorAll("[data-selection-offset-ignore]")
        .forEach(element => element.remove());

    return clone.textContent ?? "";
}

/**
 * Check that presentation retains the exact canonical
 * UTF-16 positions. Only the existing one-to-one smart
 * quote substitutions are permitted.
 */
export function hasExactSelectionSource(
    container: HTMLElement,
    sourceText: string,
): boolean {
    const displayed = getSelectionSourceText(container);

    if (displayed.length !== sourceText.length) {
        return false;
    }

    for (let index = 0; index < sourceText.length; index++) {
        const original = sourceText[index];
        const presented = displayed[index];

        if (original === presented) {
            continue;
        }

        if (
            original === "'" &&
            (presented === "‘" || presented === "’")
        ) {
            continue;
        }

        if (
            original === '"' &&
            (presented === "“" || presented === "”")
        ) {
            continue;
        }

        return false;
    }

    return true;
}

function isValidSelectionBoundary(
    text: string,
    offset: number,
): boolean {
    if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > text.length
    ) {
        return false;
    }

    if (offset === 0 || offset === text.length) {
        return true;
    }

    const previous = text.charCodeAt(offset - 1);
    const next = text.charCodeAt(offset);

    const splitsSurrogatePair =
        previous >= 0xd800 &&
        previous <= 0xdbff &&
        next >= 0xdc00 &&
        next <= 0xdfff;

    return !splitsSurrogatePair;
}

export function getTextOffsetWithinItem(
    container: HTMLElement,
    targetNode: Node,
    targetOffset: number,
    sourceText?: string,
): number {
    if (
        !container.contains(targetNode) ||
        !Number.isSafeInteger(targetOffset) ||
        targetOffset < 0
    ) {
        return Number.NaN;
    }

    // Ignored announcement text is never a valid
    // starting or ending point for a source selection.
    if (
        getClosestElementWithAttribute(
            targetNode,
            "data-selection-offset-ignore",
        ) !== null
    ) {
        return Number.NaN;
    }

    if (targetNode.nodeType === Node.TEXT_NODE) {
        if (
            !isValidSelectionBoundary(
                targetNode.textContent ?? "",
                targetOffset,
            )
        ) {
            return Number.NaN;
        }
    } else if (targetNode.nodeType === Node.ELEMENT_NODE) {
        if (targetOffset > targetNode.childNodes.length) {
            return Number.NaN;
        }
    } else {
        return Number.NaN;
    }

    if (
        sourceText !== undefined &&
        !hasExactSelectionSource(container, sourceText)
    ) {
        return Number.NaN;
    }

    try {
        const range = container.ownerDocument.createRange();

        range.setStart(container, 0);
        range.setEnd(targetNode, targetOffset);

        const offset = getSelectionSourceTextLength(range);

        const text = sourceText ??
            getSelectionSourceText(container);

        return isValidSelectionBoundary(text, offset)
            ? offset
            : Number.NaN;
    } catch {
        // Invalid DOM endpoints must never be converted
        // into an apparently valid canonical offset.
        return Number.NaN;
    }
}

import type {
    PersistedRedactionDecision,
    ReviewPageData,
    ReviewResponse,
    ReviewTextSpan,
} from "./types";

export const REVIEW_OFFSET_ENCODING = "utf16-v1" as const;

export function isWellFormedUtf16(text: string): boolean {
    for (let index = 0; index < text.length; index++) {
        const value = text.charCodeAt(index);

        if (value >= 0xd800 && value <= 0xdbff) {
            const next = text.charCodeAt(index + 1);

            if (!(next >= 0xdc00 && next <= 0xdfff)) {
                return false;
            }

            index++;
        } else if (value >= 0xdc00 && value <= 0xdfff) {
            return false;
        }
    }

    return true;
}

export function isUtf16Boundary(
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
    const current = text.charCodeAt(offset);

    return !(
        previous >= 0xd800 &&
        previous <= 0xdbff &&
        current >= 0xdc00 &&
        current <= 0xdfff
    );
}

export function isValidUtf16Range(
    text: string,
    start: number,
    end: number,
): boolean {
    return (
        start < end &&
        isUtf16Boundary(text, start) &&
        isUtf16Boundary(text, end) &&
        isWellFormedUtf16(text.slice(start, end))
    );
}

export function assertWireTextRange(
    start: number,
    end: number,
    text: string,
): void {
    if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end <= start ||
        typeof text !== "string" ||
        !isWellFormedUtf16(text) ||
        text.length !== end - start
    ) {
        throw new Error("Invalid text redaction range.");
    }
}

export function assertOffsetEncoding(
    encoding: unknown,
): void {
    if (encoding !== REVIEW_OFFSET_ENCODING) {
        throw new Error(
            "This document uses an unsupported text offset format. " +
            "It needs to be processed again before review.",
        );
    }
}

function assertSourceText(
    source: {
        text: string;
        textSpans?: ReviewTextSpan[];
    },
): void {
    if (
        typeof source.text !== "string" ||
        !isWellFormedUtf16(source.text)
    ) {
        throw new Error("Invalid review source text.");
    }

    let previousEnd = 0;

    for (const span of source.textSpans ?? []) {
        if (
            !isValidUtf16Range(
                source.text,
                span.start,
                span.end,
            ) ||
            span.start < previousEnd ||
            source.text.slice(span.start, span.end) !== span.text
        ) {
            throw new Error("Invalid review text span.");
        }

        previousEnd = span.end;
    }
}

export function assertReviewPageOffsets(
    pages: ReviewPageData[],
): void {
    for (const page of pages) {
        assertOffsetEncoding(page.offsetEncoding);

        for (const item of page.textItems) {
            assertSourceText(item);
        }

        for (const table of page.tables) {
            for (const row of table.rows) {
                for (const cell of row.cells) {
                    assertSourceText(cell);
                }
            }
        }
    }
}

export function assertReviewResponseOffsets(
    response: ReviewResponse,
): void {
    assertOffsetEncoding(response.offsetEncoding);
    assertReviewPageOffsets(response.pages);

    for (const finding of response.findings) {
        if (
            finding.kind !== "text" &&
            finding.kind !== "table_cell"
        ) {
            continue;
        }

        assertOffsetEncoding(finding.offsetEncoding);

        if (
            finding.entityStart === null ||
            finding.entityEnd === null
        ) {
            throw new Error("Missing review finding range.");
        }

        assertWireTextRange(
            finding.entityStart,
            finding.entityEnd,
            finding.entityText,
        );
    }
}

type PersistedTextDecision = Extract<
    PersistedRedactionDecision,
    { kind: "text" | "table_cell" }
>;

function persistedTargetKey(
    decision: PersistedTextDecision,
): string {
    return decision.kind === "text"
        ? JSON.stringify([
            decision.pageNumber,
            "text",
            decision.itemId,
        ])
        : JSON.stringify([
            decision.pageNumber,
            "table_cell",
            decision.tableId,
            decision.cellId,
        ]);
}

export function assertPersistedTextDecisionTargets(
    decisions: PersistedRedactionDecision[],
    pages: ReviewPageData[],
): void {
    const textDecisions = decisions.filter(
        (decision): decision is PersistedTextDecision =>
            decision.kind === "text" ||
            decision.kind === "table_cell",
    );

    if (textDecisions.length === 0) {
        return;
    }

    const requiredKeys = new Set(
        textDecisions.map(persistedTargetKey),
    );

    const requiredPages = new Set(
        textDecisions.map((decision) => decision.pageNumber),
    );

    const sourceTexts = new Map<string, string>();
    const seenPages = new Set<number>();

    function registerSource(
        key: string,
        text: string,
    ): void {
        if (!requiredKeys.has(key)) {
            return;
        }

        if (sourceTexts.has(key)) {
            throw new Error(
                "Ambiguous saved redaction target.",
            );
        }

        if (!isWellFormedUtf16(text)) {
            throw new Error(
                "Invalid saved redaction source text.",
            );
        }

        sourceTexts.set(key, text);
    }

    for (const page of pages) {
        if (!requiredPages.has(page.pageNumber)) {
            continue;
        }

        assertOffsetEncoding(page.offsetEncoding);

        if (seenPages.has(page.pageNumber)) {
            throw new Error(
                "Ambiguous saved redaction page.",
            );
        }

        seenPages.add(page.pageNumber);

        for (const item of page.textItems) {
            registerSource(
                JSON.stringify([
                    page.pageNumber,
                    "text",
                    item.itemId,
                ]),
                item.text,
            );
        }

        for (const table of page.tables) {
            for (const row of table.rows) {
                for (const cell of row.cells) {
                    if (cell.tableId !== table.tableId) {
                        throw new Error(
                            "Invalid table cell ownership.",
                        );
                    }

                    registerSource(
                        JSON.stringify([
                            page.pageNumber,
                            "table_cell",
                            table.tableId,
                            cell.cellId,
                        ]),
                        cell.text,
                    );
                }
            }
        }
    }

    for (const decision of textDecisions) {
        assertOffsetEncoding(decision.offsetEncoding);

        assertWireTextRange(
            decision.start,
            decision.end,
            decision.text,
        );

        const sourceText = sourceTexts.get(
            persistedTargetKey(decision),
        );

        if (
            sourceText === undefined ||
            !isValidUtf16Range(
                sourceText,
                decision.start,
                decision.end,
            ) ||
            sourceText.slice(
                decision.start,
                decision.end,
            ) !== decision.text
        ) {
            throw new Error(
                "Saved redaction does not match its source content.",
            );
        }
    }
}

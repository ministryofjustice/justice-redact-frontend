import type {
    ReviewBBox,
    ReviewTextItem,
    ReviewTextSpan,
} from "./types";

const MIN_LINE_WIDTH_RATIO = 0.9;
const MIN_CONTINUATION_WIDTH_RATIO = 0.7;

const MAX_ALIGNMENT_DIFFERENCE_EM = 0.5;
const MAX_VERTICAL_GAP_EM = 0.65;
const MIN_LINE_DISTANCE_EM = 0.8;
const MAX_LINE_DISTANCE_EM = 1.6;

const FONT_SIZE_TOLERANCE = 0.1;

type PhysicalLine = {
    text: string;
    bbox: ReviewBBox;
    fontName: string;
    fontSize: number;
    hasBoldText: boolean;
};

type LineBoundary = {
    line: PhysicalLine | null;
    breakOffset: number | null;
};

function isValidBBox(
    bbox: ReviewBBox | null | undefined,
): bbox is ReviewBBox {
    return Boolean(
        bbox &&
        [
            bbox.x0,
            bbox.y0,
            bbox.x1,
            bbox.y1,
        ].every(Number.isFinite) &&
        bbox.x1 > bbox.x0 &&
        bbox.y1 > bbox.y0
    );
}

function buildPhysicalLine(
    spans: ReviewTextSpan[],
): PhysicalLine | null {
    const text = spans
        .map(span => span.text)
        .join("");

    const positioned = spans.filter(
        span => span.text.trim().length > 0,
    );

    if (!positioned.length) {
        return null;
    }

    const boxes: ReviewBBox[] = [];
    let fontName: string | null = null;
    let fontSize: number | null = null;

    for (const span of positioned) {
        if (
            !isValidBBox(span.bbox) ||
            typeof span.fontName !== "string" ||
            !span.fontName ||
            typeof span.fontSize !== "number" ||
            !Number.isFinite(span.fontSize) ||
            span.fontSize <= 0
        ) {
            return null;
        }

        if (
            fontName !== null &&
            fontName !== span.fontName
        ) {
            return null;
        }

        if (
            fontSize !== null &&
            Math.abs(fontSize - span.fontSize) >
            FONT_SIZE_TOLERANCE
        ) {
            return null;
        }

        fontName ??= span.fontName;
        fontSize ??= span.fontSize;

        boxes.push(span.bbox);
    }

    if (fontName === null || fontSize === null) {
        return null;
    }

    return {
        text,
        fontName,
        fontSize,
        hasBoldText: positioned.some(
            span => span.isBold,
        ),
        bbox: {
            x0: Math.min(...boxes.map(box => box.x0)),
            y0: Math.min(...boxes.map(box => box.y0)),
            x1: Math.max(...boxes.map(box => box.x1)),
            y1: Math.max(...boxes.map(box => box.y1)),
        },
    };
}

function isStructuralLine(
    line: PhysicalLine,
): boolean {
    const text = line.text.trim();

    if (!text || line.hasBoldText) {
        return true;
    }

    if (
        /^(?:Case Note|Location|Category|Created by|Happened|Module|CSRA|Incentive)(?:\s*:|\s*$)/iu
            .test(text)
    ) {
        return true;
    }

    if (
        /^[\p{Lu}][\p{L}\p{N} /()_-]{0,32}:/u
            .test(text)
    ) {
        return true;
    }

    if (
        /^(?:[•●▪◦*]|[-–—]\s|\d+[.)]\s|[a-z][.)]\s)/iu
            .test(text)
    ) {
        return true;
    }

    return false;
}

function isSoftLineBreak(
    previous: PhysicalLine,
    next: PhysicalLine,
    block: ReviewBBox,
): boolean {
    if (
        isStructuralLine(previous) ||
        isStructuralLine(next)
    ) {
        return false;
    }

    if (
        previous.fontName !== next.fontName ||
        Math.abs(
            previous.fontSize - next.fontSize,
        ) > FONT_SIZE_TOLERANCE
    ) {
        return false;
    }

    const fontSize = previous.fontSize;
    const blockWidth = block.x1 - block.x0;

    const previousWidth =
        previous.bbox.x1 - previous.bbox.x0;

    const nextWidth =
        next.bbox.x1 - next.bbox.x0;

    if (
        previousWidth / blockWidth <
        MIN_LINE_WIDTH_RATIO
    ) {
        return false;
    }

    if (
        Math.abs(
            block.x1 - previous.bbox.x1,
        ) > blockWidth * (1 - MIN_LINE_WIDTH_RATIO)
    ) {
        return false;
    }

    const alignmentTolerance =
        fontSize * MAX_ALIGNMENT_DIFFERENCE_EM;

    if (
        Math.abs(
            previous.bbox.x0 - next.bbox.x0,
        ) > alignmentTolerance ||
        Math.abs(
            previous.bbox.x0 - block.x0,
        ) > alignmentTolerance ||
        Math.abs(
            next.bbox.x0 - block.x0,
        ) > alignmentTolerance
    ) {
        return false;
    }

    const verticalGap =
        next.bbox.y0 - previous.bbox.y1;

    const lineDistance =
        next.bbox.y0 - previous.bbox.y0;

    if (
        verticalGap < -fontSize * 0.25 ||
        verticalGap > fontSize * MAX_VERTICAL_GAP_EM ||
        lineDistance < fontSize * MIN_LINE_DISTANCE_EM ||
        lineDistance > fontSize * MAX_LINE_DISTANCE_EM
    ) {
        return false;
    }

    const previousText = previous.text.trimEnd();
    const nextText = next.text.trimStart();

    const startsLowercase =
        /^\p{Ll}/u.test(nextText);

    if (
        nextWidth / blockWidth <
        MIN_CONTINUATION_WIDTH_RATIO &&
        (
            !startsLowercase ||
            nextText.length < 12
        )
    ) {
        return false;
    }

    if (/[-‐‑–—]$/u.test(previousText)) {
        return false;
    }

    if (
        /[.!?]["'”’)\]]*$/u.test(previousText) &&
        !startsLowercase
    ) {
        return false;
    }

    return true;
}

export function getSoftTextLineBreakOffsets(
    item: ReviewTextItem,
): ReadonlySet<number> {
    const offsets = new Set<number>();
    const spans = item.textSpans;

    if (!spans?.length || !isValidBBox(item.bbox)) {
        return offsets;
    }

    if (
        spans.map(span => span.text).join("") !==
        item.text
    ) {
        return offsets;
    }

    let cursor = 0;

    for (const span of spans) {
        if (
            span.start !== cursor ||
            span.end !== cursor + span.text.length
        ) {
            return offsets;
        }

        if (
            span.text !== "\n" &&
            /[\r\n]/u.test(span.text)
        ) {
            return offsets;
        }

        cursor = span.end;
    }

    const lines: LineBoundary[] = [];
    let lineSpans: ReviewTextSpan[] = [];

    for (const span of spans) {
        if (span.text === "\n") {
            lines.push({
                line: buildPhysicalLine(lineSpans),
                breakOffset: span.start,
            });

            lineSpans = [];
        } else {
            lineSpans.push(span);
        }
    }

    lines.push({
        line: buildPhysicalLine(lineSpans),
        breakOffset: null,
    });

    for (
        let index = 0;
        index < lines.length - 1;
        index++
    ) {
        const previous = lines[index];
        const next = lines[index + 1];

        if (
            previous.breakOffset === null ||
            !previous.line ||
            !next.line
        ) {
            continue;
        }

        if (
            isSoftLineBreak(
                previous.line,
                next.line,
                item.bbox,
            )
        ) {
            offsets.add(previous.breakOffset);
        }
    }

    return offsets;
}

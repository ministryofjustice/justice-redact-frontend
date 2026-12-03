import type {
    ReviewTextItem,
    ReviewTextSpan,
} from "../../app/review/types";

type FixtureLine = {
    text: string;
    width?: number;
    bold?: boolean;
    indent?: number;
    top?: number;
    fontSize?: number;
    fontName?: string;
};

export function makeTextReflowItem(
    lines: FixtureLine[],
): ReviewTextItem {
    const textSpans: ReviewTextSpan[] = [];

    let cursor = 0;

    lines.forEach((line, index) => {
        const x0 = line.indent ?? 0;
        const y0 = line.top ?? index * 12.15;
        const width = line.width ?? 98;
        const fontSize = line.fontSize ?? 9;

        textSpans.push({
            text: line.text,
            start: cursor,
            end: cursor + line.text.length,
            bbox: {
                x0,
                y0,
                x1: x0 + width,
                y1: y0 + fontSize,
            },
            fontName: line.fontName ?? "Courier",
            fontSize,
            isBold: line.bold ?? false,
        });

        cursor += line.text.length;

        if (index < lines.length - 1) {
            textSpans.push({
                text: "\n",
                start: cursor,
                end: cursor + 1,
                bbox: {
                    x0: x0 + width,
                    x1: x0 + width,
                    y0,
                    y1: y0 + fontSize,
                },
                fontName: "Courier",
                fontSize: 9,
                isBold: false,
            });

            cursor++;
        }
    });

    const text = textSpans
        .map(span => span.text)
        .join("");

    return {
        itemId: "synthetic-text-item",
        text,
        renderText: text,
        bbox: {
            x0: 0,
            y0: 0,
            x1: 100,
            y1: Math.max(
                ...textSpans.map(span =>
                    span.bbox?.y1 ?? 0,
                ),
            ),
        },
        textSpans,
    };
}

export function makeExampleReflowItem() {
    return makeTextReflowItem([
        {
            text: "Case Note",
            bold: true,
            width: 30,
        },
        {
            text: "The individual attended an appointment on Monday",
            width: 98,
        },
        {
            text: "morning and discussed arrangements for the review",
            width: 97,
        },
        {
            text: "with their allocated officer.",
            width: 78,
        },
        {
            text: "Category: General",
            width: 35,
            bold: true,
        },
    ]);
}

export function getNewlineOffsets(
    item: ReviewTextItem,
): number[] {
    return [...item.text.matchAll(/\n/g)]
        .map(match => match.index!);
}

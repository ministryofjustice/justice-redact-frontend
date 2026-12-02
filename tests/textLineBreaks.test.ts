import {
    describe,
    expect,
    it,
} from "vitest";

import {
    getSoftTextLineBreakOffsets,
} from "../app/review/textLineBreaks";

import {
    getNewlineOffsets,
    makeExampleReflowItem,
    makeTextReflowItem,
} from "./fixtures/textReflow";

describe("getSoftTextLineBreakOffsets", () => {
    it("classifies narrative continuation without joining structural lines", () => {
        const item = makeExampleReflowItem();
        const breaks = getNewlineOffsets(item);

        expect([
            ...getSoftTextLineBreakOffsets(item),
        ]).toEqual([
            breaks[1],
            breaks[2],
        ]);
    });

    it("never mutates the source item or its spans", () => {
        const item = makeExampleReflowItem();
        const before = JSON.stringify(item);

        getSoftTextLineBreakOffsets(item);

        expect(JSON.stringify(item)).toBe(before);
    });

    it("preserves a short preceding line", () => {
        const item = makeTextReflowItem([
            {
                text: "A short paragraph",
                width: 40,
            },
            {
                text: "the following narrative continues",
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves bold headings", () => {
        const item = makeTextReflowItem([
            {
                text: "A long narrative line",
            },
            {
                text: "An important heading",
                bold: true,
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves plain-text structured metadata", () => {
        const item = makeTextReflowItem([
            {
                text: "A long narrative line",
            },
            {
                text: "Location: Example wing",
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves list boundaries", () => {
        for (const marker of ["1. ", "• ", "- ", "a) "]) {
            const item = makeTextReflowItem([
                {
                    text: "A long narrative line",
                },
                {
                    text: marker + "Separate list entry",
                },
            ]);

            expect(
                getSoftTextLineBreakOffsets(item).size,
            ).toBe(0);
        }
    });

    it("preserves blank lines", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            { text: "" },
            { text: "another narrative line" },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves significant changes in indentation", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            {
                text: "another indented line",
              indent: 12,
                width: 85,
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves significant vertical gaps", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            {
                text: "another separate paragraph",
                top: 30,
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves changes in font size", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            {
                text: "another differently sized line",
                fontSize: 12,
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves changes in font family", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            {
                text: "another differently styled line",
                fontName: "Helvetica",
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves ambiguous paragraph endings", () => {
        const item = makeTextReflowItem([
            { text: "This is the end of a sentence." },
            { text: "Another paragraph may start here." },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves hyphenated line endings", () => {
        const item = makeTextReflowItem([
            { text: "An example of a hyphen-" },
            { text: "ated word continuing" },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves short ambiguous continuation lines", () => {
        const item = makeTextReflowItem([
            { text: "A long narrative line" },
            {
                text: "Approved",
                width: 20,
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves original breaks when geometry is missing", () => {
        const item = makeExampleReflowItem();

        expect(
            getSoftTextLineBreakOffsets({
                ...item,
                bbox: null,
            }).size,
        ).toBe(0);
    });

    it("preserves original breaks for legacy unstyled items", () => {
        const item = makeExampleReflowItem();

        expect(
            getSoftTextLineBreakOffsets({
                ...item,
                textSpans: [],
            }).size,
        ).toBe(0);
    });

    it("rejects inconsistent canonical and styled text", () => {
        const item = makeExampleReflowItem();

        expect(
            getSoftTextLineBreakOffsets({
                ...item,
                text: item.text + "extra",
            }).size,
        ).toBe(0);
    });

    it("rejects inconsistent character offsets", () => {
        const item = makeExampleReflowItem();

        item.textSpans![0].end++;

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });

    it("preserves ambiguous embedded newline characters", () => {
        const item = makeTextReflowItem([
            {
                text: "An embedded\nnewline character",
            },
            {
                text: "another narrative line",
            },
        ]);

        expect(
            getSoftTextLineBreakOffsets(item).size,
        ).toBe(0);
    });
});

// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
    getSelectionSourceText,
    getTextOffsetWithinItem,
    hasExactSelectionSource,
} from "../app/review/selectionUtils";

function fixture() {
    const container = document.createElement("div");

    const announcement = document.createElement("span");
    announcement.setAttribute("data-selection-offset-ignore", "");
    announcement.textContent = "Redaction begins";

    const visible = document.createElement("span");
    const text = document.createTextNode("A😀B");
    visible.append(text);

    container.append(announcement, visible);

    return { container, announcement, visible, text };
}

describe("canonical DOM selection integrity", () => {
    it("excludes accessibility announcement text", () => {
        const { container } = fixture();

        expect(getSelectionSourceText(container)).toBe("A😀B");

        expect(
            hasExactSelectionSource(container, "A😀B"),
        ).toBe(true);
    });

    it("resolves valid UTF-16 endpoints", () => {
        const { container, text } = fixture();

        expect(
            getTextOffsetWithinItem(container, text, 0, "A😀B"),
        ).toBe(0);

        expect(
            getTextOffsetWithinItem(container, text, 3, "A😀B"),
        ).toBe(3);

        expect(
            getTextOffsetWithinItem(container, text, 4, "A😀B"),
        ).toBe(4);
    });

    it("rejects a split surrogate pair", () => {
        const { container, text } = fixture();

        expect(
            getTextOffsetWithinItem(container, text, 2, "A😀B"),
        ).toBeNaN();
    });

    it("rejects an endpoint outside the content element", () => {
        const { container } = fixture();
        const outside = document.createTextNode("Outside");

        expect(
            getTextOffsetWithinItem(container, outside, 1),
        ).toBeNaN();
    });

    it("rejects an endpoint inside accessibility-only text", () => {
        const { container, announcement } = fixture();

        expect(
            getTextOffsetWithinItem(
                container,
                announcement.firstChild!,
                1,
            ),
        ).toBeNaN();
    });

    it("rejects invalid DOM offsets", () => {
        const { container, text } = fixture();

        for (const offset of [-1, 0.5, 5, NaN, Infinity]) {
            expect(
                getTextOffsetWithinItem(container, text, offset),
            ).toBeNaN();
        }
    });

    it("rejects invalid element child offsets", () => {
        const { container, visible } = fixture();

        expect(
            getTextOffsetWithinItem(container, visible, 2),
        ).toBeNaN();
    });

    it("rejects missing canonical characters", () => {
        const { container, text } = fixture();

        expect(
            getTextOffsetWithinItem(container, text, 1, "A😀BC"),
        ).toBeNaN();
    });

    it("rejects different content with the same UTF-16 length", () => {
        const { container, text } = fixture();

        expect(
            getTextOffsetWithinItem(container, text, 1, "B😀A"),
        ).toBeNaN();
    });

    it("permits only position-preserving quote substitutions", () => {
        const container = document.createElement("div");
        container.textContent = "Alice’s notes";

        expect(
            hasExactSelectionSource(container, "Alice's notes"),
        ).toBe(true);

        expect(
            hasExactSelectionSource(container, "David's notes"),
        ).toBe(false);
    });

    it("preserves canonical newlines across styled elements", () => {
        const container = document.createElement("div");
        const first = document.createElement("strong");
        first.textContent = "Alice";

        const newline = document.createElement("span");
        newline.className = "jr-text-soft-break";
        newline.textContent = "\n";

        const last = document.createTextNode("Bob");

        container.append(first, newline, last);

        expect(
            hasExactSelectionSource(container, "Alice\nBob"),
        ).toBe(true);

        expect(
            getTextOffsetWithinItem(container, last, 1, "Alice\nBob"),
        ).toBe(7);
    });
});

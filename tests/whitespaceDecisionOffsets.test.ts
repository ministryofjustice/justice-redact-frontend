import { describe, expect, it } from "vitest";

import {
    assertWireTextRange,
    isValidUtf16Range,
} from "../app/review/textOffsets";

describe("whitespace decision offsets", () => {
    it.each([" ", "\n", "\t", "\u00a0", "  "])(
        "preserves non-empty whitespace: %j",
        (text) => {
            expect(() =>
                assertWireTextRange(
                    3,
                    3 + text.length,
                    text,
                ),
            ).not.toThrow();
        },
    );

    it("retains original offsets following a surrogate pair", () => {
        const source = "A😀 B";

        expect(
            isValidUtf16Range(source, 3, 4),
        ).toBe(true);

        expect(() =>
            assertWireTextRange(
              3,
                4,
                source.slice(3, 4),
            ),
        ).not.toThrow();
    });

    it("does not accept an empty decision", () => {
        expect(() =>
            assertWireTextRange(3, 3, ""),
        ).toThrow();
    });

    it("does not accept a whitespace length mismatch", () => {
        expect(() =>
            assertWireTextRange(3, 5, " "),
        ).toThrow();
    });
});

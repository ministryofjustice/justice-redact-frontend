import { test, expect } from "@playwright/test";

import {
    getSoftTextLineBreakOffsets,
} from "../app/review/textLineBreaks";

import {
    makeTextReflowItem,
} from "../tests/fixtures/textReflow";

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

test("PDF narrative reflows responsively without changing source characters", async ({
    page,
}) => {
    const narrativeLine = "alpha "
        .repeat(10)
        .trim();

    const item = makeTextReflowItem([
        {
            text: "Case Note",
            width: 25,
            bold: true,
        },
        {
            text: narrativeLine,
        },
        {
            text: narrativeLine,
        },
        {
            text: narrativeLine,
        },
        {
            text: "Category: General",
            width: 35,
            bold: true,
        },
    ]);

    const softOffsets =
        getSoftTextLineBreakOffsets(item);

    expect(softOffsets.size).toBe(2);

    const styledMarkup = item.textSpans!
        .map(span => {
            const content = escapeHtml(span.text);

            if (
                span.text === "\n" &&
                softOffsets.has(span.start)
            ) {
                return (
                    '<span class="jr-text-soft-break">' +
                    content +
                    "</span>"
                );
            }

            if (span.isBold) {
                return "<strong>" + content + "</strong>";
            }

            return content;
        })
        .join("");

    await page.setViewportSize({
        width: 1200,
        height: 800,
    });

    // Load the real application and its compiled CSS.
    // Do not extract stylesheet fragments from SCSS.
    await page.goto("/", {
        waitUntil: "load",
    });

    // Install an isolated synthetic text fixture.
    // No real document or application state is modified.
    await page.evaluate(markup => {
        const fixture = document.createElement("div");

        fixture.id = "jr-text-reflow-test-fixture";

        fixture.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            z-index: 99999;
            background: white;
            color: black;
        `;

        fixture.innerHTML = `
            <div
                class="jr-review-page__content"
                style="
                    width: 940px;
                    padding: 0;
                    box-sizing: content-box;
                "
            >
                <div
                    class="jr-review-block redactable"
                    data-page-number="1"
                    data-item-id="synthetic-item"
                >
                    <p
                        style="
                            margin: 0;
                            padding: 0;
                            font-family: monospace;
                            font-size: 16px;
                        "
                    ><span id="jr-reflow-visible-source" aria-hidden="true">${markup}</span></p>
                </div>
            </div>
        `;

        document.body.appendChild(fixture);
    }, styledMarkup);

    const fixture = page.locator(
        "#jr-text-reflow-test-fixture",
    );

    const container = fixture.locator(
        ".jr-review-page__content",
    );

    const paragraph = fixture.locator(
        ".jr-review-block > p",
    );

    const visible = fixture.locator(
        "#jr-reflow-visible-source",
    );

    const breaks = fixture.locator(
        ".jr-text-soft-break",
    );

    // Confirm that the actual application stylesheet
    // was compiled and loaded successfully.
    await expect(container).toHaveCSS(
        "container-type",
        "inline-size",
    );

    await expect(container).toHaveCSS(
        "container-name",
        "jr-review-text",
    );

    await expect(paragraph).toHaveCSS(
        "white-space",
        "pre-line",
    );

    await expect(paragraph).toHaveCSS(
        "line-height",
        "28px",
    );

    await expect(breaks).toHaveCount(2);

    // Wide layout: retain all original hard breaks.
    await expect(breaks.first()).toHaveCSS(
        "white-space",
        "pre-line",
    );

    expect(await visible.textContent())
        .toBe(item.text);

    const wideHeight =
        (await paragraph.boundingBox())!.height;

    expect(wideHeight).toBe(5 * 28);

    expect(await visible.innerText())
        .toBe(item.text);

    // Reduce only the document content width.
    await container.evaluate(element => {
        element.style.width = "400px";
    });

    await expect(breaks.first()).toHaveCSS(
        "white-space",
        "normal",
    );

    const responsiveHeight =
        (await paragraph.boundingBox())!.height;

    // Temporarily reproduce the original behaviour
    // at the exact same content width.
    const originalBreakStyle = await page.addStyleTag({
        content: `
            #jr-text-reflow-test-fixture
            .jr-text-soft-break {
                white-space: pre-line !important;
            }
        `,
    });

    await expect(breaks.first()).toHaveCSS(
        "white-space",
        "pre-line",
    );

    const originalHeight =
        (await paragraph.boundingBox())!.height;

    expect(responsiveHeight)
        .toBeLessThan(originalHeight);

    await originalBreakStyle.evaluate(node => {
        node.parentNode?.removeChild(node);
    });

    await expect(breaks.first()).toHaveCSS(
        "white-space",
        "normal",
    );

    // All original source characters must remain.
    expect(await visible.textContent())
        .toBe(item.text);

    // Verify that reflow does not concatenate words
    // or remove meaningful structural line breaks.
    expect(await visible.innerText()).toBe(
        [
            "Case Note",
            [
                narrativeLine,
                narrativeLine,
                narrativeLine,
            ].join(" "),
            "Category: General",
        ].join("\n"),
    );

    // Verify that the browser's DOM Range retains
    // the source newline even when visually reflowed.
    const rangeIntegrity = await visible.evaluate(
        element => {
            const softBreak = element.querySelector(
                ".jr-text-soft-break",
            );

            if (!softBreak) {
                throw new Error(
                    "Soft newline element not found.",
                );
            }

            const range = document.createRange();

            range.selectNodeContents(softBreak);

            return {
                selectedSource:
                    range.cloneContents().textContent,
                selectedLength:
                    range.cloneContents()
                        .textContent?.length,
            };
        },
    );

    expect(rangeIntegrity).toEqual({
        selectedSource: "\n",
        selectedLength: 1,
    });

    console.log({
        wideHeight,
        originalNarrowHeight: originalHeight,
        reflowedNarrowHeight: responsiveHeight,
        heightSaved:
            originalHeight - responsiveHeight,
        sourceLength: item.text.length,
        classifiedSoftBreaks: softOffsets.size,
    });

    // Restore the original full-width presentation.
    await container.evaluate(element => {
        element.style.width = "940px";
    });

    await expect(breaks.first()).toHaveCSS(
        "white-space",
        "pre-line",
    );

    expect(await visible.textContent())
        .toBe(item.text);

    expect(await visible.innerText())
        .toBe(item.text);

    expect(
        (await paragraph.boundingBox())!.height,
    ).toBe(wideHeight);

    // Remove only our isolated test fixture.
    await fixture.evaluate(element => {
        element.remove();
    });
});

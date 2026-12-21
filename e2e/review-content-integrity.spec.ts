import { createHash } from "node:crypto";

import {
    expect,
    test,
    type Page,
    type Route,
} from "@playwright/test";

import type {
    PersistedRedactionDecision,
    ReviewImage,
    ReviewPageData,
} from "../app/review/types";

const API_BASE_URL = "http://127.0.0.1:8000";
const DOCUMENT_ID = "review-integrity-e2e";

const DOCUMENT_API =
    `${API_BASE_URL}/documents/${DOCUMENT_ID}`;

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "http://localhost:3000",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
    "Access-Control-Allow-Headers":
        "Content-Type, Accept, Authorization",
};

const PNG_BYTES = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC" +
    "AAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
);

function sha256(bytes: Buffer): string {
    return createHash("sha256")
        .update(bytes)
        .digest("hex");
}

const PNG_SHA256 = sha256(PNG_BYTES);

const INTEGRITY_FAILURE = {
    detail: {
        code: "REVIEW_CONTENT_INCOMPLETE",
        message: "Review content is incomplete or invalid",
    },
};

function makeImage(
    imageNumber: number,
    digest = PNG_SHA256,
): ReviewImage {
    const imageId = `image-${imageNumber}`;

    return {
        imageId,
        imageNumber,
        imageRecordId: null,
        imageUrl:
            `/documents/${DOCUMENT_ID}/images/${imageId}.png`,
        previewSha256: digest,
        alt: null,
        bbox: {
            x0: 0,
            y0: 0,
            x1: 300,
            y1: 150,
        },
    };
}

function makePage(
    pageNumber: number,
    images: ReviewImage[] = [],
): ReviewPageData {
    return {
        pageNumber,
        pageId: `page-${pageNumber}`,
        textItems: [
            {
                itemId: `item-${pageNumber}`,
                text: "Example review content",
                renderText: "Example review content",
                bbox: {
                    x0: 10,
                    y0: 200,
                    x1: 200,
                    y1: 215,
                },
            },
        ],
        tables: [],
        images,
    };
}

type MockOptions = {
    pages?: ReviewPageData[];
    versioned?: boolean;
    initialDecisions?: PersistedRedactionDecision[];
    imageResponse?: (
        route: Route,
        imageId: string,
        attempt: number,
    ) => Promise<void>;
};

type DecisionSave = {
    documentId: string;
    expectedRevision: number;
    decisions: PersistedRedactionDecision[];
};

async function fulfillJson(
    route: Route,
    body: unknown,
    status = 200,
): Promise<void> {
    if (route.request().method() === "OPTIONS") {
        await route.fulfill({
            status: 204,
            headers: CORS_HEADERS,
        });

        return;
    }

    await route.fulfill({
        status,
        contentType: "application/json",
        headers: CORS_HEADERS,
        body: JSON.stringify(body),
    });
}

async function fulfillImage(
    route: Route,
    bytes = PNG_BYTES,
): Promise<void> {
    await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: {
            ...CORS_HEADERS,
            "Cache-Control": "no-store",
        },
        body: bytes,
    });
}

async function mockReview(
    page: Page,
    options: MockOptions = {},
) {
    const pages =
        options.pages ?? [
            makePage(1, [makeImage(1)]),
        ];

    const state = {
        revision: 4,
        decisions: [
            ...(options.initialDecisions ?? []),
        ],
        saves: [] as DecisionSave[],
        applies: [] as unknown[],
        imageRequests: [] as string[],
        pageRequests: [] as string[],
    };

    await page.route(
        `${DOCUMENT_API}/workflow`,
        async route => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                status: "ready_for_review",
                currentRedactionRunId: null,
                preferredPage: "review",
                allowedPages: ["review"],
            });
        },
    );

    await page.route(
        `${DOCUMENT_API}/review`,
        async route => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                filename: "integrity-test.pdf",
                status: "ready_for_review",
                pages: [],
                findings: [],
                subjectDetails: {
                    subjectName: "Test Subject",
                    subjectPrisonNumber: "",
                    otherPhrases: [],
                },
                summary: {
                    totalPages: pages.length,
                    totalFindings: 0,
                },
                ...(options.versioned === false
                    ? {}
                    : {
                        processingAssets: {
                            layout: "claim",
                            jobId: "job-1",
                            claimId: "claim-1",
                            reviewIntegrityVersion: 1,
                            reviewManifestSha256:
                                "a".repeat(64),
                        },
                    }),
            });
        },
    );

    await page.route(
        `**/documents/${DOCUMENT_ID}/review/pages?**`,
        async route => {
            const url = new URL(
                route.request().url(),
            );

            const pageStart = Number(
                url.searchParams.get("pageStart"),
            );

            const pageEnd = Number(
                url.searchParams.get("pageEnd"),
            );

            state.pageRequests.push(
                `${pageStart}-${pageEnd}`,
            );

            await fulfillJson(route, {
                pageStart,
                pageEnd,
                pages: pages.filter(
                    candidate =>
                        candidate.pageNumber >= pageStart &&
                        candidate.pageNumber <= pageEnd,
                ),
            });
        },
    );

    await page.route(
        `${DOCUMENT_API}/review/search`,
        async route => {
            await fulfillJson(route, {
                pages: pages.map(candidate => ({
                    ...candidate,
                    images: [],
                })),
            });
        },
    );

    await page.route(
        `${DOCUMENT_API}/redaction-decisions`,
        async route => {
            const method = route.request().method();

            if (method === "OPTIONS") {
                await fulfillJson(route, null);
                return;
            }

            if (method === "GET") {
                await fulfillJson(route, {
                    documentId: DOCUMENT_ID,
                    revision: state.revision,
                    decisions: state.decisions,
                    updatedAt: null,
                });

                return;
            }

            expect(method).toBe("PUT");

            const request =
                route.request().postDataJSON() as DecisionSave;

            state.saves.push(request);

            if (
                request.expectedRevision !==
                state.revision
            ) {
                await fulfillJson(
                    route,
                    { detail: "Revision conflict" },
                    409,
                );

                return;
            }

            state.revision += 1;
            state.decisions = request.decisions;

            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                status: "saved",
                revision: state.revision,
            });
        },
    );

    await page.route(
        `${DOCUMENT_API}/apply-redactions`,
        async route => {
            if (route.request().method() === "OPTIONS") {
                await fulfillJson(route, null);
                return;
            }

            state.applies.push(
                route.request().postDataJSON(),
            );

            await fulfillJson(
                route,
                { detail: "Unexpected Apply request" },
                400,
            );
        },
    );

    await page.route(
        `**/documents/${DOCUMENT_ID}/images/*.png`,
        async route => {
            if (route.request().method() === "OPTIONS") {
                await fulfillJson(route, null);
                return;
            }

            const filename = new URL(
                route.request().url(),
            ).pathname.split("/").pop()!;

            const imageId = filename.slice(0, -4);

            state.imageRequests.push(imageId);

            const attempt = state.imageRequests.filter(
                id => id === imageId,
            ).length;

            if (options.imageResponse) {
                await options.imageResponse(
                    route,
                    imageId,
                    attempt,
                );

                return;
            }

            await fulfillImage(route);
        },
    );

    return state;
}

async function openReview(page: Page) {
    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );
}

async function expectIncompleteContent(
    page: Page,
) {
    await expect(
        page.getByRole("heading", {
            name: "Sorry, your file did not load properly",
            exact: true,
        }),
    ).toBeVisible();

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toHaveCount(0);

    await expect(
        page.getByRole("link", {
            name: "Contact the Justice Redact team",
            exact: true,
        }),
    ).toBeVisible();
}

async function expectImageReady(page: Page) {
    const image = page.locator(
        "img.jr-review-image",
    ).first();

    await expect(image).toHaveAttribute(
        "src",
        /^blob:/,
    );

    await expect.poll(() =>
        image.evaluate(element =>
            (element as HTMLImageElement).naturalWidth,
        ),
    ).toBeGreaterThan(0);

    await expect(
        page.getByRole("button", {
            name: /draw a redaction area/i,
        }).first(),
    ).toBeEnabled();
}

test("blocks Review interactions until verified images render", async ({
    page,
}) => {
    let releaseImage = () => {};

    const imageGate = new Promise<void>(resolve => {
        releaseImage = resolve;
    });

    const state = await mockReview(page, {
        imageResponse: async route => {
            await imageGate;
            await fulfillImage(route);
        },
    });

    try {
        await openReview(page);

        await expect.poll(
            () => state.imageRequests.length,
        ).toBe(1);

        await expect(
            page.getByText(
                "Loading review data...",
                { exact: true },
            ),
        ).toBeVisible();

        await expect(
            page.locator(".actions-bar"),
        ).toHaveAttribute("inert", "");

        await expect(
            page.getByRole("button", {
                name: "Apply redactions",
                exact: true,
            }),
        ).toHaveCount(0);

        expect(state.saves).toHaveLength(0);
        expect(state.applies).toHaveLength(0);
    } finally {
        releaseImage();
    }

    await expectImageReady(page);

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toBeEnabled();

    // The rendered image must reuse the verified bytes,
    // not make a second HTTP preview request.
    expect(state.imageRequests).toEqual(["image-1"]);

    const frame = page.getByRole("button", {
        name: /draw a redaction area/i,
    }).first();

    await frame.scrollIntoViewIfNeeded();

    const box = await frame.boundingBox();

    if (!box) {
        throw new Error("Image frame unavailable");
    }

    // Use integer pointer positions even when the frame
    // has fractional CSS-pixel coordinates.
    const left = Math.round(box.x - 10);
    const top = Math.round(box.y - 10);
    const right = Math.round(box.x + box.width + 10);
    const bottom = Math.round(box.y + box.height + 10);

    await page.mouse.move(left, top);
    await page.mouse.down();

    await page.mouse.move(
        right,
        bottom,
        { steps: 5 },
    );

    await page.mouse.up();

    const expectedArea = expect.objectContaining({
        kind: "image_area",
        pageNumber: 1,
        imageId: "image-1",
        areaId: expect.any(String),
        areaNumber: 1,
        rect: {
            x0: expect.closeTo((left - box.x) / box.width, 8),
            y0: expect.closeTo((top - box.y) / box.height, 8),
            x1: expect.closeTo((right - box.x) / box.width, 8),
            y1: expect.closeTo((bottom - box.y) / box.height, 8),
            drawnWidth: box.width,
            drawnHeight: box.height,
        },
        action: "redact",
    });

    await expect.poll(
        () => state.decisions,
    ).toContainEqual(expectedArea);

    const area = page.getByRole("button", {
        name: "Redaction area 1",
        exact: true,
    });

    const remove = page.getByRole("button", {
        name: "Remove redaction",
        exact: true,
    });

    await expect(area).toBeVisible();
    await expect(remove).toHaveCount(0);

    // The visible redaction must retain its original padding.
    const placed = await area.boundingBox();

    if (!placed) {
        throw new Error("Placed redaction unavailable");
    }

    expect(Math.abs(placed.x - left)).toBeLessThan(0.1);
    expect(Math.abs(placed.y - top)).toBeLessThan(0.1);

    expect(
        Math.abs(placed.width - (right - left)),
    ).toBeLessThan(0.1);

    expect(
        Math.abs(placed.height - (bottom - top)),
    ).toBeLessThan(0.1);

    // Keyboard activation opens and focuses the action.
    await area.focus();
    await area.press("Enter");

    await expect(remove).toBeVisible();
    await expect(remove).toBeFocused();

    await expect(area).toHaveAttribute(
        "aria-expanded",
        "true",
    );

    // Escape preserves the saved decision and restores focus.
    await remove.press("Escape");

    await expect(remove).toHaveCount(0);
    await expect(area).toBeFocused();

    expect(state.decisions).toContainEqual(expectedArea);

    // Pointer activation must require a separate removal click.
    await area.click();

    await expect(remove).toBeVisible();
    await expect(area).toBeVisible();

    expect(state.decisions).toContainEqual(expectedArea);

    await remove.click();

    await expect(area).toHaveCount(0);
    await expect(remove).toHaveCount(0);

    await expect.poll(
        () => state.decisions,
    ).not.toContainEqual(expectedArea);

    await expect(frame).toBeEnabled();

    expect(state.imageRequests).toEqual(["image-1"]);
});

test("rejects missing pages in a successful page response", async ({
    page,
}) => {
    const state = await mockReview(page);

    await page.route(
        `${DOCUMENT_API}/review/pages?pageStart=1&pageEnd=1`,
        async route => {
            await fulfillJson(route, {
                pageStart: 1,
                pageEnd: 1,
                pages: [],
            });
        },
    );

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.imageRequests).toEqual([]);
    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("handles a server-confirmed page integrity failure", async ({
    page,
}) => {
    const state = await mockReview(page);

    await page.route(
        `${DOCUMENT_API}/review/pages?pageStart=1&pageEnd=1`,
        async route => {
            await fulfillJson(
                route,
                INTEGRITY_FAILURE,
                409,
            );
        },
    );

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("handles a server-confirmed search integrity failure", async ({
    page,
}) => {
    const state = await mockReview(page, {
        pages: [makePage(1)],
    });

    await page.route(
        `${DOCUMENT_API}/review/search`,
        async route => {
            await fulfillJson(
                route,
                INTEGRITY_FAILURE,
                409,
            );
        },
    );

    await openReview(page);

    await page.getByRole("button", {
        name: "Find",
        exact: true,
    }).click();

    await page.getByRole("menuitem", {
        name: "Find and redact",
        exact: true,
    }).click();

    await expectIncompleteContent(page);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("rejects an expected preview that is missing", async ({
    page,
}) => {
    const state = await mockReview(page, {
        imageResponse: async route => {
            await fulfillJson(
                route,
                { detail: "Image preview not found" },
                404,
            );
        },
    });

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.imageRequests).toEqual(["image-1"]);
    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("handles a server-confirmed preview integrity failure", async ({
    page,
}) => {
    await mockReview(page, {
        imageResponse: async route => {
            await fulfillJson(
                route,
                INTEGRITY_FAILURE,
                409,
            );
        },
    });

    await openReview(page);

    await expectIncompleteContent(page);
});

test("rejects corrupt PNG bytes", async ({ page }) => {
    const corruptBytes = Buffer.from("not a PNG");

    const state = await mockReview(page, {
        pages: [
            makePage(1, [
                makeImage(1, sha256(corruptBytes)),
            ]),
        ],
        imageResponse: async route => {
            await fulfillImage(route, corruptBytes);
        },
    });

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("rejects valid PNG bytes with a mismatched expected checksum", async ({
    page,
}) => {
    const state = await mockReview(page, {
        pages: [
            makePage(1, [
                makeImage(1, "0".repeat(64)),
            ]),
        ],
    });

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("rejects PNG-shaped data that Chromium cannot decode", async ({
    page,
}) => {
    // Valid PNG signature and terminal IEND chunk,
    // but no valid image data or IHDR chunk.
    const undecodableBytes = Buffer.concat([
        PNG_BYTES.subarray(0, 8),
        PNG_BYTES.subarray(-12),
    ]);

    const state = await mockReview(page, {
        pages: [
            makePage(1, [
                makeImage(1, sha256(undecodableBytes)),
            ]),
        ],
        imageResponse: async route => {
            await fulfillImage(
                route,
                undecodableBytes,
            );
        },
    });

    await openReview(page);

    await expectIncompleteContent(page);

    expect(state.applies).toEqual([]);
});

test("fails closed when the rendered image reports an error", async ({
    page,
}) => {
    const state = await mockReview(page);

    await openReview(page);
    await expectImageReady(page);

    // Exercise the rendered element's error event,
    // independently of the initial detached decoder.
    await page.locator(
        "img.jr-review-image",
    ).dispatchEvent("error");

    await expectIncompleteContent(page);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("preserves legacy image previews without stored checksums", async ({
    page,
}) => {
    const legacyImage = {
        ...makeImage(1),
        previewSha256: undefined,
    };

    const state = await mockReview(page, {
        versioned: false,
        pages: [
            makePage(1, [legacyImage]),
        ],
    });

    await openReview(page);
    await expectImageReady(page);

    expect(state.imageRequests).toEqual(["image-1"]);
});

test("recovers a temporary image retrieval failure before unlocking Review", async ({
    page,
}) => {
    let releaseRetry = () => {};

    const retryGate = new Promise<void>(resolve => {
        releaseRetry = resolve;
    });

    const state = await mockReview(page, {
        imageResponse: async (
            route,
            _imageId,
            attempt,
        ) => {
            if (attempt === 1) {
                await fulfillJson(
                    route,
                    {
                        detail:
                            "Temporary image storage failure",
                    },
                    503,
                );

                return;
            }

            await retryGate;

            await fulfillImage(route);
        },
    });

    const interrupted = page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    });

    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    try {
        await openReview(page);

        await expect(interrupted).toBeVisible();

        await expect(
            page.getByRole("dialog"),
        ).toHaveCount(1);

        await expect(
            page.locator(".govuk-error-summary"),
        ).toHaveCount(0);

        await expect.poll(
            () => state.imageRequests.length,
            { timeout: 15_000 },
        ).toBe(2);

        // A recovered connection must not be announced
        // until the retried image has been verified.
        await expect(interrupted).toBeVisible();
        await expect(restored).toHaveCount(0);

        expect(state.saves).toEqual([]);
        expect(state.applies).toEqual([]);
    } finally {
        releaseRetry();
    }

    await expect(restored).toBeVisible({
        timeout: 15_000,
    });

    // The rendered image must already be available
    // before the connection modal allows continuation.
    await expect.poll(() =>
        page.locator(
            "img.jr-review-image",
        ).evaluate(element =>
            (element as HTMLImageElement).naturalWidth,
        ),
    ).toBeGreaterThan(0);

    await restored.getByRole("button", {
        name: "Close window",
        exact: true,
    }).click();

    await expect(restored).toHaveCount(0);

    await expectImageReady(page);

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toBeEnabled();

    await expect(
        page.locator(".govuk-error-summary"),
    ).toHaveCount(0);

    expect(state.imageRequests).toEqual([
        "image-1",
        "image-1",
    ]);

    expect(state.saves).toEqual([]);
    expect(state.applies).toEqual([]);
});

test("verifies images in table rows and collapsed original content", async ({
    page,
}) => {
    const firstPage =
        makePage(1, [makeImage(1)]);

    const tableImage = {
        ...makeImage(2),
        bbox: {
            x0: 0,
            y0: 100,
            x1: 100,
            y1: 150,
        },
    };

    const secondPage = makePage(
        2,
        [tableImage],
    );

    secondPage.tables = [
        {
            tableId: "table-2",
            bbox: {
                x0: 0,
                y0: 100,
                x1: 400,
                y1: 150,
            },
            rows: [
                {
                    rowIndex: 0,
                    cells: [
                        {
                            cellId: "cell-2",
                            tableId: "table-2",
                            rowIndex: 0,
                            colIndex: 0,
                            text: "Table content",
                            renderText: "Table content",
                            isHeader: false,
                            isNumeric: false,
                            bbox: {
                                x0: 110,
                                y0: 100,
                                x1: 400,
                                y1: 150,
                            },
                        },
                    ],
                },
            ],
        },
    ];

    const state = await mockReview(page, {
        pages: [firstPage, secondPage],
        initialDecisions: [
            {
                kind: "page",
                pageNumber: 1,
                action: "delete",
                source: "manual",
            },
        ],
    });

    await openReview(page);

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toBeEnabled();

    const hiddenImage = page.locator(
        "details img.jr-review-image",
    );

    const tablePreview = page.locator(
        "table img.jr-review-image",
    );

    await expect(hiddenImage).toHaveCount(1);
    await expect(tablePreview).toHaveCount(1);

    await expect(hiddenImage).not.toBeVisible();

    await expect(hiddenImage).toHaveJSProperty(
        "complete",
        true,
    );

    await expect(tablePreview).toHaveJSProperty(
        "complete",
        true,
    );

    await expect(tablePreview).toHaveAttribute(
        "src",
        /^blob:/,
    );

    expect([...state.imageRequests].sort()).toEqual([
        "image-1",
        "image-2",
    ]);


    // Measure actual browser layout, including the table cell
    // padding and the visible position of the guidance.
    async function measureImageTableLayout() {
        return tablePreview.evaluate(element => {
            const panel = element.closest<HTMLElement>(
                ".jr-review-image-panel",
            );

            const cell = element.closest<HTMLTableCellElement>(
                "td.jr-review-table-images",
            );

            const table = element.closest("table");

            const frame = panel?.querySelector<HTMLElement>(
                ".jr-review-image-frame",
            );

            const guidance = panel?.querySelector<HTMLElement>(
                ".jr-image-area-guidance-slot",
            );

            const inset = panel?.querySelector<HTMLElement>(
                ".jr-image-select-inset",
            );

            const textCell = cell?.nextElementSibling;

            if (
                !panel ||
                !cell ||
                !table ||
                !frame ||
                !guidance ||
                !inset ||
                !textCell
            ) {
                throw new Error(
                    "Expected complete image table layout",
                );
            }

            const panelBox = panel.getBoundingClientRect();
            const cellBox = cell.getBoundingClientRect();
            const frameBox = frame.getBoundingClientRect();
            const guidanceBox = guidance.getBoundingClientRect();

            const cellStyle = getComputedStyle(cell);

            const horizontalSpacing =
                parseFloat(cellStyle.paddingLeft) +
                parseFloat(cellStyle.paddingRight) +
                parseFloat(cellStyle.borderLeftWidth) +
                parseFloat(cellStyle.borderRightWidth);

            return {
                tableWidth: table.getBoundingClientRect().width,
                imageColumnWidth: cellBox.width,
                textColumnWidth:
                    textCell.getBoundingClientRect().width,
                panelWidth: panelBox.width,
                imageWidth: frameBox.width,
                imageHeight: frameBox.height,
                unusedColumnWidth:
                    cellBox.width -
                    panelBox.width -
                    horizontalSpacing,
                guidanceGap:
                    guidanceBox.top - frameBox.bottom,
                insetHeight:
                    inset.getBoundingClientRect().height,
                insetDisplay:
                    getComputedStyle(inset).display,
            };
        });
    }

    const initial = await measureImageTableLayout();

    // An invisible Select message must occupy no layout space.
    expect(initial.insetDisplay).toBe("none");
    expect(initial.insetHeight).toBe(0);

    // Preserve the complete drawing padding.
    expect(
        Math.abs(initial.guidanceGap - 20),
    ).toBeLessThan(1);

    // The image column should only require the image panel
    // and the table's own horizontal spacing.
    expect(
        Math.abs(initial.unusedColumnWidth),
    ).toBeLessThan(2);

    expect(initial.imageWidth).toBeGreaterThan(0);
    expect(initial.imageHeight).toBeGreaterThan(0);

    // Verify the original landscape fixture's aspect ratio.
    expect(
        initial.imageWidth / initial.imageHeight,
    ).toBeCloseTo(2, 2);

    // Give spare horizontal space to the text column.
    if (initial.tableWidth >= 800) {
        expect(initial.textColumnWidth).toBeGreaterThan(
            initial.imageColumnWidth,
        );
    }

    const tableGuidance = page.locator(
        "table .jr-image-area-guidance summary",
    );

    await expect(tableGuidance).toHaveCount(1);

    await tableGuidance.click();

    const expanded = await measureImageTableLayout();

    expect(expanded.panelWidth).toBeCloseTo(
        initial.panelWidth,
        1,
    );

    expect(expanded.imageColumnWidth).toBeCloseTo(
        initial.imageColumnWidth,
        1,
    );

    expect(expanded.textColumnWidth).toBeCloseTo(
        initial.textColumnWidth,
        1,
    );

    expect(expanded.imageWidth).toBeCloseTo(
        initial.imageWidth,
        1,
    );

    expect(expanded.imageHeight).toBeCloseTo(
        initial.imageHeight,
        1,
    );

    await tableGuidance.click();

    // Exercise narrower table containers independently
    // of the surrounding Review page controls.
    const wrapper = page.locator(
        ".jr-review-table-wrapper",
    ).filter({
        has: page.locator("img.jr-review-image"),
    });

    await expect(wrapper).toHaveCount(1);

    const originalWidth = await wrapper.evaluate(
        element => (element as HTMLElement).style.width,
    );

    try {
        for (const width of [600, 340]) {
            await wrapper.evaluate((element, pixels) => {
                (element as HTMLElement).style.width =
                    `${pixels}px`;
            }, width);

            const narrow = await measureImageTableLayout();

            expect(
                Math.abs(narrow.unusedColumnWidth),
            ).toBeLessThan(2);

            expect(
                Math.abs(narrow.guidanceGap - 20),
            ).toBeLessThan(1);

            expect(narrow.insetHeight).toBe(0);

            expect(
                narrow.imageWidth / narrow.imageHeight,
            ).toBeCloseTo(2, 2);
        }
    } finally {
        await wrapper.evaluate((element, width) => {
            (element as HTMLElement).style.width = width;
        }, originalWidth);
    }

    // Layout interactions must not create decisions.
    expect(state.saves).toEqual([]);
});

test("loads only images belonging to the requested page batch", async ({
    page,
}) => {
    const pages = Array.from(
        { length: 51 },
        (_, index) => makePage(
            index + 1,
            index === 0
                ? [makeImage(1)]
                : index === 50
                    ? [makeImage(2)]
                    : [],
        ),
    );

    const state = await mockReview(page, {
        pages,
    });

    await openReview(page);
    await expectImageReady(page);

    expect(state.pageRequests).toEqual(["1-50"]);

    expect(state.imageRequests).toEqual(["image-1"]);

    await page.getByRole("button", {
        name: "Next",
        exact: true,
    }).click();

    await expect(
        page.getByRole("heading", {
            name: "Page 51",
            exact: true,
        }),
    ).toBeVisible();

    await expectImageReady(page);

    expect(state.pageRequests).toEqual([
        "1-50",
        "51-51",
    ]);

    expect(state.imageRequests).toEqual([
        "image-1",
        "image-2",
    ]);

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toBeEnabled();
});

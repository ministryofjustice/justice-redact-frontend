import {
    expect,
    test,
    type Page,
    type Route,
} from "@playwright/test";

const API_BASE_URL = "http://127.0.0.1:8000";
const DOCUMENT_ID = "review-persistence-test";
const RUN_ID = "redaction-run-123";

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "http://localhost:3000",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
};

type PageDecision = {
    kind: "page";
    pageNumber: number;
    action: "delete" | "exempt";
    source: "manual";
};

type DecisionRequest = {
    documentId: string;
    decisions: PageDecision[];
    expectedRevision: number;
};

type MockOptions = {
    initialRevision?: number;
    initialDecisions?: PageDecision[];
    rejectSaveWithConflict?: boolean;
    beforeSave?: (saveNumber: number) => Promise<void>;
};

type MockState = {
    revision: number;
    decisions: PageDecision[];
    saves: DecisionRequest[];
    applies: DecisionRequest[];
    stage: "ready_for_review" | "applying_redactions";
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

async function mockReview(
    page: Page,
    options: MockOptions = {},
): Promise<MockState> {
    const state: MockState = {
        revision: options.initialRevision ?? 4,
        decisions: [...(options.initialDecisions ?? [])],
        saves: [],
        applies: [],
        stage: "ready_for_review",
    };

    const reviewPage = {
        pageNumber: 1,
        textItems: [],
        tables: [],
        images: [],
    };

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/workflow`,
        async (route) => {
            const applying =
                state.stage === "applying_redactions";

            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                status: state.stage,
                resumeExpiresAt: "2027-01-07T13:30:00Z",
                currentRedactionRunId: applying ? RUN_ID : null,
                preferredPage: applying
                    ? "applying-redactions"
                    : "review",
                allowedPages: applying
                    ? ["applying-redactions"]
                    : ["review"],
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review`,
        async (route) => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                filename: "test.pdf",
                status: "ready_for_review",
                pages: [],
                findings: [],
                subjectDetails: {
                    subjectName: "Test Subject",
                    subjectPrisonNumber: "A1234BC",
                    otherPhrases: [],
                },
                summary: {
                    totalPages: 1,
                    totalFindings: 0,
                },
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review/pages?pageStart=1&pageEnd=1`,
        async (route) => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                pageStart: 1,
                pageEnd: 1,
                pages: [reviewPage],
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review/search`,
        async (route) => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                pages: [reviewPage],
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`,
        async (route) => {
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
                route.request().postDataJSON() as DecisionRequest;

            state.saves.push(request);

            if (options.beforeSave) {
                await options.beforeSave(state.saves.length);
            }

            if (
                options.rejectSaveWithConflict ||
                request.expectedRevision !== state.revision
            ) {
                await fulfillJson(
                    route,
                    {
                        detail: "Decision revision conflict",
                    },
                    409,
                );
                return;
            }

            state.revision += 1;
            state.decisions = [...request.decisions];

            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                status: "saved",
                revision: state.revision,
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/apply-redactions`,
        async (route) => {
            expect(route.request().method()).toBe("POST");

            const request =
                route.request().postDataJSON() as DecisionRequest;

            state.applies.push(request);

            if (request.expectedRevision !== state.revision) {
                await fulfillJson(
                    route,
                    { detail: "Decision revision conflict" },
                    409,
                );
                return;
            }

            state.stage = "applying_redactions";

            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                runId: RUN_ID,
                status: "processing",
            });
        },
    );

    await page.route(
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-runs/${RUN_ID}/status`,
        async (route) => {
            await fulfillJson(route, {
                documentId: DOCUMENT_ID,
                runId: RUN_ID,
                status: "processing",
                processingProgress: 30,
            });
        },
    );

    return state;
}

async function openReview(page: Page): Promise<void> {
    const decisionsLoaded = page.waitForResponse(
        (response) =>
            response.url() ===
            `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions` &&
            response.request().method() === "GET",
    );

    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );

    await decisionsLoaded;

    await expect(
        page.getByRole("heading", {
            name: "Make redactions",
            exact: true,
        }),
    ).toBeVisible();
}

const deletedPageDecision: PageDecision = {
    kind: "page",
    pageNumber: 1,
    action: "delete",
    source: "manual",
};

// 1. Restore persisted decisions
test("restores persisted page decisions without autosaving them again", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 7,
        initialDecisions: [deletedPageDecision],
    });

    await openReview(page);

    await expect(
        page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        }),
    ).not.toBeVisible();

    const applyButton = page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    });

    await expect(applyButton).toBeEnabled();

    expect(state.saves).toHaveLength(0);

    await applyButton.click();

    await expect.poll(
        () => state.applies.length,
    ).toBe(1);

    expect(state.saves).toHaveLength(1);

    expect(state.saves[0]).toEqual({
        documentId: DOCUMENT_ID,
        decisions: [deletedPageDecision],
        expectedRevision: 7,
    });

    expect(state.applies[0]).toEqual({
        documentId: DOCUMENT_ID,
        decisions: [deletedPageDecision],
        expectedRevision: 8,
    });
});

// 2. Autosave a changed page decision
test("autosaves a page deletion with the loaded revision", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await expect.poll(
        () => state.saves.length,
    ).toBe(1);

    await expect.poll(
        () => state.revision,
    ).toBe(5);

    expect(state.saves[0]).toEqual({
        documentId: DOCUMENT_ID,
        decisions: [deletedPageDecision],
        expectedRevision: 4,
    });

    expect(state.applies).toHaveLength(0);
});

// 3. Apply uses revision from previous successful autosave
test("increments revisions across autosave and final pre-Apply save", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await expect.poll(
        () => state.revision,
    ).toBe(5);

    await page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    }).click();

    await expect.poll(
        () => state.applies.length,
    ).toBe(1);

    expect(
        state.saves.map((save) => save.expectedRevision),
    ).toEqual([4, 5]);

    expect(state.applies[0].expectedRevision).toBe(6);

    expect(state.applies[0].decisions).toEqual([
        deletedPageDecision,
    ]);
});

// 4. A conflict must block application
test("409 revision conflict prevents applying stale decisions", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
        rejectSaveWithConflict: true,
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await expect.poll(
        () => state.saves.length,
    ).toBe(1);

    await expect(
        page.getByText(
            "This document has been changed in another tab.",
            { exact: false },
        ),
    ).toBeVisible();

    await page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    }).click();

    await expect(
        page
            .getByRole("region", {
                name: "You’ve reached the end of the document",
            })
            .getByRole("alert"),
    ).toContainText(
        "Refresh the page to load the latest saved decisions before applying redactions.",
    );

    expect(state.applies).toHaveLength(0);
    expect(state.revision).toBe(4);
});

// 5. Apply must wait for an in-flight autosave
test("waits for an in-flight autosave before sending the final Apply request", async ({
    page,
}) => {
    let notifySaveStarted = () => { };

    const firstSaveStarted = new Promise<void>((resolve) => {
        notifySaveStarted = resolve;
    });

    let releaseFirstSave = () => { };

    const firstSaveGate = new Promise<void>((resolve) => {
        releaseFirstSave = resolve;
    });

    const state = await mockReview(page, {
        initialRevision: 4,
        beforeSave: async (saveNumber) => {
            if (saveNumber !== 1) {
                return;
            }

            notifySaveStarted();
            await firstSaveGate;
        },
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await firstSaveStarted;

    try {
        await page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }).click();

        await expect(
            page.getByRole("button", {
                name: "Applying redactions…",
                exact: true,
            }),
        ).toBeVisible();

        expect(state.applies).toHaveLength(0);
        expect(state.revision).toBe(4);

        releaseFirstSave();

        await expect.poll(
            () => state.applies.length,
        ).toBe(1);

        expect(
            state.saves.map((save) => save.expectedRevision),
        ).toEqual([4, 5]);

        expect(state.applies[0]).toEqual({
            documentId: DOCUMENT_ID,
            decisions: [deletedPageDecision],
            expectedRevision: 6,
        });
    } finally {
        releaseFirstSave();
    }
});

test("blocks Review when persisted decisions fail with a non-retryable error", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    await page.route(
        decisionsUrl,
        async (route) => {
            if (route.request().method() !== "GET") {
                await route.fallback();
                return;
            }

            await fulfillJson(
                route,
                {
                    detail:
                        "Unable to load saved redaction decisions",
                },
                422,
            );
        },
    );

    const decisionsResponse = page.waitForResponse(
        (response) =>
            response.url() === decisionsUrl &&
            response.request().method() === "GET",
    );

    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );

    const response = await decisionsResponse;

    expect(response.status()).toBe(422);

    await expect(
        page.getByRole("heading", {
            name: "Sorry, there is a problem",
            exact: true,
        }),
    ).toBeVisible();

    await expect(
        page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        }),
    ).toHaveCount(0);

    await expect(
        page.getByRole("button", {
            name: "Apply redactions",
            exact: true,
        }),
    ).toHaveCount(0);

    expect(state.saves).toHaveLength(0);
    expect(state.applies).toHaveLength(0);
});

test("locks review when autosaving redaction decisions fails", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    let failedSaveRequests = 0;

    await page.route(
        decisionsUrl,
        async (route) => {
            if (route.request().method() !== "PUT") {
                await route.fallback();
                return;
            }

            const request =
                route.request().postDataJSON();

            expect(request).toMatchObject({
                documentId: DOCUMENT_ID,
                decisions: [deletedPageDecision],
                expectedRevision: 4,
            });

            failedSaveRequests += 1;

            await fulfillJson(
                route,
                {
                    detail:
                        "The database is temporarily unavailable",
                },
                503,
            );
        },
    );

    await openReview(page);

    const failedSaveResponse =
        page.waitForResponse(
            (response) =>
                response.url() === decisionsUrl &&
                response.request().method() === "PUT" &&
                response.status() === 503,
        );

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await failedSaveResponse;

    expect(failedSaveRequests).toBe(1);

    const dialog = page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    });

    await expect(dialog).toBeVisible();

    await expect(dialog).toContainText(
        "Your latest changes may not have been saved",
    );

    await expect(dialog).toContainText(
        "before 01:30pm on 07 January using the link emailed to you",
    );

    await expect(
        dialog.getByRole("button"),
    ).toHaveCount(0);

    await page.keyboard.press("Escape");

    await expect(dialog).toBeVisible();

    // Clicking outside cannot dismiss the interruption.
    await page.locator(".jr-modal__backdrop").click({
        position: { x: 5, y: 5 },
    });

    await expect(dialog).toBeVisible();

    expect(await page.locator(".jr-review-root").evaluate(
        element => Boolean(element.closest("[inert]")),
    )).toBe(true);

    // Background controls are removed from accessibility
    // navigation while the modal is active.
    await expect(page.getByRole("button", {
        name: "Restore page 1",
        exact: true,
    })).toHaveCount(0);

    expect(state.revision).toBe(4);
    expect(state.applies).toHaveLength(0);

    await expect(page).toHaveURL(
        `/review?documentId=${DOCUMENT_ID}`,
    );
});

test("automatically recovers a failed autosave before unlocking review", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    let failedSaves = 0;

    await page.route(decisionsUrl, async (route) => {
        if (route.request().method() !== "PUT") {
            await route.fallback();
            return;
        }

        if (failedSaves === 0) {
            failedSaves += 1;

            expect(
                route.request().postDataJSON(),
            ).toEqual({
                documentId: DOCUMENT_ID,
                decisions: [deletedPageDecision],
                expectedRevision: 4,
            });

            await fulfillJson(
                route,
                {
                    detail: "Temporary database failure",
                },
                503,
            );

            return;
        }

        await route.fallback();
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    const interrupted = page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    });

    await expect(interrupted).toBeVisible();

    expect(state.revision).toBe(4);

    // No new user action or online event is required.
    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    await expect(restored).toBeVisible({
        timeout: 15_000,
    });

    expect(failedSaves).toBe(1);
    expect(state.revision).toBe(5);

    expect(state.saves).toEqual([{
        documentId: DOCUMENT_ID,
        decisions: [deletedPageDecision],
        expectedRevision: 4,
    }]);

    expect(state.applies).toHaveLength(0);

    expect(await page.locator(".jr-review-root").evaluate(
        element => Boolean(element.closest("[inert]")),
    )).toBe(true);

    await restored.getByRole("button", {
        name: "Close window",
        exact: true,
    }).click();

    await expect(restored).toHaveCount(0);

    await expect(page.getByRole("button", {
        name: "Restore page 1",
        exact: true,
    })).toBeVisible();

    await page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    }).click();

    await expect.poll(
        () => state.applies.length,
    ).toBe(1);

    expect(
        state.saves.map(save => save.expectedRevision),
    ).toEqual([4, 5]);

    expect(state.applies[0]).toEqual({
        documentId: DOCUMENT_ID,
        decisions: [deletedPageDecision],
        expectedRevision: 6,
    });
});

test("reconciles a committed save when its response is lost", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    let lostResponses = 0;

    await page.route(decisionsUrl, async route => {
        if (
            route.request().method() !== "PUT" ||
            lostResponses > 0
        ) {
            await route.fallback();
            return;
        }

        const request =
            route.request().postDataJSON() as DecisionRequest;

        expect(request.expectedRevision).toBe(4);

        // Model a committed database transaction followed
        // by a lost HTTP response.
        state.saves.push(request);
        state.decisions = [...request.decisions];
        state.revision += 1;
        lostResponses += 1;

        await route.abort("failed");
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    await expect(page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    })).toBeVisible();

    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    await expect(restored).toBeVisible({
        timeout: 15_000,
    });

    // Recovery acknowledges the existing revision.
    // It must not replay a successfully committed save.
    expect(lostResponses).toBe(1);
    expect(state.revision).toBe(5);
    expect(state.saves).toHaveLength(1);

    await page.keyboard.press("Escape");

    await expect(restored).toHaveCount(0);

    await page.getByRole("button", {
        name: "Restore page 1",
        exact: true,
    }).click();

    await expect.poll(
        () => state.revision,
    ).toBe(6);

    expect(state.saves[1]).toEqual({
        documentId: DOCUMENT_ID,
        expectedRevision: 5,
        decisions: [],
    });
});

test("interrupts idle review and restores it after an authenticated check", async ({
    page,
}) => {
    const state = await mockReview(page);

    await openReview(page);

    await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
    });

    const interrupted = page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    });

    await expect(interrupted).toBeVisible();

    await expect(interrupted).toContainText(
        "Your work has been saved",
    );

    await page.evaluate(() => {
        window.dispatchEvent(new Event("online"));
    });

    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    await expect(restored).toBeVisible();

    expect(state.saves).toHaveLength(0);
    expect(state.applies).toHaveLength(0);

    await restored.getByRole("button", {
        name: "Close Your connection has been restored",
    }).click();

    await expect(restored).toHaveCount(0);

    await expect(page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    })).toBeVisible();
});

test("does not automatically Apply after a failed pre-Apply save", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
        initialDecisions: [deletedPageDecision],
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    let rejected = false;

    await page.route(decisionsUrl, async route => {
        if (
            route.request().method() !== "PUT" ||
            rejected
        ) {
            await route.fallback();
            return;
        }

        rejected = true;

        await fulfillJson(
            route,
            { detail: "Temporary database failure" },
            503,
        );
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    }).click();

    await expect(page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    })).toBeVisible();

    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    await expect(restored).toBeVisible({
        timeout: 15_000,
    });

    expect(state.applies).toHaveLength(0);

    await restored.getByRole("button", {
        name: "Close window",
        exact: true,
    }).click();

    expect(state.applies).toHaveLength(0);

    // A fresh user action is required.
    await page.getByRole("button", {
        name: "Apply redactions",
        exact: true,
    }).click();

    await expect.poll(
        () => state.applies.length,
    ).toBe(1);
});

test("end-of-document bar fits its container at narrow viewport widths", async ({
    page,
}) => {
    await mockReview(page);
    await openReview(page);

    const endOfDocument = page.locator(".end-of-page");

    await expect(endOfDocument).toBeVisible();

    for (const width of [320, 375, 640, 768, 1280]) {
        await page.setViewportSize({
            width,
            height: 900,
        });

        await expect(
            endOfDocument.getByRole("heading", {
                name: /reached the end of the document/i,
            }),
        ).toBeVisible();

        await expect(
            endOfDocument.getByRole("button", {
                name: "Apply redactions",
            }),
        ).toBeVisible();

        const geometry = await endOfDocument.evaluate((element) => {
            const parent = element.parentElement;

            if (!parent) {
                throw new Error(
                    "End-of-document container has no parent",
                );
            }

            const barRect = element.getBoundingClientRect();
            const parentRect = parent.getBoundingClientRect();

            return {
                barLeft: barRect.left,
                barRight: barRect.right,
                parentLeft: parentRect.left,
                parentRight: parentRect.right,
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth,
            };
        });

        expect(
            geometry.barLeft,
            `Bar overflows left at ${width}px`,
        ).toBeGreaterThanOrEqual(
            geometry.parentLeft - 1,
        );

        expect(
            geometry.barRight,
            `Bar overflows right at ${width}px`,
        ).toBeLessThanOrEqual(
            geometry.parentRight + 1,
        );

        expect(
            geometry.scrollWidth,
            `Bar content overflows at ${width}px`,
        ).toBeLessThanOrEqual(
            geometry.clientWidth + 1,
        );
    }
});


async function expectConnectionInterrupted(page: Page) {
    const dialog = page.getByRole("dialog", {
        name: "There is a problem connecting to Justice Redact",
    });

    await expect(dialog).toBeVisible();

    await expect(
        page.getByRole("dialog"),
    ).toHaveCount(1);

    await expect(
        page.locator(".govuk-error-summary"),
    ).toHaveCount(0);

    await expect.poll(() => page.evaluate(() => {
        const activeDialog =
            document.querySelector('[role="dialog"]');

        return Boolean(
            activeDialog?.contains(document.activeElement),
        );
    })).toBe(true);

    return dialog;
}


async function closeRecoveredConnection(page: Page) {
    const restored = page.getByRole("dialog", {
        name: "Your connection has been restored",
    });

    await expect(restored).toBeVisible({
        timeout: 15_000,
    });

    await expect(
        page.locator(".govuk-error-summary"),
    ).toHaveCount(0);

    await restored.getByRole("button", {
        name: "Close window",
        exact: true,
    }).click();

    await expect(restored).toHaveCount(0);

    await expect(
        page.locator(".govuk-error-summary"),
    ).toHaveCount(0);
}


test("shows the connection modal when browser networking is genuinely offline", async ({
    page,
}) => {
    const state = await mockReview(page);

    await openReview(page);

    await expect(page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    })).toBeVisible();

    try {
        await page.context().setOffline(true);

        await expect.poll(
            () => page.evaluate(() => navigator.onLine),
        ).toBe(false);

        const interrupted =
            await expectConnectionInterrupted(page);

        await expect(interrupted).toContainText(
            "Your work has been saved",
        );

        await page.keyboard.press("Escape");

        await expect(interrupted).toBeVisible();

        expect(state.applies).toHaveLength(0);

        await page.context().setOffline(false);

        await closeRecoveredConnection(page);

        await expect(page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        })).toBeVisible();

        expect(state.saves).toHaveLength(0);
    } finally {
        await page.context().setOffline(false);
    }
});


test("recovers an interrupted Review data request without displaying an error summary", async ({
    page,
}) => {
    await mockReview(page);

    const reviewUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review`;

    let attempts = 0;

    await page.route(reviewUrl, async route => {
        if (route.request().method() !== "GET") {
            await route.fallback();
            return;
        }

        attempts += 1;

        if (attempts === 1) {
            // Simulate a genuine request-level network failure
            // while navigator.onLine remains true.
            await route.abort("failed");
            return;
        }

        await route.fallback();
    });

    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );

    await expectConnectionInterrupted(page);

    expect(
        await page.evaluate(() => navigator.onLine),
    ).toBe(true);

    await closeRecoveredConnection(page);

    expect(attempts).toBe(2);

    await expect(page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    })).toBeVisible();
});


test("recovers a failed Review page batch while the browser remains online", async ({
    page,
}) => {
    const state = await mockReview(page);

    const pagesUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review/pages?pageStart=1&pageEnd=1`;

    let attempts = 0;

    await page.route(pagesUrl, async route => {
        if (route.request().method() !== "GET") {
            await route.fallback();
            return;
        }

        attempts += 1;

        if (attempts === 1) {
            await fulfillJson(
                route,
                { detail: "Temporary page-loading failure" },
                503,
            );

            return;
        }

        await route.fallback();
    });

    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );

    await expectConnectionInterrupted(page);

    expect(
        await page.evaluate(() => navigator.onLine),
    ).toBe(true);

    await closeRecoveredConnection(page);

    expect(attempts).toBe(2);

    await expect(page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    })).toBeVisible();

    expect(state.applies).toHaveLength(0);
});


test("recovers a failed Find request without opening a competing modal", async ({
    page,
}) => {
    await mockReview(page);

    const searchUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review/search`;

    let attempts = 0;

    await page.route(searchUrl, async route => {
        if (route.request().method() !== "GET") {
            await route.fallback();
            return;
        }

        attempts += 1;

        if (attempts === 1) {
            await fulfillJson(
                route,
                { detail: "Temporary search failure" },
                503,
            );

            return;
        }

        await route.fallback();
    });

    await openReview(page);

    await page.getByRole("button", {
        name: "Find",
        exact: true,
    }).click();

    await page.getByRole("menuitem", {
        name: "Find and redact",
        exact: true,
    }).click();

    await expectConnectionInterrupted(page);

    await closeRecoveredConnection(page);

    expect(attempts).toBe(2);

    // An interrupted Find action must not automatically reopen.
    await expect(
        page.getByRole("dialog"),
    ).toHaveCount(0);

    await page.getByRole("button", {
        name: "Find",
        exact: true,
    }).click();

    await page.getByRole("menuitem", {
        name: "Find and redact",
        exact: true,
    }).click();

    await expect(
        page.getByRole("dialog"),
    ).toBeVisible();

    // Successfully recovered search data must be reused.
    expect(attempts).toBe(2);
});


test("automatically recovers a failed initial decision load", async ({
    page,
}) => {
    const state = await mockReview(page, {
        initialRevision: 4,
        initialDecisions: [deletedPageDecision],
    });

    const decisionsUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/redaction-decisions`;

    let failedLoads = 0;
    let databaseAvailable = false;

    await page.route(decisionsUrl, async route => {
        if (
            route.request().method() !== "GET" ||
            databaseAvailable
        ) {
            await route.fallback();
            return;
        }

        failedLoads += 1;

        await fulfillJson(
            route,
            { detail: "Temporary database failure" },
            503,
        );
    });

    await page.goto(
        `/review?documentId=${DOCUMENT_ID}`,
    );

    const interrupted =
        await expectConnectionInterrupted(page);

    await expect(interrupted).toContainText(
        "We could not check whether your work has been saved",
    );

    expect(failedLoads).toBeGreaterThan(0);

    // Keep the database unavailable until the active Review
    // session has visibly acknowledged the interruption.
    databaseAvailable = true;

    await closeRecoveredConnection(page);

    await expect(page.getByRole("button", {
        name: "Restore page 1",
        exact: true,
    })).toBeVisible();

    expect(state.saves).toHaveLength(0);
    expect(failedLoads).toBeGreaterThan(0);
});


test("does not announce restoration before dependent Review pages load", async ({
    page,
}) => {
    await mockReview(page);

    const reviewUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review`;

    const pagesUrl =
        `${API_BASE_URL}/documents/${DOCUMENT_ID}/review/pages?pageStart=1&pageEnd=1`;

    let metadataAvailable = false;
    let pageRequestStarted = false;

    let releasePageRequest = () => {};

    const pageRequestGate = new Promise<void>(resolve => {
        releasePageRequest = resolve;
    });

    await page.route(reviewUrl, async route => {
        if (
            route.request().method() !== "GET" ||
            metadataAvailable
        ) {
            await route.fallback();
            return;
        }

        await fulfillJson(
            route,
            { detail: "Temporary Review failure" },
            503,
        );
    });

    await page.route(pagesUrl, async route => {
        if (route.request().method() === "GET") {
            pageRequestStarted = true;
            await pageRequestGate;
        }

        await route.fallback();
    });

    try {
        await page.goto(
            `/review?documentId=${DOCUMENT_ID}`,
        );

        await expectConnectionInterrupted(page);

        metadataAvailable = true;

        await expect.poll(
            () => pageRequestStarted,
            { timeout: 15_000 },
        ).toBe(true);

        await expect(page.getByRole("dialog", {
            name: "There is a problem connecting to Justice Redact",
        })).toBeVisible();

        await expect(page.getByRole("dialog", {
            name: "Your connection has been restored",
        })).toHaveCount(0);

        releasePageRequest();

        await closeRecoveredConnection(page);

        await expect(page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        })).toBeVisible();
    } finally {
        releasePageRequest();
    }
});

test.describe("Accessible Review page actions", () => {
    test("provides an initially empty persistent status region", async ({
        page,
    }) => {
        await mockReview(page);
        await openReview(page);

        const announcement = page.locator(
            "#review-page-action-announcement",
        );

        await expect(announcement).toHaveCount(1);
        await expect(announcement).toHaveAttribute(
            "role",
            "status",
        );
        await expect(announcement).toHaveAttribute(
            "aria-live",
            "polite",
        );
        await expect(announcement).toHaveAttribute(
            "aria-atomic",
            "true",
        );
        await expect(announcement).toHaveClass(
            "govuk-visually-hidden",
        );
        await expect(announcement).toHaveText("");
    });

    test("announces deletion and restores keyboard focus", async ({
        page,
    }) => {
        await mockReview(page);
        await openReview(page);

        const announcement = page.locator(
            "#review-page-action-announcement",
        );

        const deleteButton = page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        });

        await deleteButton.focus();
        await deleteButton.press("Enter");

        await expect(announcement).toHaveText(
            "Page 1 has been deleted.",
        );

        await expect(
            page.getByRole("button", {
                name: "Restore page 1",
                exact: true,
            }),
        ).toBeFocused();

        await expect(
            page.locator(".jr-review-page .govuk-tag"),
        ).toHaveText("Deleted");
    });

    test("announces exemption and restores keyboard focus", async ({
        page,
    }) => {
        await mockReview(page);
        await openReview(page);

        const exemptButton = page.getByRole("button", {
            name: "Exempt page 1",
            exact: true,
        });

        await exemptButton.focus();
        await exemptButton.press("Space");

        await expect(
            page.locator("#review-page-action-announcement"),
        ).toHaveText("Page 1 has been exempted.");

        await expect(
            page.getByRole("button", {
                name: "Restore page 1",
                exact: true,
            }),
        ).toBeFocused();

        await expect(
            page.locator(".jr-review-page .govuk-tag"),
        ).toHaveText("Exempted");
    });

    for (const action of ["Delete", "Exempt"] as const) {
        test(`announces restoration after ${action.toLowerCase()}`, async ({
            page,
        }) => {
            await mockReview(page);
            await openReview(page);

            await page.getByRole("button", {
                name: `${action} page 1`,
                exact: true,
            }).click();

            const restoreButton =
                page.getByRole("button", {
                    name: "Restore page 1",
                    exact: true,
                });

            await restoreButton.focus();
            await restoreButton.press("Enter");

            await expect(
                page.locator(
                    "#review-page-action-announcement",
                ),
            ).toHaveText("Page 1 has been restored.");

            await expect(
                page.getByRole("button", {
                    name: "Exempt page 1",
                    exact: true,
                }),
            ).toBeFocused();

            await expect(
                page.locator(".jr-review-page .govuk-tag"),
            ).toHaveCount(0);

            await expect(
                page.getByRole("button", {
                    name: "Delete page 1",
                    exact: true,
                }),
            ).toBeVisible();
        });
    }

    test("announces repeated actions without replacing the live region", async ({
        page,
    }) => {
        await mockReview(page);
        await openReview(page);

        const announcement = page.locator(
            "#review-page-action-announcement",
        );

        // Attach a test-only marker to verify that React retains
        // the original live-region DOM element.
        await announcement.evaluate(element => {
            element.setAttribute(
                "data-test-persistent-region",
                "original",
            );
        });

        for (let iteration = 0; iteration < 2; iteration++) {
            await page.getByRole("button", {
                name: "Delete page 1",
                exact: true,
            }).click();

            await expect(announcement).toHaveText(
                "Page 1 has been deleted.",
            );

            await page.getByRole("button", {
                name: "Restore page 1",
                exact: true,
            }).click();

            await expect(announcement).toHaveText(
                "Page 1 has been restored.",
            );
        }

        await expect(announcement).toHaveAttribute(
            "data-test-persistent-region",
            "original",
        );

        await expect(announcement).toHaveCount(1);
    });

    test("does not announce a previously persisted page decision", async ({
        page,
    }) => {
        await mockReview(page, {
            initialDecisions: [deletedPageDecision],
        });

        await openReview(page);

        await expect(
            page.getByRole("button", {
                name: "Restore page 1",
                exact: true,
            }),
        ).toBeVisible();

        await expect(
            page.locator("#review-page-action-announcement"),
        ).toHaveText("");
    });

    test("does not announce page actions rejected while offline", async ({
        page,
    }) => {
        await mockReview(page);
        await openReview(page);

        const announcement = page.locator(
            "#review-page-action-announcement",
        );

        await expect(announcement).toHaveText("");

        try {
            await page.context().setOffline(true);

            await expectConnectionInterrupted(page);

            // Exercise the underlying callback even when
            // normal interaction is blocked by the modal.
            const deleteButton = page
                .locator(".jr-review-page__actions button")
                .filter({ hasText: "Delete page 1" });

            await expect(deleteButton).toHaveCount(1);

            await deleteButton.evaluate(element => {
                (element as HTMLButtonElement).click();
            });

            await expect(announcement).toHaveText("");

            await expect(
                page.locator(".jr-review-page .govuk-tag"),
            ).toHaveCount(0);
        } finally {
            await page.context().setOffline(false);
        }
    });
});

test("Beta banner links open new tabs without disrupting Review decisions", async ({
    page,
    context,
}) => {
    const feedbackUrl =
        "https://www.smartsurvey.co.uk/t/JusticeRedactBeta/";

    await context.route(feedbackUrl, async route => {
        await route.fulfill({
            status: 200,
            contentType: "text/html",
            body: "<html><body>Feedback test</body></html>",
        });
    });

    await mockReview(page);
    await openReview(page);

    const originalUrl = page.url();

    await page.getByRole("button", {
        name: "Delete page 1",
        exact: true,
    }).click();

    const restoreButton = page.getByRole("button", {
        name: "Restore page 1",
        exact: true,
    });

    await expect(restoreButton).toBeVisible();

    const banner = page.locator(
        ".jr-review-root > .govuk-phase-banner",
    );

    await expect(banner).toBeVisible();

    // Only the Review-specific banner should be visible.
    await expect(
        page.locator(
            ".jr-app-header > .govuk-phase-banner",
        ),
    ).toBeHidden();

    const links = [
        {
            name: "Give us feedback and report issues (opens in a new tab)",
            href: feedbackUrl,
        },
        {
            name: "contact the Justice Redact team (opens in a new tab)",
            href: "/contact",
        },
    ];

    for (const link of links) {
        const anchor = banner.getByRole("link", {
            name: link.name,
            exact: true,
        });

        await expect(anchor).toBeVisible();

        const [newTab] = await Promise.all([
            context.waitForEvent("page"),
            anchor.click(),
        ]);

        try {
            await expect(newTab).toHaveURL(
                new URL(link.href, originalUrl).href,
            );

            expect(
                await newTab.evaluate(
                    () => window.opener === null,
                ),
            ).toBe(true);

            expect(page.isClosed()).toBe(false);

            await expect(page).toHaveURL(originalUrl);

            await expect(restoreButton).toBeVisible();

            await expect(
                page.locator(".jr-review-page .govuk-tag"),
            ).toHaveText("Deleted");
        } finally {
            await newTab.close();
        }
    }

    // Confirm that Review remains interactive after
    // visiting both Beta banner links.
    await restoreButton.click();

    await expect(
        page.getByRole("button", {
            name: "Delete page 1",
            exact: true,
        }),
    ).toBeVisible();

    await expect(
        page.locator("#review-page-action-announcement"),
    ).toHaveText("Page 1 has been restored.");
});

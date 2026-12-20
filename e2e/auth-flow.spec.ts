import { expect, test, type Page } from "@playwright/test";

type VerificationResult =
    | "eligible"
    | "ineligible";

const TEST_EMAIL = "vetter@justice.gov.uk";

function corsHeaders(origin?: string) {
    return {
        "Access-Control-Allow-Origin":
            origin ?? "http://localhost:3000",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods":
            "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers":
            "Content-Type, Accept",
    };
}

async function mockAuthentication(
    page: Page,
    getResult: () => VerificationResult,
) {
    const submittedEmails: string[] = [];

    await page.route(
        "**/auth/me",
        async (route) => {
            await route.fulfill({
                status: 401,
                headers: corsHeaders(
                    route.request().headers()["origin"],
                ),
                contentType: "application/json",
                body: JSON.stringify({
                    detail: "Authentication required.",
                }),
            });
        },
    );

    await page.route(
        "**/auth/request-verification",
        async (route) => {
            const headers = corsHeaders(
                route.request().headers()["origin"],
            );

            if (route.request().method() === "OPTIONS") {
                await route.fulfill({
                    status: 204,
                    headers,
                });
                return;
            }

            expect(
                route.request().method(),
            ).toBe("POST");

            const body =
                route.request().postDataJSON();

            submittedEmails.push(body.email);

            const eligible =
                getResult() === "eligible";

            await route.fulfill({
                status: eligible ? 200 : 403,
                headers,
                contentType: "application/json",
                body: JSON.stringify(
                    eligible
                        ? {
                            status: "verification_email_sent",
                        }
                        : {
                            detail: "You cannot use Justice Redact yet",
                        },
                ),
            });
        },
    );

    return submittedEmails;
}

async function submitEmail(page: Page) {
    await page.goto("/");

    await expect(
        page.getByRole("heading", {
            name: "Start using Justice Redact",
        }),
    ).toBeVisible();

    await page.getByLabel(
        "Enter your justice.gov.uk email address",
    ).fill(TEST_EMAIL);

    await page.getByRole("button", {
        name: "Send email",
    }).click();
}

async function expectAccessDenied(page: Page) {
    await expect(page).toHaveURL(
        "/access-denied",
    );

    await expect(
        page.getByRole("heading", {
            name: "You cannot use Justice Redact yet",
            exact: true,
        }),
    ).toBeVisible();

    await expect(
        page.getByText(
            "Justice Redact is currently being tested with a small group of vetters.",
            { exact: true },
        ),
    ).toBeVisible();

    await expect(
        page.getByText(
            "You’ll hear from your operational managers when it’s more widely available.",
            { exact: true },
        ),
    ).toBeVisible();

    expect(
        await page.evaluate(() =>
            window.sessionStorage.getItem(
                "justice-redact-verification-email",
            ),
        ),
    ).toBeNull();
}

test("eligible user enters the email verification journey", async ({
    page,
}) => {
    const submittedEmails =
        await mockAuthentication(
            page,
            () => "eligible",
        );

    await submitEmail(page);

    await expect(page).toHaveURL(
        "/check-email",
    );

    expect(submittedEmails).toEqual([
        TEST_EMAIL,
    ]);
});

test("ineligible users directly to the cohort access denied page", async ({
    page,
}) => {
    const submittedEmails =
        await mockAuthentication(
            page,
            () => "ineligible",
        );

    await submitEmail(page);

    await expectAccessDenied(page);

    expect(submittedEmails).toEqual([
        TEST_EMAIL,
    ]);
});

test("user whose access is disabled before resend goes directly to access denied", async ({
    page,
}) => {
    let result: VerificationResult = "eligible";

    const submittedEmails =
        await mockAuthentication(
            page,
            () => result,
        );

    await submitEmail(page);

    await expect(page).toHaveURL(
        "/check-email",
    );

    result = "ineligible";

    await page.goto("/resend-email");

    await page.getByRole("button", {
        name: "Resend confirmation email",
    }).click();

    await expectAccessDenied(page);

    expect(submittedEmails).toEqual([
        TEST_EMAIL,
        TEST_EMAIL,
    ]);
});

test("preserves verification state when Check email and Resend email are reloaded", async ({
    page,
}) => {
    const submittedEmails =
        await mockAuthentication(
            page,
            () => "eligible",
        );

    await submitEmail(page);

    await expect(page).toHaveURL("/check-email");

    await expect(
        page.getByText(TEST_EMAIL, {
            exact: true,
        }),
    ).toBeVisible();

    await page.reload();

    await expect(
        page.getByText(TEST_EMAIL, {
            exact: true,
        }),
    ).toBeVisible();

    await page.getByText(
        "If you have not received an email",
        { exact: true },
    ).click();

    await page.getByRole("link", {
        name: "Resend the confirmation email",
        exact: true,
    }).click();

    await expect(page).toHaveURL("/resend-email");

    await expect(
        page.getByText(TEST_EMAIL, {
            exact: true,
        }),
    ).toBeVisible();

    await page.reload();

    await page.getByRole("button", {
        name: "Resend confirmation email",
        exact: true,
    }).click();

    await expect(page).toHaveURL("/check-email");

    expect(submittedEmails).toEqual([
        TEST_EMAIL,
        TEST_EMAIL,
    ]);
});

for (const route of [
    "/check-email",
    "/resend-email",
]) {
    test(`redirects ${route} to the homepage when verification state is absent`, async ({
        page,
    }) => {
        const submittedEmails =
            await mockAuthentication(
                page,
                () => "eligible",
            );

        await page.goto(route);

        await expect(page).toHaveURL("/");

        await expect(
            page.getByRole("heading", {
                name: "Start using Justice Redact",
                exact: true,
            }),
        ).toBeVisible();

        expect(submittedEmails).toEqual([]);
    });
}

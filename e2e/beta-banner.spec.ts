import { expect, test } from "@playwright/test";

const FEEDBACK_URL =
    "https://www.smartsurvey.co.uk/t/JusticeRedactBeta/";

const links = [
    {
        label: "Give us feedback and report issues",
        href: FEEDBACK_URL,
        name: "feedback",
    },
    {
        label: "contact the Justice Redact team",
        href: "/contact",
        name: "contact",
    },
] as const;

test.describe("Beta banner links", () => {
    for (const link of links) {
        test(`${link.name} link has accessible and secure new-tab attributes`, async ({
            page,
        }) => {
            await page.goto("/");

            const banner = page.locator(
                ".jr-app-header > .govuk-phase-banner",
            );

            const anchor = banner.getByRole("link", {
                name: `${link.label} (opens in a new tab)`,
                exact: true,
            });

            await expect(anchor).toBeVisible();

            await expect(anchor).toHaveAttribute(
                "href",
                link.href,
            );

            await expect(anchor).toHaveAttribute(
                "target",
                "_blank",
            );

            const rel = await anchor.getAttribute("rel");

            expect(rel?.split(/\s+/)).toContain(
                "noopener",
            );

            expect(rel?.split(/\s+/)).toContain(
                "noreferrer",
            );

            await expect(
                anchor.locator(".govuk-visually-hidden"),
            ).toHaveText("(opens in a new tab)");
        });

        test(`${link.name} link opens a new tab without navigating the original page`, async ({
            page,
            context,
        }) => {
            // Do not make the test dependent on the external
            // feedback service or send requests to SmartSurvey.
            await context.route(
                FEEDBACK_URL,
                async route => {
                    await route.fulfill({
                        status: 200,
                        contentType: "text/html",
                        body: "<html><body>Feedback test</body></html>",
                    });
                },
            );

            await page.goto("/");

            const originalUrl = page.url();
            const destination = new URL(
                link.href,
                originalUrl,
            ).href;

            const anchor = page
                .locator(
                    ".jr-app-header > .govuk-phase-banner",
                )
                .getByRole("link", {
                    name: `${link.label} (opens in a new tab)`,
                    exact: true,
                });

            const [newTab] = await Promise.all([
                context.waitForEvent("page"),
                anchor.click(),
            ]);

            try {
                await expect(newTab).toHaveURL(
                    destination,
                );

                expect(page.isClosed()).toBe(false);

                await expect(page).toHaveURL(
                    originalUrl,
                );

                await expect(anchor).toBeVisible();

                expect(
                    await newTab.evaluate(
                        () => window.opener === null,
                    ),
                ).toBe(true);
            } finally {
                await newTab.close();
            }
        });
    }
});

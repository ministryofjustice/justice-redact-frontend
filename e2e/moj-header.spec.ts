import { expect, test } from "@playwright/test";

test.describe("Official MOJ header", () => {
    test("renders the official header and organisation identity", async ({
        page,
    }) => {
        await page.goto("/");

        const header = page.getByRole("banner");

        await expect(header).toHaveCount(1);
        await expect(header).toBeVisible();

        await expect(header).toHaveClass(/\bmoj-header\b/);

        await expect(header).toHaveAttribute(
            "data-module",
            "moj-header",
        );

        await expect(
            header.locator(".moj-header__container"),
        ).toHaveCount(1);

        await expect(
            header.locator(".moj-header__identity"),
        ).toHaveCount(1);

        const organisation = header.locator(
            ".moj-header__organisation-name",
        );

        await expect(organisation).toBeVisible();

        await expect(organisation).toHaveText(
            "Ministry of Justice",
        );

        await expect(
            header.getByRole("link", {
                name: "Ministry of Justice",
                exact: true,
            }),
        ).toHaveCount(0);

        const service = header.getByRole("link", {
            name: "Justice Redact",
            exact: true,
        });

        await expect(service).toBeVisible();
        await expect(service).toHaveAttribute("href", "/");

        await expect(
            header.locator(".moj-header__logotype"),
        ).toHaveCount(0);
    });

    test("renders the official decorative Royal Coat of Arms", async ({
        page,
    }) => {
        await page.goto("/");

        const crest = page
            .getByRole("banner")
            .locator("svg.moj-logo--crest");

        await expect(crest).toHaveCount(1);
        await expect(crest).toBeVisible();

        await expect(crest).toHaveAttribute(
            "viewBox",
            "0 0 39 34",
        );

        await expect(crest).toHaveAttribute("width", "39");
        await expect(crest).toHaveAttribute("height", "34");

        await expect(crest).toHaveAttribute(
            "aria-hidden",
            "true",
        );

        await expect(crest).toHaveAttribute(
            "focusable",
            "false",
        );

        const pathCount = await crest.locator("path").count();

        expect(pathCount).toBeGreaterThan(10);
    });

    test("preserves the Beta banner outside the MOJ header", async ({
        page,
    }) => {
        await page.goto("/");

        const header = page.getByRole("banner");

        await expect(
            header.locator(".govuk-phase-banner"),
        ).toHaveCount(0);

        const betaBanner = page.locator(
            ".jr-app-header > .govuk-phase-banner",
        );

        await expect(betaBanner).toBeVisible();

        await expect(
            betaBanner.locator(".govuk-tag"),
        ).toHaveText("Beta");

        await expect(
            betaBanner.getByRole("link", {
                name: /Give us feedback and report issues/,
            }),
        ).toBeVisible();

        await expect(
            betaBanner.getByRole("link", {
                name: /contact the Justice Redact team/,
            }),
        ).toBeVisible();
    });

    test("service name navigates to the homepage", async ({
        page,
    }) => {
        await page.goto("/accessibility");

        const service = page
            .getByRole("banner")
            .getByRole("link", {
                name: "Justice Redact",
                exact: true,
            });

        await expect(service).toBeVisible();

        await service.focus();
        await expect(service).toBeFocused();

        await page.keyboard.press("Enter");

        await expect(page).toHaveURL(/\/$/);

        await expect(
            page.getByRole("banner"),
        ).toHaveCount(1);
    });

    test("retains the skip link and main content landmark", async ({
        page,
    }) => {
        await page.goto("/");

        const skipLink = page.getByRole("link", {
            name: "Skip to main content",
        });

        await expect(skipLink).toHaveAttribute(
            "href",
            "#main-content",
        );

        await expect(
            page.getByRole("main"),
        ).toHaveAttribute("id", "main-content");
    });

    for (const width of [320, 375, 600, 768, 1024, 1440]) {
        test(`header fits within a ${width}px viewport`, async ({
            page,
        }) => {
            await page.setViewportSize({
                width,
                height: 900,
            });

            await page.goto("/");

            const header = page.getByRole("banner");

            await expect(header).toBeVisible();

            await expect(
                header.locator(
                    ".moj-header__organisation-name",
                ),
            ).toBeVisible();

            await expect(
                header.locator(
                    ".moj-header__service-name",
                ),
            ).toBeVisible();

            await expect.poll(async () => {
                return header.evaluate((element) => {
                    const bounds =
                        element.getBoundingClientRect();

                    const viewport =
                        document.documentElement.clientWidth;

                    const identityElements = Array.from(
                        element.querySelectorAll(
                            [
                                ".moj-header__logo",
                                ".moj-header__organisation-name",
                                ".moj-header__service-name",
                            ].join(", "),
                        ),
                    );

                    return (
                        bounds.left >= -1 &&
                        bounds.right <= viewport + 1 &&
                        element.scrollWidth <=
                            element.clientWidth + 1 &&
                        identityElements.every((child) => {
                            const rect =
                                child.getBoundingClientRect();

                            return (
                                rect.left >= -1 &&
                                rect.right <= viewport + 1
                            );
                        })
                    );
                });
            }).toBe(true);
        });
    }
});

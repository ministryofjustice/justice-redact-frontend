// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import StartPage from "../app/page";
import CheckEmailPage from "../app/check-email/page";
import ConfirmEmailPage from "../app/confirm-email/page";
import ResendEmailPage from "../app/resend-email/page";
import {
    ApiError,
    fetchJson,
} from "../app/lib/api";
import {
    getVerificationEmail,
    setVerificationEmail,
} from "../app/lib/verificationEmail";

const router = vi.hoisted(() => ({
    push: vi.fn(),
    replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => router,
}));

vi.mock(
    "../app/lib/api",
    async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("../app/lib/api")
            >();

        return {
            ...actual,
            fetchJson: vi.fn(),
        };
    },
);

const mockedFetchJson = vi.mocked(fetchJson);

function unauthorizedError() {
    return new ApiError(
        "Authentication required.",
        401,
        false,
    );
}

beforeEach(() => {
    mockedFetchJson.mockReset();
    router.push.mockReset();
    router.replace.mockReset();

    window.sessionStorage.clear();
    window.localStorage.clear();

    window.history.replaceState(
        {},
        "",
        "/",
    );

    process.env.NEXT_PUBLIC_API_BASE_URL =
        "http://localhost:8000";
});

afterEach(() => {
    cleanup();
});

describe("authentication start page", () => {
    it("redirects an existing authenticated user to upload", async () => {
        mockedFetchJson.mockResolvedValueOnce({
            userId: "user-123",
            email: "vetter@justice.gov.uk",
        });

        render(<StartPage />);

        await waitFor(() => {
            expect(
                router.replace,
            ).toHaveBeenCalledWith("/upload");
        });
    });

    it("shows the designed validation state for an invalid email", async () => {
        mockedFetchJson.mockRejectedValueOnce(
            unauthorizedError(),
        );

        render(<StartPage />);

        await screen.findByRole(
            "heading",
            {
                name: "Start using Justice Redact",
            },
        );

        fireEvent.change(
            screen.getByLabelText(
                "Enter your justice.gov.uk email address",
            ),
            {
                target: {
                    value: "someone@example.com",
                },
            },
        );

        fireEvent.click(
            screen.getByRole(
                "button",
                {
                    name: "Send email",
                },
            ),
        );

        const errorMessage =
            "Enter an email address in the format name@justice.gov.uk";

        const errorSummary =
            screen.getByRole("alert");

        await waitFor(() => {
            expect(document.activeElement).toBe(
                errorSummary,
            );
        });

        expect(
            errorSummary.textContent,
        ).toContain("There is a problem");

        expect(
            errorSummary.textContent,
        ).toContain(errorMessage);

        expect(
            document
                .getElementById("email-error")
                ?.textContent,
        ).toContain(errorMessage);

        const input =
            screen.getByLabelText(
                "Enter your justice.gov.uk email address",
            ) as HTMLInputElement;

        expect(
            input.className,
        ).toContain("govuk-input--error");
    });

    it("sends a valid Justice email to the check email page", async () => {
        mockedFetchJson
            .mockRejectedValueOnce(
                unauthorizedError(),
            )
            .mockResolvedValueOnce({
                status: "verification_email_sent",
            });

        render(<StartPage />);

        await screen.findByRole(
            "heading",
            {
                name: "Start using Justice Redact",
            },
        );

        fireEvent.change(
            screen.getByLabelText(
                "Enter your justice.gov.uk email address",
            ),
            {
                target: {
                    value: "vetter@justice.gov.uk",
                },
            },
        );

        fireEvent.click(
            screen.getByRole(
                "button",
                {
                    name: "Send email",
                },
            ),
        );

        await waitFor(() => {
            expect(
                router.push,
            ).toHaveBeenCalledWith(
                "/check-email",
            );
        });

        expect(
            getVerificationEmail(),
        ).toBe("vetter@justice.gov.uk");

        expect(
            router.push,
        ).not.toHaveBeenCalledWith(
            "/access-denied",
        );
    });
});

describe("confirmation link", () => {
    it("redirects successful verification to upload", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=email-secret",
        );

        mockedFetchJson.mockResolvedValueOnce({
            userId: "user-123",
            email: "vetter@justice.gov.uk",
            expiresAt:
                "2026-10-06T12:00:00+00:00",
        });

        render(<ConfirmEmailPage />);

        await waitFor(() => {
            expect(
                router.replace,
            ).toHaveBeenCalledWith("/upload");
        });

        expect(
            getVerificationEmail(),
        ).toBeNull();

        expect(
            window.location.hash,
        ).toBe("");
    });

    it.each([
        "/upload",
        "/document-warning?documentId=document-123",
        "/subject-details?documentId=document-123",
        "/processing?documentId=document-123",
        "/review?documentId=document-123",
        "/applying-redactions?documentId=document-123&runId=run-123",
        "/export?documentId=document-123&runId=run-123",
        "/access-denied",
        "https://example.com",
    ])(
        "redirects to Upload regardless of the legacy return path %s",
        async (legacyPath) => {
            setVerificationEmail(
                "vetter@justice.gov.uk",
            );

            window.localStorage.setItem(
                "justice-redact-return-path",
                legacyPath,
            );

            window.localStorage.setItem(
                "unrelated-storage-item",
                "preserve-me",
            );

            window.history.replaceState(
                {},
                "",
                "/confirm-email#token=email-secret",
            );

            mockedFetchJson.mockResolvedValueOnce({
                userId: "user-123",
                email: "vetter@justice.gov.uk",
                expiresAt:
                    "2026-12-14T00:00:00+00:00",
            });

            render(<ConfirmEmailPage />);

            await waitFor(() => {
                expect(
                    router.replace,
                ).toHaveBeenCalledExactlyOnceWith(
                    "/upload",
                );
            });

            expect(
                window.localStorage.getItem(
                    "justice-redact-return-path",
                ),
            ).toBeNull();

            expect(
                window.localStorage.getItem(
                    "unrelated-storage-item",
                ),
            ).toBe("preserve-me");

            expect(
                getVerificationEmail(),
            ).toBeNull();

            expect(
                window.location.hash,
            ).toBe("");
        },
    );

    it("redirects to Upload even when legacy storage cleanup is unavailable", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=email-secret",
        );

        const originalRemoveItem =
            Storage.prototype.removeItem;

        const removeItemSpy = vi.spyOn(
            Storage.prototype,
            "removeItem",
        ).mockImplementation(
            function (this: Storage, key: string) {
                if (
                    key === "justice-redact-return-path"
                ) {
                    throw new DOMException(
                        "Storage access denied",
                        "SecurityError",
                    );
                }

                originalRemoveItem.call(this, key);
            },
        );

        mockedFetchJson.mockResolvedValueOnce({
            userId: "user-123",
            email: "vetter@justice.gov.uk",
            expiresAt:
                "2026-12-14T00:00:00+00:00",
        });

        try {
            render(<ConfirmEmailPage />);

            await waitFor(() => {
                expect(
                    router.replace,
                ).toHaveBeenCalledExactlyOnceWith(
                    "/upload",
                );
            });

            expect(
                getVerificationEmail(),
            ).toBeNull();

            expect(
                window.location.hash,
            ).toBe("");
        } finally {
            removeItemSpy.mockRestore();
        }
    });

    it("redirects a verified user without Private Beta access to access denied", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=email-secret",
        );

        mockedFetchJson.mockRejectedValueOnce(
            new ApiError(
                "You cannot use Justice Redact yet",
                403,
                false,
            ),
        );

        render(<ConfirmEmailPage />);

        await waitFor(() => {
            expect(
                router.replace,
            ).toHaveBeenCalledWith(
                "/access-denied",
            );
        });

        expect(
            getVerificationEmail(),
        ).toBeNull();

        expect(
            window.location.hash,
        ).toBe("");
    });

    it("shows did not work when the backend rejects an unusable link", async () => {
        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=email-secret",
        );

        mockedFetchJson.mockRejectedValueOnce(
            new ApiError(
                "The confirmation link did not work",
                400,
                false,
            ),
        );

        render(<ConfirmEmailPage />);

        await screen.findByRole(
            "heading",
            {
                name:
                    "Your confirmation link did not work",
            },
        );
    });

    it("shows not recognised for an unknown confirmation token", async () => {
        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=unknown-token",
        );

        mockedFetchJson.mockRejectedValueOnce(
            new ApiError(
                "The confirmation link was not recognised",
                400,
                false,
            ),
        );

        render(<ConfirmEmailPage />);

        await screen.findByRole(
            "heading",
            {
                name:
                    "Your confirmation link was not recognised",
            },
        );
    });

    it("shows did not work when the confirmation URL has no token", async () => {
        window.history.replaceState(
            {},
            "",
            "/confirm-email",
        );

        render(<ConfirmEmailPage />);

        await screen.findByRole(
            "heading",
            {
                name:
                    "Your confirmation link did not work",
            },
        );

        expect(
            mockedFetchJson,
        ).not.toHaveBeenCalled();
    });
});

describe("email journey pages", () => {
    it("returns to the start page when check-email has no stored email", async () => {
        render(<CheckEmailPage />);

        await waitFor(() => {
            expect(
                router.replace,
            ).toHaveBeenCalledWith("/");
        });
    });

    it("returns to the start page when resend-email has no stored email", async () => {
        render(<ResendEmailPage />);

        await waitFor(() => {
            expect(
                router.replace,
            ).toHaveBeenCalledWith("/");
        });
    });
});



describe("pre-verification cohort eligibility", () => {
    async function submitStartEmail(email: string) {
        render(<StartPage />);

        await screen.findByRole("heading", {
            name: "Start using Justice Redact",
        });

        fireEvent.change(
            screen.getByLabelText(
                "Enter your justice.gov.uk email address",
            ),
            {
                target: {
                    value: email,
                },
            },
        );

        fireEvent.click(
            screen.getByRole("button", {
                name: "Send email",
            }),
        );
    }

    function cohortAccessDeniedError() {
        return new ApiError(
            "You cannot use Justice Redact yet",
            403,
            false,
        );
    }

    it("redirects an ineligible email directly to access denied", async () => {
        setVerificationEmail(
            "previous@justice.gov.uk",
        );

        mockedFetchJson
            .mockRejectedValueOnce(
                unauthorizedError(),
            )
            .mockRejectedValueOnce(
                cohortAccessDeniedError(),
            );

        await submitStartEmail(
            "NOT-IN-COHORT@JUSTICE.GOV.UK",
        );

        await waitFor(() => {
            expect(router.push).toHaveBeenCalledExactlyOnceWith(
                "/access-denied",
            );
        });

        expect(mockedFetchJson).toHaveBeenCalledTimes(2);

        expect(mockedFetchJson).toHaveBeenLastCalledWith(
            "http://localhost:8000/auth/request-verification",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email: "not-in-cohort@justice.gov.uk",
                }),
                redirectOnUnauthorized: false,
            },
        );

        expect(router.push).not.toHaveBeenCalledWith(
            "/check-email",
        );

        expect(getVerificationEmail()).toBeNull();
    });

    it.each([403, 500, 503, null])(
        "preserves the start page service error for unrelated failure %s",
        async (status) => {
            mockedFetchJson
                .mockRejectedValueOnce(
                    unauthorizedError(),
                )
                .mockRejectedValueOnce(
                    new ApiError(
                        "The service is temporarily unavailable.",
                        status,
                        status !== 403,
                    ),
                );

            await submitStartEmail(
                "vetter@justice.gov.uk",
            );

            const errorSummary = await screen.findByRole(
                "alert",
            );

            expect(errorSummary.textContent).toContain(
                "There is a problem with the service. Try again later.",
            );

            expect(router.push).not.toHaveBeenCalled();
            expect(getVerificationEmail()).toBeNull();
        },
    );

    it("preserves email validation when the backend returns 400", async () => {
        mockedFetchJson
            .mockRejectedValueOnce(
                unauthorizedError(),
            )
            .mockRejectedValueOnce(
                new ApiError(
                    "Enter an approved Justice email address",
                    400,
                    false,
                ),
            );

        await submitStartEmail(
            "vetter@justice.gov.uk",
        );

        const errorSummary = await screen.findByRole(
            "alert",
        );

        expect(errorSummary.textContent).toContain(
            "Enter an email address in the format name@justice.gov.uk",
        );

        expect(router.push).not.toHaveBeenCalled();
        expect(getVerificationEmail()).toBeNull();
    });

    it("continues to the check email page when an eligible user resends", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        mockedFetchJson.mockResolvedValueOnce({
            status: "verification_email_sent",
        });

        render(<ResendEmailPage />);

        fireEvent.click(
            screen.getByRole("button", {
                name: "Resend confirmation email",
            }),
        );

        await waitFor(() => {
            expect(router.replace).toHaveBeenCalledExactlyOnceWith(
                "/check-email",
            );
        });

        expect(mockedFetchJson).toHaveBeenCalledExactlyOnceWith(
            "http://localhost:8000/auth/request-verification",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email: "vetter@justice.gov.uk",
                }),
                redirectOnUnauthorized: false,
            },
        );

        expect(getVerificationEmail()).toBe(
            "vetter@justice.gov.uk",
        );
    });

    it("redirects to access denied when a user loses access before resending", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        mockedFetchJson.mockRejectedValueOnce(
            cohortAccessDeniedError(),
        );

        render(<ResendEmailPage />);

        fireEvent.click(
            screen.getByRole("button", {
                name: "Resend confirmation email",
            }),
        );

        await waitFor(() => {
            expect(router.replace).toHaveBeenCalledExactlyOnceWith(
                "/access-denied",
            );
        });

        expect(mockedFetchJson).toHaveBeenCalledTimes(1);

        expect(router.replace).not.toHaveBeenCalledWith(
            "/check-email",
        );

        expect(getVerificationEmail()).toBeNull();
    });

    it.each([403, 500, 503, null])(
        "preserves resend service errors for unrelated failure %s",
        async (status) => {
            setVerificationEmail(
                "vetter@justice.gov.uk",
            );

            mockedFetchJson.mockRejectedValueOnce(
                new ApiError(
                    "The service is temporarily unavailable.",
                    status,
                    status !== 403,
                ),
            );

            render(<ResendEmailPage />);

            fireEvent.click(
                screen.getByRole("button", {
                    name: "Resend confirmation email",
                }),
            );

            const errorSummary = await screen.findByRole(
                "alert",
            );

            expect(errorSummary.textContent).toMatch(
                /There is a problem sending\s+the confirmation email/,
            );

            expect(router.replace).not.toHaveBeenCalled();

            expect(getVerificationEmail()).toBe(
                "vetter@justice.gov.uk",
            );
        },
    );

    it("does not mistake an unrelated confirmation 403 for cohort rejection", async () => {
        setVerificationEmail(
            "vetter@justice.gov.uk",
        );

        window.history.replaceState(
            {},
            "",
            "/confirm-email#token=email-secret",
        );

        mockedFetchJson.mockRejectedValueOnce(
            new ApiError(
                "Forbidden",
                403,
                false,
            ),
        );

        render(<ConfirmEmailPage />);

        await screen.findByRole("heading", {
            level: 1,
        });

        expect(router.replace).not.toHaveBeenCalled();

        expect(getVerificationEmail()).toBe(
            "vetter@justice.gov.uk",
        );

        expect(window.location.hash).toBe(
            "#token=email-secret",
        );
    });
});

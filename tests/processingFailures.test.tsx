// @vitest-environment jsdom

import React from "react";

import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    cleanup,
    render,
    screen,
    waitFor,
} from "@testing-library/react";


const mocks = vi.hoisted(() => ({
    router: {
        replace: vi.fn(),
        push: vi.fn(),
        back: vi.fn(),
    },
    searchParams: new URLSearchParams(
        "documentId=document-123",
    ),
    fetchJson: vi.fn(),
    loadReviewData: vi.fn(),
    loadReviewSearchPages: vi.fn(),
}));


vi.mock("next/navigation", () => ({
    useRouter: () => mocks.router,
    useSearchParams: () => mocks.searchParams,
    usePathname: () => "/processing",
}));


vi.mock("next/link", () => ({
    default: ({
        href,
        children,
        ...props
    }: React.ComponentProps<"a">) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));


vi.mock(
    "../app/lib/useWorkflowGuard",
    () => ({
        useWorkflowGuard: () => ({
            isChecking: false,
            errorVariant: null,
        }),
    }),
);


vi.mock(
    "../app/lib/api",
    async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("../app/lib/api")
            >();

        return {
            ...actual,
            fetchJson: mocks.fetchJson,
        };
    },
);


vi.mock(
    "../app/review/reviewDataCache",
    () => ({
        clearCachedReviewData: vi.fn(),
        loadReviewData: mocks.loadReviewData,
        loadReviewSearchPages: mocks.loadReviewSearchPages,
    }),
);


import ProcessingPage from "../app/processing/page";
import ServiceErrorPage from "../app/components/ServiceErrorPage";

import { ApiError } from "../app/lib/api";

import {
    REVIEW_CONTENT_INCOMPLETE,
    UNSUPPORTED_PDF_CONTENT,
    ReviewContentIntegrityError,
    getProcessingErrorVariant,
} from "../app/lib/documentFailures";


function setDocumentStatus(
    status: string,
    processingFailureCode?: string | null,
) {
    mocks.fetchJson.mockResolvedValue({
        documentId: "document-123",
        filename: "example.pdf",
        status,
        processingProgress:
            status === "ready_for_review"
                ? 100
                : 45,
        processingFailureCode,
    });
}


beforeEach(() => {
    vi.clearAllMocks();

    vi.stubGlobal(
        "matchMedia",
        vi.fn().mockImplementation((query: string) => ({
            matches: query.includes("prefers-reduced-motion: reduce"),
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn().mockReturnValue(true),
        })),
    );

    mocks.fetchJson.mockReset();

    mocks.loadReviewData
        .mockReset()
        .mockResolvedValue({});

    mocks.loadReviewSearchPages
        .mockReset()
        .mockResolvedValue([]);

    vi.spyOn(console, "warn")
        .mockImplementation(() => {});
});


afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});


describe("document integrity error screens", () => {
    it("renders the agreed unsupported-document content", () => {
        render(
            <ServiceErrorPage
                variant="unsupported-pdf-content"
            />,
        );

        expect(
            screen.getByRole("heading", {
                level: 1,
                name: "Sorry, we cannot process your file",
            }),
        ).toBeTruthy();

        expect(
            screen.getByText(
                /Justice Redact can only process files with text, images and tables/,
            ),
        ).toBeTruthy();

        expect(
            screen.getByText(
                /You should use Adobe Acrobat to make changes to the file instead/,
            ),
        ).toBeTruthy();

        const contact = screen.getByRole("link", {
            name: "Contact the Justice Redact team",
        });

        expect(
            contact.getAttribute("href"),
        ).toBe("/contact");

        expect(
            screen.getAllByText(
                "Contact the Justice Redact team",
            ),
        ).toHaveLength(1);
    });

    it("renders the agreed incomplete-content guidance", () => {
        render(
            <ServiceErrorPage
                variant="review-content-incomplete"
            />,
        );

        expect(
            screen.getByRole("heading", {
                level: 1,
                name: "Sorry, your file did not load properly",
            }),
        ).toBeTruthy();

        expect(
            screen.getByText(
                /This might be because there was a problem with your internet connection/,
            ),
        ).toBeTruthy();

        expect(
            screen.getByText(
                "Try reloading the page. You can do this by pressing F5.",
            ),
        ).toBeTruthy();

        expect(
            screen.getByRole("link", {
                name: "Contact the Justice Redact team",
            }).getAttribute("href"),
        ).toBe("/contact");

        expect(
            screen.getAllByText(
                "Contact the Justice Redact team",
            ),
        ).toHaveLength(1);
    });
});


describe("Processing integrity failure handling", () => {
    it.each([
        [
            UNSUPPORTED_PDF_CONTENT,
            "Sorry, we cannot process your file",
        ],
        [
            REVIEW_CONTENT_INCOMPLETE,
            "Sorry, your file did not load properly",
        ],
        [
            "UNKNOWN_FAILURE_CODE",
            "Sorry, there is a problem",
        ],
        [
            null,
            "Sorry, there is a problem",
        ],
    ])(
        "renders the correct screen for failure code %s",
        async (failureCode, heading) => {
            setDocumentStatus(
                "failed",
                failureCode,
            );

            render(<ProcessingPage />);

            await screen.findByRole("heading", {
                level: 1,
                name: heading!,
            });

            expect(
                mocks.router.replace,
            ).not.toHaveBeenCalled();

            expect(
                mocks.loadReviewData,
            ).not.toHaveBeenCalled();

            expect(
                mocks.loadReviewSearchPages,
            ).not.toHaveBeenCalled();

            expect(
                screen.queryByRole("heading", {
                    name: "Your file is being processed",
                }),
            ).toBeNull();
        },
    );

    it.each([
        "review",
        "search",
    ])(
        "stops navigation when %s prefetch confirms missing content",
        async (asset) => {
            setDocumentStatus("ready_for_review");

            const error = new ApiError(
                "Review content is incomplete or invalid",
                409,
                false,
                REVIEW_CONTENT_INCOMPLETE,
            );

            if (asset === "review") {
                mocks.loadReviewData
                    .mockRejectedValue(error);
            } else {
                mocks.loadReviewSearchPages
                    .mockRejectedValue(error);
            }

            render(<ProcessingPage />);

            await screen.findByRole("heading", {
                name: "Sorry, your file did not load properly",
            });

            expect(
                mocks.router.replace,
            ).not.toHaveBeenCalled();
        },
    );

    it("stops navigation for client-detected content integrity failures", async () => {
        setDocumentStatus("ready_for_review");

        mocks.loadReviewData.mockRejectedValue(
            new ReviewContentIntegrityError(),
        );

        render(<ProcessingPage />);

        await screen.findByRole("heading", {
            name: "Sorry, your file did not load properly",
        });

        expect(
            mocks.router.replace,
        ).not.toHaveBeenCalled();
    });

    it("continues to Review after a temporary prefetch failure", async () => {
        setDocumentStatus("ready_for_review");

        mocks.loadReviewData.mockRejectedValue(
            new ApiError(
                "Temporarily unavailable",
                503,
                true,
            ),
        );

        render(<ProcessingPage />);

        await waitFor(() => {
            expect(
                mocks.router.replace,
            ).toHaveBeenCalledWith(
                "/review?documentId=document-123",
            );
        });

        expect(
            screen.queryByRole("heading", {
                name: "Sorry, your file did not load properly",
            }),
        ).toBeNull();
    });

    it("retains successful Processing navigation", async () => {
        setDocumentStatus("ready_for_review");

        render(<ProcessingPage />);

        await waitFor(() => {
            expect(
                mocks.router.replace,
            ).toHaveBeenCalledWith(
                "/review?documentId=document-123",
            );
        });

        expect(
            mocks.loadReviewData,
        ).toHaveBeenCalledWith("document-123");

        expect(
            mocks.loadReviewSearchPages,
        ).toHaveBeenCalledWith("document-123");
    });

    it("preserves generic handling for unknown failure codes", () => {
        expect(
            getProcessingErrorVariant(undefined),
        ).toBe(500);

        expect(
            getProcessingErrorVariant(null),
        ).toBe(500);

        expect(
            getProcessingErrorVariant("UNRECOGNISED"),
        ).toBe(500);
    });
});

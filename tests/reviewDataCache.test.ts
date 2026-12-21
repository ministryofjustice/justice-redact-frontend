import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    ReviewPageData,
    ReviewResponse,
} from "../app/review/types";


vi.mock("../app/lib/api", async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import("../app/lib/api")
        >();

    return {
        ...actual,
        fetchJson: vi.fn(),
    };
});


import { fetchJson } from "../app/lib/api";

import {
    ReviewContentIntegrityError,
} from "../app/lib/documentFailures";

import {
    clearCachedReviewData,
    getCachedReviewData,
    loadReviewData,
    getCachedReviewPages,
    loadReviewPages,
    getCachedReviewSearchPages,
    loadReviewSearchPages,
} from "../app/review/reviewDataCache";


const mockedFetchJson = vi.mocked(fetchJson);

const documentId = "document-123";

const baseUrl =
    "https://api.example.test/documents/document-123";


function makePage(
    pageNumber: number,
): ReviewPageData {
    return {
        pageNumber,
        textItems: [],
        tables: [],
        images: [],
    };
}


function makeReview(
    totalPages = 2,
    versioned = false,
): ReviewResponse {
    const review: ReviewResponse = {
        documentId,
        filename: "example.pdf",
        status: "ready_for_review",
        pages: [],
        findings: [],
        subjectDetails: {
            subjectName: "",
            subjectPrisonNumber: "",
            otherPhrases: [],
        },
        summary: {
            totalPages,
            totalTextItems: 0,
            totalFindings: 0,
        },
    };

    if (versioned) {
        review.processingAssets = {
            layout: "claim",
            jobId: "job-123",
            claimId: "claim-123",
            reviewIntegrityVersion: 1,
            reviewManifestSha256: "a".repeat(64),
        };
    }

    return review;
}


function makeImagePage(
    withChecksum = true,
): ReviewPageData {
    const page = makePage(1);

    page.images = [
        {
            imageId: "image-1",
            imageNumber: 1,
            imageRecordId: null,
            imageUrl:
                `/documents/${documentId}/images/image-1.png`,
            alt: null,
            bbox: {
                x0: 10,
                y0: 10,
                x1: 100,
                y1: 100,
            },
            ...(withChecksum
                ? { previewSha256: "b".repeat(64) }
                : {}),
        },
    ];

    return page;
}


beforeEach(() => {
    process.env.NEXT_PUBLIC_API_BASE_URL =
        "https://api.example.test";

    clearCachedReviewData(documentId);
    mockedFetchJson.mockReset();
});


afterEach(() => {
    clearCachedReviewData(documentId);
});


describe("review search data cache", () => {
    it("loads search pages once and reuses them from the cache", async () => {
        const metadata = makeReview();

        const pages = [
            makePage(1),
            makePage(2),
        ];

        mockedFetchJson
            .mockResolvedValueOnce(metadata)
            .mockResolvedValueOnce({ pages });

        const firstResult =
            await loadReviewSearchPages(documentId);

        expect(mockedFetchJson)
            .toHaveBeenCalledTimes(2);

        expect(mockedFetchJson)
            .toHaveBeenCalledWith(
                `${baseUrl}/review`,
                {
                    cache: "no-store",
                    signal: expect.any(AbortSignal),
                },
            );

        expect(mockedFetchJson)
            .toHaveBeenCalledWith(
                `${baseUrl}/review/search`,
                {
                    cache: "no-store",
                    signal: expect.any(AbortSignal),
                },
            );

        expect(firstResult).toBe(pages);

        expect(
            getCachedReviewSearchPages(documentId),
        ).toBe(pages);

        const secondResult =
            await loadReviewSearchPages(documentId);

        expect(secondResult).toBe(pages);

        expect(mockedFetchJson)
            .toHaveBeenCalledTimes(2);
    });

    it("shares the metadata request with concurrent prefetch operations", async () => {
        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1))
            .mockResolvedValueOnce({
                pages: [makePage(1)],
            });

        await Promise.all([
            loadReviewData(documentId),
            loadReviewSearchPages(documentId),
        ]);

        expect(mockedFetchJson)
            .toHaveBeenCalledTimes(2);
    });

    it("rejects incomplete document-wide search coverage", async () => {
        mockedFetchJson
            .mockResolvedValueOnce(makeReview(2))
            .mockResolvedValueOnce({
                pages: [makePage(1)],
            });

        await expect(
            loadReviewSearchPages(documentId),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(
            getCachedReviewSearchPages(documentId),
        ).toBeUndefined();
    });
});


describe("Review metadata integrity", () => {
    it("rejects metadata belonging to another document", async () => {
        mockedFetchJson.mockResolvedValueOnce({
            ...makeReview(),
            documentId: "different-document",
        });

        await expect(
            loadReviewData(documentId),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(
            getCachedReviewData(documentId),
        ).toBeUndefined();
    });

    it("rejects a finding count mismatch", async () => {
        const review = makeReview();

        review.summary.totalFindings = 1;

        mockedFetchJson.mockResolvedValueOnce(review);

        await expect(
            loadReviewData(documentId),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(
            getCachedReviewData(documentId),
        ).toBeUndefined();
    });

    it("rejects incomplete versioned metadata", async () => {
        const review = makeReview(1, true);

        delete review.processingAssets?.reviewManifestSha256;

        mockedFetchJson.mockResolvedValueOnce(review);

        await expect(
            loadReviewData(documentId),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("does not allow an invalidated request to overwrite a newer result", async () => {
        let resolveOld!: (
            value: ReviewResponse,
        ) => void;

        const oldResult = makeReview();

        oldResult.filename = "old-attempt.pdf";

        const newResult = makeReview();

        newResult.filename = "new-attempt.pdf";

        mockedFetchJson.mockImplementationOnce(
            () => new Promise(resolve => {
                resolveOld = resolve;
            }),
        );

        const oldRequest =
            loadReviewData(documentId);

        const rejected = expect(
            oldRequest,
        ).rejects.toMatchObject({
            name: "AbortError",
        });

        clearCachedReviewData(documentId);

        mockedFetchJson.mockResolvedValueOnce(
            newResult,
        );

        expect(
            await loadReviewData(documentId),
        ).toBe(newResult);

        resolveOld(oldResult);

        await rejected;

        expect(
            getCachedReviewData(documentId),
        ).toBe(newResult);
    });
});


describe("Review page batch integrity", () => {
    it("validates and caches a complete versioned page batch", async () => {
        const review = makeReview(2, true);

        const pages = [
            makeImagePage(),
            makePage(2),
        ];

        mockedFetchJson
            .mockResolvedValueOnce(review)
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 2,
                pages,
            });

        const result = await loadReviewPages(
            documentId,
            1,
            2,
        );

        expect(result).toBe(pages);

        expect(
            getCachedReviewPages(documentId, 1, 2),
        ).toBe(pages);
    });

    it.each([
        "missing",
        "duplicated",
        "out-of-order",
    ])(
        "rejects %s pages before caching them",
        async (mutation) => {
            const pages = [
                makePage(1),
                makePage(2),
            ];

            if (mutation === "missing") {
                pages.pop();
            } else if (mutation === "duplicated") {
                pages[1].pageNumber = 1;
            } else {
                pages.reverse();
            }

            mockedFetchJson
                .mockResolvedValueOnce(makeReview(2))
                .mockResolvedValueOnce({
                    pageStart: 1,
                    pageEnd: 2,
                    pages,
                });

            await expect(
                loadReviewPages(documentId, 1, 2),
            ).rejects.toBeInstanceOf(
                ReviewContentIntegrityError,
            );

            expect(
                getCachedReviewPages(documentId, 1, 2),
            ).toBeUndefined();
        },
    );

    it("rejects a missing page content collection", async () => {
        const incompletePage = {
            pageNumber: 1,
            textItems: [],
            images: [],
        };

        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages: [incompletePage],
            });

        await expect(
            loadReviewPages(documentId, 1, 1),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("requires a preview checksum for versioned documents", async () => {
        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1, true))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages: [makeImagePage(false)],
            });

        await expect(
            loadReviewPages(documentId, 1, 1),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("supports historical images without persisted checksums", async () => {
        const pages = [
            makeImagePage(false),
        ];

        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages,
            });

        expect(
            await loadReviewPages(documentId, 1, 1),
        ).toBe(pages);
    });

    it("rejects missing image previews", async () => {
        const page = makeImagePage();

        page.images[0].imageUrl = null;

        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1, true))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages: [page],
            });

        await expect(
            loadReviewPages(documentId, 1, 1),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("rejects image URLs referencing another document", async () => {
        const page = makeImagePage();

        page.images[0].imageUrl =
            "/documents/another-document/images/image-1.png";

        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages: [page],
            });

        await expect(
            loadReviewPages(documentId, 1, 1),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("does not cache invalid batch contents and allows another read", async () => {
        mockedFetchJson
            .mockResolvedValueOnce(makeReview(1))
            .mockResolvedValueOnce({
                pageStart: 1,
                pageEnd: 1,
                pages: [],
            });

        await expect(
            loadReviewPages(documentId, 1, 1),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        const pages = [makePage(1)];

        mockedFetchJson.mockResolvedValueOnce({
            pageStart: 1,
            pageEnd: 1,
            pages,
        });

        expect(
            await loadReviewPages(documentId, 1, 1),
        ).toBe(pages);

        expect(mockedFetchJson)
            .toHaveBeenCalledTimes(3);
    });
});

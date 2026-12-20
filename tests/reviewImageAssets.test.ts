import {
    createHash,
    webcrypto,
} from "node:crypto";

import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";


vi.mock("../app/lib/api", async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import("../app/lib/api")
        >();

    return {
        ...actual,
        fetchResponse: vi.fn(),
    };
});


import {
    ApiError,
    fetchResponse,
} from "../app/lib/api";

import {
    ReviewContentIntegrityError,
} from "../app/lib/documentFailures";

import {
    collectReviewImageAssets,
    loadVerifiedReviewImage,
    loadVerifiedReviewImageBatch,
    MAX_CONCURRENT_REVIEW_IMAGES,
    revokeReviewImageSources,
    type ReviewImageAsset,
} from "../app/review/reviewImageAssets";


const fetchMock = vi.mocked(fetchResponse);

const PNG_BYTES = Uint8Array.from(
    Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC" +
        "AAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
    ),
);

const EXPECTED_SHA256 =
    createHash("sha256")
        .update(PNG_BYTES)
        .digest("hex");

let decodeSucceeds = true;
let objectUrlNumber = 0;

let createObjectUrlMock: import("vitest").MockInstance<typeof URL.createObjectURL>;

let revokeObjectUrlMock: import("vitest").MockInstance<typeof URL.revokeObjectURL>;


class MockImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;

    naturalWidth = 1;
    naturalHeight = 1;

    set src(value: string) {
        if (value) {
            queueMicrotask(() => {
                this.onload?.();
            });
        }
    }

    async decode() {
        if (!decodeSucceeds) {
            throw new Error(
                "Example image decoding failure",
            );
        }
    }
}


function asset(
    number = 1,
): ReviewImageAsset {
    return {
        documentId: "document-123",
        pageNumber: 1,
        imageId: `image-${number}`,
        imageUrl:
            `/documents/document-123/images/image-${number}.png`,
        previewSha256: EXPECTED_SHA256,
    };
}


function pngResponse(): Response {
    return new Response(
        PNG_BYTES,
        {
            status: 200,
            headers: {
                "Content-Type": "image/png",
            },
        },
    );
}


beforeEach(() => {
    decodeSucceeds = true;
    objectUrlNumber = 0;

    fetchMock.mockReset();

    vi.stubGlobal(
        "crypto",
        webcrypto,
    );

    vi.stubGlobal(
        "Image",
        MockImage,
    );

    createObjectUrlMock = vi.spyOn(
        URL,
        "createObjectURL",
    ).mockImplementation(
        () => `blob:verified-${++objectUrlNumber}`,
    );

    revokeObjectUrlMock = vi.spyOn(
        URL,
        "revokeObjectURL",
    ).mockImplementation(() => {});
});


afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});


describe("verified Review images", () => {
    it("accepts a preview matching its expected checksum", async () => {
        fetchMock.mockResolvedValueOnce(
            pngResponse(),
        );

        const source =
            await loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            );

        expect(source).toBe(
            "blob:verified-1",
        );

        expect(createObjectUrlMock)
            .toHaveBeenCalledTimes(1);

        expect(
            createObjectUrlMock.mock.calls[0][0],
        ).toBeInstanceOf(Blob);

        expect(fetchMock)
            .toHaveBeenCalledTimes(1);
    });

    it("rejects incorrect image content with a different checksum", async () => {
        fetchMock.mockResolvedValueOnce(
            pngResponse(),
        );

        await expect(
            loadVerifiedReviewImage(
                {
                    ...asset(),
                    previewSha256: "a".repeat(64),
                },
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(createObjectUrlMock)
            .not.toHaveBeenCalled();
    });

    it("supports historical previews without persisted checksums", async () => {
        fetchMock.mockResolvedValueOnce(
            pngResponse(),
        );

        expect(
            await loadVerifiedReviewImage(
                {
                    ...asset(),
                    previewSha256: undefined,
                },
                new AbortController().signal,
            ),
        ).toBe("blob:verified-1");
    });

    it("rejects a successful HTTP response containing non-image content", async () => {
        fetchMock.mockResolvedValueOnce(
            new Response(
                "<html>Example response</html>",
                {
                    status: 200,
                    headers: {
                        "Content-Type": "text/html",
                    },
                },
            ),
        );

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(createObjectUrlMock)
            .not.toHaveBeenCalled();
    });

    it("rejects truncated PNG bytes", async () => {
        fetchMock.mockResolvedValueOnce(
            new Response(
                PNG_BYTES.slice(0, -8),
                {
                    status: 200,
                    headers: {
                        "Content-Type": "image/png",
                    },
                },
            ),
        );

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("rejects images which cannot be decoded by the browser", async () => {
        decodeSucceeds = false;

        fetchMock.mockResolvedValueOnce(
            pngResponse(),
        );

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(revokeObjectUrlMock)
            .toHaveBeenCalledWith(
                "blob:verified-1",
            );
    });

    it("preserves retryable HTTP service errors", async () => {
        const error = new ApiError(
            "Temporarily unavailable",
            503,
            true,
        );

        fetchMock.mockRejectedValueOnce(error);

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBe(error);

        expect(createObjectUrlMock)
            .not.toHaveBeenCalled();
    });

    it("recognises historical missing-preview responses", async () => {
        fetchMock.mockRejectedValueOnce(
            new ApiError(
                "Image preview not found",
                404,
                false,
            ),
        );

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );
    });

    it("preserves authentication and access errors", async () => {
        const error = new ApiError(
            "Access forbidden",
            403,
            false,
        );

        fetchMock.mockRejectedValueOnce(error);

        await expect(
            loadVerifiedReviewImage(
                asset(),
                new AbortController().signal,
            ),
        ).rejects.toBe(error);
    });

    it("rejects a preview URL for another document", async () => {
        await expect(
            loadVerifiedReviewImage(
                {
                    ...asset(),
                    imageUrl:
                        "/documents/another-document/images/image-1.png",
                },
                new AbortController().signal,
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(fetchMock)
            .not.toHaveBeenCalled();
    });

    it("does not fetch images for a cancelled request", async () => {
        const controller =
            new AbortController();

        controller.abort();

        await expect(
            loadVerifiedReviewImage(
                asset(),
                controller.signal,
            ),
        ).rejects.toMatchObject({
            name: "AbortError",
        });

        expect(fetchMock)
            .not.toHaveBeenCalled();
    });
});


describe("Review image batch verification", () => {
    it("does not fetch any images for a text-only batch", async () => {
        const assets =
            collectReviewImageAssets(
                "document-123",
                [
                    {
                        pageNumber: 1,
                        textItems: [],
                        tables: [],
                        images: [],
                    },
                ],
            );

        const sources =
            await loadVerifiedReviewImageBatch(
                assets,
                {
                    signal:
                        new AbortController().signal,
                },
            );

        expect(sources.size).toBe(0);

        expect(fetchMock)
            .not.toHaveBeenCalled();
    });

    it("limits concurrent image requests", async () => {
        let active = 0;
        let highestActive = 0;

        fetchMock.mockImplementation(async () => {
            active += 1;

            highestActive = Math.max(
                highestActive,
                active,
            );

            await new Promise(resolve =>
                setTimeout(resolve, 5),
            );

            active -= 1;

            return pngResponse();
        });

        const assets = Array.from(
            { length: 9 },
            (_, index) => asset(index + 1),
        );

        const sources =
            await loadVerifiedReviewImageBatch(
                assets,
                {
                    signal:
                        new AbortController().signal,
                },
            );

        expect(sources.size).toBe(9);

        expect(highestActive)
            .toBeLessThanOrEqual(
                MAX_CONCURRENT_REVIEW_IMAGES,
            );

        expect(fetchMock)
            .toHaveBeenCalledTimes(9);

        revokeReviewImageSources(sources);

        expect(revokeObjectUrlMock)
            .toHaveBeenCalledTimes(9);
    });

    it("routes each image through the shared Review read coordinator", async () => {
        const runReviewRead = vi.fn(
            <T,>(operation: () => Promise<T>) =>
                operation(),
        );

        fetchMock.mockImplementation(
            async () => pngResponse(),
        );

        const sources =
            await loadVerifiedReviewImageBatch(
                [asset(1), asset(2)],
                {
                    signal:
                        new AbortController().signal,
                    runReviewRead: runReviewRead as import("../app/review/reviewRead").ReviewRead,
                },
            );

        expect(runReviewRead)
            .toHaveBeenCalledTimes(2);

        expect(sources.size).toBe(2);

        revokeReviewImageSources(sources);
    });

    it("cancels a batch while the shared coordinator is waiting for recovery", async () => {
        const controller =
            new AbortController();

        const runReviewRead = <T,>(
            _operation: () => Promise<T>,
        ) => new Promise<T>(() => {});

        const request =
            loadVerifiedReviewImageBatch(
                [asset()],
                {
                    signal: controller.signal,
                    runReviewRead,
                },
            );

        controller.abort();

        await expect(request)
            .rejects.toMatchObject({
                name: "AbortError",
            });
    });

    it("releases all completed image sources when another asset fails", async () => {
        const sourcesCreated: string[] = [];

        createObjectUrlMock.mockImplementation(
            () => {
                const url =
                    `blob:created-${sourcesCreated.length + 1}`;

                sourcesCreated.push(url);

                return url;
            },
        );

        fetchMock.mockImplementation(
            async input => {
                if (
                    String(input).endsWith(
                        "image-2.png",
                    )
                ) {
                    await new Promise(resolve =>
                        setTimeout(resolve, 20),
                    );

                    return new Response(
                        "invalid preview",
                        {
                            headers: {
                                "Content-Type": "image/png",
                            },
                        },
                    );
                }

                return pngResponse();
            },
        );

        await expect(
            loadVerifiedReviewImageBatch(
                [asset(1), asset(2)],
                {
                    signal:
                        new AbortController().signal,
                },
            ),
        ).rejects.toBeInstanceOf(
            ReviewContentIntegrityError,
        );

        expect(
            sourcesCreated.length,
        ).toBeGreaterThan(0);

        for (const source of sourcesCreated) {
            expect(revokeObjectUrlMock)
                .toHaveBeenCalledWith(source);
        }
    });
});

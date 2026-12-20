// @vitest-environment jsdom

import {
    act,
    cleanup,
    renderHook,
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

import {
    collectReviewImageAssets,
    loadVerifiedReviewImageBatch,
    revokeReviewImageSources,
    reviewImageAssetKey,
} from "../app/review/reviewImageAssets";

import {
    directReviewRead,
} from "../app/review/reviewRead";

import {
    useReviewImageAssets,
    REVIEW_IMAGE_RENDER_TIMEOUT_MS,
} from "../app/review/useReviewImageAssets";

import type {
    ReviewPageData,
} from "../app/review/types";

vi.mock(
    "../app/review/reviewImageAssets",
    async importOriginal => {
        const actual = await importOriginal<
            typeof import("../app/review/reviewImageAssets")
        >();

        return {
            ...actual,
            loadVerifiedReviewImageBatch: vi.fn(),
            revokeReviewImageSources: vi.fn(),
        };
    },
);

const loadBatch =
    vi.mocked(loadVerifiedReviewImageBatch);

const revokeSources =
    vi.mocked(revokeReviewImageSources);

function makePage(
    pageNumber: number,
    imageIds: string[] = [],
): ReviewPageData {
    return {
        pageNumber,
        textItems: [],
        tables: [],
        images: imageIds.map(imageId => ({
            imageId,
            imageRecordId: null,
            imageUrl:
                `/documents/document-123/images/${imageId}.png`,
            alt: null,
            bbox: {
                x0: 0,
                y0: 0,
                x1: 300,
                y1: 150,
            },
        })),
    };
}

function makeSources(
    pageNumber: number,
    imageIds: string[],
) {
    return new Map(
        imageIds.map(imageId => [
            reviewImageAssetKey(pageNumber, imageId),
            `blob:verified-${imageId}`,
        ]),
    );
}

function options(
    pages: ReviewPageData[],
    onIntegrityFailure = vi.fn(),
) {
    return {
        documentId: "document-123",
        batchKey: String(pages[0]?.pageNumber ?? 1),
        pages,
        enabled: true,
        renderingEnabled: true,
        runReviewRead: directReviewRead,
        onIntegrityFailure,
    };
}

beforeEach(() => {
    loadBatch.mockReset();
    revokeSources.mockReset();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("Review image asset lifecycle", () => {
    it("makes a text-only batch ready without image rendering", async () => {
        loadBatch.mockResolvedValue(new Map());

        const { result } = renderHook(() =>
            useReviewImageAssets(
                textOnlyOptions,
            ),
        );

        await waitFor(() => {
            expect(result.current.isReady).toBe(true);
        });

        expect(result.current.isLoading).toBe(false);

        expect(loadBatch).toHaveBeenCalledWith(
            [],
            expect.objectContaining({
                signal: expect.any(AbortSignal),
            }),
        );
    });

    it("requires every verified image to actually render", async () => {
        const pages = [
            makePage(1, ["image-1", "image-2"]),
        ];

        const settings = options(pages);

        const sources = makeSources(
            1,
            ["image-1", "image-2"],
        );

        loadBatch.mockResolvedValue(sources);

        const { result } = renderHook(() =>
            useReviewImageAssets(settings),
        );

        await waitFor(() => {
            expect(result.current.context).not.toBeNull();
        });

        expect(result.current.isReady).toBe(false);
        expect(result.current.isLoading).toBe(true);

        expect(loadBatch).toHaveBeenCalledWith(
            collectReviewImageAssets(
                "document-123",
                pages,
            ),
            expect.any(Object),
        );

        act(() => {
            result.current.context!.reportRendered(
                1,
                "image-1",
                "blob:wrong-source",
            );
        });

        expect(result.current.isReady).toBe(false);

        act(() => {
            result.current.context!.reportRendered(
                1,
                "image-1",
                "blob:verified-image-1",
            );
        });

        expect(result.current.isReady).toBe(false);

        act(() => {
            result.current.context!.reportRendered(
                1,
                "image-2",
                "blob:verified-image-2",
            );
        });

        expect(result.current.isReady).toBe(true);
        expect(result.current.isLoading).toBe(false);
    });

    it("reports rendering failures from verified images", async () => {
        const onIntegrityFailure = vi.fn();

        const settings = options(
            [makePage(1, ["image-1"])],
            onIntegrityFailure,
        );

        loadBatch.mockResolvedValue(
            makeSources(1, ["image-1"]),
        );

        const { result } = renderHook(() =>
            useReviewImageAssets(settings),
        );

        await waitFor(() => {
            expect(result.current.context).not.toBeNull();
        });

        act(() => {
            result.current.context!.reportFailure(
                1,
                "image-1",
                "blob:verified-image-1",
            );
        });

        expect(onIntegrityFailure)
            .toHaveBeenCalledTimes(1);

        expect(result.current.isReady).toBe(false);
    });

    it("rejects a partial verified asset result", async () => {
        const onIntegrityFailure = vi.fn();

        const settings = options(
            [makePage(1, ["image-1", "image-2"])],
            onIntegrityFailure,
        );

        loadBatch.mockResolvedValue(
            makeSources(1, ["image-1"]),
        );

        const { result } = renderHook(() =>
            useReviewImageAssets(settings),
        );

        await waitFor(() => {
            expect(onIntegrityFailure)
                .toHaveBeenCalledTimes(1);
        });

        expect(result.current.isReady).toBe(false);
        expect(result.current.context).toBeNull();
    });

    it("releases the previous batch and ignores stale image events", async () => {
        const onIntegrityFailure = vi.fn();

        const first = options(
            [makePage(1, ["image-1"])],
            onIntegrityFailure,
        );

        const second = options(
            [makePage(51, ["image-51"])],
            onIntegrityFailure,
        );

        const firstSources =
            makeSources(1, ["image-1"]);

        const secondSources =
            makeSources(51, ["image-51"]);

        loadBatch
            .mockResolvedValueOnce(firstSources)
            .mockResolvedValueOnce(secondSources);

        const {
            result,
            rerender,
            unmount,
        } = renderHook(
            settings => useReviewImageAssets(settings),
            { initialProps: first },
        );

        await waitFor(() => {
            expect(result.current.context).not.toBeNull();
        });

        const oldContext = result.current.context!;

        rerender(second);

        await waitFor(() => {
            expect(result.current.context?.sources)
                .toBe(secondSources);
        });

        expect(revokeSources)
            .toHaveBeenCalledWith(firstSources);

        act(() => {
            oldContext.reportFailure(
                1,
                "image-1",
                "blob:verified-image-1",
            );

            oldContext.reportRendered(
                1,
                "image-1",
                "blob:verified-image-1",
            );
        });

        expect(onIntegrityFailure)
            .not.toHaveBeenCalled();

        expect(result.current.isReady).toBe(false);

        act(() => {
            result.current.context!.reportRendered(
                51,
                "image-51",
                "blob:verified-image-51",
            );
        });

        expect(result.current.isReady).toBe(true);

        unmount();

        expect(revokeSources)
            .toHaveBeenCalledWith(secondSources);
    });

    it("aborts previous requests and releases late results", async () => {
        const firstSources =
            makeSources(1, ["image-1"]);

        let resolveFirst:
            (value: typeof firstSources) => void;

        const firstRequest =
            new Promise<typeof firstSources>(resolve => {
                resolveFirst = resolve;
            });

        loadBatch
            .mockReturnValueOnce(firstRequest)
            .mockResolvedValueOnce(new Map());

        const failure = vi.fn();

        const first = options(
            [makePage(1, ["image-1"])],
            failure,
        );

        const second = options(
            [makePage(51)],
            failure,
        );

        const { result, rerender } = renderHook(
            settings => useReviewImageAssets(settings),
            { initialProps: first },
        );

        const firstSignal =
            loadBatch.mock.calls[0][1].signal;

        rerender(second);

        expect(firstSignal.aborted).toBe(true);

        await act(async () => {
            resolveFirst!(firstSources);
        });

        await waitFor(() => {
            expect(result.current.isReady).toBe(true);
        });

        expect(revokeSources)
            .toHaveBeenCalledWith(firstSources);

        expect(failure).not.toHaveBeenCalled();
    });

    it("reports required images that never render", async () => {
        vi.useFakeTimers();

        vi.spyOn(
            document,
            "visibilityState",
            "get",
        ).mockReturnValue("visible");

        const onIntegrityFailure = vi.fn();

        const settings = options(
            [makePage(1, ["image-1"])],
            onIntegrityFailure,
        );

        loadBatch.mockResolvedValue(
            makeSources(1, ["image-1"]),
        );

        const { result } = renderHook(() =>
            useReviewImageAssets(settings),
        );

        await act(async () => {});

        expect(result.current.context).not.toBeNull();

        act(() => {
            vi.advanceTimersByTime(
                REVIEW_IMAGE_RENDER_TIMEOUT_MS,
            );
        });

        expect(onIntegrityFailure)
            .toHaveBeenCalledTimes(1);
    });

    it("does not treat a background tab as a rendering failure", async () => {
        vi.useFakeTimers();

        const visibility = vi.spyOn(
            document,
            "visibilityState",
            "get",
        ).mockReturnValue("hidden");

        const onIntegrityFailure = vi.fn();

        const settings = options(
            [makePage(1, ["image-1"])],
            onIntegrityFailure,
        );

        loadBatch.mockResolvedValue(
            makeSources(1, ["image-1"]),
        );

        const { result } = renderHook(() =>
            useReviewImageAssets(settings),
        );

        await act(async () => {});

        act(() => {
            vi.advanceTimersByTime(
                REVIEW_IMAGE_RENDER_TIMEOUT_MS * 5,
            );
        });

        expect(onIntegrityFailure)
            .not.toHaveBeenCalled();

        visibility.mockReturnValue("visible");

        act(() => {
            document.dispatchEvent(
                new Event("visibilitychange"),
            );

            result.current.context!.reportRendered(
                1,
                "image-1",
                "blob:verified-image-1",
            );
        });

        expect(result.current.isReady).toBe(true);

        act(() => {
            vi.advanceTimersByTime(
                REVIEW_IMAGE_RENDER_TIMEOUT_MS,
            );
        });

        expect(onIntegrityFailure)
            .not.toHaveBeenCalled();
    });
});

const textOnlyOptions = options([makePage(1)]);

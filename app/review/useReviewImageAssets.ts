import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    isReviewContentIntegrityError,
} from "../lib/documentFailures";

import {
    collectReviewImageAssets,
    loadVerifiedReviewImageBatch,
    reviewImageAssetKey,
    revokeReviewImageSources,
    type VerifiedImageSources,
} from "./reviewImageAssets";

import type {
    ReviewImageAssetsContextValue,
} from "./reviewImageAssetsContext";

import type { ReviewRead } from "./reviewRead";
import type { ReviewPageData } from "./types";

export const REVIEW_IMAGE_RENDER_TIMEOUT_MS = 30_000;

type BatchRequest = {
    documentId: string;
    batchKey: string;
    pages: ReviewPageData[];
};

type LoadedBatch = {
    request: BatchRequest;
    sources: VerifiedImageSources;
    rendered: ReadonlySet<string>;
};

type FailedBatch = {
    request: BatchRequest;
    message: string;
};

type UseReviewImageAssetsOptions = {
    documentId: string | null;
    batchKey: string;
    pages: ReviewPageData[];
    enabled: boolean;
    renderingEnabled: boolean;
    runReviewRead: ReviewRead;
    onIntegrityFailure: () => void;
};

export function useReviewImageAssets({
    documentId,
    batchKey,
    pages,
    enabled,
    renderingEnabled,
    runReviewRead,
    onIntegrityFailure,
}: UseReviewImageAssetsOptions) {
    const request = useMemo<BatchRequest | null>(() => {
        if (!enabled || !documentId) {
            return null;
        }

        return {
            documentId,
            batchKey,
            pages,
        };
    }, [
        documentId,
        batchKey,
        pages,
        enabled,
    ]);

    const activeRequestRef =
        useRef<BatchRequest | null>(null);

    const activeSourcesRef =
        useRef<VerifiedImageSources | null>(null);

    const [loaded, setLoaded] =
        useState<LoadedBatch | null>(null);

    const [failure, setFailure] =
        useState<FailedBatch | null>(null);

    useLayoutEffect(() => {
        activeRequestRef.current = request;

        return () => {
            if (activeRequestRef.current === request) {
                activeRequestRef.current = null;
            }
        };
    }, [request]);

    useEffect(() => {
        if (!request) {
            return;
        }

        const controller = new AbortController();

        let ownedSources:
            VerifiedImageSources | null = null;

        function isCurrentRequest(): boolean {
            return (
                !controller.signal.aborted &&
                activeRequestRef.current === request
            );
        }

        async function loadImages() {
            try {
                const assets = collectReviewImageAssets(
                    request!.documentId,
                    request!.pages,
                );

                const sources =
                    await loadVerifiedReviewImageBatch(
                        assets,
                        {
                            signal: controller.signal,
                            runReviewRead,
                        },
                    );

                if (!isCurrentRequest()) {
                    revokeReviewImageSources(sources);
                    return;
                }

                ownedSources = sources;

                // Do not trust a partial result, even if
                // an asset loader resolves successfully.
                if (
                    sources.size !== assets.length ||
                    assets.some(asset =>
                        !sources.get(
                            reviewImageAssetKey(
                                asset.pageNumber,
                                asset.imageId,
                            ),
                        ),
                    )
                ) {
                    onIntegrityFailure();
                    return;
                }

                activeSourcesRef.current = sources;

                setLoaded({
                    request: request!,
                    sources,
                    rendered: new Set<string>(),
                });
            } catch (cause) {
                if (!isCurrentRequest()) {
                    return;
                }

                if (
                    isReviewContentIntegrityError(cause)
                ) {
                    onIntegrityFailure();
                    return;
                }

                // The connection coordinator owns retryable
                // failures and authentication/expiry handling.
                // Keep Review blocked for any rejected read.
                setFailure({
                    request: request!,
                    message: "Unable to load image previews.",
                });
            }
        }

        void loadImages();

        return () => {
            controller.abort();

            if (
                activeSourcesRef.current === ownedSources
            ) {
                activeSourcesRef.current = null;
            }

            if (ownedSources !== null) {
                revokeReviewImageSources(ownedSources);
            }
        };
    }, [
        request,
        runReviewRead,
        onIntegrityFailure,
    ]);

    const current =
        request !== null &&
        loaded?.request === request
            ? loaded
            : null;

    const error =
        request !== null &&
        failure?.request === request
            ? failure.message
            : null;

    const sources = current?.sources ?? null;

    const isReady = (
        request !== null &&
        current !== null &&
        error === null &&
        current.rendered.size === current.sources.size
    );

    const isLoading = (
        request !== null &&
        !isReady &&
        error === null
    );

    const context = useMemo<
        ReviewImageAssetsContextValue | null
    >(() => {
        if (!request || !sources) {
            return null;
        }

        function matchesCurrentImage(
            pageNumber: number,
            imageId: string,
            source: string,
        ): boolean {
            return (
                activeRequestRef.current === request &&
                activeSourcesRef.current === sources &&
                sources!.get(
                    reviewImageAssetKey(
                        pageNumber,
                        imageId,
                    ),
                ) === source
            );
        }

        return {
            sources,

            reportRendered(
                pageNumber,
                imageId,
                source,
            ) {
                if (
                    !matchesCurrentImage(
                        pageNumber,
                        imageId,
                        source,
                    )
                ) {
                    return;
                }

                const key = reviewImageAssetKey(
                    pageNumber,
                    imageId,
                );

                setLoaded(previous => {
                    if (
                        !previous ||
                        previous.request !== request ||
                        previous.sources !== sources ||
                        previous.rendered.has(key)
                    ) {
                        return previous;
                    }

                    return {
                        ...previous,
                        rendered: new Set([
                            ...previous.rendered,
                            key,
                        ]),
                    };
                });
            },

            reportFailure(
                pageNumber,
                imageId,
                source,
            ) {
                if (
                    matchesCurrentImage(
                        pageNumber,
                        imageId,
                        source,
                    )
                ) {
                    onIntegrityFailure();
                }
            },
        };
    }, [
        request,
        sources,
        onIntegrityFailure,
    ]);

    useEffect(() => {
        if (
            !request ||
            !sources ||
            !renderingEnabled ||
            isReady ||
            error
        ) {
            return;
        }

        let timeout:
            ReturnType<typeof setTimeout> | null = null;

        function clearRenderTimeout() {
            if (timeout !== null) {
                clearTimeout(timeout);
                timeout = null;
            }
        }

        function scheduleRenderTimeout() {
            clearRenderTimeout();

            // Background-tab throttling must not be
            // mistaken for corrupted Review content.
            if (document.visibilityState !== "visible") {
                return;
            }

            timeout = setTimeout(() => {
                if (
                    activeRequestRef.current === request &&
                    activeSourcesRef.current === sources &&
                    document.visibilityState === "visible"
                ) {
                    onIntegrityFailure();
                }
            }, REVIEW_IMAGE_RENDER_TIMEOUT_MS);
        }

        scheduleRenderTimeout();

        document.addEventListener(
            "visibilitychange",
            scheduleRenderTimeout,
        );

        return () => {
            clearRenderTimeout();

            document.removeEventListener(
                "visibilitychange",
                scheduleRenderTimeout,
            );
        };
    }, [
        request,
        sources,
        renderingEnabled,
        isReady,
        error,
        onIntegrityFailure,
    ]);

    return {
        context,
        isReady,
        isLoading,
        error,
    };
}

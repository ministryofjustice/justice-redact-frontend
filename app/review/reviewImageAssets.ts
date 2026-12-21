import {
    ApiError,
    fetchResponse,
} from "../lib/api";

import {
    ReviewContentIntegrityError,
} from "../lib/documentFailures";

import {
    directReviewRead,
    type ReviewRead,
} from "./reviewRead";

import type {
    ReviewPageData,
} from "./types";


export const MAX_CONCURRENT_REVIEW_IMAGES = 4;

const IMAGE_REQUEST_TIMEOUT_MS = 30_000;
const IMAGE_DECODE_TIMEOUT_MS = 30_000;

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const IMAGE_ID_PATTERN =
    /^[A-Za-z0-9_-]{1,128}$/;

const PNG_SIGNATURE = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47,
    0x0d, 0x0a, 0x1a, 0x0a,
]);

const PNG_END = new Uint8Array([
    0x00, 0x00, 0x00, 0x00,
    0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
]);


export type ReviewImageAsset = {
    documentId: string;
    pageNumber: number;
    imageId: string;
    imageUrl: string;
    previewSha256?: string;
};


export type VerifiedImageSources =
    ReadonlyMap<string, string>;


export function reviewImageAssetKey(
    pageNumber: number,
    imageId: string,
): string {
    return `${pageNumber}:${imageId}`;
}


function abortError(): DOMException {
    return new DOMException(
        "Review image loading cancelled.",
        "AbortError",
    );
}


function requireActive(
    signal: AbortSignal,
): void {
    if (signal.aborted) {
        throw abortError();
    }
}


function requireIntegrity(
    condition: unknown,
): asserts condition {
    if (!condition) {
        throw new ReviewContentIntegrityError();
    }
}


function validateAsset(
    asset: ReviewImageAsset,
): void {
    requireIntegrity(
        Number.isSafeInteger(asset.pageNumber) &&
        asset.pageNumber > 0 &&
        IMAGE_ID_PATTERN.test(asset.imageId),
    );

    requireIntegrity(
        asset.imageUrl === (
            `/documents/${asset.documentId}` +
            `/images/${asset.imageId}.png`
        ),
    );

    if (asset.previewSha256 !== undefined) {
        requireIntegrity(
            SHA256_PATTERN.test(asset.previewSha256),
        );
    }
}


export function collectReviewImageAssets(
    documentId: string,
    pages: ReviewPageData[],
): ReviewImageAsset[] {
    const assets: ReviewImageAsset[] = [];

    const imageIds = new Set<string>();

    for (const page of pages) {
        for (const image of page.images) {
            requireIntegrity(
                typeof image.imageUrl === "string" &&
                !imageIds.has(image.imageId),
            );

            const asset: ReviewImageAsset = {
                documentId,
                pageNumber: page.pageNumber,
                imageId: image.imageId,
                imageUrl: image.imageUrl,
                previewSha256: image.previewSha256,
            };

            validateAsset(asset);

            imageIds.add(image.imageId);
            assets.push(asset);
        }
    }

    return assets;
}


function validatePngBytes(
    buffer: ArrayBuffer,
): void {
    const bytes = new Uint8Array(buffer);

    requireIntegrity(
        bytes.length >
            PNG_SIGNATURE.length + PNG_END.length,
    );

    requireIntegrity(
        PNG_SIGNATURE.every(
            (byte, index) =>
                bytes[index] === byte,
        ),
    );

    const endStart =
        bytes.length - PNG_END.length;

    requireIntegrity(
        PNG_END.every(
            (byte, index) =>
                bytes[endStart + index] === byte,
        ),
    );
}


async function verifyImageChecksum(
    buffer: ArrayBuffer,
    expectedSha256: string | undefined,
): Promise<void> {
    // Previously processed documents have no expected
    // checksum. They still require PNG and decode validation.
    if (expectedSha256 === undefined) {
        return;
    }

    requireIntegrity(
        SHA256_PATTERN.test(expectedSha256) &&
        Boolean(globalThis.crypto?.subtle),
    );

    let digest: ArrayBuffer;

    try {
        digest = await globalThis.crypto.subtle.digest(
            "SHA-256",
            buffer,
        );
    } catch {
        // Do not expose an image whose integrity could not
        // be established.
        throw new ReviewContentIntegrityError();
    }

    const actualSha256 =
        Array.from(new Uint8Array(digest))
            .map(byte =>
                byte.toString(16).padStart(2, "0"),
            )
            .join("");

    requireIntegrity(
        actualSha256 === expectedSha256,
    );
}


function decodeObjectUrl(
    objectUrl: string,
    signal: AbortSignal,
): Promise<void> {
    requireActive(signal);

    return new Promise<void>((resolve, reject) => {
        const image = new Image();

        let finished = false;

        function cleanup() {
            clearTimeout(timeout);
            signal.removeEventListener("abort", onAbort);
            image.onload = null;
            image.onerror = null;
        }

        function finish(error?: unknown) {
            if (finished) {
                return;
            }

            finished = true;
            cleanup();

            if (error !== undefined) {
                image.src = "";
                reject(error);
                return;
            }

            resolve();
        }

        function verifyDimensions() {
            if (signal.aborted) {
                finish(abortError());
                return;
            }

            if (
                image.naturalWidth <= 0 ||
                image.naturalHeight <= 0
            ) {
                finish(
                    new ReviewContentIntegrityError(),
                );

                return;
            }

            finish();
        }

        function onAbort() {
            finish(abortError());
        }

        const timeout = setTimeout(
            () => finish(
                new ReviewContentIntegrityError(),
            ),
            IMAGE_DECODE_TIMEOUT_MS,
        );

        signal.addEventListener(
            "abort",
            onAbort,
            { once: true },
        );

        image.onerror = () => {
            finish(
                new ReviewContentIntegrityError(),
            );
        };

        image.onload = () => {
            if (typeof image.decode !== "function") {
                verifyDimensions();
                return;
            }

            void image.decode().then(
                verifyDimensions,
                () => finish(
                    new ReviewContentIntegrityError(),
                ),
            );
        };

        if (signal.aborted) {
            onAbort();
            return;
        }

        image.src = objectUrl;
    });
}


function temporaryImageReadError(): ApiError {
    return new ApiError(
        "The image preview is temporarily unavailable.",
        null,
        true,
    );
}


/**
 * Retrieve and verify a single preview.
 *
 * The returned object URL belongs to the caller, which must
 * revoke it when the image is no longer needed.
 */
export async function loadVerifiedReviewImage(
    asset: ReviewImageAsset,
    signal: AbortSignal,
): Promise<string> {
    requireActive(signal);
    validateAsset(asset);

    const deadline =
        AbortSignal.timeout(
            IMAGE_REQUEST_TIMEOUT_MS,
        );

    const requestSignal =
        AbortSignal.any([
            signal,
            deadline,
        ]);

    let response: Response;

    try {
        response = await fetchResponse(
            `${process.env.NEXT_PUBLIC_API_BASE_URL ?? ""}` +
                asset.imageUrl,
            {
                cache: "no-store",
                headers: {
                    Accept: "image/png",
                },
                signal: requestSignal,
            },
        );
    } catch (error) {
        requireActive(signal);

        if (deadline.aborted) {
            throw temporaryImageReadError();
        }

        // Historical endpoints may report a missing image
        // as an ordinary 404 instead of an integrity code.
        if (
            error instanceof ApiError &&
            error.status === 404
        ) {
            throw new ReviewContentIntegrityError();
        }

        throw error;
    }

    requireActive(signal);

    const contentType =
        response.headers.get("content-type")
            ?.split(";")[0]
            .trim()
            .toLowerCase();

    requireIntegrity(
        contentType === "image/png",
    );

    let bytes: ArrayBuffer;

    try {
        bytes = await response.arrayBuffer();
    } catch {
        requireActive(signal);

        throw temporaryImageReadError();
    }

    requireActive(signal);

    validatePngBytes(bytes);

    await verifyImageChecksum(
        bytes,
        asset.previewSha256,
    );

    requireActive(signal);

    const objectUrl = URL.createObjectURL(
        new Blob(
            [bytes],
            { type: "image/png" },
        ),
    );

    try {
        await decodeObjectUrl(
            objectUrl,
            signal,
        );

        requireActive(signal);

        return objectUrl;
    } catch (error) {
        URL.revokeObjectURL(objectUrl);

        requireActive(signal);

        if (
            error instanceof ReviewContentIntegrityError
        ) {
            throw error;
        }

        throw new ReviewContentIntegrityError();
    }
}


export function revokeReviewImageSources(
    sources: VerifiedImageSources,
): void {
    for (const url of new Set(sources.values())) {
        URL.revokeObjectURL(url);
    }
}


/**
 * Stop awaiting an operation when its batch is cancelled.
 *
 * The underlying Review coordinator may still be recovering
 * a pending read. Its operation receives the same cancelled
 * signal and will not perform another image fetch.
 */
function waitForActiveOperation<T>(
    operation: Promise<T>,
    signal: AbortSignal,
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        function cleanup() {
            signal.removeEventListener(
                "abort",
                onAbort,
            );
        }

        function onAbort() {
            cleanup();
            reject(abortError());
        }

        signal.addEventListener(
            "abort",
            onAbort,
            { once: true },
        );

        void operation.then(
            result => {
                cleanup();

                if (signal.aborted) {
                    reject(abortError());
                    return;
                }

                resolve(result);
            },
            error => {
                cleanup();
                reject(error);
            },
        );

        if (signal.aborted) {
            onAbort();
        }
    });
}


/**
 * Verify only the images belonging to a requested Review
 * batch, with bounded concurrency.
 *
 * Each image read participates in the existing Review
 * connection-recovery coordinator.
 */
export async function loadVerifiedReviewImageBatch(
    assets: ReviewImageAsset[],
    {
        signal,
        runReviewRead = directReviewRead,
    }: {
        signal: AbortSignal;
        runReviewRead?: ReviewRead;
    },
): Promise<VerifiedImageSources> {
    requireActive(signal);

    const controller = new AbortController();

    const batchSignal =
        AbortSignal.any([
            signal,
            controller.signal,
        ]);

    const sources =
        new Map<string, string>();

    let nextIndex = 0;

    async function worker(): Promise<void> {
        while (true) {
            requireActive(batchSignal);

            const index = nextIndex++;

            if (index >= assets.length) {
                return;
            }

            const asset = assets[index];

            const key = reviewImageAssetKey(
                asset.pageNumber,
                asset.imageId,
            );

            await waitForActiveOperation(
                runReviewRead(async () => {
                    requireActive(batchSignal);

                    const source =
                        await loadVerifiedReviewImage(
                            asset,
                            batchSignal,
                        );

                    if (batchSignal.aborted) {
                        URL.revokeObjectURL(source);
                        throw abortError();
                    }

                    // Register ownership before handing the
                    // result back to the coordinator.
                    sources.set(key, source);
                }),
                batchSignal,
            );
        }
    }

    try {
        const workerCount = Math.min(
            MAX_CONCURRENT_REVIEW_IMAGES,
            assets.length,
        );

        await Promise.all(
            Array.from(
                { length: workerCount },
                () => worker(),
            ),
        );

        requireActive(batchSignal);

        return sources;
    } catch (error) {
        controller.abort();

        revokeReviewImageSources(sources);
        sources.clear();

        throw error;
    }
}

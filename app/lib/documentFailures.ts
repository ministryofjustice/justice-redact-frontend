import { ApiError } from "./api";

export const UNSUPPORTED_PDF_CONTENT =
    "UNSUPPORTED_PDF_CONTENT";

export const REVIEW_CONTENT_INCOMPLETE =
    "REVIEW_CONTENT_INCOMPLETE";

export type DocumentIntegrityErrorVariant =
    | "unsupported-pdf-content"
    | "review-content-incomplete";

export type ProcessingErrorVariant =
    | DocumentIntegrityErrorVariant
    | 500;

export class ReviewContentIntegrityError extends Error {
    readonly code = REVIEW_CONTENT_INCOMPLETE;

    constructor() {
        super("Review content is incomplete or invalid.");
        this.name = "ReviewContentIntegrityError";
    }
}

export function getProcessingErrorVariant(
    failureCode: unknown,
): ProcessingErrorVariant {
    switch (failureCode) {
        case UNSUPPORTED_PDF_CONTENT:
            return "unsupported-pdf-content";

        case REVIEW_CONTENT_INCOMPLETE:
            return "review-content-incomplete";

        default:
            return 500;
    }
}

export function isReviewContentIntegrityError(
    error: unknown,
): boolean {
    return (
        error instanceof ReviewContentIntegrityError ||
        (
            error instanceof ApiError &&
            error.status === 409 &&
            error.code === REVIEW_CONTENT_INCOMPLETE
        )
    );
}

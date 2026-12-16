import {
    useLayoutEffect,
    useRef,
    type MouseEvent,
} from "react";

import type { PageStatus } from "../types";

type ReviewPageHeaderProps = {
    pageNumber: number;
    pageStatus?: PageStatus;
    isPreviewMode: boolean;
    onExempt: (pageNumber: number) => void;
    onDelete: (pageNumber: number) => void;
    onRestore: (pageNumber: number) => void;
};

export default function ReviewPageHeader({
    pageNumber,
    pageStatus,
    isPreviewMode,
    onExempt,
    onDelete,
    onRestore,
}: ReviewPageHeaderProps) {
    const firstActionRef =
        useRef<HTMLButtonElement | null>(null);

    const pendingFocusRef = useRef<{
        origin: HTMLButtonElement;
        pageNumber: number;
        expectedStatus: PageStatus | undefined;
    } | null>(null);

    useLayoutEffect(() => {
        const pending = pendingFocusRef.current;

        if (!pending) {
            return;
        }

        pendingFocusRef.current = null;

        if (
            isPreviewMode ||
            pending.pageNumber !== pageNumber ||
            pending.expectedStatus !== pageStatus
        ) {
            return;
        }

        const target = firstActionRef.current;

        if (
            !target ||
            !target.isConnected ||
            target.disabled ||
            target.closest("[inert]") ||
            document.querySelector(
                '[role="dialog"][aria-modal="true"]',
            )
        ) {
            return;
        }

        const activeElement = document.activeElement;

        if (
            activeElement === pending.origin ||
            activeElement === document.body
        ) {
            target.focus({ preventScroll: true });
        }
    }, [pageNumber, pageStatus, isPreviewMode]);

    function handlePageAction(
        event: MouseEvent<HTMLButtonElement>,
        expectedStatus: PageStatus | undefined,
        action: (pageNumber: number) => void,
    ) {
        if (isPreviewMode) {
            return;
        }

        const origin = event.currentTarget;

        pendingFocusRef.current =
            document.activeElement === origin
                ? {
                    origin,
                    pageNumber,
                    expectedStatus,
                }
                : null;

        action(pageNumber);
    }

    return (
        <>
            <div className="jr-review-page__header">
                <div className="jr-review-page__header-content">
                    <h2
                        className="govuk-heading-m govuk-!-margin-bottom-0"
                        id={`review-page-${pageNumber}-heading`}
                    >
                        Page {pageNumber}
                    </h2>

                    {pageStatus && (
                        <strong
                            className={`govuk-tag ${pageStatus === "deleted"
                                ? "govuk-tag--red"
                                : "govuk-tag--yellow"
                                }`}
                        >
                            {pageStatus === "deleted" ? "Deleted" : "Exempted"}
                        </strong>
                    )}
                </div>
            </div>

            <div
                className="moj-button-group jr-review-page__actions"
                inert={isPreviewMode ? true : undefined}
                style={{
                    visibility: isPreviewMode
                        ? "hidden"
                        : undefined,
                }}
            >
                {pageStatus ? (
                    <button
                        type="button"
                        className="govuk-button govuk-button--secondary"
                        data-module="govuk-button"
                        ref={firstActionRef}
                        onClick={(event) => handlePageAction(
                            event,
                            undefined,
                            onRestore,
                        )}
                    >
                        Restore page {pageNumber}
                    </button>
                ) : (
                    <>
                        <button
                            type="button"
                            className="govuk-button govuk-button--secondary"
                            data-module="govuk-button"
                            ref={firstActionRef}
                            onClick={(event) => handlePageAction(
                                event,
                                "exempted",
                                onExempt,
                            )}
                        >
                            Exempt page {pageNumber}
                        </button>

                        <button
                            type="button"
                            className="govuk-button govuk-button--secondary"
                            data-module="govuk-button"
                            onClick={(event) => handlePageAction(
                                event,
                                "deleted",
                                onDelete,
                            )}
                        >
                            Delete page {pageNumber}
                        </button>
                    </>
                )}
            </div>
        </>
    );
}
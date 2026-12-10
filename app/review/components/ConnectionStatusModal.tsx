"use client";

import {
    useEffect,
    useId,
    useRef,
} from "react";

import Modal from "./Modal";

import {
    formatDocumentResumeExpiry,
    type ReviewConnectionState,
} from "../connectionStatus";

type ConnectionStatusModalProps = {
    connectionState: ReviewConnectionState;
    hasUnconfirmedDecisions: boolean;
    hasConfirmedSavedState?: boolean;
    resumeExpiresAt: string | null;
    onClose: () => void;
};

function ConnectionStatusIcon({
    isRestored,
}: {
    isRestored: boolean;
}) {
    return (
        <svg
            className="jr-connection-status__icon"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
        >
            {isRestored ? (
                <path
                    d="M3 12l6 6L21 5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                />
            ) : (
                <>
                    <circle
                        cx="12"
                        cy="12"
                        r="11"
                        fill="currentColor"
                    />
                    <path
                        d="M8 8l8 8M16 8l-8 8"
                        stroke="#ffffff"
                        strokeWidth="2"
                    />
                </>
            )}
        </svg>
    );
}

export default function ConnectionStatusModal({
    connectionState,
    hasUnconfirmedDecisions,
    hasConfirmedSavedState = true,
    resumeExpiresAt,
    onClose,
}: ConnectionStatusModalProps) {
    const headingId = useId();

    const headingRef = useRef<HTMLHeadingElement>(null);
    const closeWindowRef = useRef<HTMLButtonElement>(null);

    const isOpen = connectionState !== "connected";
    const isRestored = connectionState === "restored";

    const title = isRestored
        ? "Your connection has been restored"
        : "There is a problem connecting to Justice Redact";

    const description = isRestored
        ? "You can close this window and continue using Justice Redact"
        : hasUnconfirmedDecisions
            ? "Your latest changes may not have been saved"
            : hasConfirmedSavedState
                ? "Your work has been saved"
                : "We could not check whether your work has been saved";

    const formattedExpiry =
        formatDocumentResumeExpiry(resumeExpiresAt);

    // The same dialog remains open during the transition
    // from interrupted to restored. Move focus deliberately
    // whenever its state changes.
    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            if (isRestored) {
                closeWindowRef.current?.focus();
            } else {
                headingRef.current?.focus();
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [isOpen, isRestored]);

    function handleClose() {
        if (isRestored) {
            onClose();
        }
    }

    return (
        <Modal
            isOpen={isOpen}
            title={title}
            variant="standard"
            onClose={handleClose}
            showCloseButton={isRestored}
            closeOnEscape={isRestored}
            closeOnBackdrop={false}
            renderTitle={false}
            ariaLabelledBy={headingId}
            initialFocusRef={headingRef}
            contentClassName="jr-connection-modal__content"
        >
            <div
                className={[
                    "jr-connection-status",
                    isRestored
                        ? "jr-connection-status--restored"
                        : "jr-connection-status--interrupted",
                ].join(" ")}
                aria-live="polite"
                aria-atomic="true"
            >
                <ConnectionStatusIcon
                    isRestored={isRestored}
                />

                <div className="jr-connection-status__message">
                    <h2
                        id={headingId}
                        ref={headingRef}
                        tabIndex={-1}
                        className="govuk-heading-s govuk-!-margin-bottom-1"
                    >
                        {title}
                    </h2>

                    <p className="govuk-body govuk-!-margin-bottom-0">
                        {description}
                    </p>
                </div>
            </div>

            {isRestored ? (
                <button
                    ref={closeWindowRef}
                    type="button"
                    className="govuk-button govuk-!-margin-bottom-0"
                    onClick={handleClose}
                >
                    Close window
                </button>
            ) : (
                <>
                    <p className="govuk-body">
                        We&apos;ll let you know when your connection
                        has been restored.
                    </p>

                    {hasUnconfirmedDecisions && (
                        <p className="govuk-body">
                            Keep this window open so we can save your
                            latest changes when your connection is
                            restored. If you leave now, you may lose
                            those changes.
                        </p>
                    )}

                    {formattedExpiry ? (
                        <p className="govuk-body govuk-!-margin-bottom-0">
                            If you do not want to wait, you can come
                            back to this file before{" "}
                            {formattedExpiry} using the link emailed
                            to you.
                        </p>
                    ) : (
                        <p className="govuk-body govuk-!-margin-bottom-0">
                            If you do not want to wait, you can come
                            back to this file using the link emailed to
                            you, provided it has not expired.
                        </p>
                    )}
                </>
            )}
        </Modal>
    );
}

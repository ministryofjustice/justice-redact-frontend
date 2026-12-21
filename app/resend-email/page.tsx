"use client";

import Link from "next/link";
import {
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { usePageTitle } from "../components/PageTitle";

import {
    isCohortAccessDenied,
    requestVerificationEmail,
} from "../lib/requestVerification";

import {
    clearVerificationEmail,
    getVerificationEmail,
    subscribeToVerificationEmail,
} from "../lib/verificationEmail";

export default function ResendEmailPage() {
    const router = useRouter();
    const isRedirectingToAccessDenied = useRef(false);

    const email = useSyncExternalStore<
        string | null | undefined
    >(
        subscribeToVerificationEmail,
        getVerificationEmail,
        // Browser verification storage has not yet been
        // read during server rendering and hydration.
        () => undefined,
    );

    const [isSubmitting, setIsSubmitting] =
        useState(false);
    const [hasServiceError, setHasServiceError] =
        useState(false);
    const errorSummaryRef =
        useRef<HTMLDivElement>(null);

    usePageTitle(
        "Check your email account",
        hasServiceError,
    );

    useEffect(() => {
        if (!hasServiceError) {
            return;
        }

        window.requestAnimationFrame(() => {
            errorSummaryRef.current?.focus();
        });
    }, [hasServiceError]);

    useEffect(() => {
        if (
            email !== undefined &&
            !email &&
            !isRedirectingToAccessDenied.current
        ) {
            router.replace("/");
        }
    }, [email, router]);

    async function handleResend() {
        if (!email || isSubmitting) {
            return;
        }

        setHasServiceError(false);
        setIsSubmitting(true);

        try {
            await requestVerificationEmail(email);

            router.replace("/check-email");
        } catch (error) {
            if (isCohortAccessDenied(error)) {
                isRedirectingToAccessDenied.current = true;
                clearVerificationEmail();
                router.replace("/access-denied");
                return;
            }

            setHasServiceError(true);
        } finally {
            setIsSubmitting(false);
        }
    }

    if (!email) {
        return null;
    }

    return (
        <div className="govuk-grid-row">
            <div className="govuk-grid-column-two-thirds">
                {hasServiceError && (
                    <div
                        ref={errorSummaryRef}
                        className="govuk-error-summary"
                        data-module="govuk-error-summary"
                        role="alert"
                        aria-labelledby="error-summary-title"
                        tabIndex={-1}
                    >
                        <h2
                            className="govuk-error-summary__title"
                            id="error-summary-title"
                        >
                            There is a problem
                        </h2>

                        <div className="govuk-error-summary__body">
                            <p className="govuk-body">
                                There is a problem sending
                                the confirmation email.
                                Try again later.
                            </p>
                        </div>
                    </div>
                )}

                <h1 className="govuk-heading-xl">
                    Check your email account
                </h1>

                <div className="govuk-inset-text">
                    You entered the email address:{" "}
                    <strong>{email}</strong>
                </div>

                <p className="govuk-body">
                    Before you resend the email, you need to:
                </p>

                <ol className="govuk-list govuk-list--number">
                    <li>
                        Check that you entered the email
                        address correctly. If it’s
                        incorrect,{" "}
                        <Link
                            href="/"
                            className="govuk-link"
                        >
                            enter a different email address
                        </Link>
                        .
                    </li>

                    <li>
                        Wait 5 minutes for the email to
                        arrive.
                    </li>

                    <li>
                        Look in your email account’s
                        junk or spam folder.
                    </li>
                </ol>

                <p className="govuk-body">
                    If you have not received a confirmation
                    email after step 3, you can resend it.
                </p>

                <button
                    type="button"
                    className="govuk-button"
                    data-module="govuk-button"
                    disabled={isSubmitting}
                    onClick={handleResend}
                >
                    Resend confirmation email
                </button>

                <p className="govuk-body">
                    If none of this works,{" "}
                    <Link
                        href="/contact"
                        className="govuk-link"
                    >
                        contact the Justice Redact team for help
                    </Link>
                    .
                </p>
            </div>
        </div>
    );
}

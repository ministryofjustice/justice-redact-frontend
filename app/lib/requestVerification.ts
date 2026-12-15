import { ApiError, fetchJson } from "./api";

const ACCESS_NOT_ENABLED_DETAIL =
    "You cannot use Justice Redact yet";

export function isCohortAccessDenied(
    error: unknown,
): boolean {
    return (
        error instanceof ApiError &&
        error.status === 403 &&
        error.message === ACCESS_NOT_ENABLED_DETAIL
    );
}

export async function requestVerificationEmail(
    email: string,
): Promise<void> {
    await fetchJson(
        `${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/request-verification`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ email }),
            redirectOnUnauthorized: false,
        },
    );
}

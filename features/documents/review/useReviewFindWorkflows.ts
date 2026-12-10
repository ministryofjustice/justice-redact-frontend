"use client";

import { useCallback, useRef, useState } from "react";

import {
    getCachedReviewSearchPages,
    loadReviewSearchPages,
} from "../../../app/review/reviewDataCache";

import type {
    ReviewPageData,
} from "../../../app/review/types";

import {
    directReviewRead,
    type ReviewRead,
} from "../../../app/review/reviewRead";

const alwaysAllowOpen = () => true;

export function useReviewFindWorkflows(
    documentId: string | null,
    canOpen: () => boolean = alwaysAllowOpen,
    runReviewRead: ReviewRead = directReviewRead,
) {
    const openGenerationRef = useRef(0);

    const [
        isFindAndRedactOpen,
        setIsFindAndRedactOpen,
    ] = useState(false);

    const [
        isFindAndPartiallyRedactOpen,
        setIsFindAndPartiallyRedactOpen,
    ] = useState(false);

    const [
        isFindAndDiscloseOpen,
        setIsFindAndDiscloseOpen,
    ] = useState(false);

    const [
        hasFindAndRedactError,
        setHasFindAndRedactError,
    ] = useState(false);

    const [
        hasFindAndPartiallyRedactError,
        setHasFindAndPartiallyRedactError,
    ] = useState(false);

    const [
        hasFindAndDiscloseError,
        setHasFindAndDiscloseError,
    ] = useState(false);

    const [
        searchPages,
        setSearchPages,
    ] = useState<ReviewPageData[] | null>(() => {
        if (!documentId) {
            return null;
        }

        return (
            getCachedReviewSearchPages(documentId) ?? null
        );
    });

    const [
        isSearchLoading,
        setIsSearchLoading,
    ] = useState(false);

    const [
        searchError,
        setSearchError,
    ] = useState<string | null>(null);

    const ensureSearchPages = useCallback(async () => {
        if (!documentId) {
            return null;
        }

        if (searchPages) {
            return searchPages;
        }

        try {
            setIsSearchLoading(true);
            setSearchError(null);

            const pages =
                await runReviewRead(
                    () => loadReviewSearchPages(documentId),
                );

            setSearchPages(pages);

            return pages;
        } catch (error) {
            setSearchError(
                error instanceof Error
                    ? error.message
                    : "Failed to load document search data.",
            );

            return null;
        } finally {
            setIsSearchLoading(false);
        }
    }, [documentId, searchPages, runReviewRead]);

    const openFindAndRedact = useCallback(async () => {
        if (!canOpen()) return;

        const generation = openGenerationRef.current;
        const pages = await ensureSearchPages();

        if (
            !pages ||
            generation !== openGenerationRef.current ||
            !canOpen()
        ) {
            return;
        }

        setIsFindAndPartiallyRedactOpen(false);
        setIsFindAndDiscloseOpen(false);
        setIsFindAndRedactOpen(true);
    }, [ensureSearchPages, canOpen]);

    const openFindAndPartiallyRedact =
        useCallback(async () => {
            if (!canOpen()) return;

            const generation = openGenerationRef.current;
            const pages = await ensureSearchPages();

            if (
                !pages ||
                generation !== openGenerationRef.current ||
                !canOpen()
            ) {
                return;
            }

            setIsFindAndRedactOpen(false);
            setIsFindAndDiscloseOpen(false);
            setIsFindAndPartiallyRedactOpen(true);
        }, [ensureSearchPages, canOpen]);

    const openFindAndDisclose = useCallback(async () => {
        if (!canOpen()) return;

        const generation = openGenerationRef.current;
        const pages = await ensureSearchPages();

        if (
            !pages ||
            generation !== openGenerationRef.current ||
            !canOpen()
        ) {
            return;
        }

        setIsFindAndRedactOpen(false);
        setIsFindAndPartiallyRedactOpen(false);
        setIsFindAndDiscloseOpen(true);
    }, [ensureSearchPages, canOpen]);

    const cancelFindWorkflows = useCallback(() => {
        openGenerationRef.current += 1;

        setIsFindAndRedactOpen(false);
        setIsFindAndPartiallyRedactOpen(false);
        setIsFindAndDiscloseOpen(false);
    }, []);

    return {
        cancelFindWorkflows,
        isFindAndRedactOpen,
        setIsFindAndRedactOpen,
        isFindAndPartiallyRedactOpen,
        setIsFindAndPartiallyRedactOpen,
        isFindAndDiscloseOpen,
        setIsFindAndDiscloseOpen,

        hasFindAndRedactError,
        setHasFindAndRedactError,
        hasFindAndPartiallyRedactError,
        setHasFindAndPartiallyRedactError,
        hasFindAndDiscloseError,
        setHasFindAndDiscloseError,

        searchPages,
        isSearchLoading,
        searchError,

        openFindAndRedact,
        openFindAndPartiallyRedact,
        openFindAndDisclose,
    };
}

"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import type {
    Dispatch,
    SetStateAction,
} from "react";

import type {
    NewImageArea,
} from "../../../app/review/imageAreaNumbering";

import {
    getPageActionAnnouncement,
} from "../../../app/review/pageActionAnnouncement";

import type {
    ManualDecision,
    PageStatus,
} from "../../../app/review/types";

import {
    createInitialPersistenceView,
    createReviewDecisionCoordinator,
} from "./reviewDecisionCoordinator";

type Coordinator = ReturnType<
    typeof createReviewDecisionCoordinator
>;

export function useReviewDecisionPersistence(
    documentId: string | null,
    hasReviewData: boolean,
) {
    const [view, setView] = useState(
        createInitialPersistenceView,
    );

    const [
        pageActionAnnouncement,
        setPageActionAnnouncement,
    ] = useState({
        text: "",
        revision: 0,
    });

    const coordinatorRef = useRef<Coordinator | null>(
        null,
    );

    useEffect(() => {
        if (!documentId || !hasReviewData) {
            return;
        }

        const coordinator =
            createReviewDecisionCoordinator(
                documentId,
                setView,
            );

        coordinatorRef.current = coordinator;

        void coordinator.load();

        return () => {
            coordinator.dispose();

            if (
                coordinatorRef.current === coordinator
            ) {
                coordinatorRef.current = null;
            }
        };
    }, [documentId, hasReviewData]);

    const runReviewRead = useCallback(
        <T,>(operation: () => Promise<T>): Promise<T> => {
            const coordinator = coordinatorRef.current;

            if (!coordinator) {
                return Promise.reject(new Error(
                    "Review connection management is not ready.",
                ));
            }

            return coordinator.runReviewRead(operation);
        },
        [],
    );

    const setManualSelections: Dispatch<
        SetStateAction<ManualDecision[]>
    > = useCallback(action => {
        coordinatorRef.current?.setManualSelections(
            action,
        );
    }, []);

    const setPageStatuses: Dispatch<
        SetStateAction<Record<number, PageStatus>>
    > = useCallback(action => {
        const change =
            coordinatorRef.current?.setPageStatuses(
                action,
            );

        if (!change) {
            return;
        }

        const text = getPageActionAnnouncement(
            change.previous,
            change.current,
        );

        if (!text) {
            return;
        }

        setPageActionAnnouncement(previous => ({
            text,
            revision: previous.revision + 1,
        }));
    }, []);

    const addImageAreaDecision = useCallback(
        (area: NewImageArea) => {
            coordinatorRef.current?.addImageAreaDecision(
                area,
            );
        },
        [],
    );

    const saveBeforeApply = useCallback(
        async (
            selections: ManualDecision[],
            statuses: Record<number, PageStatus>,
        ): Promise<number> => {
            const coordinator =
                coordinatorRef.current;

            if (!coordinator) {
                throw new Error(
                    "Review persistence is not ready.",
                );
            }

            return coordinator.saveBeforeApply(
                selections,
                statuses,
            );
        },
        [],
    );

    const clearDecisionSaveError = useCallback(() => {
        coordinatorRef.current?.clearDecisionSaveError();
    }, []);

    const dismissConnectionRestored = useCallback(() => {
        coordinatorRef.current?.dismissConnectionRestored();
    }, []);

    const releaseApplyReservation = useCallback(() => {
        coordinatorRef.current?.releaseApplyReservation();
    }, []);

    const canInteract = useCallback(() => {
        return coordinatorRef.current?.canInteract() ??
            false;
    }, []);

    const isConnectionBlocked = useCallback(() => {
        return coordinatorRef.current?.isConnectionBlocked() ??
            true;
    }, []);

    return {
        ...view,
        pageActionAnnouncement,
        runReviewRead,
        setManualSelections,
        setPageStatuses,
        addImageAreaDecision,
        saveBeforeApply,
        clearDecisionSaveError,
        dismissConnectionRestored,
        releaseApplyReservation,
        canInteract,
        isConnectionBlocked,
        isReviewInteractionLocked:
            view.connectionState !== "connected",
    };
}

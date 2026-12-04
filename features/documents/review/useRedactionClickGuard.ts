"use client";

import { useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

const MAX_CLICK_MOVEMENT_PX = 4;

type ClickGesture = {
    target: HTMLElement;
    x: number;
    y: number;
    blocked: boolean;
    released: boolean;
};

function getManualRedactionElement(
    target: EventTarget | null,
): HTMLElement | null {
    if (!(target instanceof Element)) {
        return null;
    }

    const element =
        target.closest<HTMLElement>("[data-manual-id]");

    return element?.dataset.manualId
        ? element
        : null;
}

function hasTextSelection(): boolean {
    const selection = window.getSelection();

    return Boolean(
        selection &&
        selection.rangeCount > 0 &&
        !selection.isCollapsed
    );
}

function exceedsClickMovement(
    gesture: ClickGesture,
    event: ReactMouseEvent<HTMLElement>,
): boolean {
    return Math.hypot(
        event.clientX - gesture.x,
        event.clientY - gesture.y,
    ) > MAX_CLICK_MOVEMENT_PX;
}

/**
 * Distinguish an intentional redaction click from a
 * text-selection gesture.
 *
 * Capture mouseup before existing selection handlers
 * process and clear the browser selection.
 *
 * This guard does not prevent native text selection,
 * change redaction decisions or intercept keyboard
 * navigation.
 */
export function useRedactionClickGuard() {
    const gestureRef = useRef<ClickGesture | null>(null);

    function onMouseDownCapture(
        event: ReactMouseEvent<HTMLElement>,
    ): void {
        gestureRef.current = null;

        if (event.button !== 0 || event.ctrlKey) {
            return;
        }

        const target = getManualRedactionElement(
            event.target,
        );

        if (!target) {
            return;
        }

        gestureRef.current = {
            target,
            x: event.clientX,
            y: event.clientY,
            blocked: false,
            released: false,
        };
    }

    function onMouseMoveCapture(
        event: ReactMouseEvent<HTMLElement>,
    ): void {
        const gesture = gestureRef.current;

        if (!gesture || gesture.released) {
            return;
        }

        if (exceedsClickMovement(gesture, event)) {
            gesture.blocked = true;
        }
    }

    function onMouseUpCapture(
        event: ReactMouseEvent<HTMLElement>,
    ): void {
        const gesture = gestureRef.current;

        if (!gesture) {
            return;
        }

        gesture.released = true;

        if (
            event.button !== 0 ||
            exceedsClickMovement(gesture, event) ||
            hasTextSelection() ||
            getManualRedactionElement(event.target) !==
                gesture.target
        ) {
            gesture.blocked = true;
        }
    }

    function consumeClick(
        event: ReactMouseEvent<HTMLElement>,
    ): boolean {
        const gesture = gestureRef.current;

        // Every click consumes its gesture. A subsequent
        // interaction must establish its own context.
        gestureRef.current = null;

        if (
            event.button !== 0 ||
            event.ctrlKey ||
            event.detail > 1 ||
            hasTextSelection()
        ) {
            return false;
        }

        const target = getManualRedactionElement(
            event.target,
        );

        if (!target) {
            return false;
        }

        // Preserve synthesized accessible activation.
        if (event.detail === 0 && !gesture) {
            return true;
        }

        return Boolean(
            gesture &&
            gesture.released &&
            !gesture.blocked &&
            gesture.target === target
        );
    }

    return {
        onMouseDownCapture,
        onMouseMoveCapture,
        onMouseUpCapture,
        consumeClick,
    };
}

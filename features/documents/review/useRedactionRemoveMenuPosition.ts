"use client";

import { useLayoutEffect } from "react";
import type { RefObject } from "react";

type MenuAnchor = {
    x: number;
    y: number;
};

type MenuSize = {
    width: number;
    height: number;
};

const VIEWPORT_GUTTER = 8;

/**
 * Prefer positioning after the anchor.
 * Flip before it when necessary, otherwise clamp
 * the element within the available viewport.
 */
function positionAxis(
    anchor: number,
    size: number,
    viewportSize: number,
): number {
    const gutter = Math.min(
        VIEWPORT_GUTTER,
        viewportSize / 2,
    );

    const min = gutter;

    const max = Math.max(
        min,
        viewportSize - gutter - size,
    );

    const clamp = (value: number) =>
        Math.min(max, Math.max(min, value));

    // Preserve the existing right/down positioning.
    if (anchor + size <= viewportSize - gutter) {
        return clamp(anchor);
    }

    // Flip to the left/up when there is enough room.
    if (anchor - size >= gutter) {
        return clamp(anchor - size);
    }

    // Neither direction fits completely.
    return clamp(anchor);
}

export function getRedactionRemoveMenuPosition(
    anchor: MenuAnchor,
    menuSize: MenuSize,
    viewportSize: MenuSize,
): { left: number; top: number } {
    return {
        left: positionAxis(
            anchor.x,
            menuSize.width,
            viewportSize.width,
        ),
        top: positionAxis(
            anchor.y,
            menuSize.height,
            viewportSize.height,
        ),
    };
}

/**
 * Position the rendered remove-redaction menu without
 * changing its interaction state or anchor coordinates.
 */
export function useRedactionRemoveMenuPosition(
    menuRef: RefObject<HTMLButtonElement | null>,
    anchor: MenuAnchor | null | undefined,
): void {
    useLayoutEffect(() => {
        const menu = menuRef.current;

        if (!menu || !anchor) {
            return;
        }

        function updatePosition() {
            if (!menu || !anchor) {
                return;
            }

            const bounds = menu.getBoundingClientRect();

            const position = getRedactionRemoveMenuPosition(
                anchor,
                {
                    width: bounds.width,
                    height: bounds.height,
                },
                {
                    width: document.documentElement.clientWidth,
                    height: document.documentElement.clientHeight,
                },
            );

            menu.style.setProperty(
                "--jr-remove-menu-x",
                `${position.left}px`,
            );

            menu.style.setProperty(
                "--jr-remove-menu-y",
                `${position.top}px`,
            );
        }

        // Measure and position before the browser paints.
        updatePosition();

        window.addEventListener("resize", updatePosition);

        // Also handle changes to the menu's rendered size,
        // including font loading and responsive wrapping.
        const observer =
            typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(updatePosition)
                : null;

        observer?.observe(menu);

        return () => {
            window.removeEventListener(
                "resize",
                updatePosition,
            );

            observer?.disconnect();

            menu.style.removeProperty("--jr-remove-menu-x");
            menu.style.removeProperty("--jr-remove-menu-y");
        };
    }, [menuRef, anchor]);
}

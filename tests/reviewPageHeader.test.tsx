// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import ReviewPageHeader from
    "../app/review/components/ReviewPageHeader";

afterEach(cleanup);

function createProps() {
    return {
        pageNumber: 1,
        isPreviewMode: false,
        onExempt: vi.fn(),
        onDelete: vi.fn(),
        onRestore: vi.fn(),
    };
}

function getActionGroup(container: HTMLElement) {
    const group = container.querySelector<HTMLElement>(
        ".jr-review-page__actions",
    );

    if (!group) {
        throw new Error("Page action group not found.");
    }

    return group;
}

describe("Review page header", () => {
    it("shows Exempt and Delete actions outside Preview mode", () => {
        const props = createProps();

        const { container } = render(
            <ReviewPageHeader {...props} />,
        );

        const group = getActionGroup(container);

        expect(
            screen.getByRole("button", {
                name: "Exempt page 1",
            }),
        ).toBeTruthy();

        expect(
            screen.getByRole("button", {
                name: "Delete page 1",
            }),
        ).toBeTruthy();

        expect(group.hasAttribute("inert")).toBe(false);
        expect(group.style.visibility).toBe("");
    });

    it("hides page actions from accessible navigation in Preview mode", () => {
        const { container } = render(
            <ReviewPageHeader
                {...createProps()}
                isPreviewMode
            />,
        );

        const group = getActionGroup(container);

        expect(group.style.visibility).toBe("hidden");
        expect(group.hasAttribute("inert")).toBe(true);

        expect(
            screen.queryByRole("button", {
                name: "Exempt page 1",
            }),
        ).toBeNull();

        expect(
            screen.queryByRole("button", {
                name: "Delete page 1",
            }),
        ).toBeNull();
    });

    it("retains the action group and buttons in the DOM to preserve layout", () => {
        const props = createProps();

        const { container, rerender } = render(
            <ReviewPageHeader {...props} />,
        );

        const originalGroup = getActionGroup(container);

        const originalButtons = Array.from(
            originalGroup.querySelectorAll("button"),
        );

        expect(originalButtons).toHaveLength(2);

        rerender(
            <ReviewPageHeader
                {...props}
                isPreviewMode
            />,
        );

        const previewGroup = getActionGroup(container);

        const previewButtons = Array.from(
            previewGroup.querySelectorAll("button"),
        );

        expect(previewGroup).toBe(originalGroup);

        expect(previewButtons).toHaveLength(2);
        expect(previewButtons[0]).toBe(originalButtons[0]);
        expect(previewButtons[1]).toBe(originalButtons[1]);

        expect(previewGroup.style.display).toBe("");
        expect(previewGroup.hasAttribute("hidden")).toBe(false);
        expect(previewGroup.style.visibility).toBe("hidden");
    });

    it("restores the same page actions when leaving Preview mode", () => {
        const props = createProps();

        const { container, rerender } = render(
            <ReviewPageHeader
                {...props}
                isPreviewMode
            />,
        );

        const group = getActionGroup(container);

        expect(group.hasAttribute("inert")).toBe(true);

        rerender(
            <ReviewPageHeader {...props} />,
        );

        expect(getActionGroup(container)).toBe(group);

        expect(group.hasAttribute("inert")).toBe(false);
        expect(group.style.visibility).toBe("");

        expect(
            screen.getByRole("button", {
                name: "Exempt page 1",
            }),
        ).toBeTruthy();

        expect(
            screen.getByRole("button", {
                name: "Delete page 1",
            }),
        ).toBeTruthy();
    });

    it("preserves Exempt and Delete action callbacks outside Preview mode", () => {
        const props = createProps();

        render(
            <ReviewPageHeader
                {...props}
                pageNumber={7}
            />,
        );

        fireEvent.click(
            screen.getByRole("button", {
                name: "Exempt page 7",
            }),
        );

        fireEvent.click(
            screen.getByRole("button", {
                name: "Delete page 7",
            }),
        );

        expect(props.onExempt).toHaveBeenCalledExactlyOnceWith(7);
        expect(props.onDelete).toHaveBeenCalledExactlyOnceWith(7);
        expect(props.onRestore).not.toHaveBeenCalled();
    });

    it("keeps the page heading visible in Preview mode", () => {
        render(
            <ReviewPageHeader
                {...createProps()}
                pageNumber={3}
                isPreviewMode
            />,
        );

        const heading = screen.getByRole("heading", {
            name: "Page 3",
            level: 2,
        });

        expect(heading.id).toBe("review-page-3-heading");
    });

    it("hides Restore while preserving the deleted page status in Preview mode", () => {
        const props = createProps();

        const { container, rerender } = render(
            <ReviewPageHeader
                {...props}
                pageStatus="deleted"
            />,
        );

        const restore = screen.getByRole("button", {
            name: "Restore page 1",
        });

        rerender(
            <ReviewPageHeader
                {...props}
                pageStatus="deleted"
                isPreviewMode
            />,
        );

        const group = getActionGroup(container);

        expect(group.style.visibility).toBe("hidden");
        expect(group.hasAttribute("inert")).toBe(true);
        expect(group.querySelector("button")).toBe(restore);

        expect(
            screen.queryByRole("button", {
                name: "Restore page 1",
            }),
        ).toBeNull();

        expect(screen.getByText("Deleted")).toBeTruthy();

        expect(
            screen.getByRole("heading", {
                name: "Page 1",
            }),
        ).toBeTruthy();
    });

    it("restores page restoration functionality after leaving Preview mode", () => {
        const props = createProps();

        const { rerender } = render(
            <ReviewPageHeader
                {...props}
                pageStatus="deleted"
                isPreviewMode
            />,
        );

        rerender(
            <ReviewPageHeader
                {...props}
                pageStatus="deleted"
            />,
        );

        fireEvent.click(
            screen.getByRole("button", {
                name: "Restore page 1",
            }),
        );

        expect(props.onRestore).toHaveBeenCalledExactlyOnceWith(1);
        expect(props.onExempt).not.toHaveBeenCalled();
        expect(props.onDelete).not.toHaveBeenCalled();
    });

    it("supports repeated transitions into and out of Preview mode", () => {
        const props = createProps();

        const { container, rerender } = render(
            <ReviewPageHeader {...props} />,
        );

        const group = getActionGroup(container);

        for (const isPreviewMode of [
            true,
            false,
            true,
            false,
        ]) {
            rerender(
                <ReviewPageHeader
                    {...props}
                    isPreviewMode={isPreviewMode}
                />,
            );

            expect(getActionGroup(container)).toBe(group);

            expect(group.hasAttribute("inert")).toBe(
                isPreviewMode,
            );

            expect(group.style.visibility).toBe(
                isPreviewMode ? "hidden" : "",
            );
        }
    });
});

describe("Review page action focus management", () => {
    it("moves focus from Delete to Restore after deletion", () => {
        const props = createProps();

        const { rerender } = render(
            <ReviewPageHeader
                {...props}
                pageNumber={7}
            />,
        );

        const deleteButton = screen.getByRole("button", {
            name: "Delete page 7",
        });

        deleteButton.focus();

        fireEvent.click(deleteButton);

        expect(props.onDelete)
            .toHaveBeenCalledExactlyOnceWith(7);

        rerender(
            <ReviewPageHeader
                {...props}
                pageNumber={7}
                pageStatus="deleted"
            />,
        );

        expect(document.activeElement).toBe(
            screen.getByRole("button", {
                name: "Restore page 7",
            }),
        );
    });

    it("moves focus from Exempt to Restore after exemption", () => {
        const props = createProps();

        const { rerender } = render(
            <ReviewPageHeader {...props} />,
        );

        const exemptButton = screen.getByRole("button", {
            name: "Exempt page 1",
        });

        exemptButton.focus();

        fireEvent.click(exemptButton);

        expect(props.onExempt)
            .toHaveBeenCalledExactlyOnceWith(1);

        rerender(
            <ReviewPageHeader
                {...props}
                pageStatus="exempted"
            />,
        );

        expect(document.activeElement).toBe(
            screen.getByRole("button", {
                name: "Restore page 1",
            }),
        );
    });

    it.each([
        "deleted",
        "exempted",
    ] as const)(
        "moves focus from Restore to Exempt after restoring a %s page",
        (pageStatus) => {
            const props = createProps();

            const { rerender } = render(
                <ReviewPageHeader
                    {...props}
                    pageStatus={pageStatus}
                />,
            );

            const restoreButton =
                screen.getByRole("button", {
                    name: "Restore page 1",
                });

            restoreButton.focus();

            fireEvent.click(restoreButton);

            expect(props.onRestore)
                .toHaveBeenCalledExactlyOnceWith(1);

            rerender(
                <ReviewPageHeader {...props} />,
            );

            expect(document.activeElement).toBe(
                screen.getByRole("button", {
                    name: "Exempt page 1",
                }),
            );
        },
    );

    it("does not move focus when a decision is rejected", () => {
        const props = createProps();

        const { rerender } = render(
            <ReviewPageHeader {...props} />,
        );

        const deleteButton =
            screen.getByRole("button", {
                name: "Delete page 1",
            });

        deleteButton.focus();

        fireEvent.click(deleteButton);

        // The parent has not accepted the status change.
        rerender(
            <ReviewPageHeader {...props} />,
        );

        expect(document.activeElement).toBe(deleteButton);

        expect(
            screen.queryByRole("button", {
                name: "Restore page 1",
            }),
        ).toBeNull();
    });

    it("does not move focus when loading a persisted decision", () => {
        const props = createProps();

        render(
            <>
                <button type="button">
                    Unrelated action
                </button>

                <ReviewPageHeader
                    {...props}
                    pageStatus="deleted"
                />
            </>,
        );

        const unrelated =
            screen.getByRole("button", {
                name: "Unrelated action",
            });

        unrelated.focus();

        expect(document.activeElement).toBe(unrelated);
    });

    it("does not steal focus from another control", () => {
        const props = createProps();

        function renderHeader(
            pageStatus?: "deleted" | "exempted",
        ) {
            return (
                <>
                    <button type="button">
                        Unrelated action
                    </button>

                    <ReviewPageHeader
                        {...props}
                        pageStatus={pageStatus}
                    />
                </>
            );
        }

        const { rerender } = render(renderHeader());

        const deleteButton =
            screen.getByRole("button", {
                name: "Delete page 1",
            });

        deleteButton.focus();

        fireEvent.click(deleteButton);

        const unrelated =
            screen.getByRole("button", {
                name: "Unrelated action",
            });

        unrelated.focus();

        rerender(renderHeader("deleted"));

        expect(document.activeElement).toBe(unrelated);
    });

    it("does not steal focus from an active modal", () => {
        const props = createProps();

        const { rerender } = render(
            <ReviewPageHeader {...props} />,
        );

        const deleteButton =
            screen.getByRole("button", {
                name: "Delete page 1",
            });

        deleteButton.focus();

        fireEvent.click(deleteButton);

        rerender(
            <>
                <ReviewPageHeader
                    {...props}
                    pageStatus="deleted"
                />

                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Connection interrupted"
                >
                    Connection interrupted
                </div>
            </>,
        );

        expect(document.activeElement).not.toBe(
            screen.getByRole("button", {
                name: "Restore page 1",
            }),
        );
    });

    it("does not invoke page actions in Preview mode", () => {
        const props = createProps();

        const { container } = render(
            <ReviewPageHeader
                {...props}
                isPreviewMode
            />,
        );

        const group = getActionGroup(container);

        for (const button of group.querySelectorAll("button")) {
            fireEvent.click(button);
        }

        expect(props.onDelete).not.toHaveBeenCalled();
        expect(props.onExempt).not.toHaveBeenCalled();
        expect(props.onRestore).not.toHaveBeenCalled();
    });
});

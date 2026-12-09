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

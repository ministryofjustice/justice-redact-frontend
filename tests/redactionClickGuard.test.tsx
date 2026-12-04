// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    useRedactionClickGuard,
} from "../features/documents/review/useRedactionClickGuard";

afterEach(() => {
    window.getSelection()?.removeAllRanges();
    cleanup();
});

function Harness({
    onActivate,
    onMouseUp,
}: {
    onActivate: () => void;
    onMouseUp?: () => void;
}) {
    const guard = useRedactionClickGuard();

    return (
        <div
            onMouseDownCapture={guard.onMouseDownCapture}
            onMouseMoveCapture={guard.onMouseMoveCapture}
            onMouseUpCapture={guard.onMouseUpCapture}
            onMouseUp={onMouseUp}
            onClick={event => {
                if (guard.consumeClick(event)) {
                    onActivate();
                }
            }}
        >
            <span data-testid="plain-text">
                Unredacted text
            </span>

            <span
                data-testid="redaction"
                data-manual-id="manual-one"
            >
                <strong data-testid="nested-text">
                    Redacted text
                </strong>
            </span>

            <span
                data-testid="other-redaction"
                data-manual-id="manual-two"
            >
                Other redacted text
            </span>
        </div>
    );
}

function primaryClick(
    target: HTMLElement,
    x = 100,
    y = 50,
) {
    const event = {
        button: 0,
        clientX: x,
        clientY: y,
        detail: 1,
    };

    fireEvent.mouseDown(target, event);
    fireEvent.mouseUp(target, event);
    fireEvent.click(target, event);
}

describe("Redaction primary-click guard", () => {
    it("accepts an intentional left-click on an existing redaction", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        primaryClick(getByTestId("redaction"));

        expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it("accepts clicks on nested formatting within a redaction", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        primaryClick(getByTestId("nested-text"));

        expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it("does not activate for ordinary unredacted text", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        primaryClick(getByTestId("plain-text"));

        expect(onActivate).not.toHaveBeenCalled();
    });

    it("does not activate when a gesture starts outside a redaction", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const plain = getByTestId("plain-text");
        const redaction = getByTestId("redaction");

        const event = {
            button: 0,
            clientX: 100,
            clientY: 50,
            detail: 1,
        };

        fireEvent.mouseDown(plain, event);
        fireEvent.mouseUp(redaction, event);
        fireEvent.click(redaction, event);

        expect(onActivate).not.toHaveBeenCalled();
    });

    it("allows small pointer movement during an ordinary click", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const target = getByTestId("redaction");

        fireEvent.mouseDown(target, {
            button: 0,
            clientX: 100,
            clientY: 50,
        });

        fireEvent.mouseMove(target, {
            clientX: 102,
            clientY: 51,
        });

        fireEvent.mouseUp(target, {
            button: 0,
            clientX: 102,
            clientY: 51,
        });

        fireEvent.click(target, {
            button: 0,
            clientX: 102,
            clientY: 51,
            detail: 1,
        });

        expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it("rejects a drag even when the pointer returns to its starting position", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const target = getByTestId("redaction");

        fireEvent.mouseDown(target, {
            button: 0,
            clientX: 100,
            clientY: 50,
        });

        fireEvent.mouseMove(target, {
            clientX: 150,
            clientY: 50,
        });

        fireEvent.mouseMove(target, {
            clientX: 100,
            clientY: 50,
        });

        fireEvent.mouseUp(target, {
            button: 0,
            clientX: 100,
            clientY: 50,
        });

        fireEvent.click(target, {
            button: 0,
            clientX: 100,
            clientY: 50,
            detail: 1,
        });

        expect(onActivate).not.toHaveBeenCalled();
    });

    it("rejects a selection even after a mouseup handler clears it", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness
                onActivate={onActivate}
                onMouseUp={() => {
                    window.getSelection()?.removeAllRanges();
                }}
            />,
        );

        const target = getByTestId("redaction");

        const event = {
            button: 0,
            clientX: 100,
            clientY: 50,
            detail: 1,
        };

        fireEvent.mouseDown(target, event);

        // Reproduce an actual browser text selection.
        const range = document.createRange();

        range.selectNodeContents(target);

        const selection = window.getSelection()!;

        selection.removeAllRanges();
        selection.addRange(range);

        expect(selection.isCollapsed).toBe(false);

        // Capture handlers must observe the selection
        // before the bubbling mouseup handler clears it.
        fireEvent.mouseUp(target, event);

        expect(selection.rangeCount).toBe(0);

        fireEvent.click(target, event);

        expect(onActivate).not.toHaveBeenCalled();

        // The next intentional click must still work.
        primaryClick(target);

        expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it("rejects a gesture ending on a different redaction", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const first = getByTestId("redaction");
        const second = getByTestId("other-redaction");

        const event = {
            button: 0,
            clientX: 100,
            clientY: 50,
            detail: 1,
        };

        fireEvent.mouseDown(first, event);
        fireEvent.mouseUp(second, event);
        fireEvent.click(second, event);

        expect(onActivate).not.toHaveBeenCalled();

        primaryClick(second);

        expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it("does not activate or suppress the native right-click context menu", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const target = getByTestId("redaction");

        fireEvent.mouseDown(target, {
            button: 2,
        });

        fireEvent.mouseUp(target, {
            button: 2,
        });

        const contextMenuNotCancelled =
            fireEvent.contextMenu(target);

        expect(contextMenuNotCancelled).toBe(true);
        expect(onActivate).not.toHaveBeenCalled();
    });

    it("does not treat a repeated click as a new removal request", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        const target = getByTestId("redaction");

        const event = {
            button: 0,
            clientX: 100,
            clientY: 50,
            detail: 2,
        };

        fireEvent.mouseDown(target, event);
        fireEvent.mouseUp(target, event);
        fireEvent.click(target, event);

        expect(onActivate).not.toHaveBeenCalled();
    });

    it("preserves synthesized accessible activation", () => {
        const onActivate = vi.fn();

        const { getByTestId } = render(
            <Harness onActivate={onActivate} />,
        );

        fireEvent.click(getByTestId("redaction"), {
            button: 0,
            detail: 0,
        });

        expect(onActivate).toHaveBeenCalledTimes(1);
    });
});

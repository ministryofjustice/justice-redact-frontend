// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";

import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import Modal from "../app/review/components/Modal";
import ConnectionStatusModal from "../app/review/components/ConnectionStatusModal";

import {
    formatDocumentResumeExpiry,
} from "../app/review/connectionStatus";

const EXPIRY = "2027-01-07T13:30:00Z";

const INTERRUPTED_TITLE =
    "There is a problem connecting to Justice Redact";

const RESTORED_TITLE =
    "Your connection has been restored";

beforeEach(() => {
    vi.stubGlobal(
        "requestAnimationFrame",
        (callback: FrameRequestCallback) => {
            callback(0);
            return 1;
        },
    );

    vi.stubGlobal(
        "cancelAnimationFrame",
        vi.fn(),
    );
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("document resume expiry formatting", () => {
    it.each([
        [
            "2027-01-07T13:30:00Z",
            "01:30pm on 07 January",
        ],
        [
            "2027-07-07T13:30:00Z",
            "02:30pm on 07 July",
        ],
        [
            "2027-07-07T23:30:00Z",
            "12:30am on 08 July",
        ],
        [
            "2027-01-07T12:00:00Z",
            "12:00pm on 07 January",
        ],
        [
            "2027-01-07T00:00:00Z",
            "12:00am on 07 January",
        ],
    ])(
        "formats %s as %s",
        (timestamp, expected) => {
            expect(
                formatDocumentResumeExpiry(timestamp),
            ).toBe(expected);
        },
    );

    it.each([
        null,
        undefined,
        "",
        "invalid-timestamp",
    ])(
        "does not fabricate an expiry for %s",
        timestamp => {
            expect(
                formatDocumentResumeExpiry(timestamp),
            ).toBeNull();
        },
    );
});

describe("connection status modal", () => {
    it("does not render while connected", () => {
        render(
            <ConnectionStatusModal
                connectionState="connected"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={EXPIRY}
                onClose={vi.fn()}
            />,
        );

        expect(
            screen.queryByRole("dialog"),
        ).toBeNull();
    });

    it("uses the standard modal and displays the expiry", () => {
        render(
            <ConnectionStatusModal
                connectionState="interrupted"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={EXPIRY}
                onClose={vi.fn()}
            />,
        );

        const dialog = screen.getByRole("dialog", {
            name: INTERRUPTED_TITLE,
        });

        expect(
            dialog.classList.contains("jr-modal--standard"),
        ).toBe(true);

        expect(
            within(dialog).getByText(
                "Your work has been saved",
            ),
        ).toBeTruthy();

        expect(
            within(dialog).getByText(
                /before 01:30pm on 07 January using the link emailed to you/,
            ),
        ).toBeTruthy();
    });

    it("cannot be dismissed while interrupted", () => {
        const onClose = vi.fn();

        const { container } = render(
            <ConnectionStatusModal
                connectionState="interrupted"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={EXPIRY}
                onClose={onClose}
            />,
        );

        const dialog = screen.getByRole("dialog", {
            name: INTERRUPTED_TITLE,
        });

        expect(
            within(dialog).queryByRole("button"),
        ).toBeNull();

        expect(container.inert).toBe(true);

        expect(
            container.getAttribute("aria-hidden"),
        ).toBe("true");

        expect(
            document.activeElement,
        ).toBe(
            within(dialog).getByRole("heading"),
        );

        fireEvent.keyDown(dialog, {
            key: "Escape",
        });

        fireEvent.mouseDown(dialog.parentElement!);

        expect(onClose).not.toHaveBeenCalled();

        fireEvent.keyDown(dialog, {
            key: "Tab",
        });

        expect(document.activeElement).toBe(dialog);
    });

    it("does not claim that unconfirmed changes have been saved", () => {
        render(
            <ConnectionStatusModal
                connectionState="interrupted"
                hasUnconfirmedDecisions
                resumeExpiresAt={EXPIRY}
                onClose={vi.fn()}
            />,
        );

        expect(
            screen.queryByText(
                "Your work has been saved",
            ),
        ).toBeNull();

        expect(
            screen.getByText(
                "Your latest changes may not have been saved",
            ),
        ).toBeTruthy();

        expect(
            screen.getByText(
                /If you leave now, you may lose those changes/,
            ),
        ).toBeTruthy();
    });

    it("does not display an invented expiry when unavailable", () => {
        render(
            <ConnectionStatusModal
                connectionState="interrupted"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={null}
                onClose={vi.fn()}
            />,
        );

        expect(
            screen.getByText(
                /provided the link has not expired/,
            ),
        ).toBeTruthy();

        expect(
            screen.queryByText(/Invalid Date/),
        ).toBeNull();
    });

    it("transitions to restored without releasing the background lock", () => {
        const onClose = vi.fn();

        const background = document.createElement("div");
        background.inert = false;
        document.body.appendChild(background);

        const { container, rerender } = render(
            <ConnectionStatusModal
                connectionState="interrupted"
                hasUnconfirmedDecisions
                resumeExpiresAt={EXPIRY}
                onClose={onClose}
            />,
        );

        const interruptedDialog =
            screen.getByRole("dialog");

        rerender(
            <ConnectionStatusModal
                connectionState="restored"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={EXPIRY}
                onClose={onClose}
            />,
        );

        const restoredDialog = screen.getByRole(
            "dialog",
            {
                name: RESTORED_TITLE,
            },
        );

        expect(restoredDialog).toBe(interruptedDialog);
        expect(container.inert).toBe(true);

        expect(
            document.activeElement,
        ).toBe(
            screen.getByRole("button", {
                name: "Close window",
            }),
        );

        expect(
            screen.queryByText(INTERRUPTED_TITLE),
        ).toBeNull();

        rerender(
            <ConnectionStatusModal
                connectionState="connected"
                hasUnconfirmedDecisions={false}
                resumeExpiresAt={EXPIRY}
                onClose={onClose}
            />,
        );

        expect(
            screen.queryByRole("dialog"),
        ).toBeNull();

        expect(container.inert).not.toBe(true);
        expect(background.inert).toBe(false);
        expect(background.getAttribute("aria-hidden")).toBeNull();
        background.remove();
    });

    it.each([
        "primary-button",
        "close-icon",
        "escape",
    ])(
        "allows restored modal dismissal using %s",
        method => {
            const onClose = vi.fn();

            render(
                <ConnectionStatusModal
                    connectionState="restored"
                    hasUnconfirmedDecisions={false}
                    resumeExpiresAt={EXPIRY}
                    onClose={onClose}
                />,
            );

            const dialog = screen.getByRole("dialog", {
                name: RESTORED_TITLE,
            });

            if (method === "primary-button") {
                fireEvent.click(
                    within(dialog).getByRole("button", {
                        name: "Close window",
                    }),
                );
            } else if (method === "close-icon") {
                fireEvent.click(
                    within(dialog).getByRole("button", {
                        name: `Close ${RESTORED_TITLE}`,
                    }),
                );
            } else {
                fireEvent.keyDown(dialog, {
                    key: "Escape",
                });
            }

            expect(onClose).toHaveBeenCalledOnce();
        },
    );
});

describe("non-dismissible reusable modal", () => {
    it("focuses the dialog when no interactive content exists", () => {
        const onClose = vi.fn();

        render(
            <Modal
                isOpen
                title="Connection interrupted"
                variant="standard"
                showCloseButton={false}
                closeOnEscape={false}
                closeOnBackdrop={false}
                onClose={onClose}
            >
                <p>Waiting for connection.</p>
            </Modal>,
        );

        const dialog = screen.getByRole("dialog");

        expect(document.activeElement).toBe(dialog);

        fireEvent.keyDown(dialog, {
            key: "Escape",
        });

        fireEvent.mouseDown(dialog.parentElement!);

        expect(onClose).not.toHaveBeenCalled();
    });
});


it("does not claim saved work before persisted decisions have been loaded", () => {
    render(
        <ConnectionStatusModal
            connectionState="interrupted"
            hasUnconfirmedDecisions={false}
            hasConfirmedSavedState={false}
            resumeExpiresAt={EXPIRY}
            onClose={vi.fn()}
        />,
    );

    expect(screen.queryByText(
        "Your work has been saved",
    )).toBeNull();

    expect(screen.getByText(
        "We could not check whether your work has been saved",
    )).toBeTruthy();
});

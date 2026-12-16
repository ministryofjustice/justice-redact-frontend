import {
    describe,
    expect,
    it,
} from "vitest";

import {
    getPageActionAnnouncement,
} from "../app/review/pageActionAnnouncement";

describe("Page action announcements", () => {
    it("announces a deleted page", () => {
        expect(
            getPageActionAnnouncement(
                {},
                { 1: "deleted" },
            ),
        ).toBe("Page 1 has been deleted.");
    });

    it("announces an exempted page", () => {
        expect(
            getPageActionAnnouncement(
                {},
                { 7: "exempted" },
            ),
        ).toBe("Page 7 has been exempted.");
    });

    it("announces restoration of a deleted page", () => {
        expect(
            getPageActionAnnouncement(
                { 12: "deleted" },
                {},
            ),
        ).toBe("Page 12 has been restored.");
    });

    it("announces restoration of an exempted page", () => {
        expect(
            getPageActionAnnouncement(
                { 19: "exempted" },
                {},
            ),
        ).toBe("Page 19 has been restored.");
    });

    it("uses the actual document page number", () => {
        expect(
            getPageActionAnnouncement(
                {},
                { 1051: "deleted" },
            ),
        ).toBe("Page 1051 has been deleted.");
    });

    it("does not announce an empty decision state", () => {
        expect(
            getPageActionAnnouncement({}, {}),
        ).toBe("");
    });

    it("does not announce unchanged decisions", () => {
        expect(
            getPageActionAnnouncement(
                {
                    1: "deleted",
                    2: "exempted",
                },
                {
                    1: "deleted",
                    2: "exempted",
                },
            ),
        ).toBe("");
    });

    it("does not repeat unrelated page decisions", () => {
        expect(
            getPageActionAnnouncement(
                {
                    1: "deleted",
                    2: "exempted",
                },
                {
                    1: "deleted",
                    2: "exempted",
                    7: "deleted",
                },
            ),
        ).toBe("Page 7 has been deleted.");
    });

    it("announces only the restored page", () => {
        expect(
            getPageActionAnnouncement(
                {
                    1: "deleted",
                    2: "exempted",
                    7: "deleted",
                },
                {
                    1: "deleted",
                    2: "exempted",
                },
            ),
        ).toBe("Page 7 has been restored.");
    });

    it("supports repeated deletion after restoration", () => {
        const initial = {};
        const deleted = { 3: "deleted" } as const;
        const restored = {};

        expect(
            getPageActionAnnouncement(initial, deleted),
        ).toBe("Page 3 has been deleted.");

        expect(
            getPageActionAnnouncement(deleted, restored),
        ).toBe("Page 3 has been restored.");

        expect(
            getPageActionAnnouncement(restored, deleted),
        ).toBe("Page 3 has been deleted.");
    });

    it("handles multiple changed pages in document order", () => {
        expect(
            getPageActionAnnouncement(
                { 3: "deleted" },
                {
                    10: "exempted",
                    2: "deleted",
                },
            ),
        ).toBe(
            "Page 2 has been deleted. " +
            "Page 3 has been restored. " +
            "Page 10 has been exempted.",
        );
    });

    it("does not mutate the supplied decision records", () => {
        const previous = Object.freeze({
            1: "deleted" as const,
        });

        const current = Object.freeze({
            2: "exempted" as const,
        });

        getPageActionAnnouncement(previous, current);

        expect(previous).toEqual({
            1: "deleted",
        });

        expect(current).toEqual({
            2: "exempted",
        });
    });
});

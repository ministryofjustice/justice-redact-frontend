export type ReviewConnectionState =
    | "connected"
    | "interrupted"
    | "restored";

const UK_TIME_ZONE = "Europe/London";

export function formatDocumentResumeExpiry(
    timestamp: string | null | undefined,
): string | null {
    if (!timestamp) {
        return null;
    }

    const expiry = new Date(timestamp);

    if (Number.isNaN(expiry.getTime())) {
        return null;
    }

    const timeParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: UK_TIME_ZONE,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    }).formatToParts(expiry);

    const hour = timeParts.find(
        part => part.type === "hour",
    )?.value;

    const minute = timeParts.find(
        part => part.type === "minute",
    )?.value;

    const dayPeriod = timeParts.find(
        part => part.type === "dayPeriod",
    )?.value;

    if (!hour || !minute || !dayPeriod) {
        return null;
    }

    const formattedHour =
        String(Number(hour) % 12 || 12).padStart(2, "0");

    const time =
        `${formattedHour}:${minute}${dayPeriod.toLowerCase()}`;

    const date = new Intl.DateTimeFormat("en-GB", {
        timeZone: UK_TIME_ZONE,
        day: "2-digit",
        month: "long",
    }).format(expiry);

    return `${time} on ${date}`;
}

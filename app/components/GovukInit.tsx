"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export async function initialiseGovuk(
    scope: HTMLElement = document.body,
) {
    try {
        const govuk = await import(
            "govuk-frontend/dist/govuk/all.mjs"
        );

        govuk.initAll({
            scope,
        });
    } catch (error) {
        console.error(
            "GOV.UK initialisation failed:",
            error,
        );
    }
}

export default function GovukInit() {
    const pathname = usePathname();

    useEffect(() => {
        void initialiseGovuk(document.body);
    }, [pathname]);

    useEffect(() => {
        const scope = document.querySelector<HTMLElement>(
            ".jr-app-header",
        );

        if (!scope) {
            return;
        }

        let cancelled = false;

        async function initialiseMojHeader() {
            try {
                const moj = await import(
                    "@ministryofjustice/frontend/moj/all.mjs"
                );

                if (cancelled || !scope?.isConnected) {
                    return;
                }

                moj.initAll({ scope });
            } catch (error) {
                if (!cancelled) {
                    console.error(
                        "MOJ header initialisation failed:",
                        error,
                    );
                }
            }
        }

        void initialiseMojHeader();

        return () => {
            cancelled = true;
        };
    }, []);

    return null;
}
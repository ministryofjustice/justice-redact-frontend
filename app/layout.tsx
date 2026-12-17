import "./globals.scss";
import "@ministryofjustice/frontend/moj/moj-frontend.min.css";
import type { Metadata } from "next";
import MojHeader from "./components/MojHeader";
import GovukInit from "./components/GovukInit";
import PageFocusManager from "./components/PageFocusManager";
import GovukFooter from "./components/GovukFooter";
import BetaBanner from "./components/BetaBanner";

export const metadata: Metadata = {
  title: {
    default: "Start using Justice Redact - Justice Redact",
    template: "%s - Justice Redact",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="govuk-template js-enabled">

      <body className="govuk-template__body govuk-frontend-supported jr-app-body">
        <GovukInit />
        <PageFocusManager />

        <a href="#main-content" className="govuk-skip-link">
          Skip to main content
        </a>

        <div className="jr-app-header">
          <MojHeader />
          <BetaBanner />
        </div>

        <div className="jr-app-content">
          <div className="govuk-width-container">
            <main className="govuk-main-wrapper" id="main-content">
              {children}
            </main>
          </div>
        </div>

        <GovukFooter />
      </body>
    </html>
  );
}

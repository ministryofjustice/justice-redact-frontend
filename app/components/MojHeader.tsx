import Link from "next/link";
import MojCrest from "./MojCrest";

export default function MojHeader() {
  return (
    <header
      className="moj-header"
      role="banner"
      data-module="moj-header"
    >
      <div className="moj-header__container">
        <div className="moj-header__identity js-moj-header__wrap-reference">
          <MojCrest />

          <span className="moj-header__organisation-name">
            Ministry of Justice
          </span>

          <Link
            className="moj-header__service-name moj-header__link"
            href="/"
          >
            Justice Redact
          </Link>
        </div>
      </div>
    </header>
  );
}

import Link from "next/link";

export default function NotFound() {
  return (
    <main className="not-found">
      <span className="eyebrow">Nothing on the table</span>
      <h1>We can’t find that page.</h1>
      <p>The link may be old, or the page may have moved. Let’s find another way.</p>
      <Link className="button" href="/">Back to CaterPro</Link>
    </main>
  );
}

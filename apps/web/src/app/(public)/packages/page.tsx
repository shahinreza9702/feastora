import type { Metadata } from "next";
import { PackageBrowser } from "@/components/package-browser";

export const metadata: Metadata = {
  title: "Catering Packages | Feastora",
  description: "Explore catering packages for your next gathering.",
  alternates: { canonical: "/packages" },
};

export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "" } = await searchParams;

  return (
    <main>
      <section className="page-intro">
        <div className="page-intro__inner">
          <span className="eyebrow">The Feastora collection</span>
          <h1>Find the right menu<br />for your <em>gathering.</em></h1>
          <p>Thoughtfully prepared packages, clear per-person pricing, and menus made to bring people together.</p>
        </div>
      </section>
      <section className="section catalog-section">
        <PackageBrowser key={category} initialCategory={category} />
      </section>
    </main>
  );
}

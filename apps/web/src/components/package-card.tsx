import { ArrowUpRight, Users } from "lucide-react";
import Link from "next/link";
import type { CateringPackage } from "@/lib/packages";
import { formatPrice, imageBackground } from "@/lib/packages";

export function PackageCard({ item }: { item: CateringPackage }) {
  const image = imageBackground(item.image);

  return (
    <article className="package-card">
      <div
        className={`package-card__image${image ? " package-card__image--photo" : ""}`}
        role={image ? "img" : undefined}
        aria-label={image ? item.name : undefined}
        style={image}
      >
        {!image && <span className="package-card__placeholder">Feastora selection</span>}
        <span className="package-card__category">{item.categoryId?.name ?? "Catering"}</span>
      </div>
      <div className="package-card__content">
        <h3>{item.name}</h3>
        <p>{item.description}</p>
        <div className="package-card__meta">
          <span><Users size={15} /> From {item.minimumGuests} guests</span>
          <span className="package-card__price">{formatPrice(item.pricePerPerson)} <small>/ person</small></span>
        </div>
        <Link className="text-link" href={`/packages/${encodeURIComponent(item.slug)}`}>
          Explore package <ArrowUpRight size={16} />
        </Link>
      </div>
    </article>
  );
}

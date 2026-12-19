import { ArrowLeft, CalendarPlus, Check, ImageIcon, Users } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { fetchPackageById, formatPrice, imageBackground } from "@/lib/packages";

export const dynamic = "force-dynamic";
const getPackage = cache(fetchPackageById);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const item = await getPackage(id);
  if (!item) {
    return {
      title: "Package not found | CaterPro",
      robots: { index: false, follow: false },
    };
  }

  const canonicalId = item.slug || item._id;
  const title = `${item.name} | CaterPro`;
  const description = item.description.slice(0, 160);
  const image = item.image && imageBackground(item.image) ? item.image : undefined;

  return {
    title,
    description,
    alternates: { canonical: `/packages/${encodeURIComponent(canonicalId)}` },
    openGraph: {
      type: "website",
      title,
      description,
      url: `/packages/${encodeURIComponent(canonicalId)}`,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function PackageDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const item = await getPackage(id);
  if (!item) notFound();
  const mainImage = imageBackground(item.image);

  return (
    <main className="detail-page">
      <div className="detail-container">
        <Link className="back-link" href="/packages"><ArrowLeft size={17} /> All packages</Link>
        <div className="detail-layout">
          <div
            className={`detail-image${mainImage ? " detail-image--photo" : ""}`}
            role={mainImage ? "img" : undefined}
            aria-label={mainImage ? item.name : undefined}
            style={mainImage}
          >
            {!mainImage && <span>CaterPro selection</span>}
          </div>
          <div className="detail-copy">
            <span className="eyebrow">{item.categoryId?.name ?? "Catering package"}</span>
            <h1>{item.name}</h1>
            <p className="detail-description">{item.description}</p>
            <div className="detail-price">{formatPrice(item.pricePerPerson)} <span>per guest</span></div>
            <p className="detail-guests"><Users size={17} /> Minimum {item.minimumGuests} guests</p>
            <div className="booking-note">
              <span className="booking-note__icon"><Check size={18} /></span>
              <p>Final booking totals are calculated from the selected package and guest count when you request a booking.</p>
            </div>
            <Link
              className="button detail-booking-action"
              href={`/bookings/new?packageId=${encodeURIComponent(item._id)}`}
            >
              <CalendarPlus aria-hidden="true" size={17} />
              Request this package
            </Link>
          </div>
        </div>
        <section className="menu-section">
          <span className="eyebrow">On the menu</span>
          <h2>Made to be shared.</h2>
          {item.menuItems.length > 0 ? (
            <div className="menu-grid">
              {item.menuItems.map((menuItem, index) => {
                const dishImage = imageBackground(menuItem.image);
                return (
                  <article className="menu-item" key={`${menuItem.name}-${index}`}>
                    {dishImage ? (
                      <div
                        aria-label={`${menuItem.name} image`}
                        className="menu-item__image"
                        role="img"
                        style={dishImage}
                      />
                    ) : (
                      <div aria-hidden="true" className="menu-item__image menu-item__image--placeholder">
                        <ImageIcon size={22} />
                      </div>
                    )}
                    <span>{menuItem.foodCategory}</span>
                    <h3>{menuItem.name}</h3>
                    {menuItem.description && <p>{menuItem.description}</p>}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="notice">Menu details will be shared by the catering manager.</p>
          )}
        </section>
        {item.gallery && item.gallery.length > 0 && (
          <div className="detail-gallery" aria-label="More package images">
            {item.gallery.filter((image) => imageBackground(image)).map((image, index) => (
              <div key={`${image}-${index}`} role="img" aria-label={`${item.name} image ${index + 1}`} style={imageBackground(image)} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

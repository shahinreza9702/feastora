import { ArrowLeft, Check, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPrice, imageBackground, type CateringPackage } from "@/lib/packages";

export const dynamic = "force-dynamic";

async function getPackage(id: string): Promise<CateringPackage | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/packages/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Unable to load this catering package.");

  const result = (await response.json()) as {
    success: boolean;
    data?: CateringPackage;
  };
  if (!result.success || !result.data) {
    throw new Error("Unable to load this catering package.");
  }
  return result.data;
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
          </div>
        </div>
        <section className="menu-section">
          <span className="eyebrow">On the menu</span>
          <h2>Made to be shared.</h2>
          {item.menuItems.length > 0 ? (
            <div className="menu-grid">
              {item.menuItems.map((menuItem) => (
                <article className="menu-item" key={menuItem.name}>
                  {imageBackground(menuItem.image) && (
                    <div className="menu-item__image" role="img" aria-label={menuItem.name} style={imageBackground(menuItem.image)} />
                  )}
                  <span>{menuItem.foodCategory}</span>
                  <h3>{menuItem.name}</h3>
                  {menuItem.description && <p>{menuItem.description}</p>}
                </article>
              ))}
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

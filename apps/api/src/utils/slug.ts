export function slugifyName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function generateUniqueSlug(
  name: string,
  slugExists: (slug: string) => Promise<boolean>,
): Promise<string> {
  const base = slugifyName(name);
  if (!base) {
    throw new RangeError("Name must contain at least one letter or number");
  }

  let suffix = 1;
  while (true) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    if (!(await slugExists(candidate))) return candidate;
    suffix += 1;
  }
}

// Title -> URL slug. Turkish characters are converted correctly.

const TR = {
  ç: "c", Ç: "c", ğ: "g", Ğ: "g", ı: "i", I: "i", İ: "i", i: "i",
  ö: "o", Ö: "o", ş: "s", Ş: "s", ü: "u", Ü: "u",
  â: "a", Â: "a", î: "i", Î: "i", û: "u", Û: "u",
};

export function slugify(input) {
  if (typeof input !== "string") return "";
  let s = "";
  for (const ch of input.normalize("NFC")) s += TR[ch] ?? ch;
  return s
    .toLowerCase()
    // strip remaining accents (e.g. é -> e)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " ve ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96)
    .replace(/-+$/g, "");
}

// File path safety: guards against path traversal and hidden characters.
export function isSafeSlug(slug) {
  return typeof slug === "string"
    && slug.length > 0 && slug.length <= 96
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function assertSafeSlug(slug) {
  if (!isSafeSlug(slug)) throw new Error(`Invalid slug: ${JSON.stringify(slug)}`);
  return slug;
}

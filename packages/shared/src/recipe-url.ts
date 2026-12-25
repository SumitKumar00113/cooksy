const trackingParameters = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
]);

export function normalizeRecipeUrl(value: string): string {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new TypeError("Recipe URL must use HTTP or HTTPS without credentials.");
  }
  for (const key of [...url.searchParams.keys()]) {
    const normalizedKey = key.toLowerCase();
    if (normalizedKey.startsWith("utm_") || trackingParameters.has(normalizedKey)) {
      url.searchParams.delete(key);
    }
  }
  url.hash = "";
  return url.toString();
}

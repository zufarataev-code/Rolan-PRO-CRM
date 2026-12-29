/** The client's address on Google Maps. On an iPhone the same link opens the Google Maps app when it is installed. */
export function clientMapHref(address: string) {
  const query = address.trim();
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : "";
}

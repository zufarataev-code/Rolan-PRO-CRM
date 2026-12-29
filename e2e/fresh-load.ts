/**
 * Loads the page that is open once more, the way «reload» does, but leaves it first.
 *
 * On a plain reload the page being left could still ask for its icon font (the .woff after a cancelled .woff2). The
 * browser counted that request for the new page, its end was never reported, and «networkidle» waited its full 30
 * seconds (CI, 2026-12-29). With a plain text file of the same site in between, such a late request ends with that
 * file. The address, the sign-in and the browser's stored settings stay the same.
 */
export async function loadAgain(page: any) {
  const url: string = page.url();
  await page.goto(new URL('/robots.txt', url).href);
  await page.goto(url, {waitUntil: 'networkidle'});
}

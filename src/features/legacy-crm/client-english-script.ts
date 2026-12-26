import { CLIENT_ENGLISH_PHRASES, CLIENT_ENGLISH_WORDS } from "@/features/proposals/client-english";

/**
 * The КП's Russian → English dictionary for the papers the working CRM makes for a client (the project's size
 * sheet). One dictionary for both: `rpClientEnglish(text, fallback)` follows `clientEnglish` in client-english.ts,
 * and a text with a word it does not know becomes the fallback, never Russian on a client's page.
 */
const DATA = JSON.stringify({
  phrases: CLIENT_ENGLISH_PHRASES.map(([pattern, english]) => [pattern.source, pattern.flags, english]),
  words: CLIENT_ENGLISH_WORDS,
}).replace(/</g, "\\u003c");

export const CLIENT_ENGLISH_SCRIPT = `(() => {
  const data = ${DATA};
  const phrases = data.phrases.map(([source, flags, english]) => [new RegExp(source, flags), english]);
  const cyrillic = /\\p{Script=Cyrillic}/u;
  window.rpClientEnglish = (text, fallback = '') => {
    const original = String(text == null ? '' : text).trim();
    if (!original) return '';
    if (!cyrillic.test(original)) return original;
    let result = original;
    for (const [pattern, english] of phrases) result = result.replace(pattern, english);
    result = result.replace(/\\p{Script=Cyrillic}[\\p{Script=Cyrillic}\\p{M}]*/gu, word => Object.hasOwn(data.words, word.toLowerCase()) ? data.words[word.toLowerCase()] : word).replace(/\\s{2,}/g, ' ').trim();
    return !result || cyrillic.test(result) ? fallback : result;
  };
})();`;

export const CLIENT_ENGLISH_HTML = `<script id="rp-client-english">${CLIENT_ENGLISH_SCRIPT}</script>`;

/**
 * Safe JSON-LD serialization for inline <script type="application/ld+json">.
 *
 * JSON.stringify does NOT escape the characters that let a string value break
 * out of a <script> element (`</script>`, `<!--`) or that enable other HTML
 * context attacks. When any field of the structured data comes from dynamic
 * data (e.g. AI-generated blog titles/descriptions stored in Firestore), an
 * unescaped `</script>` inside a value would terminate the script tag and
 * allow stored XSS. Escaping `<`, `>` and `&` to their \uXXXX forms keeps the
 * output valid JSON while making script-tag breakout impossible, regardless of
 * the data source.
 */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

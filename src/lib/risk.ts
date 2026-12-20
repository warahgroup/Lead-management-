// Red flag 13: shops selling high-risk goods can get the number restricted.
// The admin checks what a shop sells before turning the bot on.
const RISKY = [
  "alcohol", "liquor", "wine", "beer", "whisky", "whiskey", "vodka", "rum", "toddy", "arrack", "bar ",
  "tobacco", "cigarette", "cigar", "beedi", "bidi", "gutka", "pan masala", "hookah", "vape", "vaping", "e-cig",
  "gambling", "betting", "casino", "lottery", "poker", "rummy", "satta",
  "adult", "sex", "escort", "dating",
  "weapon", "gun", "firearm", "ammunition", "knife",
  "supplement", "steroid", "weight loss pill", "cbd", "cannabis", "ganja",
  "loan", "crypto", "forex", "trading tips",
];

/** The risky words found in a description of what the shop sells. */
export function riskyCategory(category: string): string[] {
  const c = ` ${category.toLowerCase()} `;
  return RISKY.filter((w) => c.includes(w.endsWith(" ") ? ` ${w}` : w)).map((w) => w.trim());
}

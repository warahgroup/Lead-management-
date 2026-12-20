// Works out how the customer writes, so fixed lines and AI replies match:
// Tamil script -> Tamil, Tamil in English letters (Tanglish) -> Tanglish, else English.

export type Lang = "ta" | "tanglish" | "en";

const TAMIL_RE = /[஀-௿]/;

// Common Tanglish words. Two or more hits, or one strong hit in a short
// message, marks the message as Tanglish.
const TANGLISH_WORDS = new Set([
  "enna", "ennaku", "enaku", "epdi", "eppadi", "eppo", "epo", "enga", "engae", "evlo", "evvalavu", "ethana", "yethana",
  "irukka", "iruka", "irukku", "iruku", "irukanga", "irukeengala", "irukingala", "irunthu", "irundhu",
  "venum", "vendum", "venuma", "veanum", "venam", "vendam",
  "sollunga", "solunga", "sollu", "solla", "sonna", "pannunga", "panunga", "pannanum", "pannuvinga", "panna", "pannalama",
  "kidaikuma", "kedaikuma", "kidaikum", "unga", "ungaloda", "ungal", "naan", "nan", "naanga", "nanga", "namma",
  "illa", "illai", "ille", "aama", "amam", "sari", "seri", "podunga", "anuppunga", "anupunga", "kaatunga", "katunga",
  "vilai", "kadai", "konjam", "romba", "nalla", "thambi", "anna", "akka", "machan", "da", "di", "ji", "nga",
  "inniku", "innaiku", "naalaiku", "naalai", "nethu", "ippo", "ipo", "appo", "apdi", "apadiya", "athu", "adhu", "ithu", "idhu",
  "vanakkam", "nandri", "vaanga", "varuma", "varum", "varala", "theriyuma", "theriyum", "pakkalama", "paakalama", "paakanum",
  "kalyanam", "kalyana", "poo", "poov", "maalai", "mandapam", "evlovu", "yevlo", "kammi",
]);

const STRONG = new Set([
  "enna", "epdi", "eppadi", "evlo", "irukka", "irukku", "iruku", "venum", "sollunga", "pannunga", "kidaikuma", "unga",
  "illa", "aama", "vanakkam", "nandri", "inniku", "innaiku", "ippo", "theriyuma", "anuppunga", "podunga",
]);

export function detectLanguage(text: string): Lang {
  if (TAMIL_RE.test(text)) return "ta";
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "en";
  let hits = 0;
  let strong = 0;
  for (const w of words) {
    if (TANGLISH_WORDS.has(w)) hits++;
    if (STRONG.has(w)) strong++;
  }
  // "rate" and "advance" alone are also English, so they never decide on their own.
  if (strong >= 1 && (words.length <= 6 || hits >= 2)) return "tanglish";
  if (hits >= 2 && hits / words.length >= 0.25) return "tanglish";
  return "en";
}

export function languageInstruction(lang: Lang): string {
  switch (lang) {
    case "ta":
      return "The customer writes in Tamil script. Reply in Tamil script.";
    case "tanglish":
      return "The customer writes Tamil in English letters (Tanglish). Reply in Tanglish, the same way, in English letters. Do not use Tamil script.";
    default:
      return "The customer writes in English. Reply in simple English.";
  }
}

type Lines = Record<Lang, string>;

export const LINES = {
  handoff: {
    en: "Thanks for your message! The shop will reply to you soon.",
    tanglish: "Ungal message-ku nandri! Kadai la irundhu seekiram reply pannuvom.",
    ta: "உங்கள் செய்திக்கு நன்றி! கடையிலிருந்து விரைவில் பதில் அனுப்புவோம்.",
  },
  closed: {
    en: "We're closed right now. We'll reply when we open.",
    tanglish: "Ippo kadai close pannirukom. Open aanadhum reply pannuvom.",
    ta: "இப்போது கடை மூடப்பட்டுள்ளது. திறந்ததும் பதில் அனுப்புவோம்.",
  },
  limit: {
    en: "We've answered a lot of questions today. The shop owner will reply to you directly.",
    tanglish: "Innaiku romba kelvigalukku badhil sollitom. Kadai owner neradiya ungalukku reply pannuvaanga.",
    ta: "இன்று நிறைய கேள்விகளுக்கு பதில் சொல்லிவிட்டோம். கடை உரிமையாளர் நேரடியாக உங்களுக்கு பதில் அனுப்புவார்.",
  },
  stop: {
    en: "Done. We won't send you messages unless you write to us. Send START to undo this.",
    tanglish: "Sari. Neenga message pannaama naanga ungalukku message anuppa maatom. Thirumba venumna START anuppunga.",
    ta: "சரி. நீங்கள் எழுதாமல் உங்களுக்கு செய்தி அனுப்ப மாட்டோம். மீண்டும் வேண்டுமென்றால் START அனுப்புங்கள்.",
  },
  start: {
    en: "Welcome back! You can message us any time.",
    tanglish: "Thirumba varaverkirom! Eppo venumnaalum message pannunga.",
    ta: "மீண்டும் வரவேற்கிறோம்! எப்போது வேண்டுமானாலும் செய்தி அனுப்புங்கள்.",
  },
  moreSamples: {
    en: "Want to see more?",
    tanglish: "Innum paakkanuma?",
    ta: "இன்னும் பார்க்க வேண்டுமா?",
  },
  noMoreSamples: {
    en: "That's all our sample photos. Ask us anything else!",
    tanglish: "Ivlo thaan engaloda sample photos. Vera ethavathu kelunga!",
    ta: "இவ்வளவுதான் எங்கள் மாதிரி படங்கள். வேறு ஏதாவது கேளுங்கள்!",
  },
  samplesIntro: {
    en: "Here are some of our work samples.",
    tanglish: "Idho engaloda work samples.",
    ta: "இதோ எங்கள் வேலையின் மாதிரிகள்.",
  },
  fileIntro: {
    en: "Here's our brochure.",
    tanglish: "Idho engaloda brochure.",
    ta: "இதோ எங்கள் விவரக் கையேடு.",
  },
} satisfies Record<string, Lines>;

export function line(key: keyof typeof LINES, lang: Lang): string {
  return LINES[key][lang];
}

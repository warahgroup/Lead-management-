import type { Lang } from "../bot/language";
import type { LeadField } from "./settings";

// Fixed lead lines in the customer's language: English, Tanglish, Tamil.
// Short, one question at a time, like the shop's own staff typing on a phone.

function pick(lang: Lang, en: string, tanglish: string, ta: string): string {
  return lang === "ta" ? ta : lang === "tanglish" ? tanglish : en;
}

export function questionLine(field: LeadField | "decide_by", lang: Lang, ctx: { eventTypes: string[]; packages: string[] }): string {
  const types = ctx.eventTypes.filter((t) => t.toLowerCase() !== "other").slice(0, 4).join(", ");
  const packs = ctx.packages.join(", ");
  switch (field) {
    case "event_type":
      return pick(lang, `What is it for? (${types})`, `Enna function-ku? (${types})`, `எந்த நிகழ்ச்சிக்கு? (${types})`);
    case "event_date":
      return pick(lang, "Which date is the function?", "Enna date-ku venum?", "எந்த தேதிக்கு வேண்டும்?");
    case "place":
      return pick(lang, "Which hall or area?", "Endha hall illa area?", "எந்த மண்டபம் அல்லது பகுதி?");
    case "package":
      return pick(lang, `Which package suits you: ${packs}?`, `${packs}: endha package venum?`, `எந்த பேக்கேஜ் வேண்டும்: ${packs}?`);
    case "name":
      return pick(lang, "May I know your name?", "Unga per enna?", "உங்கள் பெயர் என்ன?");
    case "decide_by":
      return pick(lang, "When will you decide?", "Eppo decide pannuveenga?", "எப்போது முடிவு செய்வீர்கள்?");
  }
}

export function dateLine(status: "free" | "booked" | "rush" | "invalid", lang: Lang, date: string, alts: string[]): string {
  switch (status) {
    case "free":
      return pick(lang, `${date}: we are free that day.`, `${date}: andha naal free-a irukkom.`, `${date}: அன்று நாங்கள் இருக்கிறோம்.`);
    case "booked": {
      const other = alts.length ? alts.join(" or ") : "";
      return other
        ? pick(lang, `Sorry, ${date} is already booked. Nearest free dates: ${other}.`, `Sorry, ${date} already booked. Pakkathula free dates: ${other}.`, `மன்னிக்கவும், ${date} ஏற்கனவே புக் ஆகிவிட்டது. அருகில் உள்ள தேதிகள்: ${other}.`)
        : pick(lang, `Sorry, ${date} is already booked.`, `Sorry, ${date} already booked.`, `மன்னிக்கவும், ${date} ஏற்கனவே புக் ஆகிவிட்டது.`);
    }
    case "rush":
      return pick(lang, `${date} is very soon. The owner will check and confirm with you.`, `${date} romba seekiram. Owner check panni confirm pannuvaanga.`, `${date} மிக அருகில் உள்ளது. உரிமையாளர் சரிபார்த்து உறுதி செய்வார்.`);
    case "invalid":
      return pick(lang, "Sorry, I couldn't read that date. Which date is the function?", "Sorry, date puriyala. Enna date-ku venum?", "மன்னிக்கவும், தேதி புரியவில்லை. எந்த தேதிக்கு வேண்டும்?");
  }
}

export function hotLine(lang: Lang): string {
  return pick(lang, "Thank you! Our team will call you shortly.", "Nandri! Engal team ungalukku seekiram call pannuvaanga.", "நன்றி! எங்கள் குழு விரைவில் உங்களை அழைக்கும்.");
}

export function noticeLine(shopName: string, lang: Lang): string {
  return pick(
    lang,
    `(${shopName} assistant here. We save your enquiry details to follow up. Reply STOP anytime.)`,
    `(${shopName} assistant. Follow up panna unga enquiry details save pannuvom. STOP anuppunga eppo venumnaalum.)`,
    `(${shopName} உதவியாளர். பின்தொடர உங்கள் விசாரணை விவரங்களை சேமிக்கிறோம். எப்போது வேண்டுமானாலும் STOP அனுப்பலாம்.)`,
  );
}

/** The honest answer when someone sincerely asks if this is a bot. Never claims to be a person. */
export function botHonestyLine(shopName: string, lang: Lang): string {
  return pick(
    lang,
    `I'm ${shopName}'s AI assistant. If you'd like to talk to the owner, just say so and they'll call you.`,
    `Naan ${shopName}-oda AI assistant. Owner kitta pesanum-na sollunga, avanga call pannuvaanga.`,
    `நான் ${shopName}-இன் AI உதவியாளர். உரிமையாளரிடம் பேச வேண்டுமென்றால் சொல்லுங்கள், அவர்கள் அழைப்பார்கள்.`,
  );
}

export function humanLine(lang: Lang): string {
  return pick(lang, "Sure! The owner will call or message you soon.", "Sari! Owner seekiram call illa message pannuvaanga.", "சரி! உரிமையாளர் விரைவில் அழைப்பார் அல்லது செய்தி அனுப்புவார்.");
}

export function notInterestedLine(lang: Lang): string {
  return pick(lang, "No problem, we won't follow up. Message us any time.", "Paravaillai, naanga follow up panna maatom. Eppo venumnaalum message pannunga.", "பரவாயில்லை, நாங்கள் பின்தொடர மாட்டோம். எப்போது வேண்டுமானாலும் செய்தி அனுப்புங்கள்.");
}

/** A gentle nudge inside the free 24-hour window, repeating the open question. */
export function nudgeLine(lang: Lang, question: string | null): string {
  const base = pick(lang, "Just checking in.", "Summa check pannrom.", "ஒரு நினைவூட்டல்.");
  return question ? `${base} ${question}` : `${base} ${pick(lang, "Any other questions?", "Vera ethavathu kelvi irukka?", "வேறு ஏதாவது கேள்வி உள்ளதா?")}`;
}

export function instagramMediaLine(lang: Lang): string {
  return pick(
    lang,
    "We'll send the photos and price list on WhatsApp. Could you share your WhatsApp number?",
    "Photos, price list WhatsApp-la anuppurom. Unga WhatsApp number sollunga?",
    "படங்களையும் விலைப் பட்டியலையும் WhatsApp-இல் அனுப்புகிறோம். உங்கள் WhatsApp எண்ணைச் சொல்லுங்கள்?",
  );
}

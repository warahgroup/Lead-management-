// Small fixed checks that need no AI call.

function clean(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[.!?,;:'"()\-_*~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "stop", "unsubscribe", "stop all", "stop messages", "stop msg", "stop sending", "opt out", "optout",
  "stop pannunga", "stop panunga", "message venam", "msg venam", "niruthunga", "நிறுத்து", "நிறுத்துங்கள்",
]);

const START_WORDS = new Set(["start", "subscribe", "unstop", "opt in", "optin", "start again"]);

/** True only when the whole message is a stop request, so "don't stop" or "bus stop" don't count. */
export function isStop(text: string): boolean {
  return STOP_WORDS.has(clean(text));
}

export function isStart(text: string): boolean {
  return START_WORDS.has(clean(text));
}

const YES_WORDS = new Set([
  "yes", "y", "yeah", "yep", "yup", "ok", "okay", "k", "sure", "more", "show more", "send more", "yes please", "please",
  "aama", "amam", "ama", "s", "sari", "seri", "ok sari", "podunga", "anuppunga", "anupunga", "innum", "innum venum",
  "venum", "haan", "ha", "ஆம்", "சரி", "ஆமாம்", "அனுப்புங்கள்", "இன்னும்",
]);

export function isYes(text: string): boolean {
  return YES_WORDS.has(clean(text));
}

// A sincere "are you a bot?" gets an honest answer, never a claim to be human.
const BOT_QUESTION = [
  /\b(are|r) (you|u) (a )?(bot|robot|ai|human|real|machine|computer|person)\b/,
  /\bis this (a )?(bot|robot|ai|real person|human|machine|automated)\b/,
  /\b(am i )?(talking|chatting|speaking) (to|with) (a )?(bot|robot|ai|human|real person|machine)\b/,
  /\b(neenga|nee|ningal) (bot|robot|ai|human|manushan|manusha)\b/,
  /\b(bot|robot|human|manushan|manusha) ?(a|aa)\b/,
  /\breal person ?(a|aa)?\b/,
  /(ரோபோவா|மனிதரா|போட்டா)/,
];

export function isBotQuestion(text: string): boolean {
  const t = clean(text);
  return BOT_QUESTION.some((re) => re.test(t));
}

// Wants a real person: always possible, and the shopkeeper gets an alert.
const HUMAN = [
  /\b(talk|speak|chat) (to|with) (a |the )?(human|person|owner|someone|somebody|staff|manager|agent)\b/,
  /\b(call me|call pannunga|call panunga|phone pannunga|phone panunga|contact me|need a call)\b/,
  /\b(owner|human|manager)( kitta| kita)? (pesanum|pesa venum|venum|number)\b/,
  /\b(real person|human venum|aal venum)\b/,
];

export function wantsHuman(text: string): boolean {
  const t = clean(text);
  return HUMAN.some((re) => re.test(t));
}

// "Not now" ends follow-ups on every channel; the person can still chat.
const NOT_INTERESTED = new Set([
  "not now", "not interested", "no thanks", "no thank you", "no need", "not needed", "dont need", "don t need", "later",
  "venda", "venam", "vendaam", "vendam", "vendam thanks", "venam thanks", "ippo venam", "ippo vendam", "interest illa",
  "already booked", "booked elsewhere", "வேண்டாம்", "இப்போது வேண்டாம்",
]);

export function isNotInterested(text: string): boolean {
  return NOT_INTERESTED.has(clean(text));
}

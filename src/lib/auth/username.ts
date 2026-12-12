/**
 * Username from the full name (Planning §5.5), following the Stitch design (screen 4):
 * first-name initial + "." + transliterated last name, e.g. "أحمد الشناوي" -> "a.shenawy"-like.
 * Uniqueness (numeric suffix) is decided by the database: public.next_username().
 */
const MAP: Record<string, string> = {
  "ء": "", "أ": "a", "ا": "a", "إ": "e", "آ": "a", "ؤ": "o", "ئ": "e",
  "ب": "b", "ت": "t", "ث": "th", "ج": "g", "ح": "h", "خ": "kh", "د": "d",
  "ذ": "z", "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "s", "ض": "d",
  "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "q", "ك": "k",
  "ل": "l", "م": "m", "ن": "n", "ه": "h", "ة": "a", "و": "w", "ي": "y", "ى": "a",
};

const TITLES = /^(?:م|د|أ)\s*\.\s*|^(?:مهندس|دكتور|دكتورة|أستاذ|أستاذة|استاذ|الأستاذ|الدكتور|المهندس)\s+/;

function transliterate(word: string): string {
  let out = "";
  for (const ch of word) {
    if (ch in MAP) out += MAP[ch];
    else if (/[a-z0-9]/i.test(ch)) out += ch.toLowerCase();
  }
  return out;
}

export function usernameBase(fullName: string): string {
  let clean = fullName.normalize("NFC").replace(/[ً-ْـ]/g, "").trim();
  while (TITLES.test(clean)) clean = clean.replace(TITLES, "").trim();

  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "user.znu";

  const first = transliterate(parts[0]).charAt(0);

  // Last name; "عبد X" becomes one name: "abdel" + X.
  let lastWord = parts[parts.length - 1];
  let prefix = "";
  if (parts.length >= 3 && /^(?:عبد|abd)$/i.test(parts[parts.length - 2])) prefix = "abdel";
  else if (/^عبد/.test(lastWord) && lastWord.length > 3) {
    prefix = "abdel";
    lastWord = lastWord.slice(3);
  }
  lastWord = lastWord.replace(/^ال/, "");
  const last = prefix + transliterate(lastWord);

  const base = `${first || "u"}.${last || "znu"}`.replace(/[^a-z0-9.]/g, "");
  return /^[a-z]/.test(base) && base.length >= 3 ? base : "user.znu";
}

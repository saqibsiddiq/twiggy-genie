/** Search tolerance for the way people type Indian food: "biriyani", "panner", "chowmein". */

const SAME_FOOD: Record<string, string> = {
  chowmein: "noodle", chowmin: "noodle", mein: "noodle", parotta: "paratha", porotta: "paratha", vadai: "vada", wada: "vada", golgappa: "pani puri", puchka: "pani puri",
  daal: "dal", dahl: "dal", murgh: "chicken", murg: "chicken", machli: "fish", jhinga: "prawn", shrimp: "prawn", anda: "egg", chawal: "rice", alu: "aloo", wrap: "roll", frankie: "roll",
};

/** Edit distance that counts two swapped letters as one mistake. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}

/** The menu words a typed word most likely means. A word that is not close to anything comes back unchanged. */
export function correct(word: string, menuWords: ReadonlySet<string>): string[] {
  if (menuWords.has(word)) return [word];
  const same = SAME_FOOD[word]?.split(" ");
  if (same?.every((w) => menuWords.has(w))) return same;
  if (word.length < 5) return [word]; // short words are too easy to mistake for one another
  const allowed = word.length >= 8 ? 2 : 1;
  let best = word, score = allowed + 1;
  for (const w of menuWords) {
    if (w.length < 4 || w[0] !== word[0] || Math.abs(w.length - word.length) > allowed) continue;
    const s = distance(word, w);
    if (s < score) { score = s; best = w; }
  }
  return [best];
}

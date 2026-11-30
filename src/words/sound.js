// Sound helpers: turn Tamil script and loose Latin spellings into one "sound key",
// so that "செஸ்ட்", "chest" and "chesst" all compare as the same word.

const VOWELS = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ii', 'உ': 'u', 'ஊ': 'uu',
  'எ': 'e', 'ஏ': 'e', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'o', 'ஔ': 'au',
};
const CONSONANTS = {
  'க': 'k', 'ங': 'n', 'ச': 's', 'ஞ': 'n', 'ட': 't', 'ண': 'n', 'த': 'th',
  'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r', 'ல': 'l', 'வ': 'v',
  'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n', 'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's',
  'ஹ': 'h', 'ஶ': 'sh',
};
const SIGNS = {
  'ா': 'aa', 'ி': 'i', 'ீ': 'ii', 'ு': 'u', 'ூ': 'uu', 'ெ': 'e',
  'ே': 'e', 'ை': 'ai', 'ொ': 'o', 'ோ': 'o', 'ௌ': 'au',
};
const VIRAMA = '்';

export function hasTamil(s) {
  return /[஀-௿]/.test(s || '');
}

/** Rough Tamil script -> Latin transliteration (for matching, not for display). */
export function translit(input) {
  const ch = [...String(input || '').replace(/[​-‍]/g, '')];
  let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    const n = ch[i + 1];
    if (c === 'ஃ') {
      // ஃப is how Tamil writes the English "f" sound
      if (n === 'ப') {
        out += 'f';
        i++;
        const s2 = ch[i + 1];
        if (s2 === VIRAMA) i++;
        else if (SIGNS[s2]) { out += SIGNS[s2]; i++; }
        else out += 'a';
        continue;
      }
      out += 'h';
      continue;
    }
    if (VOWELS[c]) { out += VOWELS[c]; continue; }
    if (CONSONANTS[c]) {
      // ற்ற sounds "ttr", ன்ற sounds "ndr"
      if (c === 'ற' && n === VIRAMA && ch[i + 2] === 'ற') { out += 't'; i++; continue; }
      if (c === 'ன' && n === VIRAMA && ch[i + 2] === 'ற') { out += 'nd'; i++; continue; }
      out += CONSONANTS[c];
      if (n === VIRAMA) i++;
      else if (SIGNS[n]) { out += SIGNS[n]; i++; }
      else out += 'a';
      continue;
    }
    if (c === VIRAMA || SIGNS[c]) continue;
    out += c;
  }
  return out;
}

/** Sound key: forgiving of spelling, voicing (d/t, b/p, g/k), long vowels and doubled letters. */
export function soundKey(input) {
  let s = String(input || '');
  if (hasTamil(s)) s = translit(s);
  s = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  s = s.replace(/[^a-z]/g, '');
  if (!s) return '';
  s = s
    .replace(/zh/g, 'l').replace(/sh/g, 's').replace(/ch/g, 's').replace(/th/g, 't')
    .replace(/dh/g, 't').replace(/ph/g, 'p').replace(/bh/g, 'p').replace(/kh/g, 'k')
    .replace(/gh/g, 'k').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks');
  s = s.replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
  s = s.replace(/d/g, 't').replace(/b/g, 'p').replace(/g/g, 'k').replace(/j/g, 's')
    .replace(/z/g, 's').replace(/w/g, 'v').replace(/f/g, 'p');
  s = s[0] + s.slice(1).replace(/h/g, '');
  s = s.replace(/oo/g, 'u').replace(/ee/g, 'i');
  s = s.replace(/(.)\1+/g, '$1');
  s = s.replace(/ou/g, 'o');
  s = s.replace(/er$/, 'ar');
  return s;
}

/** Stronger key for people's names (Lakshmi ~ லட்சுமி). */
export function nameKey(input) {
  return soundKey(input).replace(/ks|ts/g, 's').replace(/(.)\1+/g, '$1');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** How many spelling slips we forgive for a key of this length. */
export function allowedSlips(len) {
  if (len <= 3) return 0;
  if (len <= 6) return 1;
  return 2;
}

/** Closeness of two keys, 0..1 */
export function similarity(a, b) {
  if (!a || !b) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

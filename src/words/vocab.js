// The words Naap shows and matches: units, measurement names and garment names, in English, Tamil and Hindi.
// "aliases" are other ways the same garment is said or spelled, so "pants", "பேண்ட்" and "पैंट" are all one garment.

export const UNIT_NAMES = {
  in: {"en":["inch","inches"],"ta":"இஞ்ச்","hi":"इंच","short":"in"},
  ft: {"en":["foot","feet"],"ta":"அடி","hi":"फ़ुट","short":"ft"},
  cm: {"en":["centimetre","centimetres"],"ta":"சென்டிமீட்டர்","hi":"सेंटीमीटर","short":"cm"},
  mm: {"en":["millimetre","millimetres"],"ta":"மில்லிமீட்டர்","short":"mm"},
  m: {"en":["metre","metres"],"ta":"மீட்டர்","hi":"मीटर","short":"m"},
};

/** Measurement names, keyed by the id the AI is asked to use. */
export const LABELS = {
  chest: { en: "Chest", ta: "மார்பு", hi: "छाती" },
  waist: { en: "Waist", ta: "இடுப்பு", hi: "कमर" },
  hip: { en: "Hip", ta: "ஹிப்", hi: "हिप" },
  shoulder: { en: "Shoulder", ta: "தோள்", hi: "कंधा" },
  sleeve: { en: "Sleeve", ta: "கை", hi: "आस्तीन" },
  length: { en: "Length", ta: "நீளம்", hi: "लंबाई" },
  neck: { en: "Neck", ta: "கழுத்து", hi: "गला" },
  frontNeck: { en: "Front neck", ta: "முன் கழுத்து", hi: "आगे का गला" },
  backNeck: { en: "Back neck", ta: "பின் கழுத்து", hi: "पीछे का गला" },
  armhole: { en: "Armhole", ta: "ஆர்ம்ஹோல்", hi: "आर्महोल" },
  thigh: { en: "Thigh", ta: "தொடை", hi: "जांघ" },
  knee: { en: "Knee", ta: "முழங்கால்", hi: "घुटना" },
  bottom: { en: "Bottom", ta: "பாட்டம்", hi: "मोहरी" },
  wrist: { en: "Wrist", ta: "மணிக்கட்டு", hi: "कलाई" },
};

/** Garments. */
export const ITEMS = {
  shirt: { en: "Shirt", ta: "சட்டை", hi: "शर्ट", aliases: ["shirt","shirts","sattai","chattai","சட்டை","ஷர்ட்","சர்ட்"] },
  pant: { en: "Pant", ta: "பேன்ட்", hi: "पैंट", aliases: ["pant","pants","trouser","trousers","பேன்ட்","பேண்ட்","பேண்ட்ஸ்","பான்ட்"] },
  blouse: { en: "Blouse", ta: "ரவிக்கை", hi: "ब्लाउज़", aliases: ["blouse","blouses","ravikkai","ravikai","ரவிக்கை","ப்ளவுஸ்","பிளவுஸ்","ஜாக்கெட்"] },
  kurta: { en: "Kurta", ta: "குர்தா", hi: "कुर्ता", aliases: ["kurta","kurti","kurtha","kameez","kamiz","குர்தா","குர்த்தி","कुर्ती","कमीज़"] },
  churidar: { en: "Churidar", ta: "சுடிதார்", hi: "चूड़ीदार", aliases: ["churidar","chudidar","சுடிதார்","चूड़ीदार"] },
  salwar: { en: "Salwar", ta: "சல்வார்", hi: "सलवार", aliases: ["salwar","shalwar","சல்வார்","सलवार"] },
  pyjama: { en: "Pyjama", ta: "பைஜாமா", hi: "पायजामा", aliases: ["pyjama","pajama","payjama","pyjamas","பைஜாமா","पायजामा","पजामा"] },
  suit: { en: "Suit", ta: "சூட்", hi: "सूट", aliases: ["suit","coat","blazer","கோட்","பிளேசர்","कोट","ब्लेज़र"] },
  sherwani: { en: "Sherwani", ta: "ஷெர்வானி", hi: "शेरवानी", aliases: ["sherwani","ஷெர்வானி"] },
  lehenga: { en: "Lehenga", ta: "லெஹங்கா", hi: "लहंगा", aliases: ["lehenga","lehnga","லெஹங்கா"] },
  skirt: { en: "Skirt", ta: "பாவாடை", hi: "स्कर्ट", aliases: ["skirt","petticoat","paavadai","pavadai","பாவாடை","ஸ்கர்ட்","पेटीकोट","घाघरा"] },
  frock: { en: "Frock", ta: "ஃப்ராக்", hi: "फ्रॉक", aliases: ["frock","dress","gown","ஃப்ராக்","கவுன்"] },
  uniform: { en: "Uniform", ta: "யூனிஃபார்ம்", hi: "यूनिफ़ॉर्म", aliases: ["uniform","uniforms","யூனிஃபார்ம்","யூனிபார்ம்"] },
  jacket: { en: "Jacket", ta: "ஜாக்கெட்", hi: "जैकेट", aliases: ["jacket","waistcoat","nehru jacket","modi jacket","coti","ஜாக்கெட்","जैकेट","सदरी"] },
  nightie: { en: "Nightie", ta: "நைட்டி", hi: "नाइटी", aliases: ["nightie","nighty","நைட்டி"] },
};

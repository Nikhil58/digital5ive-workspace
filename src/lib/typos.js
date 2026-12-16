// Conservative typo corrector. Only exact dictionary matches are changed, so
// URLs, codes and abbreviations (e.g. "www", "AAA") are never altered.
export const COMMON_TYPOS = {
  teh: 'the', recieve: 'receive', seperate: 'separate', definately: 'definitely',
  occured: 'occurred', untill: 'until', proejct: 'project', managment: 'management',
  timming: 'timing', corrrecting: 'correcting', learnign: 'learning', thru: 'through',
  wierd: 'weird', accomodate: 'accommodate', wich: 'which', becuase: 'because',
  tommorow: 'tomorrow', enviroment: 'environment', neccessary: 'necessary',
  succesful: 'successful', scheduleing: 'scheduling', collabotation: 'collaboration',
  autentication: 'authentication', dashbaord: 'dashboard', miletsone: 'milestone',
  delivarable: 'deliverable', maintanance: 'maintenance', perfomance: 'performance',
  improvment: 'improvement', shedule: 'schedule', montly: 'monthly', webstie: 'website',
  perticular: 'particular', gamail: 'gmail', i: 'I', dont: "don't", cant: "can't",
  wont: "won't", im: "I'm", ive: "I've", didnt: "didn't", isnt: "isn't"
};

export function analyzeTextForTypos(text) {
  if (!text || typeof text !== 'string') return { typos: [], correctedText: text || '' };
  const typos = [];
  const corrected = text.split(/(\s+)/).map((segment) => {
    const m = segment.match(/^([^a-zA-Z0-9']*)([a-zA-Z0-9']+)([^a-zA-Z0-9']*)$/);
    if (!m) return segment;
    const [, prefix, word, suffix] = m;
    const lower = word.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(COMMON_TYPOS, lower)) return segment;
    // Leave ALL-CAPS words (acronyms) alone, except the pronoun "I".
    if (word.length > 1 && word === word.toUpperCase()) return segment;
    let fixed = COMMON_TYPOS[lower];
    if (lower !== 'i' && word[0] !== word[0].toLowerCase()) {
      fixed = fixed.charAt(0).toUpperCase() + fixed.slice(1);
    }
    if (fixed === word) return segment;
    typos.push({ original: word, suggestion: fixed });
    return `${prefix}${fixed}${suffix}`;
  });
  return { typos, correctedText: corrected.join('') };
}

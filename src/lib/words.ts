export interface Words {
  /** Log-odds to add. */
  weight: number;
  /** What to tell the owner, most telling first. */
  reasons: string[];
}

/** "Need it today" says nothing about today once this many days have passed. */
const SOON_LASTS_DAYS = 14;

/** Forms save "Question? answer" or "Question: answer". Only the answer is the customer's. */
const QUESTION = /^(?:(?:what|when|which|how|are|is|do|does|did|would|will|can|where|why|who|your|have)\b[^?]{0,150}\?|(?!urgent)[^:?]{2,150}:)\s+(?=\S)/i;

/** "Can't come today" is not hurry. */
const REFUSED = /\b(?:not|never|cannot|(?:ca|wo|do|does|did|is|are|could|would|should)n['’]?t)\s+(?:be\s+)?(?:able\s+to\s+)?(?:need|want|buy|order|deliver|visit|com)\w*[^.!?]*/gi;

const DAY = '(?:today|tonight|tomorrow|(?:in|by|before) (?:a|1|2|3|two|three|few|a few) days?|this week(?:end)?|within (?:a|1|one|this) week|within (?:\\d|two|three|a few) days)';

// \b only knows English letters, so the Hindi and Malayalam words stand apart.
const SOON = new RegExp(
  '\\b(?:urgent(?:ly)?|asap|as soon as possible|immediate(?:ly)?|emergency|today itself|jaldi|turant|udane|udan|pettennu|pettannu|vegam|innu thanne|ippo(?:l)? thanne|(?:aaj|abhi|kal) (?:hi )?chahiye|(?:innu|nale) venam)\\b' +
    `|\\b(?:need|needs|needed|want|wants|wanted|require|required|buy|order|deliver|delivery|visit|come|coming)\\b[^.!?]{0,40}\\b${DAY}\\b` +
    `|^${DAY}$|^now$|अर्जेंट|जल्दी|तुरंत|आज ही|അർജന്റ്|ഉടനെ|ഉടൻ|പെട്ടെന്ന്|വേഗം|ഇന്ന് തന്നെ`,
  'i'
);

const LATER =
  /\b(?:just|only|simply) (?:checking|asking|looking|browsing|enquiring|inquiring|exploring)\b(?! for\b)|\bjust (?:for )?(?:an? )?(?:enquiry|inquiry|information)\b|\bnext year\b|\bafter (?:[2-9]|\d\d|two|three|four|five|six|a few|few|some) months?\b|\b(?:no|not in a|not in any) (?:hurry|rush)\b|\bno urgency\b|\bnot (?:very |so |that )?urgent\b|\bnot (?:right )?now\b|\bnot immediate(?:ly)?\b|\bveruthe\b|\bpinne (?:nokkam|mathi)\b|\bbaad (?:mein|me)\b|\b(?:sirf|bas) (?:pooch|puch)|\babhi nahi|\bagle saal\b|अभी नहीं|बाद में|अगले साल|വെറുതെ|പിന്നെ മതി|അടുത്ത വർഷം/i;

const TOO_DEAR = /\b(?:costly|expensive|high price|(?:price|rate|cost)s? (?:is |was |are |were )?(?:too |very |so )?high)\b/i;
const PRICE =
  /\b(?:price|prices|pricing|rate|rates|cost|costs|how much|quotation|quote|emi|vila|ethra|etra|kitna|kitne|daam)\b|दाम|कीमत|कितने|कितना|വില|എത്ര/i;
const SIZE =
  /\b\d+(?:\.\d+)?\s?(?:x\s?\d+|-?\s?seater|ft|feet|foot|inch(?:es)?|cm|mm|metres?|meters?|kg|litres?|liters?|pcs|pieces|nos|sq\.? ?ft|sqft|bhk)\b/i;

const inHurry = (line: string) => SOON.test(line.replace(REFUSED, ''));

/**
 * What the customer's own words say about how ready they are. Fixed rules, not
 * learned: notes on finished people often record the result itself.
 * `ageDays` is null when nobody knows when they wrote.
 */
export function readWords(note: string | undefined, ageDays: number | null): Words {
  const lines = (note ?? '')
    .split('\n')
    .map((line) => line.trim().replace(QUESTION, '').replace(/_/g, ' ').trim())
    .filter(Boolean);
  // A new enquiry goes above the old one, so the first line to mention time is the latest.
  const timed = lines.find((line) => LATER.test(line) || inHurry(line));
  const found: Words = { weight: 0, reasons: [] };
  const add = (weight: number, reason: string) => {
    found.weight += weight;
    found.reasons.push(reason);
  };
  // "Not urgent" also contains "urgent".
  if (timed && LATER.test(timed)) add(-0.6, 'may not buy soon');
  else if (timed && ageDays !== null && ageDays <= SOON_LASTS_DAYS) add(0.6, 'wants it soon');
  if (lines.some((line) => PRICE.test(line)) && !lines.some((line) => TOO_DEAR.test(line))) add(0.25, 'asked about the price');
  if (lines.some((line) => SIZE.test(line))) add(0.15, 'knows the size or quantity');
  return found;
}

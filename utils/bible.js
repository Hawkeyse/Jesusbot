/**
 * Bible verse utilities
 * Uses bible-api.com (free, no key required)
 */

const BOOK_ALIASES = {
  // Old Testament
  gen: 'Genesis', genesis: 'Genesis',
  exo: 'Exodus', exodus: 'Exodus',
  lev: 'Leviticus', leviticus: 'Leviticus',
  num: 'Numbers', numbers: 'Numbers',
  deut: 'Deuteronomy', deuteronomy: 'Deuteronomy',
  josh: 'Joshua', joshua: 'Joshua',
  judg: 'Judges', judges: 'Judges',
  ruth: 'Ruth',
  '1sam': '1 Samuel', '1 samuel': '1 Samuel', 'i samuel': '1 Samuel',
  '2sam': '2 Samuel', '2 samuel': '2 Samuel', 'ii samuel': '2 Samuel',
  '1kgs': '1 Kings', '1 kings': '1 Kings', 'i kings': '1 Kings',
  '2kgs': '2 Kings', '2 kings': '2 Kings', 'ii kings': '2 Kings',
  '1chr': '1 Chronicles', '1 chronicles': '1 Chronicles',
  '2chr': '2 Chronicles', '2 chronicles': '2 Chronicles',
  ezra: 'Ezra',
  neh: 'Nehemiah', nehemiah: 'Nehemiah',
  esth: 'Esther', esther: 'Esther',
  job: 'Job',
  ps: 'Psalms', psalm: 'Psalms', psalms: 'Psalms',
  prov: 'Proverbs', proverb: 'Proverbs', proverbs: 'Proverbs',
  eccl: 'Ecclesiastes', ecc: 'Ecclesiastes', ecclesiastes: 'Ecclesiastes',
  song: 'Song of Solomon', songs: 'Song of Solomon', 'song of solomon': 'Song of Solomon',
  isa: 'Isaiah', isaiah: 'Isaiah',
  jer: 'Jeremiah', jeremiah: 'Jeremiah',
  lam: 'Lamentations', lamentations: 'Lamentations',
  ezek: 'Ezekiel', ezekiel: 'Ezekiel',
  dan: 'Daniel', daniel: 'Daniel',
  hos: 'Hosea', hosea: 'Hosea',
  joel: 'Joel',
  amos: 'Amos',
  obad: 'Obadiah', obadiah: 'Obadiah',
  jonah: 'Jonah',
  mic: 'Micah', micah: 'Micah',
  nah: 'Nahum', nahum: 'Nahum',
  hab: 'Habakkuk', habakkuk: 'Habakkuk',
  zeph: 'Zephaniah', zephaniah: 'Zephaniah',
  hag: 'Haggai', haggai: 'Haggai',
  zech: 'Zechariah', zechariah: 'Zechariah',
  mal: 'Malachi', malachi: 'Malachi',
  // New Testament
  matt: 'Matthew', matthew: 'Matthew', mt: 'Matthew',
  mark: 'Mark', mk: 'Mark',
  luke: 'Luke', lk: 'Luke',
  john: 'John', jn: 'John',
  acts: 'Acts',
  rom: 'Romans', romans: 'Romans',
  '1cor': '1 Corinthians', '1 corinthians': '1 Corinthians', 'i corinthians': '1 Corinthians',
  '2cor': '2 Corinthians', '2 corinthians': '2 Corinthians', 'ii corinthians': '2 Corinthians',
  gal: 'Galatians', galatians: 'Galatians',
  eph: 'Ephesians', ephesians: 'Ephesians',
  phil: 'Philippians', philippians: 'Philippians',
  col: 'Colossians', colossians: 'Colossians',
  '1thess': '1 Thessalonians', '1 thessalonians': '1 Thessalonians',
  '2thess': '2 Thessalonians', '2 thessalonians': '2 Thessalonians',
  '1tim': '1 Timothy', '1 timothy': '1 Timothy',
  '2tim': '2 Timothy', '2 timothy': '2 Timothy',
  titus: 'Titus',
  phlm: 'Philemon', philemon: 'Philemon',
  heb: 'Hebrews', hebrews: 'Hebrews',
  jas: 'James', james: 'James',
  '1pet': '1 Peter', '1 peter': '1 Peter',
  '2pet': '2 Peter', '2 peter': '2 Peter',
  '1john': '1 John', '1 john': '1 John',
  '2john': '2 John', '2 john': '2 John',
  '3john': '3 John', '3 john': '3 John',
  jude: 'Jude',
  rev: 'Revelation', revelation: 'Revelation', apocalypse: 'Revelation'
};

// Supported translations from bible-api.com (public domain only)
const TRANSLATIONS = {
  web: { id: 'web', name: 'World English Bible' },
  kjv: { id: 'kjv', name: 'King James Version' },
  asv: { id: 'asv', name: 'American Standard Version' },
  bbe: { id: 'bbe', name: 'Bible in Basic English' },
  darby: { id: 'darby', name: 'Darby Bible' },
  dra: { id: 'dra', name: 'Douay-Rheims 1899' },
  ylt: { id: 'ylt', name: "Young's Literal Translation" },
  webbe: { id: 'webbe', name: 'World English Bible (British)' },
  'oeb-us': { id: 'oeb-us', name: 'Open English Bible (US)' },
  'oeb-cw': { id: 'oeb-cw', name: 'Open English Bible (Commonwealth)' }
};

// Matches references like: John 3:16, Jn 3:16-18, 1 Cor 13:4, Romans 8:28, etc.
const VERSE_REGEX = /\b((?:1|2|3|I|II|III)?\s?[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?)\s+(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?\b/gi;
const REFERENCE_REGEX = new RegExp(VERSE_REGEX.source, 'gi');
const VERSE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_VERSE_CACHE_ENTRIES = 500;
const verseCache = new Map();
const pendingVerseRequests = new Map();

/**
 * Extract possible Bible references from a message.
 * Returns array of { book, chapter, verse, endVerse?, raw }
 */
function extractReferences(text) {
  const results = [];
  let match;
  REFERENCE_REGEX.lastIndex = 0;

  while ((match = REFERENCE_REGEX.exec(text)) !== null) {
    const rawBook = match[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const book = BOOK_ALIASES[rawBook] || BOOK_ALIASES[rawBook.replace(/\s/g, '')];
    if (!book) continue;

    results.push({
      book,
      chapter: parseInt(match[2], 10),
      verse: parseInt(match[3], 10),
      endVerse: match[4] ? parseInt(match[4], 10) : null,
      raw: match[0]
    });
  }
  return results;
}

/**
 * Fetch a verse (or range) from bible-api.com
 * @param {Object} opts
 * @param {string} opts.book
 * @param {number} opts.chapter
 * @param {number} opts.verse
 * @param {number|null} [opts.endVerse]
 * @param {string} [opts.translation='web'] - translation identifier
 */
async function fetchVerse({ book, chapter, verse, endVerse, translation = 'web' }) {
  const range = endVerse && endVerse > verse
    ? `${verse}-${endVerse}`
    : `${verse}`;

  const trans = TRANSLATIONS[translation]?.id || 'web';
  const cacheKey = `${book.toLowerCase()}:${chapter}:${range}:${trans}`;
  const cached = verseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    verseCache.delete(cacheKey);
    verseCache.set(cacheKey, cached);
    return cached.verse;
  }
  if (cached) verseCache.delete(cacheKey);

  const pending = pendingVerseRequests.get(cacheKey);
  if (pending) return pending;

  const request = fetchVerseFromApi({ book, chapter, verse, range, translation: trans });
  pendingVerseRequests.set(cacheKey, request);
  try {
    const result = await request;
    if (result) {
      if (verseCache.size >= MAX_VERSE_CACHE_ENTRIES) {
        verseCache.delete(verseCache.keys().next().value);
      }
      verseCache.set(cacheKey, { verse: result, expiresAt: Date.now() + VERSE_CACHE_TTL_MS });
    }
    return result;
  } finally {
    pendingVerseRequests.delete(cacheKey);
  }
}

async function fetchVerseFromApi({ book, chapter, verse, range, translation }) {
  const query = encodeURIComponent(`${book} ${chapter}:${range}`);
  const url = `https://bible-api.com/${query}?translation=${translation}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.text) return null;

    // Format each verse with bold number: **16** text...
    let formattedText;
    if (Array.isArray(data.verses) && data.verses.length > 0) {
      formattedText = data.verses
        .map(v => {
          const t = (v.text || '').trim().replace(/\s+/g, ' ');
          return `**${v.verse}** ${t}`;
        })
        .join('\n');
    } else {
      // Fallback: single block of text, prefix with starting verse number
      const plain = data.text.trim().replace(/\s+/g, ' ');
      formattedText = `**${verse}** ${plain}`;
    }

    return {
      reference: data.reference || `${book} ${chapter}:${range}`,
      text: formattedText,
      translation: data.translation_name || TRANSLATIONS[translation]?.name || 'World English Bible',
      translationId: data.translation_id || translation
    };
  } catch (err) {
    console.error('Bible API error:', err.message);
    return null;
  }
}

module.exports = { extractReferences, fetchVerse, BOOK_ALIASES, TRANSLATIONS };

export interface BilingualParagraph {
  readonly index: number; // 1-based [1]..[n]
  readonly english: string;
  readonly vietnamese: string | null;
}

export interface ReadingKeyVocabItem {
  readonly word: string;
  readonly normalized: string;
  readonly paragraphIndex: number; // 1-based [n]
  readonly contextSentence: string;
}

export type SpeechAccent = 'en-US' | 'en-GB';

const READING_STOP_WORDS = new Set([
  'about',
  'above',
  'after',
  'again',
  'against',
  'almost',
  'along',
  'already',
  'also',
  'although',
  'always',
  'among',
  'another',
  'around',
  'because',
  'before',
  'being',
  'below',
  'between',
  'could',
  'during',
  'early',
  'every',
  'first',
  'found',
  'from',
  'given',
  'great',
  'having',
  'however',
  'into',
  'large',
  'later',
  'least',
  'makes',
  'making',
  'many',
  'might',
  'month',
  'months',
  'more',
  'most',
  'much',
  'never',
  'often',
  'only',
  'other',
  'others',
  'over',
  'place',
  'rather',
  'really',
  'right',
  'second',
  'several',
  'should',
  'since',
  'small',
  'some',
  'still',
  'such',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'thing',
  'things',
  'think',
  'this',
  'those',
  'three',
  'through',
  'today',
  'under',
  'until',
  'using',
  'very',
  'water',
  'weeks',
  'where',
  'which',
  'while',
  'within',
  'without',
  'would',
  'years',
]);

const SENTENCE_ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'p.m',
  'a.m',
  'u.s',
  'u.k',
  'fig',
  'no',
]);

function isEnglishSentenceEnd(text: string, idx: number): boolean {
  const ch = text[idx];
  if (ch === '!' || ch === '?') return true;
  if (ch !== '.') return false;

  const prev = idx > 0 ? (text[idx - 1] ?? '') : '';
  const next = idx + 1 < text.length ? (text[idx + 1] ?? '') : '';

  // Decimal numbers like 6.5 or 3.14
  if (/\d/.test(prev) && /\d/.test(next)) return false;

  // Mid-abbreviation dot like "p.m." or "e.g." (next char is another letter)
  if (/[A-Za-z]/.test(next)) return false;

  // Known abbreviations ending with a dot before a space + lowercase continuation (or always for titles)
  const prefix = text.slice(Math.max(0, idx - 10), idx);
  const abbrMatch = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(prefix);
  const abbr = abbrMatch?.[1]?.toLowerCase() ?? '';
  if (abbr && SENTENCE_ABBREVIATIONS.has(abbr)) {
    // Allow "p.m." / "a.m." to end a sentence ONLY if followed by whitespace + uppercase letter or end-of-string
    if (abbr === 'p.m' || abbr === 'a.m') {
      const rest = text.slice(idx + 1).trimStart();
      if (rest.length > 0 && /^[a-z]/.test(rest)) return false;
      return true;
    }
    return false;
  }

  return next === '' || /[\s"'”’)\]]/.test(next);
}

export function splitEnglishSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < cleaned.length; i += 1) {
    if (!isEnglishSentenceEnd(cleaned, i)) continue;
    let end = i + 1;
    while (end < cleaned.length && /[.!?"'”’)\]]/.test(cleaned[end] ?? '')) {
      end += 1;
    }
    const piece = cleaned.slice(start, end).trim();
    if (piece) sentences.push(piece);
    start = end;
    i = end - 1;
  }

  if (start < cleaned.length) {
    const tail = cleaned.slice(start).trim();
    if (tail) sentences.push(tail);
  }

  return sentences;
}

export function splitIntoParagraphStrings(passageText: string): string[] {
  const trimmed = passageText.trim();
  if (!trimmed) return [];

  const blankLineBlocks = trimmed
    .split(/\r?\n\s*\r?\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (blankLineBlocks.length > 1) {
    return blankLineBlocks;
  }

  const singleLineBlocks = trimmed
    .split(/\r?\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (singleLineBlocks.length > 1) {
    return singleLineBlocks;
  }

  // Group single-block passages into clean numbered paragraphs (2 sentences per paragraph)
  // so learners can read and listen segment-by-segment [1]..[n].
  const sentences = splitEnglishSentences(trimmed);
  if (sentences.length <= 3) {
    return [trimmed];
  }

  const grouped: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const chunk = sentences
      .slice(i, i + 2)
      .join(' ')
      .trim();
    if (chunk) grouped.push(chunk);
  }
  return grouped.length > 0 ? grouped : [trimmed];
}

export function alignBilingualParagraphs(
  passageText: string,
  vietnameseParagraphs?: readonly (string | null | undefined)[] | string | null,
): BilingualParagraph[] {
  const englishParagraphs = splitIntoParagraphStrings(passageText);
  const viList: (string | null)[] =
    typeof vietnameseParagraphs === 'string'
      ? splitIntoParagraphStrings(vietnameseParagraphs)
      : Array.isArray(vietnameseParagraphs)
        ? vietnameseParagraphs.map((item) => {
            const val = typeof item === 'string' ? item.trim() : '';
            return val || null;
          })
        : [];

  return englishParagraphs.map((english, idx) => ({
    index: idx + 1,
    english,
    vietnamese: viList[idx] ?? null,
  }));
}

export function extractKeyVocabulary(
  paragraphs: readonly BilingualParagraph[],
  maxItems = 8,
): ReadingKeyVocabItem[] {
  const seen = new Set<string>();
  const scored: Array<ReadingKeyVocabItem & { score: number }> = [];

  for (const para of paragraphs) {
    const sentences = splitEnglishSentences(para.english);
    for (const sentence of sentences) {
      const matches = sentence.match(/[A-Za-z][A-Za-z'-]{4,}/g) ?? [];
      for (const rawWord of matches) {
        const cleaned = rawWord.replace(/^['-]+|['-]+$/g, '');
        const normalized = cleaned.toLowerCase();
        if (normalized.length < 5 || READING_STOP_WORDS.has(normalized) || seen.has(normalized)) {
          continue;
        }
        seen.add(normalized);
        // Prefer rich academic / domain words (longer words or hyphenated compounds).
        const score = normalized.length + (normalized.includes('-') ? 3 : 0);
        scored.push({
          word: cleaned,
          normalized,
          paragraphIndex: para.index,
          contextSentence: sentence,
          score,
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.paragraphIndex - b.paragraphIndex);
  return scored
    .slice(0, Math.max(1, maxItems))
    .sort((a, b) => a.paragraphIndex - b.paragraphIndex || a.normalized.localeCompare(b.normalized))
    .map(({ word, normalized, paragraphIndex, contextSentence }) => ({
      word,
      normalized,
      paragraphIndex,
      contextSentence,
    }));
}

export function mapHighlightKeywordsByParagraph(
  vocabItems: readonly ReadingKeyVocabItem[],
): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  for (const item of vocabItems) {
    const list = map[item.paragraphIndex] ?? [];
    if (!list.includes(item.word)) {
      list.push(item.word);
    }
    map[item.paragraphIndex] = list;
  }
  return map;
}

export function findParagraphIndexForSnippet(
  paragraphs: readonly BilingualParagraph[],
  snippet: string | null | undefined,
): number | null {
  if (!snippet) return null;
  const target = snippet.trim().toLowerCase();
  if (!target) return null;
  for (const para of paragraphs) {
    if (para.english.toLowerCase().includes(target)) {
      return para.index;
    }
  }
  const tokens = Array.from(
    new Set(
      target
        .replace(/[^a-z0-9\s]/gi, ' ')
        .split(/\s+/)
        .filter((token) => token.length >= 4),
    ),
  );
  if (tokens.length === 0) return null;
  let bestIndex: number | null = null;
  let bestHits = 0;
  for (const para of paragraphs) {
    const lower = para.english.toLowerCase();
    let hits = 0;
    for (const token of tokens) {
      if (lower.includes(token)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIndex = para.index;
    }
  }
  return bestHits >= 2 ? bestIndex : null;
}

export function pickVoiceForAccent(
  voices: readonly SpeechSynthesisVoice[],
  accent: SpeechAccent,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const target = accent.toLowerCase();
  const exact = voices.find((voice) => voice.lang.toLowerCase().replace('_', '-') === target);
  if (exact) return exact;
  const prefix = target.split('-')[0] ?? 'en';
  const regionHint =
    accent === 'en-GB' ? /\b(uk|british|gb|united kingdom)\b/i : /\b(us|american|united states)\b/i;
  const byName = voices.find(
    (voice) => voice.lang.toLowerCase().startsWith(prefix) && regionHint.test(voice.name),
  );
  if (byName) return byName;
  return voices.find((voice) => voice.lang.toLowerCase().startsWith(prefix)) ?? null;
}

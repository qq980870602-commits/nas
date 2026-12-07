import {metadataPatch} from './book-metadata.mjs';
import {isNoiseSearchItem, scoreSearchRelevance} from './search-filter.mjs';

const CN_DIGITS = {'零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9};
const CN_UNITS = {'十': 10, '百': 100, '千': 1000, '万': 10000};

export function chineseToNumber(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0;
  let section = 0;
  let number = 0;
  let matchedAny = false;
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      number = CN_DIGITS[ch];
      matchedAny = true;
    } else if (ch in CN_UNITS) {
      matchedAny = true;
      const unit = CN_UNITS[ch];
      if (unit === 10000) {
        section = (section + number) * unit;
        total += section;
        section = 0;
        number = 0;
      } else {
        if (number === 0 && unit === 10 && section === 0) number = 1;
        section += number * unit;
        number = 0;
      }
    } else {
      return null;
    }
  }
  return matchedAny ? total + section + number : null;
}

export function parseChapterNumber(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return null;
  const m1 = /第\s*([0-9零〇一二两三四五六七八九十百千万]+)\s*[章回节卷话集]/i.exec(clean);
  if (m1) return chineseToNumber(m1[1]);
  const m2 = /^\s*(\d{1,6})(?:[\s.:：、\-_]|$)/.exec(clean);
  if (m2) return Number(m2[1]);
  const m3 = /\bchapter\s*(\d{1,6})\b/i.exec(clean);
  if (m3) return Number(m3[1]);
  return null;
}

export function normalizeChapterTitle(title = '') {
  return String(title || '')
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/^\s*(?:第\s*[0-9零〇一二两三四五六七八九十百千万]+\s*[章回节卷话集]|chapter\s*\d+|\d+\s*[.、:：\-_])\s*/i, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase()
    .trim();
}

export function matchChapterIndex(oldChapters = [], oldIndex = 0, newChapters = []) {
  if (!Array.isArray(newChapters) || !newChapters.length) {
    return {index: 0, matchType: 'fallback', matchedTitle: ''};
  }
  const safeOldIndex = Math.max(0, Math.min((oldChapters?.length || 1) - 1, oldIndex || 0));
  const oldTitle = oldChapters?.[safeOldIndex]?.title || '';
  const oldNorm = normalizeChapterTitle(oldTitle);
  const oldNum = parseChapterNumber(oldTitle);

  // 1. Exact normalized core title match (prefer closest index if duplicates exist)
  if (oldNorm.length >= 2) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < newChapters.length; i++) {
      if (normalizeChapterTitle(newChapters[i]?.title) === oldNorm) {
        const dist = Math.abs(i - safeOldIndex);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
    }
    if (bestIdx >= 0) {
      return {index: bestIdx, matchType: 'exact_title', matchedTitle: newChapters[bestIdx].title || ''};
    }
  }

  // 2. Substring core title match
  if (oldNorm.length >= 2) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < newChapters.length; i++) {
      const candNorm = normalizeChapterTitle(newChapters[i]?.title);
      if (candNorm.length >= 2 && (candNorm.includes(oldNorm) || oldNorm.includes(candNorm))) {
        const dist = Math.abs(i - safeOldIndex);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
    }
    if (bestIdx >= 0) {
      return {index: bestIdx, matchType: 'partial_title', matchedTitle: newChapters[bestIdx].title || ''};
    }
  }

  // 3. Chapter number match (e.g. 第254章 <-> 第二百五十四章)
  if (oldNum !== null) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < newChapters.length; i++) {
      if (parseChapterNumber(newChapters[i]?.title) === oldNum) {
        const dist = Math.abs(i - safeOldIndex);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
    }
    if (bestIdx >= 0) {
      return {index: bestIdx, matchType: 'chapter_number', matchedTitle: newChapters[bestIdx].title || ''};
    }
  }

  // 4. Fallback to closest index
  const fallbackIndex = Math.max(0, Math.min(newChapters.length - 1, safeOldIndex));
  return {index: fallbackIndex, matchType: 'fallback', matchedTitle: newChapters[fallbackIndex]?.title || ''};
}

function normBookText(str = '') {
  return String(str || '').replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
}

export function rankSwitchCandidates(book, candidates = []) {
  const targetTitle = normBookText(book?.title);
  const targetAuthor = normBookText(book?.author);
  const currentSourceUrl = book?.source?.bookSourceUrl || '';
  const currentBookUrl = book?.originUrl || book?.url || '';

  const dedup = new Map();
  for (const item of candidates) {
    if (!item?.source?.bookSourceUrl || !item?.book?.url) continue;
    if (isNoiseSearchItem(item.book)) continue;
    const key = `${item.source.bookSourceUrl}::${item.book.url}`;
    if (dedup.has(key)) continue;
    const candTitle = normBookText(item.book.title);
    const candAuthor = normBookText(item.book.author);
    const isCurrent = item.source.bookSourceUrl === currentSourceUrl && item.book.url === currentBookUrl;

    const rel = scoreSearchRelevance(item.book, book?.title || '');
    // Filter out totally unrelated recommendations when switching source (keep current book if present)
    if (!isCurrent && targetTitle && rel.score <= 0) continue;

    let score = rel.score;
    if (candAuthor && targetAuthor) {
      if (candAuthor === targetAuthor) score += 40;
      else if (candAuthor.includes(targetAuthor) || targetAuthor.includes(candAuthor)) score += 20;
    }
    if (item.book.latestChapter) score += 8;
    if (isCurrent) score -= 30;
    dedup.set(key, {...item, isCurrent, score});
  }

  return [...dedup.values()].sort((a, b) => b.score - a.score);
}

export function applySourceSwitch(book, targetSource, candidate, newChapters, info = null) {
  if (!Array.isArray(newChapters) || !newChapters.length) {
    throw new Error('目标书源未解析出有效目录，已保留原书源');
  }
  const matched = matchChapterIndex(book.chapters, book.index, newChapters);
  const mergedInfo = info ? {...candidate, ...info} : candidate;
  const patch = metadataPatch(mergedInfo);
  const nextBook = {
    ...book,
    ...patch,
    title: book.title || mergedInfo.title,
    author: mergedInfo.author || book.author || '',
    coverUrl: mergedInfo.coverUrl || book.coverUrl || '',
    source: targetSource,
    originUrl: candidate.url,
    url: candidate.url,
    originName: mergedInfo.originName || targetSource.bookSourceName,
    dahuilang: mergedInfo.dahuilang || undefined,
    chapters: newChapters.map(c => ({...c})),
    index: matched.index,
    progress: 0,
    latestChapter: newChapters[newChapters.length - 1]?.title || mergedInfo.latestChapter || '',
    newChaptersCount: 0,
    catalogUpdatedAt: Date.now(),
    lastRead: Date.now()
  };
  return {book: nextBook, matched};
}

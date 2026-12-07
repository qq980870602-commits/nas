const NOISE_TITLE_PATTERNS = [
  /^(?:没有找到|未找到|暂无|搜索失败|找不到|无结果|查无此书)/,
  /没有找到包含.{0,40}(?:书籍|小说|结果|内容)/,
  /^(?:请更换|换个关键词|请输入|提示[:：]|公告[:：]|温馨提示)/,
  /^(?:登录|注册|报错|反馈|求书|留言)/
];

export function isNoiseSearchItem(item) {
  const title = String(item?.title || '').trim();
  if (!title) return true;
  if (NOISE_TITLE_PATTERNS.some(re => re.test(title))) return true;
  return false;
}

export function normalizeSearchText(str = '') {
  return String(str || '')
    .replace(/《|》|【[^】]*】|\[[^\]]*\]|\([^)]*\)|（[^）]*）/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase()
    .trim();
}

export function normalizeLooseText(str = '') {
  return String(str || '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase()
    .trim();
}

function splitKeywordUnits(cleanKw) {
  if (!cleanKw) return [];
  const units = [];
  if (cleanKw.length <= 2) return [cleanKw];
  // Bigrams cover Chinese compound words reliably without needing a heavy tokenizer
  for (let i = 0; i < cleanKw.length - 1; i++) {
    units.push(cleanKw.slice(i, i + 2));
  }
  return [...new Set(units)];
}

export function scoreSearchRelevance(item, keyword) {
  if (isNoiseSearchItem(item)) return {score: -1, tier: 'noise'};
  const rawKw = String(keyword || '').trim();
  // Support Dahuilang shortcut syntax like "x:国民律师@番茄"
  const cleanKeywordRaw = rawKw.replace(/^[a-zA-Z]:/, '').split('@')[0].trim();
  const kw = normalizeSearchText(cleanKeywordRaw) || normalizeLooseText(cleanKeywordRaw);
  if (!kw) return {score: 50, tier: 'exact'};

  const coreTitle = normalizeSearchText(item.title);
  const fullTitle = normalizeLooseText(item.title);
  const author = normalizeLooseText(item.author);

  // Tier 1: Exact core title or exact author match
  if (coreTitle === kw || fullTitle === kw) {
    return {score: 120 + (item.author ? 5 : 0) + (item.latestChapter ? 3 : 0), tier: 'exact'};
  }
  if (author && author === kw) {
    return {score: 110, tier: 'exact'};
  }

  // Tier 2: Full keyword contained in title or author
  if (coreTitle.includes(kw) || fullTitle.includes(kw)) {
    const startsWith = coreTitle.startsWith(kw) || fullTitle.startsWith(kw);
    const lengthBonus = Math.max(0, 15 - Math.abs(coreTitle.length - kw.length));
    return {score: 85 + (startsWith ? 10 : 0) + lengthBonus, tier: 'strong'};
  }
  if (author && author.includes(kw)) {
    return {score: 80, tier: 'strong'};
  }

  // Tier 3: Ordered character subsequence or bigram overlap (e.g. "国民小律师" for "国民律师")
  const chars = [...kw];
  let pos = 0;
  let orderedHits = 0;
  for (const ch of chars) {
    const found = fullTitle.indexOf(ch, pos);
    if (found >= 0) {
      orderedHits++;
      pos = found + 1;
    }
  }
  if (chars.length >= 3 && orderedHits === chars.length) {
    const spanBonus = Math.max(0, 10 - Math.max(0, fullTitle.length - kw.length));
    return {score: 70 + spanBonus, tier: 'strong'};
  }

  const bigrams = splitKeywordUnits(kw);
  if (bigrams.length >= 2) {
    const titleBigramHits = bigrams.filter(bg => fullTitle.includes(bg)).length;
    const authorBigramHits = author ? bigrams.filter(bg => author.includes(bg)).length : 0;
    const ratio = Math.max(titleBigramHits, authorBigramHits) / bigrams.length;
    if (ratio >= 0.5) {
      return {score: Math.round(40 + ratio * 25), tier: 'partial'};
    }
  }

  // Irrelevant recommendation/noise item
  return {score: 0, tier: 'irrelevant'};
}

export function cleanAndRankSearchResults(results = [], keyword = '') {
  const cleaned = [];
  const seen = new Set();
  let removedNoise = 0;

  for (const item of results) {
    if (!item || isNoiseSearchItem(item)) {
      removedNoise++;
      continue;
    }
    const sourceKey = item._source?.bookSourceUrl || '';
    const dedupKey = `${sourceKey}::${item.url || ''}::${item.title}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const rel = scoreSearchRelevance(item, keyword);
    cleaned.push({...item, _relevance: rel.score, _tier: rel.tier});
  }

  cleaned.sort((a, b) => {
    if (b._relevance !== a._relevance) return b._relevance - a._relevance;
    const aHasAuthor = a.author ? 1 : 0;
    const bHasAuthor = b.author ? 1 : 0;
    if (bHasAuthor !== aHasAuthor) return bHasAuthor - aHasAuthor;
    return 0;
  });

  const relevant = cleaned.filter(x => x._relevance > 0);
  const irrelevantCount = cleaned.length - relevant.length;
  const allIrrelevant = cleaned.length > 0 && relevant.length === 0;

  return {
    all: cleaned,
    relevant,
    removedNoise,
    irrelevantCount,
    allIrrelevant
  };
}

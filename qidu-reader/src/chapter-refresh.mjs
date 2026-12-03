// Merge freshly fetched catalog chapters with existing cached chapters while preserving reading position.
export function mergeRefreshedChapters(existingChapters = [], freshChapters = [], currentIndex = 0) {
  if (!Array.isArray(freshChapters) || !freshChapters.length) {
    return {chapters: existingChapters, index: currentIndex, added: 0};
  }
  const byUrl = new Map();
  const byTitle = new Map();
  for (const ch of existingChapters || []) {
    if (ch?.url && !byUrl.has(ch.url)) byUrl.set(ch.url, ch);
    if (ch?.title && !byTitle.has(ch.title)) byTitle.set(ch.title, ch);
  }

  const currentChapter = existingChapters?.[currentIndex];
  const merged = freshChapters.map(fresh => {
    const prev = (fresh?.url && byUrl.get(fresh.url)) || (fresh?.title && byTitle.get(fresh.title));
    if (!prev) return {...fresh};
    return {
      ...prev,
      ...fresh,
      content: prev.content,
      communityReviews: prev.communityReviews,
      communityLoaded: prev.communityLoaded,
      communityVersion: prev.communityVersion,
      communityError: prev.communityError,
      cacheSourceOrigin: prev.cacheSourceOrigin
    };
  });

  let nextIndex = Math.max(0, Math.min(merged.length - 1, currentIndex || 0));
  if (currentChapter) {
    const bySameUrl = currentChapter.url ? merged.findIndex(c => c.url === currentChapter.url) : -1;
    const bySameTitle = bySameUrl < 0 && currentChapter.title ? merged.findIndex(c => c.title === currentChapter.title) : -1;
    if (bySameUrl >= 0) nextIndex = bySameUrl;
    else if (bySameTitle >= 0) nextIndex = bySameTitle;
  }

  const added = Math.max(0, merged.length - (existingChapters?.length || 0));
  return {chapters: merged, index: nextIndex, added};
}

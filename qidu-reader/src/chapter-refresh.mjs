// Merge freshly fetched catalog chapters with existing cached chapters while preserving reading position.
// - append: true  -> keep all existing chapters and append/update newly fetched continuation pages.
// - partial: true -> freshChapters is a truncated prefix (still has nextTocUrl); never drop existing trailing chapters.
export function mergeRefreshedChapters(
  existingChapters = [],
  freshChapters = [],
  currentIndex = 0,
  {append = false, partial = false} = {}
) {
  const existing = Array.isArray(existingChapters) ? existingChapters : [];
  if (!Array.isArray(freshChapters) || !freshChapters.length) {
    return {chapters: existing, index: currentIndex, added: 0};
  }

  const mergeOne = (prev, fresh) => {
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
  };

  const currentChapter = existing[currentIndex];
  let merged;

  if (append && existing.length) {
    merged = existing.map(ch => ({...ch}));
    const idxByUrl = new Map();
    const idxByTitle = new Map();
    merged.forEach((ch, idx) => {
      if (ch?.url && !idxByUrl.has(ch.url)) idxByUrl.set(ch.url, idx);
      if (ch?.title && !idxByTitle.has(ch.title)) idxByTitle.set(ch.title, idx);
    });
    for (const fresh of freshChapters) {
      const hitIdx = (fresh?.url && idxByUrl.has(fresh.url))
        ? idxByUrl.get(fresh.url)
        : (fresh?.title && idxByTitle.has(fresh.title) ? idxByTitle.get(fresh.title) : -1);
      if (hitIdx >= 0) {
        merged[hitIdx] = mergeOne(merged[hitIdx], fresh);
      } else {
        const nextIdx = merged.length;
        merged.push({...fresh});
        if (fresh?.url && !idxByUrl.has(fresh.url)) idxByUrl.set(fresh.url, nextIdx);
        if (fresh?.title && !idxByTitle.has(fresh.title)) idxByTitle.set(fresh.title, nextIdx);
      }
    }
  } else {
    const byUrl = new Map();
    const byTitle = new Map();
    for (const ch of existing) {
      if (ch?.url && !byUrl.has(ch.url)) byUrl.set(ch.url, ch);
      if (ch?.title && !byTitle.has(ch.title)) byTitle.set(ch.title, ch);
    }

    merged = freshChapters.map(fresh => {
      const prev = (fresh?.url && byUrl.get(fresh.url)) || (fresh?.title && byTitle.get(fresh.title));
      return mergeOne(prev, fresh);
    });

    if (partial && existing.length > merged.length) {
      const seenUrl = new Set(merged.map(c => c?.url).filter(Boolean));
      const seenTitle = new Set(merged.map(c => c?.title).filter(Boolean));
      for (const prev of existing) {
        const dup = (prev?.url && seenUrl.has(prev.url)) || (!prev?.url && prev?.title && seenTitle.has(prev.title));
        if (!dup) {
          merged.push({...prev});
          if (prev?.url) seenUrl.add(prev.url);
          if (prev?.title) seenTitle.add(prev.title);
        }
      }
    }
  }

  let nextIndex = Math.max(0, Math.min(merged.length - 1, currentIndex || 0));
  if (currentChapter) {
    const bySameUrl = currentChapter.url ? merged.findIndex(c => c.url === currentChapter.url) : -1;
    const bySameTitle = bySameUrl < 0 && currentChapter.title ? merged.findIndex(c => c.title === currentChapter.title) : -1;
    if (bySameUrl >= 0) nextIndex = bySameUrl;
    else if (bySameTitle >= 0) nextIndex = bySameTitle;
  }

  const added = Math.max(0, merged.length - existing.length);
  return {chapters: merged, index: nextIndex, added};
}

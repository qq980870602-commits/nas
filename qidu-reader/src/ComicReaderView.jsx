import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';

const COMIC_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function buildImageSource(uri) {
  let referer = '';
  try { referer = new URL(uri).origin + '/'; } catch {}
  return {
    uri,
    headers: {
      'User-Agent': COMIC_UA,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      ...(referer ? {Referer: referer} : {})
    }
  };
}

function ComicPage({uri, index, width, onTap}) {
  const [ratio, setRatio] = useState(1.42);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const imgSource = buildImageSource(uri);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    setLoading(true);
    const onSize = (w, h) => {
      if (alive && w > 0 && h > 0) setRatio(Math.max(0.35, Math.min(4.5, h / w)));
    };
    if (typeof Image.getSizeWithHeaders === 'function') {
      Image.getSizeWithHeaders(uri, imgSource.headers, onSize, () => {});
    } else {
      Image.getSize(uri, onSize, () => {});
    }
    return () => { alive = false; };
  }, [uri, retryKey]);

  const height = Math.round(width * ratio);

  return (
    <Pressable onPress={onTap} style={{width, minHeight: Math.min(height, 260), backgroundColor: '#111413'}}>
      {failed ? (
        <Pressable
          onPress={() => { setFailed(false); setLoading(true); setRetryKey(k => k + 1); }}
          style={[s.errBox, {height: 220}]}
        >
          <Text style={s.errText}>第 {index + 1} 页加载失败，点击重试</Text>
        </Pressable>
      ) : (
        <View style={{width, height, justifyContent: 'center', alignItems: 'center'}}>
          <Image
            key={uri + ':' + retryKey}
            source={imgSource}
            resizeMode="contain"
            style={{width, height}}
            onLoad={e => {
              const src = e?.nativeEvent?.source;
              if (src?.width > 0 && src?.height > 0) {
                setRatio(Math.max(0.35, Math.min(4.5, src.height / src.width)));
              }
              setLoading(false);
            }}
            onLoadEnd={() => setLoading(false)}
            onError={() => { setLoading(false); setFailed(true); }}
          />
          {loading && (
            <View pointerEvents="none" style={s.loadingOverlay}>
              <ActivityIndicator color="#34D399" />
              <Text style={s.loadingText}>第 {index + 1} 页加载中…</Text>
            </View>
          )}
        </View>
      )}
    </Pressable>
  );
}

export default function ComicReaderView({book, chapter, error = '', onRetry, onSwitchSource, onProgress, onChapter, onMenu}) {
  const {width} = useWindowDimensions();
  const images = Array.isArray(chapter?.images) ? chapter.images : [];
  const hasPrev = (book?.index || 0) > 0;
  const hasNext = (book?.index || 0) < (book?.chapters?.length || 1) - 1;

  const handleScroll = useCallback(e => {
    const {contentOffset, contentSize, layoutMeasurement} = e.nativeEvent;
    const maxScroll = Math.max(1, contentSize.height - layoutMeasurement.height);
    const pct = Math.max(0, Math.min(0.999, contentOffset.y / maxScroll));
    onProgress?.(pct);
  }, [onProgress]);

  if (!images.length) {
    return (
      <Pressable onPress={onMenu} style={s.emptyWrap}>
        {error ? (
          <View style={s.errCard}>
            <Text style={s.errCardTitle}>漫画加载失败：{error}</Text>
            <View style={s.footerRow}>
              {onRetry && (
                <Pressable onPress={onRetry} style={[s.navBtn, s.navBtnPrimary]}>
                  <Text style={[s.navBtnText, {color: '#FFFFFF'}]}>↻ 重试本话</Text>
                </Pressable>
              )}
              {onSwitchSource && (
                <Pressable onPress={onSwitchSource} style={s.navBtn}>
                  <Text style={s.navBtnText}>⇄ 换源</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : (
          <>
            <ActivityIndicator color="#34D399" />
            <Text style={s.emptyText}>正在加载漫画图片…</Text>
            <Text style={s.emptySub}>单击屏幕可唤出顶部返回与菜单</Text>
          </>
        )}
      </Pressable>
    );
  }

  return (
    <FlatList
      key={`${book.id}:${book.index}:${images.length}`}
      data={images}
      keyExtractor={(uri, idx) => `${idx}:${uri}`}
      style={{flex: 1, backgroundColor: '#111413'}}
      contentContainerStyle={{paddingBottom: 60}}
      initialNumToRender={3}
      maxToRenderPerBatch={3}
      windowSize={5}
      removeClippedSubviews
      onScroll={handleScroll}
      scrollEventThrottle={300}
      ListHeaderComponent={
        <Pressable onPress={onMenu} style={s.header}>
          <Text style={s.chapterTitle} numberOfLines={2}>{chapter?.title || `第 ${(book?.index || 0) + 1} 话`}</Text>
          <Text style={s.chapterMeta}>条漫模式 · 共 {images.length} 页 · 单击图片唤出菜单</Text>
        </Pressable>
      }
      renderItem={({item, index}) => (
        <ComicPage uri={item} index={index} width={width} onTap={onMenu} />
      )}
      ListFooterComponent={
        <View style={s.footer}>
          <Text style={s.footerMeta}>本话已看完（共 {images.length} 页）</Text>
          <View style={s.footerRow}>
            <Pressable
              disabled={!hasPrev}
              onPress={() => onChapter?.(-1)}
              style={[s.navBtn, !hasPrev && {opacity: 0.4}]}
            >
              <Text style={s.navBtnText}>‹ 上一话</Text>
            </Pressable>
            <Pressable
              onPress={() => onChapter?.(1)}
              style={[s.navBtn, s.navBtnPrimary]}
            >
              <Text style={[s.navBtnText, {color: '#FFFFFF'}]}>{hasNext ? '下一话 ›' : '检查更新 ›'}</Text>
            </Pressable>
          </View>
        </View>
      }
    />
  );
}

const s = StyleSheet.create({
  emptyWrap: {flex: 1, backgroundColor: '#111413', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 24},
  emptyText: {color: '#CBD5D0', fontSize: 14},
  emptySub: {color: '#6B7280', fontSize: 12},
  errCard: {backgroundColor: '#1B2220', borderRadius: 20, padding: 20, gap: 16, borderWidth: 1, borderColor: '#2F3D38', width: '100%', maxWidth: 360, alignItems: 'center'},
  errCardTitle: {color: '#FDE68A', fontSize: 14, lineHeight: 21, textAlign: 'center'},
  header: {paddingTop: 56, paddingBottom: 16, paddingHorizontal: 18, backgroundColor: '#151918', gap: 4},
  chapterTitle: {color: '#F3F4F6', fontSize: 17, fontWeight: '700'},
  chapterMeta: {color: '#9CA3AF', fontSize: 12},
  loadingOverlay: {position: 'absolute', alignItems: 'center', gap: 6, backgroundColor: 'rgba(17,20,19,0.72)', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14},
  loadingText: {color: '#CBD5D0', fontSize: 12},
  errBox: {alignItems: 'center', justifyContent: 'center', backgroundColor: '#1A1F1D', borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#2B3330'},
  errText: {color: '#FBBF24', fontSize: 13},
  footer: {padding: 24, gap: 14, alignItems: 'center', backgroundColor: '#151918'},
  footerMeta: {color: '#9CA3AF', fontSize: 13},
  footerRow: {flexDirection: 'row', gap: 12},
  navBtn: {paddingHorizontal: 22, paddingVertical: 12, borderRadius: 22, backgroundColor: '#242C29', borderWidth: 1, borderColor: '#36423D'},
  navBtnPrimary: {backgroundColor: '#1C8C62', borderColor: '#34D399'},
  navBtnText: {color: '#E5E7EB', fontSize: 14, fontWeight: '700'}
});

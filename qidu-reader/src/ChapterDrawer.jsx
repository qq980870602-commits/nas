import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import SafeScreen from './SafeScreen.jsx';

const ROW_HEIGHT = 76;

export default function ChapterDrawer({book, onClose, onSelect, onRefreshCatalog, onLoadMoreCatalog, onPrefetchAhead, refreshing = false, refreshNote = '', busy}) {
  const [reverse, setReverse] = useState(false);
  const [query, setQuery] = useState('');
  const [locateTick, setLocateTick] = useState(0);
  const list = useRef(null);

  const chapters = Array.isArray(book?.chapters) ? book.chapters : [];
  const safeBookIndex = chapters.length ? Math.max(0, Math.min(chapters.length - 1, book.index || 0)) : -1;
  const isOnline = !!book?.source;
  const hasMoreToc = isOnline && !!book?.tocNextUrl;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const mapped = chapters
      .map((c, index) => ({...c, index}))
      .filter(c => !q || String(c.title || '').toLowerCase().includes(q) || String(c.index + 1) === q);
    return reverse ? mapped.reverse() : mapped;
  }, [chapters, reverse, query]);

  const current = rows.findIndex(c => c.index === safeBookIndex);

  useEffect(() => {
    if (!locateTick || query.trim() !== '' || current < 0 || current >= rows.length) return;
    const frame = requestAnimationFrame(() => {
      try {
        list.current?.scrollToIndex({index: current, viewPosition: 0.4, animated: false});
      } catch {
        list.current?.scrollToOffset({offset: Math.max(0, current * ROW_HEIGHT - ROW_HEIGHT * 2), animated: false});
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [locateTick, query, current, rows.length]);

  const locate = () => {
    setQuery('');
    setLocateTick(t => t + 1);
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.mask}>
        <Pressable accessibilityLabel="关闭目录" onPress={onClose} style={{flex: 1}} />
        <View style={s.sheet}>
          <SafeScreen style={{flex: 1, backgroundColor: '#FAFBF9'}}>
            <View style={s.handle} />
            <View style={s.header}>
              {isOnline ? (
                <View style={s.pillGroup}>
                  {onPrefetchAhead && (
                    <Pressable
                      disabled={busy || refreshing}
                      onPress={onPrefetchAhead}
                      accessibilityLabel="缓存后续章节"
                      style={({pressed}) => [s.pillIconBtn, pressed && {opacity: 0.6}]}
                    >
                      <Text style={s.pillIcon}>↓</Text>
                    </Pressable>
                  )}
                  <Pressable
                    disabled={busy || refreshing}
                    onPress={onRefreshCatalog}
                    accessibilityLabel="刷新最新目录"
                    style={({pressed}) => [s.pillIconBtn, pressed && {opacity: 0.6}]}
                  >
                    {refreshing ? <ActivityIndicator size="small" color="#2A6A60" /> : <Text style={s.pillIcon}>↻</Text>}
                  </Pressable>
                </View>
              ) : (
                <View style={{width: 44}} />
              )}
              <Text numberOfLines={1} style={s.title}>{book.title}</Text>
              <Pressable onPress={onClose} accessibilityLabel="关闭" style={s.closeBtn}>
                <Text style={s.closeIcon}>✕</Text>
              </Pressable>
            </View>

            {!!refreshNote && (
              <View style={s.noteBar}>
                <Text style={s.noteText}>{refreshNote}</Text>
              </View>
            )}

            <View style={s.subRow}>
              <Pressable
                onPress={() => {
                  const nextRev = !reverse;
                  setReverse(nextRev);
                  if (nextRev && hasMoreToc && !refreshing) {
                    (onLoadMoreCatalog || onRefreshCatalog)?.();
                  }
                }}
                style={s.subBtn}
              >
                <Text style={s.subBtnText}>{reverse ? '倒序 ↓' : '正序 ↑'}</Text>
              </Pressable>
              <Pressable onPress={locate} style={s.subBtn}>
                <Text style={s.subBtnText}>当前章节</Text>
              </Pressable>
              <Text style={s.countText}>共 {chapters.length}{hasMoreToc ? '+' : ''} 章</Text>
            </View>

            {hasMoreToc && (
              <Pressable
                disabled={busy || refreshing}
                onPress={() => (onLoadMoreCatalog || onRefreshCatalog)?.()}
                style={({pressed}) => [s.moreBar, pressed && {opacity: 0.75}]}
              >
                <Text style={s.moreBarText}>
                  {refreshing ? '正在补全后续目录…' : '还有后续章节未加载，点击加载全部最新目录 ›'}
                </Text>
              </Pressable>
            )}

            <TextInput
              accessibilityLabel="搜索章节"
              value={query}
              onChangeText={setQuery}
              placeholder="输入章节名或章数"
              placeholderTextColor="#8B9990"
              style={s.searchInput}
            />

            <FlatList
              key={reverse ? 'reverse' : 'forward'}
              ref={list}
              data={rows}
              keyExtractor={c => String(c.index)}
              initialScrollIndex={current >= 0 && current < rows.length ? current : undefined}
              getItemLayout={(_, index) => ({length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index})}
              onScrollToIndexFailed={({index}) => {
                list.current?.scrollToOffset({offset: Math.max(0, index * ROW_HEIGHT - ROW_HEIGHT * 2), animated: false});
              }}
              extraData={`${safeBookIndex}:${chapters.length}`}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={{padding: 24, color: '#718478', textAlign: 'center'}}>没有找到章节</Text>}
              renderItem={({item}) => {
                const isCurrent = item.index === safeBookIndex;
                const cached = !!item.content;
                return (
                  <Pressable
                    disabled={busy}
                    accessibilityLabel={item.title}
                    accessibilityState={{selected: isCurrent}}
                    onPress={() => onSelect(item.index)}
                    style={[s.row, isCurrent && s.rowActive]}
                  >
                    {isOnline && (
                      <View style={s.cloudCol}>
                        <Text style={[s.cloudIcon, cached && {color: '#4B8A68'}]}>
                          {cached ? '✓' : '☁'}
                        </Text>
                      </View>
                    )}
                    <View style={{flex: 1}}>
                      <Text numberOfLines={1} style={[s.rowTitle, isCurrent && s.rowTitleActive]}>
                        {item.title}
                      </Text>
                      <Text style={[s.rowSub, isCurrent && {color: '#5E8D65'}]}>
                        {isCurrent ? '正在阅读 · ' : ''}{cached ? '已缓存' : '第 ' + (item.index + 1) + ' 章'}
                      </Text>
                    </View>
                  </Pressable>
                );
              }}
            />
          </SafeScreen>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  mask: {flex: 1, backgroundColor: '#00000038'},
  sheet: {height: '70%', backgroundColor: '#FAFBF9', borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden'},
  handle: {alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: '#C5CEC8', marginTop: 10, marginBottom: 4},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8, gap: 10},
  pillGroup: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 22, paddingHorizontal: 4, borderWidth: 1, borderColor: '#E5EBE7', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 8, elevation: 2},
  pillIconBtn: {width: 38, height: 36, alignItems: 'center', justifyContent: 'center'},
  pillIcon: {fontSize: 19, color: '#2F463D', fontWeight: '600'},
  title: {flex: 1, fontSize: 17, fontWeight: '600', color: '#23362F', textAlign: 'center'},
  closeBtn: {width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center'},
  closeIcon: {fontSize: 19, color: '#3E524A', fontWeight: '600'},
  noteBar: {marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, backgroundColor: '#E6F4EC'},
  noteText: {fontSize: 12, color: '#23694F', textAlign: 'center', fontWeight: '500'},
  moreBar: {marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: '#EDF6F0', borderWidth: 1, borderColor: '#CBE5D4'},
  moreBarText: {fontSize: 13, color: '#1F6B4E', textAlign: 'center', fontWeight: '600'},
  subRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 6, marginBottom: 4},
  subBtn: {paddingHorizontal: 10, paddingVertical: 7},
  subBtnText: {color: '#2F6F5E', fontSize: 14, fontWeight: '500'},
  countText: {color: '#7A8C82', fontSize: 13, marginLeft: 'auto', paddingRight: 6},
  searchInput: {marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: '#EEF3EF', color: '#233C30', fontSize: 14},
  row: {height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, borderBottomWidth: 1, borderColor: '#ECEFE9', gap: 10},
  rowActive: {backgroundColor: '#EDF6EE'},
  cloudCol: {width: 24, alignItems: 'center'},
  cloudIcon: {fontSize: 16, color: '#9BA8A1'},
  rowTitle: {fontSize: 16, color: '#24352E', fontWeight: '500'},
  rowTitleActive: {color: '#4F8457', fontWeight: '700'},
  rowSub: {fontSize: 12, color: '#8A968F', marginTop: 4}
});

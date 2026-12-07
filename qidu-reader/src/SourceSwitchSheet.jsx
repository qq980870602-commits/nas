import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text} from './Glass.jsx';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TextInput, View} from 'react-native';
import {search} from './source.mjs';
import {isDahuilang} from './dahuilang.mjs';
import {rankSwitchCandidates} from './source-switch.mjs';

export default function SourceSwitchSheet({
  visible,
  book,
  sources = [],
  onClose,
  onSelectCandidate,
  searchFn = search
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [switchingKey, setSwitchingKey] = useState('');
  const [doneCount, setDoneCount] = useState(0);
  const [candidates, setCandidates] = useState([]);
  const [failures, setFailures] = useState([]);
  const [switchError, setSwitchError] = useState('');
  const epochRef = useRef(0);

  const runMultiSearch = kw => {
    const clean = String(kw || '').trim();
    if (!clean) return;
    const ticket = ++epochRef.current;
    setSearching(true);
    setSwitchError('');
    setDoneCount(0);
    setCandidates([]);
    setFailures([]);

    if (!sources.length) {
      setSearching(false);
      return;
    }

    let finished = 0;
    const tasks = sources.map(async src => {
      try {
        const list = await searchFn(src, clean);
        if (ticket !== epochRef.current) return;
        if (Array.isArray(list) && list.length) {
          setCandidates(prev => [...prev, ...list.slice(0, 8).map(item => ({source: src, book: item}))]);
        } else {
          setFailures(prev => [...prev, {source: src, reason: '未收录此书或无搜索结果'}]);
        }
      } catch (err) {
        if (ticket !== epochRef.current) return;
        setFailures(prev => [...prev, {source: src, reason: err?.message || String(err)}]);
      } finally {
        if (ticket === epochRef.current) {
          finished += 1;
          setDoneCount(finished);
        }
      }
    });

    Promise.allSettled(tasks).finally(() => {
      if (ticket === epochRef.current) setSearching(false);
    });
  };

  useEffect(() => {
    if (visible && book?.title) {
      setQuery(book.title);
      setSwitchingKey('');
      setSwitchError('');
      runMultiSearch(book.title);
    } else if (!visible) {
      epochRef.current++;
      setSearching(false);
      setSwitchingKey('');
      setSwitchError('');
    }
  }, [visible, book?.id]);

  const ranked = useMemo(() => rankSwitchCandidates(book, candidates), [book, candidates]);
  const currentChapterTitle = book?.chapters?.[book?.index || 0]?.title || '';

  const handleChoose = async item => {
    if (switchingKey) return;
    const key = `${item.source.bookSourceUrl}::${item.book.url}`;
    setSwitchingKey(key);
    setSwitchError('');
    try {
      await onSelectCandidate?.(item.source, item.book);
    } catch (err) {
      setSwitchError(`切换「${item.source.bookSourceName}」失败：${err?.message || String(err)}`);
    } finally {
      setSwitchingKey('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !switchingKey && onClose?.()}>
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <View style={{flex: 1}}>
            <Text style={s.title}>⇄ 切换书源</Text>
            {!!book && (
              <Text numberOfLines={1} style={s.sub}>
                《{book.title}》 · 当前：{book.source?.bookSourceName || '本地书籍'}
                {currentChapterTitle ? ` · ${currentChapterTitle}` : ''}
              </Text>
            )}
          </View>
          <Pressable disabled={!!switchingKey} onPress={onClose} style={s.closeBtn}>
            <Text style={s.closeText}>关闭</Text>
          </Pressable>
        </View>

        <View style={s.searchRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => runMultiSearch(query)}
            returnKeyType="search"
            placeholder="输入书名关键词（可删去副标题重搜）"
            placeholderTextColor="#7D8C85"
            style={s.input}
          />
          <Pressable
            disabled={searching || !!switchingKey || !query.trim()}
            onPress={() => runMultiSearch(query)}
            style={[s.searchBtn, (searching || !!switchingKey || !query.trim()) && {opacity: 0.5}]}
          >
            <Text style={s.searchBtnText}>{searching ? '搜索中…' : '↻ 搜源'}</Text>
          </Pressable>
        </View>

        <View style={s.statusBar}>
          {searching ? (
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
              <ActivityIndicator size="small" color="#34D399" />
              <Text style={s.statusText}>正在全源搜索（{doneCount}/{sources.length}），找到 {ranked.length} 个候选…</Text>
            </View>
          ) : (
            <Text style={s.statusText}>
              共检索 {sources.length} 个书源 · 找到 {ranked.length} 个可切换结果 · 切换后自动匹配当前章节进度
            </Text>
          )}
        </View>

        {!!switchError && (
          <View style={s.errBox}>
            <Text style={s.errText}>{switchError}</Text>
          </View>
        )}

        <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
          {!sources.length && (
            <View style={s.emptyCard}>
              <Text style={s.emptyTitle}>尚未导入其他书源</Text>
              <Text style={s.emptyDesc}>请先在「书源」页导入大灰狼、小原文学网或其他书源，再进行换源。</Text>
            </View>
          )}

          {ranked.map(item => {
            const key = `${item.source.bookSourceUrl}::${item.book.url}`;
            const isSwitching = switchingKey === key;
            const dhl = isDahuilang(item.source);
            return (
              <View key={key} style={[s.card, item.isCurrent && s.cardCurrent]}>
                <View style={{flex: 1, gap: 4}}>
                  <View style={s.badgeRow}>
                    <View style={[s.sourceBadge, dhl && {backgroundColor: '#3B2320', borderColor: '#B94737'}]}>
                      <Text numberOfLines={1} style={s.sourceBadgeText}>
                        {dhl && !item.source.bookSourceName.includes('🍅') ? '🍅 ' : ''}{item.source.bookSourceName}
                      </Text>
                    </View>
                    {item.isCurrent && (
                      <View style={s.currentTag}><Text style={s.currentTagText}>当前书源</Text></View>
                    )}
                    {!!item.book.originName && item.book.originName !== item.source.bookSourceName && (
                      <Text numberOfLines={1} style={s.metaSmall}>{item.book.originName}</Text>
                    )}
                  </View>
                  <Text numberOfLines={1} style={s.bookTitle}>{item.book.title}</Text>
                  <Text numberOfLines={1} style={s.meta}>
                    {item.book.author ? `作者：${item.book.author}` : '作者未标注'}
                    {item.book.wordCount ? ` · ${item.book.wordCount}` : ''}
                  </Text>
                  {!!item.book.latestChapter && (
                    <Text numberOfLines={1} style={s.latest}>最新：{item.book.latestChapter}</Text>
                  )}
                </View>
                <Pressable
                  disabled={!!switchingKey}
                  onPress={() => handleChoose(item)}
                  style={[s.switchBtn, item.isCurrent && s.switchBtnGhost, !!switchingKey && !isSwitching && {opacity: 0.45}]}
                >
                  {isSwitching ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={[s.switchBtnText, item.isCurrent && {color: '#A7F3D0'}]}>
                      {item.isCurrent ? '重拉' : '切换'}
                    </Text>
                  )}
                </Pressable>
              </View>
            );
          })}

          {!searching && !ranked.length && sources.length > 0 && (
            <View style={s.emptyCard}>
              <Text style={s.emptyTitle}>未在当前已导入书源中找到《{query}》</Text>
              <Text style={s.emptyDesc}>可以尝试缩短上方关键词（例如只留核心 2～4 个字），或返回书源页导入更多可用书源。</Text>
            </View>
          )}

          {failures.length > 0 && (
            <View style={s.failBox}>
              <Text style={s.failHeading}>未匹配或暂不可用的书源（{failures.length}）</Text>
              {failures.map((f, idx) => (
                <Text key={f.source.bookSourceUrl + idx} style={s.failRow}>
                  • {f.source.bookSourceName}：{f.reason}
                </Text>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#121615'},
  header: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  title: {color: '#F3F4F6', fontSize: 18, fontWeight: '700'},
  sub: {color: '#9CA3AF', fontSize: 12, marginTop: 3},
  closeBtn: {paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)'},
  closeText: {color: '#E5E7EB', fontSize: 13, fontWeight: '600'},
  searchRow: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12},
  input: {flex: 1, backgroundColor: '#1E2422', color: '#F3F4F6', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)'},
  searchBtn: {backgroundColor: '#199A6E', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14},
  searchBtnText: {color: '#FFFFFF', fontSize: 13, fontWeight: '700'},
  statusBar: {paddingHorizontal: 16, paddingVertical: 10},
  statusText: {color: '#93A49C', fontSize: 12},
  errBox: {marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 14, backgroundColor: '#3A1F1D', borderWidth: 1, borderColor: '#B94737'},
  errText: {color: '#FCA5A5', fontSize: 13, lineHeight: 19},
  list: {paddingHorizontal: 16, paddingBottom: 40, gap: 10},
  card: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1B211F', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  cardCurrent: {borderColor: 'rgba(52,211,153,0.45)', backgroundColor: '#172621'},
  badgeRow: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6},
  sourceBadge: {backgroundColor: '#25312D', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)'},
  sourceBadgeText: {color: '#D1FAE5', fontSize: 11, fontWeight: '600'},
  currentTag: {backgroundColor: '#065F46', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2},
  currentTagText: {color: '#A7F3D0', fontSize: 10, fontWeight: '700'},
  metaSmall: {color: '#9CA3AF', fontSize: 11},
  bookTitle: {color: '#F9FAFB', fontSize: 16, fontWeight: '600'},
  meta: {color: '#9CA3AF', fontSize: 12},
  latest: {color: '#6EE7B7', fontSize: 12},
  switchBtn: {backgroundColor: '#199A6E', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, minWidth: 64, alignItems: 'center', justifyContent: 'center'},
  switchBtnGhost: {backgroundColor: 'rgba(52,211,153,0.16)', borderWidth: 1, borderColor: 'rgba(52,211,153,0.4)'},
  switchBtnText: {color: '#FFFFFF', fontSize: 13, fontWeight: '700'},
  emptyCard: {backgroundColor: '#1B211F', borderRadius: 18, padding: 18, gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  emptyTitle: {color: '#F3F4F6', fontSize: 15, fontWeight: '600'},
  emptyDesc: {color: '#9CA3AF', fontSize: 13, lineHeight: 20},
  failBox: {marginTop: 6, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 16, padding: 14, gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)'},
  failHeading: {color: '#9CA3AF', fontSize: 12, fontWeight: '600'},
  failRow: {color: '#7E8D86', fontSize: 12, lineHeight: 18}
});

import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';
import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text, GlassInput, GlassSurface} from './Glass.jsx';
import {Choice} from './Customize.jsx';
import {communityPageRequest} from './source.mjs';
import {localNotes, noteKey, rawParagraphs} from './paragraphs.mjs';

const requestCache = new Map();

export default function ParagraphNotes({
  visible = true,
  book,
  chapter,
  index,
  onUpdate,
  onRefresh,
  onClose,
  busy = false
}) {
  const entry = (Array.isArray(chapter?.communityReviews) ? chapter.communityReviews : []).find(x => x.index === index);
  const notes = localNotes(book, chapter, index);
  const [tab, setTab] = useState(entry?.url || book?.source ? '书源段评' : '本地批注');
  const [draft, setDraft] = useState('');
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [webLoading, setWebLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const autoRefreshedRef = useRef('');

  useEffect(() => {
    if (!visible) return;
    setTab(entry?.url || (book?.source && !notes.length) ? '书源段评' : '本地批注');
  }, [visible, index, entry?.url]);

  // Auto-refresh chapter review metadata once if opened on a paragraph missing review URL
  useEffect(() => {
    if (!visible || tab !== '书源段评' || !book?.source || entry?.url || busy) return;
    const key = `${book.id}:${chapter?.url || chapter?.title}:${index}`;
    if (autoRefreshedRef.current === key) return;
    autoRefreshedRef.current = key;
    onRefresh?.();
  }, [visible, tab, book?.id, chapter?.url, index, entry?.url, busy]);

  useEffect(() => {
    let active = true;
    setError('');
    if (!visible || tab !== '书源段评' || !entry?.url) {
      setRequest(null);
      setLoading(false);
      return;
    }
    const cacheKey = `${book.source?.bookSourceUrl || ''}::${book.source?.dahuilang?.server || ''}::${book.source?.dahuilang?.sessionVersion || 0}::${entry.url}`;
    const cached = requestCache.get(cacheKey);
    if (cached) {
      setRequest(cached);
      setLoading(false);
      return;
    }
    setRequest(null);
    setLoading(true);
    communityPageRequest(book.source, entry.url)
      .then(value => {
        if (!active) return;
        requestCache.set(cacheKey, value);
        if (requestCache.size > 40) {
          const oldest = requestCache.keys().next().value;
          if (oldest) requestCache.delete(oldest);
        }
        setRequest(value);
      })
      .catch(e => {
        if (active) setError(e?.message || String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [visible, tab, entry?.url, book?.source?.dahuilang?.server, book?.source?.dahuilang?.sessionVersion, reloadTick]);

  const handleRetry = () => {
    setError('');
    if (entry?.url) {
      const cacheKey = `${book.source?.bookSourceUrl || ''}::${book.source?.dahuilang?.server || ''}::${book.source?.dahuilang?.sessionVersion || 0}::${entry.url}`;
      requestCache.delete(cacheKey);
    }
    setReloadTick(v => v + 1);
    if (!entry?.url) onRefresh?.();
  };

  const write = items => onUpdate?.({...book.paragraphNotes, [noteKey(chapter, index)]: items});
  const add = () => {
    if (!draft.trim()) return;
    write([...notes, {id: Date.now() + '-' + Math.random().toString(36).slice(2), text: draft.trim(), createdAt: Date.now()}]);
    setDraft('');
  };

  const paragraphPreview = rawParagraphs(chapter?.content || '')[index] || '当前段落';
  const countLabel = entry?.count ?? 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="关闭段评抽屉" />
        <SafeAreaView style={s.sheet}>
          <KeyboardAvoidingView style={{flex: 1}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={s.handleBar} />
            <View style={s.topHeader}>
              <View style={s.tabRow}>
                <Pressable onPress={() => setTab('书源段评')} style={[s.tabPill, tab === '书源段评' && s.tabPillActive]}>
                  <Text style={[s.tabText, tab === '书源段评' && s.tabTextActive]}>段评 {countLabel}</Text>
                </Pressable>
                <Pressable onPress={() => setTab('本地批注')} style={[s.tabPill, tab === '本地批注' && s.tabPillActive]}>
                  <Text style={[s.tabText, tab === '本地批注' && s.tabTextActive]}>批注 {notes.length}</Text>
                </Pressable>
              </View>
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                {tab === '书源段评' && !!book?.source && (
                  <Pressable disabled={busy || loading} onPress={handleRetry} style={s.iconBtn} accessibilityLabel="刷新段评">
                    <Text style={s.iconText}>{busy || loading ? '…' : '↻'}</Text>
                  </Pressable>
                )}
                <Pressable onPress={onClose} style={s.iconBtn} accessibilityLabel="关闭">
                  <Text style={s.iconText}>✕</Text>
                </Pressable>
              </View>
            </View>

            <Text numberOfLines={2} style={s.quote}>{paragraphPreview}</Text>

            {tab === '书源段评' ? (
              <View style={{flex: 1}}>
                {(loading || webLoading || busy) && (
                  <View style={s.loadingStrip}>
                    <ActivityIndicator size="small" color="#22B07D" />
                    <Text style={s.loadingText}>
                      {busy ? '正在补取本段评论…' : '正在加载段评…'}
                    </Text>
                  </View>
                )}

                {!!error && !loading && !busy && (
                  <View style={s.errCard}>
                    <Text style={s.errText}>{error}</Text>
                    <Pressable onPress={handleRetry} style={s.retryBtn}>
                      <Text style={s.retryText}>↻ 重新加载</Text>
                    </Pressable>
                  </View>
                )}

                {!entry?.url && !busy && !loading && (
                  <View style={s.emptyBox}>
                    <Text style={s.emptyText}>
                      {chapter?.communityError || '当前段落暂无书源段评数据；可在「批注」中写下你的想法。'}
                    </Text>
                    <Pressable onPress={() => onRefresh?.()} style={s.retryBtn}>
                      <Text style={s.retryText}>↻ 刷新本章段评</Text>
                    </Pressable>
                  </View>
                )}

                {!!request && Platform.OS !== 'web' && (
                  <WebView
                    key={request.uri}
                    source={request}
                    javaScriptEnabled
                    domStorageEnabled
                    cacheEnabled
                    sharedCookiesEnabled={true}
                    thirdPartyCookiesEnabled={false}
                    setSupportMultipleWindows={false}
                    originWhitelist={['https://*', 'http://*']}
                    onLoadStart={() => setWebLoading(true)}
                    onLoadEnd={() => setWebLoading(false)}
                    onShouldStartLoadWithRequest={event => {
                      try {
                        return event.url === 'about:blank' || new URL(event.url).origin === new URL(request.uri).origin;
                      } catch {
                        return false;
                      }
                    }}
                    onError={event => {
                      setWebLoading(false);
                      setError('段评页加载失败：' + event.nativeEvent.description);
                    }}
                    style={{flex: 1, backgroundColor: '#F7F8F3'}}
                  />
                )}

                {!!request && Platform.OS === 'web' && (
                  <View style={s.emptyBox}>
                    <Text style={s.emptyText}>电脑网页预览模式受跨站限制，请在手机端直接查看段评流。</Text>
                  </View>
                )}
              </View>
            ) : (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding: 16, paddingBottom: 40, gap: 14}}>
                <GlassSurface style={{padding: 16, gap: 12}}>
                  <Text style={{fontSize: 16, color: '#2F5544', fontWeight: '600'}}>添加本地批注</Text>
                  <GlassInput
                    multiline
                    maxLength={2000}
                    placeholder="写下这一段的想法，仅保存在本机和你的备份中"
                    value={draft}
                    onChangeText={setDraft}
                    style={{padding: 12, minHeight: 96}}
                  />
                  <Choice items={[[1, '保存批注']]} onChange={add} />
                </GlassSurface>
                {notes.map(note => (
                  <GlassSurface key={note.id} style={{padding: 16, gap: 10}}>
                    <Text selectable style={{fontSize: 15, lineHeight: 25, color: '#2E5242'}}>{note.text}</Text>
                    <Text style={{fontSize: 11, color: '#7A8C80'}}>{new Date(note.createdAt || 0).toLocaleString()}</Text>
                    <Choice
                      items={[[1, '移除批注']]}
                      onChange={() => Alert.alert('移除批注', '移除此条本地批注？', [
                        {text: '取消'},
                        {text: '移除', style: 'destructive', onPress: () => write(notes.filter(x => x.id !== note.id))}
                      ])}
                    />
                  </GlassSurface>
                ))}
                {!notes.length && (
                  <Text style={{color: '#7A8C80', fontSize: 13, lineHeight: 22}}>还没有本地批注。书源社区段评显示在左侧标签中。</Text>
                )}
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {flex: 1, backgroundColor: 'rgba(10,14,12,0.45)', justifyContent: 'flex-end'},
  sheet: {height: '80%', backgroundColor: '#F7F8F3', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden'},
  handleBar: {width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5CE', alignSelf: 'center', marginTop: 10, marginBottom: 6},
  topHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8},
  tabRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  tabPill: {paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: '#E8EFEA'},
  tabPillActive: {backgroundColor: '#199A6E'},
  tabText: {fontSize: 13, fontWeight: '600', color: '#456657'},
  tabTextActive: {color: '#FFFFFF'},
  iconBtn: {width: 32, height: 32, borderRadius: 16, backgroundColor: '#E8EFEA', alignItems: 'center', justifyContent: 'center'},
  iconText: {fontSize: 15, color: '#2F5544', fontWeight: '600'},
  quote: {fontSize: 13, lineHeight: 20, color: '#5A7366', paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderColor: '#E6ECE7'},
  loadingStrip: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 8, backgroundColor: '#EDF6F1'},
  loadingText: {fontSize: 12, color: '#2E6A53'},
  errCard: {margin: 16, padding: 14, borderRadius: 16, backgroundColor: '#FFF3ED', gap: 10},
  errText: {color: '#A55132', fontSize: 13, lineHeight: 20},
  emptyBox: {padding: 24, alignItems: 'center', gap: 12},
  emptyText: {color: '#6B8177', fontSize: 13, lineHeight: 21, textAlign: 'center'},
  retryBtn: {backgroundColor: '#199A6E', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 16, alignSelf: 'center'},
  retryText: {color: '#FFFFFF', fontSize: 13, fontWeight: '600'}
});

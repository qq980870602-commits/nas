import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Modal, View, Text, TextInput, FlatList, Pressable} from 'react-native';
import SafeScreen from './SafeScreen.jsx';

const ROW_HEIGHT = 76;

export default function ChapterDrawer({book, onClose, onSelect, busy}) {
  const [reverse, setReverse] = useState(false);
  const [query, setQuery] = useState('');
  const [locateTick, setLocateTick] = useState(0);
  const list = useRef(null);

  const chapters = Array.isArray(book?.chapters) ? book.chapters : [];
  const safeBookIndex = chapters.length ? Math.max(0, Math.min(chapters.length - 1, book.index || 0)) : -1;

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

  const action = (label, onPress) => (
    <Pressable onPress={onPress} style={{padding: 12}}>
      <Text style={{color: '#397B67', fontSize: 15}}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={{flex: 1, backgroundColor: '#00000033'}}>
        <Pressable accessibilityLabel="关闭目录" onPress={onClose} style={{flex: 1}} />
        <View style={{height: '68%', backgroundColor: '#F7FAF6', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden'}}>
          <SafeScreen style={{flex: 1, backgroundColor: '#F7FAF6'}}>
            <View style={{alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: '#BBC4BE', marginTop: 10}} />
            <View style={{flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12}}>
              <Text numberOfLines={1} style={{flex: 1, fontSize: 18, color: '#233C30', padding: 10}}>{book.title}</Text>
              {action('关闭', onClose)}
            </View>
            <View style={{flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12}}>
              {action(reverse ? '倒序 ↓' : '正序 ↑', () => setReverse(v => !v))}
              {action('当前章节', locate)}
              <Text style={{color: '#718478'}}>共 {chapters.length} 章</Text>
            </View>
            <TextInput
              accessibilityLabel="搜索章节"
              value={query}
              onChangeText={setQuery}
              placeholder="输入章节名或章数"
              style={{marginHorizontal: 18, marginBottom: 10, padding: 12, borderRadius: 14, backgroundColor: '#E7EEE7', color: '#233C30'}}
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
              extraData={safeBookIndex}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={{padding: 24, color: '#718478'}}>没有找到章节</Text>}
              renderItem={({item}) => (
                <Pressable
                  disabled={busy}
                  accessibilityLabel={item.title}
                  accessibilityState={{selected: item.index === safeBookIndex}}
                  onPress={() => onSelect(item.index)}
                  style={{
                    height: ROW_HEIGHT,
                    paddingHorizontal: 20,
                    justifyContent: 'center',
                    borderBottomWidth: 1,
                    borderColor: '#E2E8DF',
                    backgroundColor: item.index === safeBookIndex ? '#E2EFE3' : undefined
                  }}
                >
                  <Text numberOfLines={1} style={{fontSize: 17, color: item.index === safeBookIndex ? '#087AFF' : '#243A30'}}>
                    {item.title}
                  </Text>
                  <Text style={{fontSize: 12, color: '#7C8C7C', marginTop: 5}}>
                    {item.index === safeBookIndex ? '正在阅读 · ' : ''}{item.content ? '已缓存' : '第 ' + (item.index + 1) + ' 章'}
                  </Text>
                </Pressable>
              )}
            />
          </SafeScreen>
        </View>
      </View>
    </Modal>
  );
}

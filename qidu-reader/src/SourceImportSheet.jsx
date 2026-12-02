import React, {useMemo, useState} from 'react';
import {ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {GlassInput, GlassSurface, ThemeText as Text} from './Glass.jsx';
import {classifyImportInput, downloadSourceText} from './source-import.mjs';
import {previewImportSources} from './rules.mjs';
import {DAHUILANG_DEFAULT_SOURCE_URL, isDahuilang} from './dahuilang.mjs';
import {isSudugu} from './source-types.mjs';

const Tap = ({children, onPress, disabled, active}) => (
  <GlassSurface
    disabled={disabled}
    onPress={onPress}
    dark={active}
    style={[s.tap, active && s.tapActive, disabled && {opacity: .4}]}
  >
    <Text style={{color: active ? '#fff' : '#2A6A60', fontSize: 13}}>{children}</Text>
  </GlassSurface>
);

const COMPAT_META = {
  dedicated: {label: '专用适配', color: '#1F6A58', bg: '#D8F1E5'},
  ready: {label: '通用兼容', color: '#2B6478', bg: '#DCEEF5'},
  partial: {label: '含复杂规则', color: '#8A5B2A', bg: '#F4E8D4'}
};

export default function SourceImportSheet({
  existingSources = [],
  recentUrls = [],
  onSaveRecentUrl,
  onPickFileText,
  onCommit,
  onOpenDahuilangAccount,
  onClose
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [selectedUrls, setSelectedUrls] = useState(() => new Set());
  const [filterText, setFilterText] = useState('');
  const [filterGroup, setFilterGroup] = useState('全部');
  const [showInvalid, setShowInvalid] = useState(false);

  const openPreviewFromText = (text, sourceLink) => {
    const result = previewImportSources(text, existingSources);
    setPreview(result);
    setSelectedUrls(new Set(result.items.map(x => x.source.bookSourceUrl)));
    setFilterText('');
    setFilterGroup('全部');
    setShowInvalid(false);
    setError('');
    if (sourceLink && onSaveRecentUrl) onSaveRecentUrl(sourceLink);
  };

  const analyzeInput = async (overrideInput) => {
    const raw = typeof overrideInput === 'string' ? overrideInput : input;
    setError('');
    setLoading(true);
    try {
      const classified = classifyImportInput(raw);
      if (classified.kind === 'url') {
        const text = await downloadSourceText(classified.url, {maxBytes: 16 * 1024 * 1024, allowPartial: true});
        openPreviewFromText(text, classified.url);
      } else {
        openPreviewFromText(classified.text, null);
      }
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  const pickFile = async () => {
    setError('');
    setLoading(true);
    try {
      const text = await onPickFileText();
      if (!text) return;
      openPreviewFromText(text, null);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  const groups = useMemo(() => {
    if (!preview) return ['全部'];
    return ['全部', ...new Set(preview.items.map(x => x.source.bookSourceGroup || '未分组'))];
  }, [preview]);

  const visibleItems = useMemo(() => {
    if (!preview) return [];
    const q = filterText.trim().toLowerCase();
    return preview.items.filter(item => {
      const grp = item.source.bookSourceGroup || '未分组';
      if (filterGroup !== '全部' && grp !== filterGroup) return false;
      if (!q) return true;
      return (item.source.bookSourceName + ' ' + grp + ' ' + item.source.bookSourceUrl).toLowerCase().includes(q);
    });
  }, [preview, filterText, filterGroup]);

  const toggleItem = url => {
    setSelectedUrls(prev => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const selectByPredicate = pred => {
    if (!preview) return;
    setSelectedUrls(new Set(visibleItems.filter(pred).map(x => x.source.bookSourceUrl)));
  };

  const commitImport = () => {
    if (!preview) return;
    const chosen = preview.items.filter(x => selectedUrls.has(x.source.bookSourceUrl)).map(x => x.source);
    if (!chosen.length) {
      Alert.alert('尚未选择书源', '请至少勾选 1 个要导入的书源');
      return;
    }
    const addedCount = preview.items.filter(x => selectedUrls.has(x.source.bookSourceUrl) && x.status === 'new').length;
    const updatedCount = chosen.length - addedCount;
    onCommit(chosen);
    const dahuilang = chosen.find(isDahuilang);
    setPreview(null);
    setInput('');
    if (dahuilang && onOpenDahuilangAccount) {
      Alert.alert(
        '导入成功',
        `已导入 ${chosen.length} 个书源（新增 ${addedCount} · 更新 ${updatedCount}）。\n\n检测到大灰狼聚合书源，是否立即前往选择服务器并登录账号？`,
        [
          {text: '稍后', onPress: onClose},
          {text: '立即登录与选线', onPress: () => onOpenDahuilangAccount(dahuilang)}
        ]
      );
    } else {
      Alert.alert('导入成功', `已导入 ${chosen.length} 个书源（新增 ${addedCount} · 更新 ${updatedCount}）。`, [
        {text: '完成', onPress: onClose}
      ]);
    }
  };

  if (preview) {
    const selectedCount = selectedUrls.size;
    return (
      <View style={{gap: 14}}>
        <GlassSurface style={s.card}>
          <Text style={s.heading}>导入预览与勾选</Text>
          <Text style={s.detail}>
            共解析 {preview.summary.total} 条 · 有效 {preview.summary.valid} 条（新增 {preview.summary.added} · 更新 {preview.summary.updated}）
            {preview.summary.skipped > 0 ? ` · 自动跳过异常 ${preview.summary.skipped} 条` : ''}
          </Text>
          <View style={s.row}>
            <Tap onPress={() => selectByPredicate(() => true)}>全选当前</Tap>
            <Tap onPress={() => setSelectedUrls(new Set())}>全不选</Tap>
            <Tap onPress={() => selectByPredicate(x => x.status === 'new')}>仅选新增</Tap>
            <Tap onPress={() => selectByPredicate(x => x.compatibility !== 'partial')}>仅选兼容</Tap>
            <Tap onPress={() => setPreview(null)}>‹ 重新输入</Tap>
          </View>
          {preview.invalid.length > 0 && (
            <Pressable onPress={() => setShowInvalid(v => !v)}>
              <Text style={{color: '#9B5D2E', fontSize: 13}}>
                {showInvalid ? '▾ 收起被跳过的异常条目' : `▸ 查看被跳过的 ${preview.invalid.length} 条异常条目`}
              </Text>
            </Pressable>
          )}
          {showInvalid && (
            <View style={s.invalidBox}>
              {preview.invalid.slice(0, 20).map(item => (
                <Text key={item.index} style={{color: '#7D4D2B', fontSize: 12, lineHeight: 18}}>
                  • {item.name}：{item.reason}
                </Text>
              ))}
              {preview.invalid.length > 20 && (
                <Text style={{color: '#7D4D2B', fontSize: 12}}>…其余 {preview.invalid.length - 20} 条已省略</Text>
              )}
            </View>
          )}
        </GlassSurface>

        <GlassInput
          style={s.input}
          value={filterText}
          onChangeText={setFilterText}
          placeholder="⌕ 筛选预览列表中的书源名称或分组"
          placeholderTextColor="#697E81"
        />

        {groups.length > 2 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
            {groups.map(g => (
              <Tap key={g} active={filterGroup === g} onPress={() => setFilterGroup(g)}>{g}</Tap>
            ))}
          </ScrollView>
        )}

        <View style={{gap: 10}}>
          {visibleItems.map(item => {
            const url = item.source.bookSourceUrl;
            const checked = selectedUrls.has(url);
            const compat = COMPAT_META[item.compatibility] || COMPAT_META.partial;
            const dedicatedLabel = isDahuilang(item.source) ? '大灰狼专用适配' : isSudugu(item.source) ? '速读谷专用适配' : compat.label;
            return (
              <GlassSurface
                key={url}
                onPress={() => toggleItem(url)}
                style={[s.itemCard, checked && s.itemChecked]}
              >
                <View style={s.itemRow}>
                  <View style={[s.checkbox, checked && s.checkboxOn]}>
                    <Text style={{color: '#fff', fontSize: 13, fontWeight: '700'}}>{checked ? '✓' : ''}</Text>
                  </View>
                  <View style={{flex: 1, gap: 4}}>
                    <Text numberOfLines={1} style={s.itemTitle}>{item.source.bookSourceName}</Text>
                    <View style={s.tagRow}>
                      <Text style={[s.tag, {backgroundColor: item.status === 'new' ? '#DFF2E4' : '#E3EAF4', color: item.status === 'new' ? '#20654A' : '#355A82'}]}>
                        {item.status === 'new' ? '新增' : '覆盖更新'}
                      </Text>
                      <Text style={[s.tag, {backgroundColor: compat.bg, color: compat.color}]}>
                        {dedicatedLabel}
                      </Text>
                      {!!item.source.bookSourceGroup && (
                        <Text style={[s.tag, {backgroundColor: '#FFFFFF88', color: '#536F74'}]}>
                          {item.source.bookSourceGroup}
                        </Text>
                      )}
                    </View>
                    {!!item.source.warnings?.length && (
                      <Text numberOfLines={2} style={{fontSize: 11, color: '#8A5B2A', lineHeight: 16}}>
                        {item.source.warnings.join('；')}
                      </Text>
                    )}
                  </View>
                </View>
              </GlassSurface>
            );
          })}
          {!visibleItems.length && <Text style={s.detail}>当前筛选条件下没有书源。</Text>}
        </View>

        <View style={[s.row, {marginTop: 6}]}>
          <Tap active disabled={!selectedCount} onPress={commitImport}>
            确认导入所选（{selectedCount} 个）
          </Tap>
        </View>
      </View>
    );
  }

  return (
    <View style={{gap: 16}}>
      <GlassSurface style={s.card}>
        <Text style={s.heading}>智能导入书源</Text>
        <Text style={s.detail}>
          支持直接粘贴：书源网址、legado:// 导入链接、含网址的分享文案，或单个/合集书源 JSON。解析后可先预览并勾选要导入的条目。
        </Text>
        <GlassInput
          style={[s.input, {minHeight: 118, textAlignVertical: 'top'}]}
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          placeholder="长按粘贴书源链接、分享文本或 JSON 内容…"
          placeholderTextColor="#697E81"
          editable={!loading}
        />
        {!!error && <Text style={s.error}>{error}</Text>}
        {loading && (
          <View style={s.loadingRow}>
            <ActivityIndicator color="#2A6A60" />
            <Text style={s.detail}>正在拉取并解析书源，请稍候…</Text>
          </View>
        )}
        <View style={s.row}>
          <Tap active disabled={loading || !input.trim()} onPress={() => analyzeInput()}>
            解析并预览
          </Tap>
          <Tap disabled={loading} onPress={pickFile}>
            从 JSON 文件导入
          </Tap>
          {!!input.trim() && (
            <Tap disabled={loading} onPress={() => { setInput(''); setError(''); }}>
              清空
            </Tap>
          )}
        </View>
      </GlassSurface>

      <GlassSurface style={s.card}>
        <Text style={s.subHeading}>快捷导入</Text>
        <View style={s.row}>
          <Tap
            disabled={loading}
            onPress={() => {
              setInput(DAHUILANG_DEFAULT_SOURCE_URL);
              analyzeInput(DAHUILANG_DEFAULT_SOURCE_URL);
            }}
          >
            🍅 导入最新大灰狼聚合书源
          </Tap>
        </View>
        {recentUrls.length > 0 && (
          <View style={{gap: 8, marginTop: 6}}>
            <Text style={s.detail}>最近使用过的书源链接（点按可重新拉取更新）：</Text>
            {recentUrls.map(url => (
              <Pressable
                key={url}
                disabled={loading}
                onPress={() => {
                  setInput(url);
                  analyzeInput(url);
                }}
                style={s.recentRow}
              >
                <Text numberOfLines={1} style={{color: '#2A6A60', fontSize: 12}}>{url}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </GlassSurface>
    </View>
  );
}

const s = StyleSheet.create({
  card: {padding: 18, borderRadius: 22, gap: 12},
  heading: {fontSize: 18, fontWeight: '600', color: '#203B42'},
  subHeading: {fontSize: 15, fontWeight: '600', color: '#294A50'},
  detail: {fontSize: 13, lineHeight: 20, color: '#536F74'},
  error: {fontSize: 13, lineHeight: 20, color: '#A1462E'},
  input: {borderRadius: 16, padding: 14, fontSize: 14, color: '#203B42'},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center'},
  loadingRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  tap: {paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, alignSelf: 'flex-start'},
  tapActive: {backgroundColor: '#2A6A60'},
  invalidBox: {padding: 12, borderRadius: 14, backgroundColor: '#FFF5E8', gap: 4},
  itemCard: {padding: 14, borderRadius: 18},
  itemChecked: {borderColor: '#4D9582', borderWidth: 1.5},
  itemRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 12},
  checkbox: {width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, borderColor: '#7DA49A', alignItems: 'center', justifyContent: 'center', marginTop: 2, backgroundColor: '#FFFFFF88'},
  checkboxOn: {backgroundColor: '#2A6A60', borderColor: '#2A6A60'},
  itemTitle: {fontSize: 15, fontWeight: '600', color: '#203B42'},
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  tag: {fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden'},
  recentRow: {padding: 10, borderRadius: 12, backgroundColor: '#FFFFFF66'}
});

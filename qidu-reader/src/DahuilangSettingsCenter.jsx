import React, {useEffect, useState} from 'react';
import {Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View} from 'react-native';
import SafeScreen from './SafeScreen.jsx';
import {
  DAHUILANG_SEARCH_SOURCES,
  dahuilangClient,
  dahuilangConfig,
  dahuilangLineLabel,
  dahuilangServers,
  normalizeServerOrigin,
  resetDahuilangRouteCache
} from './dahuilang.mjs';

const CONTENT_TYPES = ['小说', '听书', '漫画', '短剧'];
const SHUQI_TONES = [
  {id: 'multi_role', label: '1. 多角色对话 (默认)'},
  {id: 'gentle_female', label: '2. 温柔女声'},
  {id: 'deep_male', label: '3. 磁性男声'}
];
const FANQIE_TONES = [
  {id: '默认音色', label: '1. 默认音色'},
  {id: '情感男声', label: '2. 情感男声'},
  {id: '甜美女声', label: '3. 甜美女声'}
];
const BUBBLE_STYLES = [
  {id: '0', label: '默认简约气泡'},
  {id: '1', label: '翠绿胶囊样式'},
  {id: '2', label: '暖金高亮样式'},
  {id: '3', label: '极简角标数字'}
];

export default function DahuilangSettingsCenter({visible, source, onConfig, onClose}) {
  const servers = dahuilangServers(source);
  const cfg = dahuilangConfig(source);
  const raw = source.dahuilang || {};

  const [customInput, setCustomInput] = useState(raw.customServer || '');
  const [serverPickerOpen, setServerPickerOpen] = useState(false);
  const [pickerType, setPickerType] = useState(null);
  const [healthText, setHealthText] = useState('检测中');
  const [savedTip, setSavedTip] = useState('本地配置');

  const selectedSources = (cfg.platform || '全部').split(',').map(x => x.trim()).filter(Boolean);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setHealthText('检测中');
    dahuilangClient.checkHealth(source).then(res => {
      if (!alive) return;
      setHealthText(res.ok ? `${res.latencyMs} ms` : '超时');
    }).catch(() => {
      if (alive) setHealthText('不可用');
    });
    return () => { alive = false; };
  }, [visible, cfg.server]);

  const patch = next => {
    onConfig({...raw, ...next});
    setSavedTip('已更新');
  };

  const toggleSearchSource = name => {
    if (name === '全部') {
      patch({platform: '全部', customSources: ''});
      return;
    }
    const base = selectedSources.filter(x => x !== '全部');
    const exists = base.includes(name);
    const next = exists ? base.filter(x => x !== name) : [...base, name];
    const joined = next.length ? next.join(',') : '全部';
    patch({platform: joined, customSources: joined === '全部' ? '' : joined});
  };

  const addCustomServer = () => {
    const trimmed = customInput.trim();
    if (!trimmed) {
      const nextServers = dahuilangServers({...source, dahuilang: {...raw, customServer: ''}});
      resetDahuilangRouteCache(source.bookSourceUrl);
      patch({customServer: '', server: nextServers[0]});
      return;
    }
    const origin = normalizeServerOrigin(trimmed);
    if (!origin) {
      Alert.alert('地址格式错误', '请输入完整的 https:// 或 http:// 服务器地址');
      return;
    }
    resetDahuilangRouteCache(source.bookSourceUrl);
    patch({customServer: origin, server: origin});
  };

  const renderSwitchRow = (title, desc, value, keyName) => (
    <View style={s.switchRow}>
      <View style={{flex: 1, paddingRight: 12}}>
        <Text style={s.switchTitle}>{title}</Text>
        <Text style={s.switchDesc}>{desc}</Text>
      </View>
      <Switch
        value={!!value}
        onValueChange={v => patch({[keyName]: v})}
        trackColor={{false: '#343B38', true: '#22B07D'}}
        thumbColor="#FFFFFF"
      />
    </View>
  );

  const shuqiLabel = SHUQI_TONES.find(x => x.id === cfg.shuqiTone)?.label || SHUQI_TONES[0].label;
  const fanqieLabel = FANQIE_TONES.find(x => x.id === cfg.fanqieTone)?.label || FANQIE_TONES[0].label;
  const bubbleLabel = BUBBLE_STYLES.find(x => x.id === cfg.bubbleStyle)?.label || BUBBLE_STYLES[0].label;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeScreen style={s.root}>
        <View style={s.header}>
          <Pressable onPress={onClose} style={s.headerBtn}>
            <Text style={s.headerAction}>完成</Text>
          </Pressable>
          <Text style={s.headerTitle}>书源设置</Text>
          <Text style={s.headerStatus}>{savedTip}</Text>
        </View>

        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={s.topBar}>
            <Text style={s.pageTitle}>书源设置</Text>
            <Text style={s.savedBadge}>{savedTip}</Text>
          </View>

          <View style={s.card}>
            <Text style={s.sectionTitle}>线路</Text>
            <Pressable style={s.routeBox} onPress={() => setServerPickerOpen(v => !v)}>
              <View style={{flex: 1}}>
                <Text style={s.mutedLabel}>当前线路</Text>
                <Text numberOfLines={1} style={s.routeUrl}>{cfg.server}</Text>
              </View>
              <Text style={s.latencyText}>{healthText} ⌄</Text>
            </Pressable>

            {serverPickerOpen && (
              <View style={s.dropdownList}>
                {servers.map(sv => {
                  const active = sv === cfg.server;
                  return (
                    <Pressable
                      key={sv}
                      onPress={() => {
                        resetDahuilangRouteCache(source.bookSourceUrl);
                        patch({server: sv});
                        setServerPickerOpen(false);
                      }}
                      style={[s.dropdownItem, active && s.dropdownItemActive]}
                    >
                      <Text style={[s.dropdownText, active && {color: '#22B07D', fontWeight: '700'}]}>
                        {dahuilangLineLabel(sv)} · {sv}
                      </Text>
                      {active && <Text style={{color: '#22B07D'}}>✓</Text>}
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Text style={[s.mutedLabel, {marginTop: 12}]}>自定义服务器</Text>
            <View style={s.customRow}>
              <TextInput
                value={customInput}
                onChangeText={setCustomInput}
                placeholder="https://example.com"
                placeholderTextColor="#5C6863"
                autoCapitalize="none"
                autoCorrect={false}
                style={s.customInput}
              />
              <Pressable onPress={addCustomServer} style={s.addBtn}>
                <Text style={s.addBtnText}>添加</Text>
              </Pressable>
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.sectionTitle}>搜索</Text>
            <Text style={s.mutedLabel}>内容类型</Text>
            <View style={s.grid4}>
              {CONTENT_TYPES.map(type => {
                const active = cfg.contentType === type;
                return (
                  <Pressable key={type} onPress={() => patch({contentType: type})} style={[s.chipBtn, active && s.chipBtnActive]}>
                    <Text style={[s.chipText, active && s.chipTextActive]}>{type}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={s.rowBetween}>
              <Text style={s.mutedLabel}>搜索来源</Text>
              <Text numberOfLines={1} style={s.selectedSummary}>{cfg.platform}</Text>
            </View>
            <View style={s.grid4}>
              {DAHUILANG_SEARCH_SOURCES.map(name => {
                const active = selectedSources.includes(name);
                return (
                  <Pressable key={name} onPress={() => toggleSearchSource(name)} style={[s.sourceChip, active && s.sourceChipActive]}>
                    <Text numberOfLines={1} style={[s.sourceChipText, active && s.sourceChipTextActive]}>{name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.sectionTitle}>听书音色</Text>
            <Pressable style={s.selectBox} onPress={() => setPickerType(pickerType === 'shuqi' ? null : 'shuqi')}>
              <Text style={s.selectSmall}>书旗音色</Text>
              <View style={s.rowBetween}>
                <Text style={s.selectValue}>{shuqiLabel}</Text>
                <Text style={s.selectArrow}>⌄</Text>
              </View>
            </Pressable>
            {pickerType === 'shuqi' && (
              <View style={s.dropdownList}>
                {SHUQI_TONES.map(t => (
                  <Pressable key={t.id} onPress={() => { patch({shuqiTone: t.id}); setPickerType(null); }} style={s.dropdownItem}>
                    <Text style={[s.dropdownText, cfg.shuqiTone === t.id && {color: '#22B07D'}]}>{t.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Pressable style={[s.selectBox, {marginTop: 10}]} onPress={() => setPickerType(pickerType === 'fanqie' ? null : 'fanqie')}>
              <Text style={s.selectSmall}>番茄音色</Text>
              <View style={s.rowBetween}>
                <Text style={s.selectValue}>{fanqieLabel}</Text>
                <Text style={s.selectArrow}>⌄</Text>
              </View>
            </Pressable>
            {pickerType === 'fanqie' && (
              <View style={s.dropdownList}>
                {FANQIE_TONES.map(t => (
                  <Pressable key={t.id} onPress={() => { patch({fanqieTone: t.id}); setPickerType(null); }} style={s.dropdownItem}>
                    <Text style={[s.dropdownText, cfg.fanqieTone === t.id && {color: '#22B07D'}]}>{t.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={s.card}>
            <Text style={s.sectionTitle}>段评气泡</Text>
            <Pressable style={s.selectBox} onPress={() => setPickerType(pickerType === 'bubble' ? null : 'bubble')}>
              <Text style={s.selectSmall}>气泡样式</Text>
              <View style={s.rowBetween}>
                <Text style={s.selectValue}>{bubbleLabel}</Text>
                <Text style={s.selectArrow}>›</Text>
              </View>
            </Pressable>
            {pickerType === 'bubble' && (
              <View style={s.dropdownList}>
                {BUBBLE_STYLES.map(b => (
                  <Pressable key={b.id} onPress={() => { patch({bubbleStyle: b.id}); setPickerType(null); }} style={s.dropdownItem}>
                    <Text style={[s.dropdownText, cfg.bubbleStyle === b.id && {color: '#22B07D'}]}>{b.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={s.card}>
            <Text style={s.sectionTitle}>阅读功能</Text>
            {renderSwitchRow('段评', '番茄、七猫和书旗互动内容', cfg.enableReviews, 'enableReviews')}
            {renderSwitchRow('本章说', '正文末尾互动入口', cfg.enableChapterSay, 'enableChapterSay')}
            {renderSwitchRow('同步书架', '同步阅读进度到服务器书架', cfg.syncBookshelf, 'syncBookshelf')}
            {renderSwitchRow('完整简介', '详情页显示完整书籍信息', cfg.fullIntro, 'fullIntro')}
            {renderSwitchRow('正文图片', '保留章节中的插图', cfg.showImages, 'showImages')}
            {renderSwitchRow('强制搜索全部', '同时搜索服务器暂时禁用的来源', cfg.forceSearchAll, 'forceSearchAll')}
            {renderSwitchRow('自动选线', '线路故障时自动切换最快可用 HTTPS 线路', raw.autoRoute !== false, 'autoRoute')}
          </View>
        </ScrollView>
      </SafeScreen>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#111413'},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: '#1B201E', borderBottomWidth: 1, borderColor: '#262D2A'},
  headerBtn: {paddingVertical: 4, paddingHorizontal: 6},
  headerAction: {color: '#FFFFFF', fontSize: 16, fontWeight: '500'},
  headerTitle: {color: '#FFFFFF', fontSize: 17, fontWeight: '600'},
  headerStatus: {color: '#22B07D', fontSize: 13},
  body: {padding: 16, paddingBottom: 60, gap: 16},
  topBar: {flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2},
  pageTitle: {color: '#FFFFFF', fontSize: 22, fontWeight: '700'},
  savedBadge: {color: '#22B07D', fontSize: 13},
  card: {backgroundColor: '#1A1F1D', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#27302C', gap: 10},
  sectionTitle: {color: '#FFFFFF', fontSize: 17, fontWeight: '700', marginBottom: 4},
  mutedLabel: {color: '#9BA8A2', fontSize: 13},
  routeBox: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#13241E', borderWidth: 1, borderColor: '#22B07D', borderRadius: 12, padding: 14, gap: 10},
  routeUrl: {color: '#34D399', fontSize: 15, fontWeight: '600', marginTop: 4},
  latencyText: {color: '#22B07D', fontSize: 13, fontWeight: '600'},
  dropdownList: {backgroundColor: '#141817', borderRadius: 12, borderWidth: 1, borderColor: '#27302C', overflow: 'hidden'},
  dropdownItem: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderColor: '#222826'},
  dropdownItemActive: {backgroundColor: '#172922'},
  dropdownText: {color: '#DCE4E0', fontSize: 13, flex: 1},
  customRow: {flexDirection: 'row', gap: 10, alignItems: 'center'},
  customInput: {flex: 1, backgroundColor: '#121615', borderWidth: 1, borderColor: '#2A332F', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, color: '#FFFFFF', fontSize: 14},
  addBtn: {backgroundColor: '#22B07D', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10},
  addBtnText: {color: '#FFFFFF', fontSize: 15, fontWeight: '600'},
  grid4: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  chipBtn: {width: '23%', paddingVertical: 11, borderRadius: 10, backgroundColor: '#232927', alignItems: 'center', borderWidth: 1, borderColor: '#2D3632'},
  chipBtnActive: {backgroundColor: '#22B07D', borderColor: '#22B07D'},
  chipText: {color: '#CBD5D0', fontSize: 14, fontWeight: '500'},
  chipTextActive: {color: '#FFFFFF', fontWeight: '700'},
  rowBetween: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10},
  selectedSummary: {color: '#8EA098', fontSize: 12, maxWidth: '70%'},
  sourceChip: {width: '23%', paddingVertical: 10, paddingHorizontal: 4, borderRadius: 10, backgroundColor: '#232927', alignItems: 'center', borderWidth: 1, borderColor: '#2D3632'},
  sourceChipActive: {backgroundColor: '#16382B', borderColor: '#22B07D'},
  sourceChipText: {color: '#CBD5D0', fontSize: 12},
  sourceChipTextActive: {color: '#34D399', fontWeight: '700'},
  selectBox: {backgroundColor: '#13241E', borderWidth: 1, borderColor: '#22B07D', borderRadius: 12, padding: 14, gap: 4},
  selectSmall: {color: '#7E9C8F', fontSize: 12},
  selectValue: {color: '#34D399', fontSize: 15, fontWeight: '600'},
  selectArrow: {color: '#22B07D', fontSize: 16},
  switchRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#252C29'},
  switchTitle: {color: '#FFFFFF', fontSize: 15, fontWeight: '600'},
  switchDesc: {color: '#8C9993', fontSize: 12, marginTop: 3}
});

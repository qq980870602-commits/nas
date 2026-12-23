import SourceCheck from './SourceCheck.jsx';
import SourceImportSheet from './SourceImportSheet.jsx';
import DahuilangConsole from './DahuilangConsole.jsx';
import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text} from './Glass.jsx';
import React, {useMemo, useState} from 'react';
import {
  Alert,
  Image,
  ImageBackground,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  useColorScheme
} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {StatusBar} from 'expo-status-bar';
import {dayKey, recentDays, streak} from './stats.mjs';
import {dahuilangConfig, dahuilangLineLabel, isDahuilang} from './dahuilang.mjs';
import {hasDiscovery} from './source.mjs';
import {siteRootForUrl} from './web-extract.mjs';
import Discover from './Discover.jsx';
import ReplacementSettings from './ReplacementSettings.jsx';
import {AppearanceSettings, Step, TocSettings} from './Customize.jsx';
import {appearanceDefaults} from './appearance.mjs';
import {bundledCovers} from './bundled-theme.js';
import BookDetails from './BookDetails.jsx';
import {GlassMaterial, GlassSurface, GlassTabs} from './Glass.jsx';

const defaultBgImage = require('../assets/theme/bg_default_light.jpg');

const duration = seconds =>
  seconds > 0 && seconds < 60
    ? `${Math.floor(seconds)}秒`
    : seconds >= 3600
      ? `${Math.floor(seconds / 3600)}时${Math.floor((seconds % 3600) / 60)}分`
      : `${Math.floor(seconds / 60)}分钟`;

function formatWords(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return raw ? String(raw) : '';
  return n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 1 : 2)}万字` : `${n}字`;
}

function DarkRow({icon, title, detail, onPress, last = false}) {
  return (
    <TouchableOpacity style={[u.settingRow, last && {borderBottomWidth: 0}]} onPress={onPress}>
      <Text style={u.rowIcon}>{icon}</Text>
      <Text style={u.rowTitle}>{title}</Text>
      {!!detail && <Text numberOfLines={1} style={u.rowDetail}>{detail}</Text>}
      <Text style={u.chevron}>›</Text>
    </TouchableOpacity>
  );
}

function Bars({days}) {
  const max = Math.max(60, ...days.map(d => d.read + d.listen));
  return (
    <View style={u.bars}>
      {days.map(d => (
        <View key={d.key} style={u.barColumn}>
          <View style={{height: 100, width: '100%', justifyContent: 'flex-end'}}>
            <LinearGradient
              colors={['#F59E0B', '#3B82F6']}
              style={{height: Math.max(3, ((d.read + d.listen) / max) * 100), borderRadius: 4}}
            />
          </View>
          {days.length <= 7 && <Text style={u.axis}>{d.label}</Text>}
        </View>
      ))}
    </View>
  );
}

function MonthCalendar({stats}) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDow = new Date(year, month, 1).getDay();
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  let activeDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const rec = stats[key];
    const active = !!rec && (rec.read || 0) + (rec.listen || 0) > 0;
    if (active) activeDays++;
    cells.push({d, active, isToday: d === now.getDate()});
  }
  return (
    <View style={u.darkCard}>
      <View style={u.rowBetween}>
        <Text style={u.cardHeading}>{month + 1}月活跃日历</Text>
        <Text style={u.darkMuted}>{activeDays} 天活跃</Text>
      </View>
      <View style={u.calHeader}>
        {['日', '一', '二', '三', '四', '五', '六'].map(w => (
          <Text key={w} style={u.calWeekday}>{w}</Text>
        ))}
      </View>
      <View style={u.calGrid}>
        {cells.map((cell, idx) => (
          <View key={idx} style={u.calCell}>
            {cell && (
              <View style={[u.calDot, cell.active && u.calDotActive, cell.isToday && u.calDotToday]}>
                <Text style={[u.calNum, (cell.active || cell.isToday) && {color: '#fff', fontWeight: '700'}]}>{cell.d}</Text>
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function Statistics({stats, books}) {
  const today = stats[dayKey()] || {read: 0, listen: 0};
  const week = recentDays(stats, 7);
  const month30 = recentDays(stats, 30);
  const weekTotal = week.reduce((n, d) => n + d.read + d.listen, 0);
  const weekActive = week.filter(d => d.read + d.listen > 0).length;
  const monthTotal = month30.reduce((n, d) => n + d.read + d.listen, 0);
  const monthActive = month30.filter(d => d.read + d.listen > 0).length;
  const allDays = Object.values(stats || {});
  const totalRead = allDays.reduce((n, d) => n + (d?.read || 0), 0);
  const totalListen = allDays.reduce((n, d) => n + (d?.listen || 0), 0);
  const bestDay = allDays.reduce((m, d) => Math.max(m, (d?.read || 0) + (d?.listen || 0)), 0);
  const rankedBooks = [...(books || [])]
    .sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0))
    .slice(0, 5);

  return (
    <View style={{gap: 14}}>
      <View style={u.darkCard}>
        <View style={u.ring}>
          <Text style={u.total}>{duration(today.read + today.listen)}</Text>
          <Text style={u.darkMuted}>今日合计</Text>
        </View>
        <Text style={[u.darkMuted, {textAlign: 'center'}]}>
          ● 阅读 {duration(today.read)}　● 听书 {duration(today.listen)}
        </Text>
        <View style={u.metrics}>
          {[
            ['▤', duration(today.read), '阅读', '#3B82F6'],
            ['♬', duration(today.listen), '听书', '#22B07D'],
            ['🔥', `${streak(stats)}天`, '连续', '#F97316']
          ].map(([icon, value, label, color]) => (
            <View key={label} style={{alignItems: 'center', flex: 1, gap: 4}}>
              <Text style={{color, fontSize: 22}}>{icon}</Text>
              <Text style={u.metric}>{value}</Text>
              <Text style={u.darkMuted}>{label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={u.darkCard}>
        <Text style={u.cardHeading}>本周</Text>
        <Bars days={week} />
        <View style={u.statFooterRow}>
          <View><Text style={u.statBig}>{duration(weekTotal)}</Text><Text style={u.darkMuted}>总时长</Text></View>
          <View><Text style={u.statBig}>{weekActive}</Text><Text style={u.darkMuted}>活跃天</Text></View>
          <View><Text style={u.statBig}>{duration(weekActive ? weekTotal / weekActive : 0)}</Text><Text style={u.darkMuted}>日均</Text></View>
        </View>
      </View>

      <View style={u.darkCard}>
        <Text style={u.cardHeading}>▥ 近 30 日</Text>
        <Bars days={month30} />
        <View style={u.statFooterRow}>
          <View><Text style={u.statBig}>{duration(monthTotal)}</Text><Text style={u.darkMuted}>总时长</Text></View>
          <View><Text style={u.statBig}>{monthActive}</Text><Text style={u.darkMuted}>活跃天</Text></View>
          <View><Text style={u.statBig}>{duration(monthActive ? monthTotal / monthActive : 0)}</Text><Text style={u.darkMuted}>日均</Text></View>
        </View>
      </View>

      <MonthCalendar stats={stats || {}} />

      <View style={u.darkCard}>
        <Text style={u.cardHeading}>🏆 个人记录</Text>
        <View style={u.recordGrid}>
          <View style={u.recordCell}>
            <Text style={u.darkMuted}>最佳单日</Text>
            <Text style={u.statBig}>{duration(bestDay)}</Text>
          </View>
          <View style={u.recordCell}>
            <Text style={u.darkMuted}>累计阅读</Text>
            <Text style={u.statBig}>{duration(totalRead)}</Text>
          </View>
          <View style={u.recordCell}>
            <Text style={u.darkMuted}>累计听书</Text>
            <Text style={u.statBig}>{duration(totalListen)}</Text>
          </View>
          <View style={u.recordCell}>
            <Text style={u.darkMuted}>书架藏书</Text>
            <Text style={u.statBig}>{(books || []).length} 本</Text>
          </View>
        </View>
      </View>

      {rankedBooks.length > 0 && (
        <View style={u.darkCard}>
          <Text style={u.cardHeading}>📚 最近阅读排行</Text>
          <View style={{gap: 10}}>
            {rankedBooks.map((b, i) => {
              const pct = Math.min(100, Math.round(((b.index + (b.progress || 0)) / Math.max(1, b.chapters.length)) * 100));
              return (
                <View key={b.id} style={u.rankLine}>
                  <View style={[u.rankCircle, i === 0 && {backgroundColor: '#F59E0B'}, i === 1 && {backgroundColor: '#94A3B8'}, i === 2 && {backgroundColor: '#D97706'}]}>
                    <Text style={{color: '#fff', fontSize: 12, fontWeight: '700'}}>{i + 1}</Text>
                  </View>
                  <Text numberOfLines={1} style={{flex: 1, color: '#F3F4F6', fontSize: 15}}>{b.title}</Text>
                  <Text style={{color: '#9BA8A2', fontSize: 13}}>{pct}%</Text>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

export default function Home(p) {
  const {
    data,
    tab,
    setTab,
    busy,
    openBook,
    removeBook,
    importBook,
    sourceId,
    setSourceId,
    keyword,
    setKeyword,
    results,
    setResults,
    doSearch,
    addOnline,
    deleteSource,
    appearance,
    onPrefetch,
    onClearCache,
    onBackup,
    onRestore,
    onBookmark
  } = p;

  const [onlineDetails, setOnlineDetails] = useState(null);
  const [query, setQuery] = useState('');
  const [siteQuery, setSiteQuery] = useState('');
  const [sheet, setSheet] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState('全部');
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [sourceGridMode, setSourceGridMode] = useState(true);
  const [dhlConsoleSourceId, setDhlConsoleSourceId] = useState(null);
  const [strictSearch, setStrictSearch] = useState(true);
  const [bookUrlInput, setBookUrlInput] = useState('');
  const [bookUrlSourceId, setBookUrlSourceId] = useState('');

  const scheme = useColorScheme();
  const appAppearance = {
    ...appearanceDefaults,
    ...data.settings,
    ...(scheme === 'dark' && data.settings.appFollowSystem
      ? {appBackground: data.settings.appDarkBackground, uiInk: data.settings.appDarkInk}
      : {})
  };

  const isAllSourcesMode = sourceId === '__ALL__';
  const source = isAllSourcesMode ? null : (data.sources.find(x => x.bookSourceUrl === sourceId) || data.sources[0]);
  const dhlConsoleSource = data.sources.find(x => x.bookSourceUrl === dhlConsoleSourceId) || null;
  const groups = ['全部', ...new Set(data.sources.map(x => x.bookSourceGroup || '未分组'))];
  const cacheCount = data.books.filter(b => b.source).reduce((n, b) => n + b.chapters.filter(c => c.content).length, 0);
  const bookmarkCount = data.books.reduce((n, b) => n + (b.bookmarks?.length || 0), 0);
  const searchHistory = Array.isArray(data.settings.searchHistory) ? data.settings.searchHistory : [];

  const close = () => setSheet(null);

  const openDhlConsole = target => {
    if (!target) return;
    setSourceId(target.bookSourceUrl);
    setDhlConsoleSourceId(target.bookSourceUrl);
  };

  const openSearchTab = target => {
    if (target) setSourceId(target.bookSourceUrl);
    setTab('搜索');
  };

  const confirmDeleteSource = target => {
    Alert.alert('移除书源', `确认移除“${target.bookSourceName}”？书架中已收藏的书籍不会被删除。`, [
      {text: '取消', style: 'cancel'},
      {text: '移除', style: 'destructive', onPress: () => deleteSource(target)}
    ]);
  };

  const runSearchWithHistory = kw => {
    const clean = (kw !== undefined ? kw : keyword).trim();
    if (!clean) return;
    if (!data.sources.length) {
      Alert.alert('请先导入书源', '导入书源后即可搜索小说');
      setTab('书源');
      setSheet('导入');
      return;
    }
    if (!isAllSourcesMode && source && source.bookSourceUrl !== sourceId) setSourceId(source.bookSourceUrl);
    setStrictSearch(true);
    setKeyword(clean);
    const nextHist = [clean, ...searchHistory.filter(x => x !== clean)].slice(0, 15);
    p.updateSettings({searchHistory: nextHist});
    doSearch(clean, isAllSourcesMode ? '__ALL__' : source);
  };

  const removeHistoryItem = item => {
    p.updateSettings({searchHistory: searchHistory.filter(x => x !== item)});
  };

  const filteredSources = useMemo(() => {
    const q = siteQuery.trim().toLowerCase();
    return data.sources.filter(x => {
      const grp = x.bookSourceGroup || '未分组';
      if (selectedGroup !== '全部' && grp !== selectedGroup) return false;
      if (!q) return true;
      return (x.bookSourceName + ' ' + grp + ' ' + x.bookSourceUrl).toLowerCase().includes(q);
    });
  }, [data.sources, selectedGroup, siteQuery]);

  const openSourceMenu = target => {
    Alert.alert(target.bookSourceName, target.bookSourceUrl, [
      {text: '取消', style: 'cancel'},
      ...(p.onVerifySource ? [{text: '🌐 打开网页手动验证', onPress: () => p.onVerifySource(target)}] : []),
      {text: '移除书源', style: 'destructive', onPress: () => confirmDeleteSource(target)}
    ]);
  };

  const sheetTitle = sheet === '导入'
    ? '导入书源'
    : sheet === '书源校验'
      ? '书源批量校验与管理'
      : sheet === '添加网址'
        ? '通过网址添加书籍'
        : sheet;

  const dockValue = tab === '发现' ? '书源' : tab === '书签' ? '书架' : tab;

  return (
    <ImageBackground
      source={data.settings.appImage ? {uri: data.settings.appImage} : defaultBgImage}
      style={{flex: 1, backgroundColor: '#DCE5D7'}}
      imageStyle={{opacity: 0.92}}
    >
      <StatusBar style="dark" />
      <LinearGradient colors={['#EFF5EA66', '#E3ECD944', '#D4E1CC88']} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{flex: 1}}>
        <ScrollView
          contentContainerStyle={u.page}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            tab === '书架' && p.onRefreshShelf ? (
              <RefreshControl
                refreshing={!!p.shelfRefreshing}
                onRefresh={p.onRefreshShelf}
                tintColor="#22B07D"
                colors={['#22B07D']}
              />
            ) : undefined
          }
        >
          {tab === '书架' && (
            <>
              <View style={u.topRow}>
                <Text style={u.pageTitle}>书架</Text>
                <View style={u.topActions}>
                  {p.onRefreshShelf && (
                    <Pressable disabled={!!p.shelfRefreshing} onPress={p.onRefreshShelf} style={u.circleBtn} accessibilityLabel="刷新连载更新">
                      <Text style={u.circleBtnText}>{p.shelfRefreshing ? '…' : '↻'}</Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => { setBookUrlInput(''); setBookUrlSourceId(''); setSheet('添加网址'); }} style={u.circleBtn} accessibilityLabel="通过网址添加书籍">
                    <Text style={u.circleBtnText}>🔗</Text>
                  </Pressable>
                  <Pressable onPress={importBook} style={u.circleBtn} accessibilityLabel="导入本地TXT">
                    <Text style={u.circleBtnText}>✎</Text>
                  </Pressable>
                  <Pressable onPress={() => setTab('搜索')} style={u.circleBtn} accessibilityLabel="搜索书籍">
                    <Text style={u.circleBtnText}>⌕</Text>
                  </Pressable>
                  <Pressable onPress={() => { setTab('书源'); setSheet('导入'); }} style={u.circleBtn} accessibilityLabel="添加书源">
                    <Text style={u.circleBtnText}>＋</Text>
                  </Pressable>
                </View>
              </View>

              {!!p.availableUpdate?.hasUpdate && p.onOpenUpdate && (
                <Pressable onPress={p.onOpenUpdate} style={[u.noticeBar, {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}]}>
                  <Text style={{color: '#A7F3D0', fontSize: 13, fontWeight: '600'}}>⬆ 发现新版本 v{p.availableUpdate.version}，点击立即更新</Text>
                  <Text style={{color: '#34D399', fontSize: 13, fontWeight: '700'}}>去升级 ›</Text>
                </Pressable>
              )}

              {!!p.shelfNote && (
                <View style={u.noticeBar}><Text style={{color: '#A7F3D0', fontSize: 13}}>{p.shelfNote}</Text></View>
              )}

              <View style={u.searchBar}>
                <Text style={u.searchIcon}>⌕</Text>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="搜索书名或作者"
                  placeholderTextColor="#8D9994"
                  style={u.searchInput}
                />
                {!!query && (
                  <Pressable onPress={() => setQuery('')}><Text style={u.searchIcon}>✕</Text></Pressable>
                )}
              </View>

              {busy && (
                <View style={u.noticeBar}><Text style={{color: '#A7F3D0', fontSize: 13}}>正在处理，请稍候…</Text></View>
              )}

              {data.books.length === 0 ? (
                <View style={u.darkCard}>
                  <Text style={u.cardHeading}>你的随身书房</Text>
                  <Text style={u.darkMuted}>导入本地 TXT 电子书，或者导入大灰狼等聚合书源搜索阅读。</Text>
                  <View style={u.rowWrap}>
                    <Pressable onPress={importBook} style={u.greenBtn}><Text style={u.greenBtnText}>导入 TXT</Text></Pressable>
                    <Pressable onPress={() => { setTab('书源'); setSheet('导入'); }} style={u.ghostBtn}><Text style={u.ghostBtnText}>导入书源</Text></Pressable>
                  </View>
                </View>
              ) : (
                <View style={{gap: 12}}>
                  {data.books
                    .filter(b => (b.title + (b.author || '')).toLowerCase().includes(query.toLowerCase()))
                    .map(b => {
                      const progress = Math.min(100, Math.round(((b.index + (b.progress || 0)) / Math.max(1, b.chapters.length)) * 100));
                      const wordsText = formatWords(b.wordCount);
                      return (
                        <Pressable
                          key={b.id}
                          onPress={() => openBook(b)}
                          onLongPress={() => removeBook(b)}
                          style={({pressed}) => [u.bookCard, pressed && {opacity: 0.88}]}
                        >
                          <View style={u.bookBody}>
                            {(b.coverUrl || appAppearance.bundledThemeEnabled) ? (
                              <Image
                                resizeMode="cover"
                                source={
                                  appAppearance.bundledThemeEnabled && (appAppearance.forceDefaultCover || !b.coverUrl)
                                    ? bundledCovers[appAppearance.defaultCover || 0]
                                    : {uri: b.coverUrl}
                                }
                                style={u.cover}
                              />
                            ) : (
                              <LinearGradient colors={['#2E473D', '#1E2F28']} style={u.cover}>
                                <Text numberOfLines={3} style={u.coverTitle}>{b.title}</Text>
                                <Text style={u.coverFooter}>众 · 阅</Text>
                              </LinearGradient>
                            )}

                            <View style={{flex: 1, gap: 5}}>
                              <View style={u.rowBetween}>
                                <Text numberOfLines={1} style={u.bookTitle}>{b.title}</Text>
                                <Text style={u.percent}>{progress}%</Text>
                              </View>
                              <Text numberOfLines={1} style={u.bookAuthor}>{b.author || '本地藏书'}</Text>
                              <Text numberOfLines={1} style={u.bookChapter}>▤ {b.chapters[b.index]?.title || '第1章'}</Text>
                              {!!b.latestChapter && (
                                <Text numberOfLines={1} style={u.bookLatest}>● {b.latestChapter}</Text>
                              )}
                              <View style={u.badgeRow}>
                                {b.newChaptersCount > 0 && <Text style={[u.pillTag, {backgroundColor: '#22B07D', color: '#FFFFFF', fontWeight: '700'}]}>+{b.newChaptersCount} 新章</Text>}
                                {!!b.source && (() => {
                                  const srcShort = isDahuilang(b.source)
                                    ? `大灰狼${b.dahuilang?.source ? '·' + b.dahuilang.source : (b.originName && b.originName !== b.source.bookSourceName ? '·' + b.originName : '')}`
                                    : String(b.source.bookSourceName || '').replace(/（.*?）|\(.*?\)/g, '').trim() || b.source.bookSourceName;
                                  return <Text style={[u.pillTag, {backgroundColor: '#23303A', color: '#93C5FD'}]}>{srcShort}</Text>;
                                })()}
                                {!!wordsText && <Text style={[u.pillTag, {backgroundColor: '#1E3A34', color: '#6EE7B7'}]}>{wordsText}</Text>}
                                {!!b.category && <Text style={[u.pillTag, {backgroundColor: '#2B3330', color: '#CBD5D0'}]}>{String(b.category).split(/[,\s/]/)[0]}</Text>}
                                {!!b.status && <Text style={[u.pillTag, {backgroundColor: '#3B234A', color: '#E879F9'}]}>{b.status}</Text>}
                                {!b.source && <Text style={[u.pillTag, {backgroundColor: '#26343B', color: '#7DD3FC'}]}>TXT</Text>}
                                {!!b.bookmarks?.length && <Text style={[u.pillTag, {backgroundColor: '#3D2E1E', color: '#FBBF24'}]}>{b.bookmarks.length}书签</Text>}
                                <Pressable
                                  onPress={e => {
                                    e.stopPropagation?.();
                                    if (p.onBookDetails) p.onBookDetails(b);
                                    else { setOnlineDetails({book: b, source: b.source}); setSheet('作品详情'); }
                                  }}
                                >
                                  <Text style={[u.pillTag, {backgroundColor: '#FFFFFF18', color: '#E5E7EB'}]}>详情 ›</Text>
                                </Pressable>
                              </View>
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                </View>
              )}
            </>
          )}

          {tab === '书源' && (
            <>
              <View style={u.topRow}>
                <Pressable onPress={() => setSheet('书源校验')} style={u.circleBtn} accessibilityLabel="书源批量校验与管理">
                  <Text style={u.circleBtnText}>⚙</Text>
                </Pressable>
                <Pressable onPress={() => setGroupMenuOpen(v => !v)} style={u.groupPill}>
                  <Text style={u.groupPillText}>{selectedGroup} ⌄</Text>
                </Pressable>
                <View style={u.topActions}>
                  <Pressable onPress={() => setSourceGridMode(v => !v)} style={u.circleBtn} accessibilityLabel="切换网格或列表">
                    <Text style={u.circleBtnText}>{sourceGridMode ? '⊞' : '☰'}</Text>
                  </Pressable>
                  <Pressable onPress={() => setSheet('导入')} style={u.circleBtn} accessibilityLabel="导入书源">
                    <Text style={u.circleBtnText}>＋</Text>
                  </Pressable>
                </View>
              </View>

              {groupMenuOpen && (
                <View style={u.groupDropdown}>
                  {groups.map(g => (
                    <Pressable
                      key={g}
                      onPress={() => { setSelectedGroup(g); setGroupMenuOpen(false); }}
                      style={[u.groupOption, selectedGroup === g && {backgroundColor: '#16382B'}]}
                    >
                      <Text style={{color: selectedGroup === g ? '#34D399' : '#E5E7EB', fontSize: 14}}>{g}</Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View style={u.searchBar}>
                <Text style={u.searchIcon}>⌕</Text>
                <TextInput
                  value={siteQuery}
                  onChangeText={setSiteQuery}
                  placeholder="搜索站点或配置"
                  placeholderTextColor="#8D9994"
                  style={u.searchInput}
                />
                {!!siteQuery && <Pressable onPress={() => setSiteQuery('')}><Text style={u.searchIcon}>✕</Text></Pressable>}
              </View>

              {!data.sources.length ? (
                <View style={u.darkCard}>
                  <Text style={u.cardHeading}>添加你的书源</Text>
                  <Text style={u.darkMuted}>支持网址、legado:// 链接、分享文案、JSON 文件导入，导入前可预览勾选。大灰狼聚合支持完整 16 键控制台与书源设置中心。</Text>
                  <Pressable onPress={() => setSheet('导入')} style={u.greenBtn}>
                    <Text style={u.greenBtnText}>＋ 导入书源</Text>
                  </Pressable>
                </View>
              ) : sourceGridMode ? (
                <View style={u.sourceGrid}>
                  {filteredSources.map((x, i) => {
                    const isDhl = isDahuilang(x);
                    const canDiscover = hasDiscovery(x);
                    return (
                      <Pressable
                        key={x.bookSourceUrl}
                        onPress={() => {
                          setSourceId(x.bookSourceUrl);
                          setResults([]);
                          if (canDiscover) setTab('发现');
                          else openSearchTab(x);
                        }}
                        onLongPress={() => (isDhl ? openDhlConsole(x) : openSourceMenu(x))}
                        style={({pressed}) => [u.sourceGridCard, pressed && {opacity: 0.84}]}
                      >
                        <Pressable
                          onPress={e => {
                            e.stopPropagation?.();
                            if (isDhl) openDhlConsole(x);
                            else openSourceMenu(x);
                          }}
                          style={u.miniGear}
                          accessibilityLabel={isDhl ? '大灰狼登录与设置' : '书源操作（验证或移除）'}
                        >
                          <Text style={{color: '#CBD5D0', fontSize: 12}}>{isDhl ? '⚙' : '⋯'}</Text>
                        </Pressable>
                        <View style={[u.sourceIcon, {backgroundColor: isDhl ? '#B94737' : ['#3B82F6', '#0EA5E9', '#8B5CF6', '#D97706'][i % 4]}]}>
                          <Text style={{color: '#fff', fontSize: 24, fontWeight: '700'}}>
                            {isDhl ? '🍅' : x.bookSourceName.replace(/[^\u4e00-\u9fa5A-Za-z]/g, '').slice(0, 1) || '书'}
                          </Text>
                        </View>
                        <Text numberOfLines={1} style={u.sourceGridName}>{x.bookSourceName}</Text>
                        <Text numberOfLines={1} style={u.sourceGridSub}>
                          {x.bookSourceGroup || x.bookSourceUrl}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={{gap: 10}}>
                  {filteredSources.map((x, i) => {
                    const isDhl = isDahuilang(x);
                    const canDiscover = hasDiscovery(x);
                    const routeLabel = isDhl
                      ? (() => { try { return dahuilangLineLabel(dahuilangConfig(x).server); } catch { return '待选线'; } })()
                      : (canDiscover ? '支持发现页' : '');
                    return (
                      <Pressable
                        key={x.bookSourceUrl}
                        onPress={() => {
                          setSourceId(x.bookSourceUrl);
                          setResults([]);
                          if (canDiscover) setTab('发现');
                          else openSearchTab(x);
                        }}
                        style={u.sourceListCard}
                      >
                        <View style={[u.sourceIconSmall, {backgroundColor: isDhl ? '#B94737' : ['#3B82F6', '#0EA5E9', '#8B5CF6', '#D97706'][i % 4]}]}>
                          <Text style={{color: '#fff', fontSize: 20, fontWeight: '700'}}>
                            {isDhl ? '🍅' : x.bookSourceName.replace(/[^\u4e00-\u9fa5A-Za-z]/g, '').slice(0, 1) || '书'}
                          </Text>
                        </View>
                        <View style={{flex: 1, gap: 3}}>
                          <Text numberOfLines={1} style={u.sourceGridName}>{x.bookSourceName}</Text>
                          <Text numberOfLines={1} style={u.sourceGridSub}>
                            {x.bookSourceGroup || '未分组'}{routeLabel ? ` · ${routeLabel}` : ` · ${x.bookSourceUrl}`}
                          </Text>
                          {data.sourceChecks?.[x.bookSourceUrl] && (
                            <Text numberOfLines={1} style={{color: '#34D399', fontSize: 11}}>
                              {data.sourceChecks[x.bookSourceUrl].message}
                            </Text>
                          )}
                        </View>
                        <View style={{flexDirection: 'row', gap: 6}}>
                          {isDhl ? (
                            <Pressable onPress={() => openDhlConsole(x)} style={u.listActionBtn}>
                              <Text style={u.listActionText}>⚙ 登录</Text>
                            </Pressable>
                          ) : p.onVerifySource ? (
                            <Pressable onPress={() => p.onVerifySource(x)} style={u.listActionBtn}>
                              <Text style={u.listActionText}>🌐 验证</Text>
                            </Pressable>
                          ) : null}
                          <Pressable onPress={() => confirmDeleteSource(x)} style={u.listActionBtn}>
                            <Text style={[u.listActionText, {color: '#F87171'}]}>删</Text>
                          </Pressable>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          )}

          {tab === '发现' && (
            <Discover
              selectedSourceId={sourceId}
              client={p.discoveryClient}
              sources={data.sources}
              onAdd={addOnline}
              onBack={() => setTab('书源')}
              onOpenSearch={openSearchTab}
              onVerifySource={p.onVerifySource}
              onSwitchServer={(target, server) => {
                if (p.onUpdateDahuilangConfig) {
                  p.onUpdateDahuilangConfig(target, {...(target.dahuilang || {}), server});
                }
              }}
              onSources={selected => {
                const target = selected?.bookSourceUrl ? selected : data.sources.find(item => hasDiscovery(item));
                if (target && isDahuilang(target)) openDhlConsole(target);
                else if (target) openSearchTab(target);
                else { setTab('书源'); setSheet('导入'); }
              }}
              busy={busy}
            />
          )}

          {tab === '统计' && <Statistics stats={data.stats || {}} books={data.books} />}

          {tab === '设置' && (
            <View style={{gap: 14}}>
              <View style={u.topRow}>
                <Text style={u.pageTitle}>设置</Text>
                <Text style={{color: '#345448', fontSize: 13, fontWeight: '600'}}>众阅 0.12.18</Text>
              </View>

              <View style={u.darkGroupCard}>
                <DarkRow icon="▤" title="配置（书源管理）" detail={`${data.sources.length} 个`} onPress={() => setTab('书源')} />
                <DarkRow icon="♬" title="朗读设置" detail={`${data.settings.speechRate || 1}x`} onPress={() => setSheet('朗读设置')} last />
              </View>

              <View style={u.darkGroupCard}>
                <DarkRow icon="≋" title="替换净化" detail={`${(data.settings.cleanupRules || []).length} 条`} onPress={() => setSheet('替换净化')} />
                <DarkRow icon="☷" title="目录规则" detail={`内置 + ${(data.settings.tocRules || []).length} 条`} onPress={() => setSheet('目录规则')} last />
              </View>

              <View style={u.darkGroupCard}>
                <DarkRow icon="▣" title="阅读设置" detail="主题 / 显示 / 朗读" onPress={() => setSheet('阅读设置')} />
                <DarkRow icon="Aa" title="字体管理" detail={`${(data.settings.fonts || []).length} 个`} onPress={() => setSheet('字体管理')} />
                <View style={{paddingHorizontal: 18, paddingVertical: 14, gap: 10}}>
                  <View style={u.rowBetween}>
                    <Text style={{color: '#F3F4F6', fontSize: 15, fontWeight: '500'}}>章节预缓存</Text>
                    <Text style={{color: '#34D399', fontSize: 14, fontWeight: '600'}}>{data.settings.prefetch ?? 5} 章</Text>
                  </View>
                  <View style={u.rowWrap}>
                    {[0, 5, 20, 50, 100].map(n => (
                      <Pressable
                        key={n}
                        onPress={() => p.updateSettings({prefetch: n})}
                        style={[u.miniPill, (data.settings.prefetch ?? 5) === n && u.miniPillActive]}
                      >
                        <Text style={[u.miniPillText, (data.settings.prefetch ?? 5) === n && {color: '#fff'}]}>{n === 0 ? '关闭' : n + ' 章'}</Text>
                      </Pressable>
                    ))}
                    <Pressable disabled={p.cacheStatus?.loading || !data.settings.prefetch} onPress={onPrefetch} style={u.miniPill}>
                      <Text style={{color: '#34D399', fontSize: 12}}>立即缓存</Text>
                    </Pressable>
                  </View>
                  {!!(p.cacheStatus?.error || p.cacheStatus?.total) && (
                    <Text style={u.darkMuted}>
                      {p.cacheStatus?.error
                        ? '预缓存中断：' + p.cacheStatus.error
                        : (p.cacheStatus.loading ? '正在预缓存 ' : '预缓存就绪 ') + p.cacheStatus.done + '/' + p.cacheStatus.total + ' 章'}
                    </Text>
                  )}
                </View>
              </View>

              <View style={u.darkGroupCard}>
                <DarkRow icon="🎨" title="外观主题" detail="主题 / 书架 / 卡片" onPress={() => setSheet('外观主题')} />
                <DarkRow icon="▥" title="统计" detail="阅读 / 听书" onPress={() => setTab('统计')} />
                <DarkRow icon="▤" title="我的书签" detail={`${bookmarkCount} 个`} onPress={() => setTab('书签')} />
                <DarkRow icon="📁" title="本地书籍" detail={`${data.books.filter(b => !b.source).length} 本`} onPress={importBook} last />
              </View>

              <View style={u.darkGroupCard}>
                <DarkRow icon="☁" title="备份与同步" detail="WebDAV" onPress={() => setSheet('备份与同步')} />
                <DarkRow icon="⇧" title="导出备份" detail="文件分享" onPress={onBackup} />
                <DarkRow icon="⇩" title="恢复备份" detail="从 JSON 文件" onPress={onRestore} />
                <DarkRow icon="▱" title="缓存管理" detail={`${cacheCount} 章`} onPress={() => setSheet('缓存管理')} last />
              </View>

              <View style={u.darkGroupCard}>
                {p.onOpenUpdate && (
                  <DarkRow
                    icon="⬆"
                    title="检查更新与签名源"
                    detail={p.availableUpdate?.hasUpdate ? `发现 v${p.availableUpdate.version}` : 'v0.12.18'}
                    onPress={p.onOpenUpdate}
                  />
                )}
                <DarkRow icon="ⓘ" title="关于众阅" detail="0.12.18" onPress={() => setSheet('关于众阅')} last />
              </View>
            </View>
          )}

          {tab === '搜索' && (
            <View style={{gap: 14}}>
              <View style={u.topRow}>
                <Text style={u.pageTitle}>搜索</Text>
                {source && isDahuilang(source) ? (
                  <Pressable onPress={() => openDhlConsole(source)} style={u.groupPill}>
                    <Text style={u.groupPillText}>⚙ 登录与线路</Text>
                  </Pressable>
                ) : (!isAllSourcesMode && source && p.onVerifySource && /^https?:\/\//i.test(String(source.bookSourceUrl || ''))) ? (
                  <Pressable onPress={() => p.onVerifySource(source)} style={u.groupPill}>
                    <Text style={u.groupPillText}>🌐 网页验证</Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={u.searchBar}>
                <Text style={u.searchIcon}>⌕</Text>
                <TextInput
                  value={keyword}
                  onChangeText={setKeyword}
                  onSubmitEditing={() => runSearchWithHistory()}
                  returnKeyType="search"
                  placeholder={source && isDahuilang(source) ? '书名或作者（x:小说 / m:漫画@平台）' : '书名或作者'}
                  placeholderTextColor="#8D9994"
                  style={u.searchInput}
                />
                <Pressable disabled={busy || !keyword.trim()} onPress={() => runSearchWithHistory()} style={[u.searchGoBtn, (!keyword.trim() || busy) && {opacity: 0.45}]}>
                  <Text style={{color: '#fff', fontSize: 13, fontWeight: '600'}}>{busy ? '…' : '搜索'}</Text>
                </Pressable>
              </View>

              {data.sources.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8}}>
                  {data.sources.length > 1 && (
                    <Pressable
                      onPress={() => { setSourceId('__ALL__'); setResults([]); }}
                      style={[u.sourceChipPill, isAllSourcesMode && u.sourceChipPillActive]}
                    >
                      <Text style={[u.sourceChipPillText, isAllSourcesMode && {color: '#fff', fontWeight: '700'}]}>
                        🌐 全部书源
                      </Text>
                    </Pressable>
                  )}
                  {data.sources.map(item => {
                    const active = !isAllSourcesMode && source?.bookSourceUrl === item.bookSourceUrl;
                    return (
                      <Pressable
                        key={item.bookSourceUrl}
                        onPress={() => { setSourceId(item.bookSourceUrl); setResults([]); }}
                        style={[u.sourceChipPill, active && u.sourceChipPillActive]}
                      >
                        <Text style={[u.sourceChipPillText, active && {color: '#fff', fontWeight: '700'}]}>
                          {isDahuilang(item) && !item.bookSourceName.includes('🍅') ? '🍅 ' : ''}{item.bookSourceName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              {searchHistory.length > 0 && results.length === 0 && (
                <View style={{gap: 10}}>
                  <View style={u.rowBetween}>
                    <Text style={{color: '#345448', fontSize: 14, fontWeight: '600'}}>🕒 搜索历史</Text>
                    <Pressable onPress={() => p.updateSettings({searchHistory: []})}>
                      <Text style={{color: '#2563EB', fontSize: 13}}>清空</Text>
                    </Pressable>
                  </View>
                  <View style={u.rowWrap}>
                    {searchHistory.map(h => (
                      <View key={h} style={u.histChip}>
                        <Pressable onPress={() => runSearchWithHistory(h)}>
                          <Text style={u.histText}>{h}</Text>
                        </Pressable>
                        <Pressable onPress={() => removeHistoryItem(h)} style={{paddingLeft: 6}}>
                          <Text style={{color: '#9CA3AF', fontSize: 12}}>✕</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {results.length > 0 && (() => {
                const relevantList = results.filter(x => (x._relevance ?? 1) > 0);
                const irrelevantCount = results.length - relevantList.length;
                const allIrrelevant = relevantList.length === 0;
                const displayList = strictSearch ? relevantList : results;
                return (
                <View style={{gap: 10}}>
                  <View style={u.rowBetween}>
                    <Text style={{color: '#2A4A3E', fontSize: 13, fontWeight: '600', flex: 1}}>
                      {allIrrelevant
                        ? `返回 ${results.length} 条，均与关键词不相关`
                        : strictSearch && irrelevantCount > 0
                          ? `精准找到 ${relevantList.length} 本（已过滤 ${irrelevantCount} 本不相关推荐）`
                          : `找到 ${displayList.length} 本相关书籍`}
                    </Text>
                    <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
                      {irrelevantCount > 0 && (
                        <Pressable
                          onPress={() => setStrictSearch(v => !v)}
                          style={[u.miniPill, strictSearch && u.miniPillActive]}
                        >
                          <Text style={[u.miniPillText, strictSearch && {color: '#fff'}]}>
                            {strictSearch ? `显示全部(${results.length})` : `仅看精准(${relevantList.length})`}
                          </Text>
                        </Pressable>
                      )}
                      <Pressable onPress={() => setResults([])}><Text style={{color: '#4B6B5F', fontSize: 13}}>清除</Text></Pressable>
                    </View>
                  </View>

                  {allIrrelevant && strictSearch && (
                    <View style={[u.darkCard, {borderColor: '#D97706'}]}>
                      <Text style={{color: '#FCD34D', fontSize: 14, fontWeight: '600', lineHeight: 21}}>
                        ⚠ 当前书源返回的 {results.length} 本书均与「{keyword}」无关
                      </Text>
                      <Text style={u.darkMuted}>
                        这通常说明该站点搜索接口已改版/失效，书源误抓了页面里的“热门随机推荐”。建议切换「🌐 全部书源」或其他书源搜索。
                      </Text>
                      <View style={u.rowWrap}>
                        {data.sources.length > 1 && !isAllSourcesMode && (
                          <Pressable
                            onPress={() => {
                              setSourceId('__ALL__');
                              doSearch(keyword.trim(), '__ALL__');
                            }}
                            style={u.greenBtn}
                          >
                            <Text style={u.greenBtnText}>🌐 改用全部书源重搜</Text>
                          </Pressable>
                        )}
                        <Pressable onPress={() => setStrictSearch(false)} style={u.ghostBtn}>
                          <Text style={u.ghostBtnText}>仍要查看这 {results.length} 条</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {displayList.map((item, i) => {
                    const itemSource = item._source || source;
                    const baseName = String(itemSource?.bookSourceName || '').replace(/\(vip完全版\)|（vip完全版）/gi, '').trim();
                    const subOrigin = item.dahuilang?.source || (item.originName && item.originName !== itemSource?.bookSourceName ? item.originName : '');
                    const shortSourceName = subOrigin ? `${baseName} · ${subOrigin}` : baseName;
                    return (
                    <View key={(itemSource?.bookSourceUrl || '') + item.url + i} style={u.darkCard}>
                      <Text style={u.bookTitle} numberOfLines={2}>{item.title}</Text>
                      <View style={{flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6}}>
                        {!!shortSourceName && (
                          <View style={[u.miniPill, {paddingHorizontal: 8, paddingVertical: 3}]}>
                            <Text style={{color: '#A7F3D0', fontSize: 11}} numberOfLines={1}>{shortSourceName}</Text>
                          </View>
                        )}
                        {item._tier === 'exact' && (
                          <View style={[u.miniPill, {backgroundColor: '#065F46', borderColor: '#34D399', paddingHorizontal: 7, paddingVertical: 2}]}>
                            <Text style={{color: '#A7F3D0', fontSize: 10, fontWeight: '700'}}>精准匹配</Text>
                          </View>
                        )}
                        <Text style={[u.bookAuthor, {flexShrink: 1}]} numberOfLines={1}>
                          {item.author || '未知作者'}{item.latestChapter ? ` · ${item.latestChapter}` : ''}
                        </Text>
                      </View>
                      {!!item.intro && <Text numberOfLines={2} style={u.darkMuted}>{item.intro}</Text>}
                      <View style={u.rowWrap}>
                        <Pressable onPress={() => { setOnlineDetails({book: item, source: itemSource}); setSheet('作品详情'); }} style={u.ghostBtn}>
                          <Text style={u.ghostBtnText}>作品详情</Text>
                        </Pressable>
                        <Pressable disabled={busy} onPress={() => addOnline(item, itemSource)} style={u.greenBtn}>
                          <Text style={u.greenBtnText}>加入书架并阅读</Text>
                        </Pressable>
                      </View>
                    </View>
                    );
                  })}
                </View>
                );
              })()}
            </View>
          )}

          {tab === '书签' && (
            <View style={{gap: 12}}>
              <View style={u.topRow}>
                <Text style={u.pageTitle}>我的书签</Text>
                <Pressable onPress={() => setTab('书架')} style={u.groupPill}><Text style={u.groupPillText}>返回书架</Text></Pressable>
              </View>
              {!bookmarkCount && (
                <View style={u.darkCard}>
                  <Text style={u.cardHeading}>收藏读到的片刻</Text>
                  <Text style={u.darkMuted}>在阅读器中点“书签”保存当前章节。</Text>
                </View>
              )}
              {data.books.flatMap(b =>
                (b.bookmarks || []).map(index => (
                  <Pressable key={b.id + ':' + index} style={u.darkCard} onPress={() => onBookmark(b, index)}>
                    <Text style={u.bookTitle}>{b.title}</Text>
                    <Text style={u.darkMuted}>▣ {b.chapters[index]?.title}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}
        </ScrollView>

        <GlassTabs items={['书架', '书源', '统计', '设置', '搜索']} value={dockValue} onChange={setTab} style={u.nav} />

        <DahuilangConsole
          visible={!!dhlConsoleSource}
          source={dhlConsoleSource}
          onConfig={cfg => {
            if (dhlConsoleSource && p.onUpdateDahuilangConfig) {
              p.onUpdateDahuilangConfig(dhlConsoleSource, cfg);
            }
          }}
          onUpdateSource={latest => {
            if (p.commitSources) p.commitSources([latest]);
          }}
          onClose={() => setDhlConsoleSourceId(null)}
        />

        <Modal visible={!!sheet} transparent presentationStyle="overFullScreen" animationType="slide" onRequestClose={close}>
          <SafeAreaView style={{flex: 1, backgroundColor: '#E3EFEDEE'}}>
            <GlassMaterial radius={0} prominent />
            <View style={u.sheetHeader}>
              <Text style={{fontSize: 19, fontWeight: '700', color: '#203B42'}}>{sheetTitle}</Text>
              <Pressable onPress={close} style={u.greenBtn}><Text style={u.greenBtnText}>完成</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={{padding: 20, paddingBottom: 60}} keyboardShouldPersistTaps="handled">
              {sheet === '导入' && (
                <SourceImportSheet
                  existingSources={data.sources}
                  recentUrls={data.settings.recentSourceUrls || []}
                  onSaveRecentUrl={p.onSaveRecentSourceUrl}
                  onPickFileText={p.pickSourceFileText}
                  onCommit={p.commitSources}
                  onOpenDahuilangAccount={target => { close(); openDhlConsole(target); }}
                  onClose={close}
                />
              )}
              {sheet === '添加网址' && (() => {
                const autoRoot = siteRootForUrl(bookUrlInput.trim());
                const autoMatched = autoRoot ? data.sources.find(s => siteRootForUrl(s.bookSourceUrl) === autoRoot) : null;
                const chosenSource = (bookUrlSourceId && data.sources.find(s => s.bookSourceUrl === bookUrlSourceId)) || autoMatched || null;
                return (
                  <View style={{gap: 14}}>
                    <View style={u.darkCard}>
                      <Text style={u.cardHeading}>粘贴书籍详情页网址</Text>
                      <Text style={u.darkMuted}>当某个书源站内搜索不通、或书籍用了别名时，可直接粘贴该书的详情页链接（例如 https://www.biqugexs9.com/175_175436/）解析目录并加入书架。</Text>
                      <TextInput
                        value={bookUrlInput}
                        onChangeText={setBookUrlInput}
                        placeholder="https://..."
                        placeholderTextColor="#8D9994"
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={{
                          backgroundColor: '#1E2723',
                          color: '#F3F4F6',
                          borderRadius: 14,
                          paddingHorizontal: 14,
                          paddingVertical: 12,
                          fontSize: 14,
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.1)'
                        }}
                      />
                      <Text style={{color: chosenSource ? '#34D399' : '#FBBF24', fontSize: 12}}>
                        {chosenSource
                          ? `已匹配书源：${chosenSource.bookSourceName}`
                          : '尚未自动匹配到书源，请在下方手动选择对应书源'}
                      </Text>
                      {data.sources.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8, paddingVertical: 4}}>
                          {data.sources.map(s => {
                            const active = chosenSource?.bookSourceUrl === s.bookSourceUrl;
                            return (
                              <Pressable
                                key={s.bookSourceUrl}
                                onPress={() => setBookUrlSourceId(s.bookSourceUrl)}
                                style={[u.miniPill, active && u.miniPillActive]}
                              >
                                <Text style={[u.miniPillText, active && {color: '#fff'}]}>{s.bookSourceName}</Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      )}
                      <View style={u.rowWrap}>
                        <Pressable
                          disabled={busy || !bookUrlInput.trim()}
                          onPress={() => {
                            const url = bookUrlInput.trim();
                            close();
                            p.onAddBookByUrl?.(url, chosenSource);
                          }}
                          style={[u.greenBtn, (!bookUrlInput.trim() || busy) && {opacity: 0.5}]}
                        >
                          <Text style={u.greenBtnText}>解析并加入书架</Text>
                        </Pressable>
                        {chosenSource && p.onVerifySource && (
                          <Pressable
                            onPress={() => {
                              close();
                              p.onVerifySource({...chosenSource, bookSourceUrl: bookUrlInput.trim() || chosenSource.bookSourceUrl});
                            }}
                            style={u.ghostBtn}
                          >
                            <Text style={u.ghostBtnText}>🌐 先打开网页验证</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })()}
              {sheet === '书源校验' && (
                <SourceCheck
                  sources={data.sources}
                  settings={data.settings}
                  onSettings={p.updateSettings}
                  onApply={p.onSourceCheck || (() => {})}
                />
              )}
              {sheet === '作品详情' && onlineDetails && (
                <BookDetails
                  loadInfo={p.discoveryClient?.bookInfo}
                  loadCatalog={p.discoveryClient?.catalog}
                  book={onlineDetails.book}
                  source={onlineDetails.source}
                  busy={busy}
                  onRead={async (info, index, chapters) => {
                    const ok = await addOnline(info, onlineDetails.source, true, index, chapters);
                    if (ok !== false) close();
                    return ok;
                  }}
                  onAdd={async info => {
                    const ok = await addOnline(info, onlineDetails.source, false);
                    if (ok !== false) close();
                    return ok;
                  }}
                />
              )}
              {sheet === '阅读设置' && appearance}
              {sheet === '备份与同步' && p.cloudSync}
              {sheet === '朗读设置' && (p.speechSettings || appearance)}
              {sheet === '字体管理' && p.fontPanel}
              {sheet === '替换净化' && <ReplacementSettings rules={data.settings.cleanupRules || []} onChange={cleanupRules => p.updateSettings({cleanupRules})} />}
              {sheet === '目录规则' && <TocSettings rules={data.settings.tocRules || []} onChange={tocRules => p.updateSettings({tocRules})} />}
              {sheet === '外观主题' && <AppearanceSettings settings={data.settings} update={p.updateSettings} pickImage={p.pickImage || p.pickAppImage} onExport={p.onExportTheme} onImport={p.onImportTheme} />}
              {sheet === '缓存管理' && (
                <View style={u.darkCard}>
                  <Text style={u.cardHeading}>缓存统计</Text>
                  <Text style={u.darkMuted}>已有 {cacheCount} 章网络正文缓存。清理时保留每本书当前阅读章节，本地 TXT 与书签会保留。</Text>
                  <Pressable disabled={busy} onPress={() => { onClearCache(); close(); }} style={u.greenBtn}>
                    <Text style={u.greenBtnText}>清理其他章节缓存</Text>
                  </Pressable>
                </View>
              )}
              {sheet === '关于众阅' && (
                <View style={u.darkCard}>
                  <Text style={u.total}>众阅 0.11.4</Text>
                  <Text style={u.darkMuted}>
                    安卓 / iOS / 电脑网页版{'\n\n'}
                    支持大灰狼 5.x 完整 16 键控制台、黑绿极客风书源设置中心、智能书源导入与预览勾选、自动选线、阅读统计与 WebDAV 同步。{'\n\n'}
                    不提供书籍内容。复杂聚合源及通用书源的兼容状态以实际验证结果为准。
                  </Text>
                </View>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </ImageBackground>
  );
}

const u = StyleSheet.create({
  page: {paddingHorizontal: 16, paddingTop: 18, paddingBottom: 120, maxWidth: 850, width: '100%', alignSelf: 'center', gap: 14},
  topRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 4},
  pageTitle: {fontSize: 30, fontWeight: '700', color: '#1F3A31'},
  topActions: {flexDirection: 'row', gap: 8, alignItems: 'center'},
  circleBtn: {width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(24,28,26,0.9)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  circleBtnText: {color: '#FFFFFF', fontSize: 18, fontWeight: '600'},
  groupPill: {paddingHorizontal: 18, paddingVertical: 9, borderRadius: 22, backgroundColor: 'rgba(24,28,26,0.9)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  groupPillText: {color: '#FFFFFF', fontSize: 14, fontWeight: '600'},
  groupDropdown: {backgroundColor: 'rgba(24,28,26,0.96)', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  groupOption: {paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  searchBar: {flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(24,28,26,0.9)', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  searchIcon: {color: '#9CA3AF', fontSize: 16},
  searchInput: {flex: 1, color: '#FFFFFF', fontSize: 15, paddingVertical: 8},
  searchGoBtn: {backgroundColor: '#22B07D', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16},
  noticeBar: {backgroundColor: 'rgba(24,28,26,0.9)', borderRadius: 16, padding: 12, alignItems: 'center'},
  darkCard: {backgroundColor: 'rgba(24,28,26,0.88)', borderRadius: 22, padding: 18, gap: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  darkGroupCard: {backgroundColor: 'rgba(24,28,26,0.9)', borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  bookCard: {backgroundColor: 'rgba(24,28,26,0.88)', borderRadius: 20, padding: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  bookBody: {flexDirection: 'row', gap: 14, alignItems: 'center'},
  cover: {width: 68, height: 94, borderRadius: 8, overflow: 'hidden', backgroundColor: '#293530', padding: 6, justifyContent: 'space-between'},
  coverTitle: {fontSize: 12, color: '#E8F3EC', fontWeight: '600'},
  coverFooter: {fontSize: 8, color: '#94B8A8', textAlign: 'center'},
  bookTitle: {color: '#FFFFFF', fontSize: 17, fontWeight: '700', flex: 1},
  percent: {color: '#CBD5D0', fontSize: 13, fontWeight: '600'},
  bookAuthor: {color: '#A1B0AA', fontSize: 13},
  bookChapter: {color: '#8EA098', fontSize: 12},
  bookLatest: {color: '#6EE7B7', fontSize: 12},
  badgeRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4},
  pillTag: {fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden', fontWeight: '500'},
  sourceGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  sourceGridCard: {width: '31.2%', minHeight: 124, backgroundColor: 'rgba(26,30,28,0.88)', borderRadius: 20, padding: 12, alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  miniGear: {position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center'},
  sourceIcon: {width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 6},
  sourceIconSmall: {width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center'},
  sourceGridName: {color: '#FFFFFF', fontSize: 13, fontWeight: '600'},
  sourceGridSub: {color: '#9BA8A2', fontSize: 11},
  sourceListCard: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(26,30,28,0.88)', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  listActionBtn: {paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)'},
  listActionText: {color: '#6EE7B7', fontSize: 12, fontWeight: '600'},
  rowBetween: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8},
  rowWrap: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center'},
  cardHeading: {fontSize: 18, fontWeight: '700', color: '#FFFFFF'},
  darkMuted: {fontSize: 13, color: '#9BA8A2', lineHeight: 20},
  greenBtn: {backgroundColor: '#22B07D', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, alignSelf: 'flex-start'},
  greenBtnText: {color: '#FFFFFF', fontSize: 14, fontWeight: '600'},
  ghostBtn: {backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, alignSelf: 'flex-start'},
  ghostBtnText: {color: '#E5E7EB', fontSize: 14},
  ring: {width: 158, height: 158, borderRadius: 79, borderWidth: 12, borderColor: 'rgba(34,176,125,0.35)', justifyContent: 'center', alignItems: 'center', alignSelf: 'center', marginVertical: 6},
  total: {fontSize: 26, fontWeight: '700', color: '#FFFFFF'},
  metrics: {flexDirection: 'row', marginTop: 8},
  metric: {fontSize: 16, fontWeight: '700', color: '#FFFFFF'},
  bars: {height: 122, flexDirection: 'row', alignItems: 'flex-end', gap: 5, marginVertical: 6},
  barColumn: {flex: 1, alignItems: 'center'},
  axis: {fontSize: 11, color: '#9BA8A2', marginTop: 6},
  statFooterRow: {flexDirection: 'row', justifyContent: 'space-between', marginTop: 6},
  statBig: {color: '#FFFFFF', fontSize: 17, fontWeight: '700'},
  calHeader: {flexDirection: 'row'},
  calWeekday: {flex: 1, textAlign: 'center', color: '#8D9994', fontSize: 12},
  calGrid: {flexDirection: 'row', flexWrap: 'wrap'},
  calCell: {width: '14.28%', alignItems: 'center', paddingVertical: 5},
  calDot: {width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center'},
  calDotActive: {backgroundColor: '#2563EB'},
  calDotToday: {borderWidth: 1.5, borderColor: '#34D399'},
  calNum: {color: '#9CA3AF', fontSize: 13},
  recordGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  recordCell: {width: '47%', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, padding: 12, gap: 4},
  rankLine: {flexDirection: 'row', alignItems: 'center', gap: 10},
  rankCircle: {width: 24, height: 24, borderRadius: 12, backgroundColor: '#3F4744', alignItems: 'center', justifyContent: 'center'},
  settingRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 16, gap: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  rowIcon: {width: 26, color: '#E5E7EB', fontSize: 18, textAlign: 'center'},
  rowTitle: {fontSize: 16, color: '#FFFFFF', flex: 1, fontWeight: '500'},
  rowDetail: {fontSize: 13, color: '#9BA8A2', maxWidth: '40%'},
  chevron: {color: '#6B7280', fontSize: 22},
  miniPill: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)'},
  miniPillActive: {backgroundColor: '#22B07D'},
  miniPillText: {color: '#D1D5DB', fontSize: 12, fontWeight: '600'},
  sourceChipPill: {paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: 'rgba(24,28,26,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  sourceChipPillActive: {backgroundColor: '#22B07D', borderColor: '#22B07D'},
  sourceChipPillText: {color: '#D1D5DB', fontSize: 13},
  histChip: {flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(30,36,34,0.82)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16},
  histText: {color: '#E5E7EB', fontSize: 13},
  nav: {position: 'absolute', bottom: 20, alignSelf: 'center', width: '90%', maxWidth: 460},
  sheetHeader: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18, gap: 10}
});

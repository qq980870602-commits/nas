import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text} from './Glass.jsx';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Alert, Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {dahuilangConfig, dahuilangLineLabel, dahuilangServers, isDahuilang, resetDahuilangRouteCache} from './dahuilang.mjs';
import {hasDiscovery} from './source.mjs';
import {isOriginWebViewVerified, markOriginWebViewVerified} from './web-extract.mjs';
import {discoveryClient} from './discovery-client.mjs';
import {discoveryHomeSections} from './discovery-home.mjs';
import BookDetails from './BookDetails.jsx';

const RANK_COLORS = ['#E05252', '#E58E26', '#D4A72C'];

function Cover({book}) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={s.cover}>
      {book.coverUrl && !failed ? (
        <Image source={{uri: book.coverUrl}} onError={() => setFailed(true)} style={{width: '100%', height: '100%'}} accessibilityLabel={book.title + '封面'} />
      ) : (
        <View style={s.coverFallback}>
          <Text numberOfLines={3} style={s.coverTitle}>{book.title}</Text>
          <Text style={s.coverFoot}>众·阅</Text>
        </View>
      )}
    </View>
  );
}

function RankBookCard({book, rank, onPress}) {
  const badgeBg = rank < 3 ? RANK_COLORS[rank] : '#3F4744';
  return (
    <Pressable onPress={onPress} accessibilityLabel={'查看书籍：' + book.title} style={({pressed}) => [s.rankCard, pressed && {opacity: 0.85}]}>
      <View style={[s.rankBadge, {backgroundColor: badgeBg}]}>
        <Text style={s.rankNum}>{rank + 1}</Text>
      </View>
      <Cover book={book} />
      <View style={{flex: 1, gap: 4}}>
        <Text numberOfLines={1} style={s.bookTitle}>{book.title}</Text>
        <Text numberOfLines={1} style={s.bookAuthor}>
          {book.author || book.originName || book.dahuilang?.source || '未知作者'}
          {book.wordCount ? ` · ${book.wordCount}` : ''}
        </Text>
        {!!book.intro && <Text numberOfLines={2} style={s.bookIntro}>{book.intro}</Text>}
      </View>
    </Pressable>
  );
}

export default function Discover({
  sources,
  onAdd,
  onSources,
  onBack,
  onOpenSearch,
  onSwitchServer,
  onVerifySource,
  onAddBookByUrl,
  busy: appBusy,
  client = discoveryClient,
  selectedSourceId
}) {
  const supported = sources.filter(item => hasDiscovery(item) || /^https?:\/\//i.test(String(item?.bookSourceUrl || '')));
  const [sourceId, setSourceId] = useState(selectedSourceId || supported[0]?.bookSourceUrl || '');
  useEffect(() => {
    if (selectedSourceId) setSourceId(selectedSourceId);
  }, [selectedSourceId]);

  const source = supported.find(x => x.bookSourceUrl === sourceId) || supported[0];
  const isDhl = isDahuilang(source);
  const hasNativeCategories = hasDiscovery(source);
  const server = isDhl ? (() => { try { return dahuilangConfig(source).server; } catch { return ''; } })() : '';
  const servers = isDhl ? dahuilangServers(source) : [];
  const initialPlatform = source?.dahuilang?.platform;

  const [platform, setPlatform] = useState(initialPlatform && initialPlatform !== '全部' && !initialPlatform.includes(',') ? initialPlatform : '番茄');
  const [draft, setDraft] = useState(platform);
  const [channel, setChannel] = useState('男频');
  const [categories, setCategories] = useState([]);
  const [sections, setSections] = useState([]);
  const [activeCatUrl, setActiveCatUrl] = useState('');
  const [activeBooks, setActiveBooks] = useState([]);
  const [activePage, setActivePage] = useState(0);
  const [activeMore, setActiveMore] = useState(true);
  const [activeBusy, setActiveBusy] = useState(false);
  const [activeError, setActiveError] = useState('');

  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [verifyTick, setVerifyTick] = useState(0);

  const webRef = useRef(null);
  const [webUrl, setWebUrl] = useState(source?.bookSourceUrl || '');
  const [webCanGoBack, setWebCanGoBack] = useState(false);
  const [webLoading, setWebLoading] = useState(false);
  const [showComment, setShowComment] = useState(false);

  const [filters, setFilters] = useState(false);
  const [serverPicker, setServerPicker] = useState(false);
  const [group, setGroup] = useState('');
  const [entry, setEntry] = useState(null);
  const [detail, setDetail] = useState(null);
  const [books, setBooks] = useState([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [listBusy, setListBusy] = useState(false);
  const [listError, setListError] = useState('');

  const epoch = useRef(0), listEpoch = useRef(0), genericEpoch = useRef(0), retryPage = useRef(1);

  const loadSection = async (plan, ticket) => {
    setSections(prev => prev.map(sec => sec.entry.url === plan.entry.url ? {...sec, status: 'loading', error: ''} : sec));
    try {
      const found = await client.discover(source, plan.entry, 1);
      if (ticket !== epoch.current) return;
      setSections(prev => prev.map(sec => sec.entry.url === plan.entry.url ? {...sec, status: 'ready', books: found} : sec));
    } catch (error) {
      if (ticket === epoch.current) {
        setSections(prev => prev.map(sec => sec.entry.url === plan.entry.url ? {...sec, status: 'error', error: error.message} : sec));
      }
    }
  };

  const loadGenericCategory = async (targetEntry, targetPage = 1, append = false) => {
    if (!source || !targetEntry) return;
    const ticket = ++genericEpoch.current;
    setActiveBusy(true);
    setActiveError('');
    try {
      const found = await client.discover(source, targetEntry, targetPage);
      if (ticket !== genericEpoch.current) return;
      const merged = [...new Map((append ? [...activeBooks, ...found] : found).map(b => [b.url, b])).values()];
      setActiveBooks(merged);
      setActivePage(targetPage);
      const supportsPaging = String(targetEntry.url || '').includes('{{page}}');
      setActiveMore(supportsPaging && found.length > 0 && (!append || merged.length > activeBooks.length));
    } catch (error) {
      if (ticket === genericEpoch.current) setActiveError(error.message || String(error));
    } finally {
      if (ticket === genericEpoch.current) setActiveBusy(false);
    }
  };

  useEffect(() => {
    const ticket = ++epoch.current;
    ++listEpoch.current;
    ++genericEpoch.current;
    setCategories([]);
    setSections([]);
    setActiveCatUrl('');
    setActiveBooks([]);
    setActiveError('');
    setEntry(null);
    setDetail(null);
    setCategoryError('');
    setShowComment(false);
    setWebUrl(source?.bookSourceUrl || '');
    setWebCanGoBack(false);
    if (!source || !hasNativeCategories) { setCategoryBusy(false); return; }
    setCategoryBusy(true);
    client.discoveryCategories(source, {platform, channel}).then(items => {
      if (ticket !== epoch.current) return;
      setCategories(items);
      setGroup(items[0]?.group || '');
      if (!items.length) {
        setCategoryError('这个书源暂时没有可用发现分类。');
        return;
      }
      if (isDhl) {
        const plans = discoveryHomeSections(items);
        setSections(plans.map(plan => ({...plan, status: 'loading', books: [], error: ''})));
        if (!plans.length) setCategoryError('这个平台暂时没有可用推荐，可切换平台或频道。');
        plans.forEach(plan => loadSection(plan, ticket));
      } else {
        setActiveCatUrl(items[0].url);
        loadGenericCategory(items[0], 1, false);
      }
    }).catch(error => {
      if (ticket === epoch.current) setCategoryError(error.message);
    }).finally(() => {
      if (ticket === epoch.current) setCategoryBusy(false);
    });
    return () => { epoch.current++; listEpoch.current++; genericEpoch.current++; };
  }, [source?.bookSourceUrl, server, platform, channel, refresh]);

  const loadBooks = async targetPage => {
    if (!source || !entry) return;
    const ticket = ++listEpoch.current;
    retryPage.current = targetPage;
    setListBusy(true);
    setListError('');
    try {
      const found = await client.discover(source, entry, targetPage);
      if (ticket !== listEpoch.current) return;
      const merged = [...new Map((targetPage === 1 ? found : [...books, ...found]).map(book => [book.url, book])).values()];
      setBooks(merged);
      setPage(targetPage);
      setMore(found.length > 0 && (targetPage === 1 || merged.length > books.length));
    } catch (error) {
      if (ticket === listEpoch.current) setListError(error.message);
    } finally {
      if (ticket === listEpoch.current) setListBusy(false);
    }
  };

  useEffect(() => {
    setBooks([]); setPage(0); setMore(true); setListError(''); setListBusy(false);
    if (entry) loadBooks(1);
    return () => { listEpoch.current++; };
  }, [entry?.url, source?.bookSourceUrl, server]);

  if (!source) {
    return (
      <View style={s.darkCard}>
        <Text style={s.heading}>发现推荐书房</Text>
        <Text style={s.muted}>导入大灰狼、书海阁、小原文学网或其他带发现规则的书源后，推荐榜单会直接展示在这里。</Text>
        <Pressable onPress={() => onSources && onSources()} style={s.greenBtn}>
          <Text style={s.greenBtnText}>＋ 前往导入书源</Text>
        </Pressable>
      </View>
    );
  }

  const groups = [...new Set(categories.map(item => item.group))];
  const activeCategory = categories.find(c => c.url === activeCatUrl) || categories[0];
  const isVerified = verifyTick >= 0 && isOriginWebViewVerified(source?.bookSourceUrl || '');
  const confirmWebVerified = (goSearch = false) => {
    markOriginWebViewVerified(source.bookSourceUrl);
    if (webUrl && webUrl !== source.bookSourceUrl) markOriginWebViewVerified(webUrl);
    setVerifyTick(v => v + 1);
    if (goSearch && onOpenSearch) {
      onOpenSearch(source);
    } else {
      Alert.alert('已同步验证状态', `已为「${source.bookSourceName}」启用当前浏览器会话，接下来搜索、目录与正文都将直接复用本次验证。`);
    }
  };
  const openEntry = item => {
    setFilters(false);
    if (isDhl) {
      setEntry(item);
    } else {
      setActiveCatUrl(item.url);
      loadGenericCategory(item, 1, false);
    }
  };
  const closeModal = () => { if (detail) setDetail(null); else if (entry) setEntry(null); else setFilters(false); };

  return (
    <View style={{gap: 12}}>
      <View style={s.navRow}>
        {onBack && (
          <Pressable onPress={onBack} style={s.navIconBtn} accessibilityLabel="返回书源">
            <Text style={s.navIconText}>‹</Text>
          </Pressable>
        )}
        <Pressable onPress={() => onSources && onSources(source)} style={s.navIconBtn} accessibilityLabel={isDhl ? '大灰狼登录与书源设置' : '搜索此书源'}>
          <Text style={s.navIconText}>{isDhl ? '⚙' : '▤'}</Text>
        </Pressable>
        <Text numberOfLines={1} style={s.navTitle}>{source.bookSourceName}</Text>
        {onOpenSearch && (
          <Pressable onPress={() => onOpenSearch(source)} style={s.navIconBtn} accessibilityLabel="搜索书籍">
            <Text style={s.navIconText}>⌕</Text>
          </Pressable>
        )}
        <Pressable onPress={() => setFilters(true)} style={s.catBtn}>
          <Text style={s.catBtnText}>分类 ⌄</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickBar}>
        {isDhl ? (
          <>
            <Pressable onPress={() => setServerPicker(true)} style={s.quickPill}>
              <Text numberOfLines={1} style={s.quickPillText}>线路 {dahuilangLineLabel(server)} ({server}) ⌄</Text>
            </Pressable>
            <Pressable onPress={() => setFilters(true)} style={s.quickPill}>
              <Text style={s.quickPillText}>来源 {platform} ⌄</Text>
            </Pressable>
            <Pressable onPress={() => setChannel(c => c === '男频' ? '女频' : '男频')} style={s.quickPill}>
              <Text style={s.quickPillText}>频道 {channel} ⌄</Text>
            </Pressable>
          </>
        ) : hasNativeCategories ? (
          <>
            {onVerifySource && (
              <Pressable
                onPress={() => onVerifySource(source, () => { setVerifyTick(v => v + 1); setRefresh(v => v + 1); })}
                style={[s.quickPill, isVerified && {borderColor: '#34D399', backgroundColor: '#133126'}]}
              >
                <Text style={[s.quickPillText, isVerified && {color: '#6EE7B7'}]}>
                  {isVerified ? '✓ 已验证 · 原站' : '🌐 网页验证 / 登录'}
                </Text>
              </Pressable>
            )}
            {categories.map(cat => {
              const selected = activeCategory?.url === cat.url;
              return (
                <Pressable
                  key={cat.title + ':' + cat.url}
                  onPress={() => {
                    setActiveCatUrl(cat.url);
                    loadGenericCategory(cat, 1, false);
                  }}
                  style={[s.quickPill, selected && s.quickPillActive]}
                >
                  <Text style={[s.quickPillText, selected && {color: '#FFFFFF', fontWeight: '700'}]}>{cat.title}</Text>
                </Pressable>
              );
            })}
          </>
        ) : (
          <>
            <Pressable onPress={() => confirmWebVerified(true)} style={[s.quickPill, s.quickPillActive]}>
              <Text style={[s.quickPillText, {color: '#FFFFFF', fontWeight: '700'}]}>✓ 已过验证，去搜索</Text>
            </Pressable>
            {onAddBookByUrl && (
              <Pressable
                onPress={() => {
                  const targetUrl = webUrl || source.bookSourceUrl;
                  markOriginWebViewVerified(source.bookSourceUrl);
                  if (targetUrl) markOriginWebViewVerified(targetUrl);
                  setVerifyTick(v => v + 1);
                  onAddBookByUrl(targetUrl, source);
                }}
                style={s.quickPill}
              >
                <Text style={[s.quickPillText, {color: '#6EE7B7'}]}>＋ 收藏当前页进书架</Text>
              </Pressable>
            )}
            {onVerifySource && (
              <Pressable
                onPress={() => onVerifySource({...source, bookSourceUrl: webUrl || source.bookSourceUrl}, () => setVerifyTick(v => v + 1))}
                style={s.quickPill}
              >
                <Text style={s.quickPillText}>⛶ 全屏验证 / 逛站</Text>
              </Pressable>
            )}
            {!!source.bookSourceComment && (
              <Pressable onPress={() => setShowComment(v => !v)} style={s.quickPill}>
                <Text style={s.quickPillText}>{showComment ? '收起备注' : '📋 书源备注'}</Text>
              </Pressable>
            )}
          </>
        )}
        {hasNativeCategories && (
          <Pressable onPress={() => setRefresh(v => v + 1)} disabled={categoryBusy || activeBusy} style={s.quickPill}>
            <Text style={s.quickPillText}>↻ 刷新</Text>
          </Pressable>
        )}
      </ScrollView>

      {!!categoryError && (
        <View style={s.darkCard}>
          <Text style={{color: '#FBBF24', fontSize: 13, lineHeight: 20}}>{categoryError}</Text>
          <View style={s.row}>
            <Pressable onPress={() => setRefresh(v => v + 1)} style={s.greenBtn}><Text style={s.greenBtnText}>点击重试</Text></Pressable>
            {isDhl ? (
              <Pressable onPress={() => onSources && onSources(source)} style={s.ghostBtn}><Text style={s.ghostBtnText}>打开登录与设置</Text></Pressable>
            ) : onVerifySource ? (
              <Pressable onPress={() => onVerifySource(source, () => { setVerifyTick(v => v + 1); setRefresh(v => v + 1); })} style={s.ghostBtn}>
                <Text style={s.ghostBtnText}>🌐 打开网页验证</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}

      {categoryBusy && (
        <View style={s.wait}>
          <ActivityIndicator color="#22B07D" />
          <Text style={s.mutedDark}>正在加载发现分类…</Text>
        </View>
      )}

      {isDhl ? (
        sections.map(section => (
          <View key={section.entry.url} style={{gap: 10, marginBottom: 8}}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>{section.title}</Text>
              <Pressable onPress={() => openEntry(section.entry)}>
                <Text style={s.sectionMore}>查看全部 ›</Text>
              </Pressable>
            </View>
            {section.status === 'loading' ? (
              <View style={s.stateCard}>
                <ActivityIndicator color="#34D399" />
                <Text style={s.muted}>正在加载…</Text>
              </View>
            ) : section.status === 'error' ? (
              <Pressable onPress={() => loadSection(section, epoch.current)} style={s.stateCard}>
                <Text style={{color: '#FBBF24', fontSize: 13}}>↻ 加载失败，点击重试</Text>
                <Text numberOfLines={2} style={s.muted}>{section.error}</Text>
              </Pressable>
            ) : !section.books.length ? (
              <View style={s.stateCard}><Text style={s.muted}>这个榜单暂时没有书籍</Text></View>
            ) : (
              <View style={{gap: 10}}>
                {section.books.slice(0, 5).map((book, idx) => (
                  <RankBookCard key={book.url} book={book} rank={idx} onPress={() => setDetail(book)} />
                ))}
              </View>
            )}
          </View>
        ))
      ) : (
        activeCategory && (
          <View style={{gap: 10}}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>{activeCategory.title}</Text>
              <Text style={s.sectionMore}>{activeBooks.length ? `已加载 ${activeBooks.length} 本` : ''}</Text>
            </View>
            {activeBusy && !activeBooks.length && (
              <View style={s.stateCard}>
                <ActivityIndicator color="#34D399" />
                <Text style={s.muted}>正在加载「{activeCategory.title}」书单…</Text>
              </View>
            )}
            {!!activeError && (
              <View style={s.darkCard}>
                <Text style={{color: '#FBBF24', fontSize: 13, lineHeight: 20}}>{activeError}</Text>
                <View style={s.row}>
                  {onVerifySource && /Cloudflare|403|503|验证/i.test(activeError) && (
                    <Pressable
                      onPress={() => onVerifySource(source, () => { setVerifyTick(v => v + 1); loadGenericCategory(activeCategory, activePage || 1, false); })}
                      style={s.greenBtn}
                    >
                      <Text style={s.greenBtnText}>🌐 打开网页验证</Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => loadGenericCategory(activeCategory, activePage || 1, false)} style={/Cloudflare|403|503|验证/i.test(activeError) && onVerifySource ? s.ghostBtn : s.greenBtn}>
                    <Text style={/Cloudflare|403|503|验证/i.test(activeError) && onVerifySource ? s.ghostBtnText : s.greenBtnText}>点击重试</Text>
                  </Pressable>
                </View>
              </View>
            )}
            {activeBooks.map((book, idx) => (
              <RankBookCard key={book.url} book={book} rank={idx} onPress={() => setDetail(book)} />
            ))}
            {!activeBusy && !activeError && !activeBooks.length && (
              <View style={s.stateCard}><Text style={s.muted}>当前分类暂时没有解析到书籍。</Text></View>
            )}
            {!!activeBooks.length && activeMore && (
              <Pressable
                disabled={activeBusy}
                onPress={() => loadGenericCategory(activeCategory, activePage + 1, true)}
                style={[s.greenBtn, {alignSelf: 'center', marginTop: 4}, activeBusy && {opacity: 0.5}]}
              >
                <Text style={s.greenBtnText}>{activeBusy ? '正在加载更多…' : '加载下一页'}</Text>
              </Pressable>
            )}
          </View>
        )
      )}

      {!isDhl && !hasNativeCategories && (
        <View style={{gap: 10}}>
          {showComment && !!source.bookSourceComment && (
            <View style={s.darkCard}>
              <Text style={{color: '#A7F3D0', fontSize: 12, fontWeight: '700'}}>书源作者备注</Text>
              <Text style={s.muted}>{source.bookSourceComment}</Text>
            </View>
          )}
          <View style={s.webCard}>
            <View style={s.webBar}>
              <Pressable disabled={!webCanGoBack} onPress={() => webRef.current?.goBack()} style={[s.webMiniBtn, !webCanGoBack && {opacity: 0.35}]}>
                <Text style={s.webMiniText}>‹</Text>
              </Pressable>
              <Pressable onPress={() => Platform.OS === 'web' ? Linking.openURL(webUrl || source.bookSourceUrl) : webRef.current?.reload()} style={s.webMiniBtn}>
                <Text style={s.webMiniText}>↻</Text>
              </Pressable>
              <Text numberOfLines={1} style={s.webUrlText}>{webUrl || source.bookSourceUrl}</Text>
              <Text style={{color: isVerified ? '#34D399' : '#FBBF24', fontSize: 11, fontWeight: '600'}}>
                {isVerified ? '已验证' : '原站'}
              </Text>
            </View>
            <View style={s.webTip}>
              <Text style={{color: '#A7F3D0', fontSize: 11, lineHeight: 16}}>
                此书源未配置发现分类，已直接打开原站：您可在此完成人机验证 / 登录，或点进某本书后点上方「＋ 收藏当前页进书架」。
              </Text>
            </View>
            {Platform.OS === 'web' ? (
              <View style={{padding: 20, gap: 12, alignItems: 'center'}}>
                <Text style={s.muted}>网页预览模式不支持内嵌第三方站点，请在手机端直接浏览与验证，或新开浏览器标签页查看。</Text>
                <Pressable onPress={() => Linking.openURL(source.bookSourceUrl)} style={s.greenBtn}>
                  <Text style={s.greenBtnText}>在浏览器中打开原站</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{height: 520, backgroundColor: '#fff'}}>
                <WebView
                  key={source.bookSourceUrl}
                  ref={webRef}
                  source={{uri: source.bookSourceUrl}}
                  javaScriptEnabled
                  domStorageEnabled
                  sharedCookiesEnabled
                  thirdPartyCookiesEnabled
                  nestedScrollEnabled
                  onNavigationStateChange={nav => {
                    if (nav?.url) setWebUrl(nav.url);
                    setWebCanGoBack(!!nav?.canGoBack);
                  }}
                  onLoadStart={() => setWebLoading(true)}
                  onLoadEnd={() => setWebLoading(false)}
                />
                {webLoading && (
                  <View pointerEvents="none" style={s.webLoadingPill}>
                    <ActivityIndicator size="small" color="#34D399" />
                    <Text style={{color: '#E5E7EB', fontSize: 11}}>加载中…</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      )}

      <Modal visible={serverPicker} transparent animationType="fade" onRequestClose={() => setServerPicker(false)}>
        <Pressable style={s.modalMask} onPress={() => setServerPicker(false)}>
          <Pressable style={s.pickerSheet} onPress={() => {}}>
            <Text style={s.heading}>切换大灰狼服务器线路</Text>
            <ScrollView style={{maxHeight: 340}} contentContainerStyle={{gap: 8}}>
              {servers.map(sv => {
                const active = sv === server;
                return (
                  <Pressable
                    key={sv}
                    onPress={() => {
                      resetDahuilangRouteCache(source.bookSourceUrl);
                      if (onSwitchServer) onSwitchServer(source, sv);
                      setServerPicker(false);
                    }}
                    style={[s.serverRow, active && s.serverRowActive]}
                  >
                    <Text style={[s.serverLabel, active && {color: '#34D399'}]}>{dahuilangLineLabel(sv)}</Text>
                    <Text numberOfLines={1} style={s.serverUrl}>{sv}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={s.row}>
              <Pressable onPress={() => { setServerPicker(false); onSources && onSources(source); }} style={s.greenBtn}>
                <Text style={s.greenBtnText}>⚙ 完整登录与设置</Text>
              </Pressable>
              <Pressable onPress={() => setServerPicker(false)} style={s.ghostBtn}>
                <Text style={s.ghostBtnText}>取消</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={filters || !!entry || !!detail} animationType="slide" onRequestClose={closeModal}>
        <SafeAreaView style={{flex: 1, backgroundColor: '#131716'}}>
          <View style={s.modalHeader}>
            <Text numberOfLines={1} style={[s.heading, {flex: 1}]}>{detail ? '作品详情' : entry ? entry.title : '分类与切换书源'}</Text>
            <Pressable onPress={closeModal} style={s.ghostBtn}>
              <Text style={s.ghostBtnText}>{detail && entry ? '返回榜单' : '完成'}</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{padding: 16, paddingBottom: 60, gap: 12}}>
            {detail ? (
              <BookDetails
                loadInfo={client.bookInfo}
                loadCatalog={client.catalog}
                book={detail}
                source={source}
                busy={appBusy}
                onRead={(info, index, chapters) => { setDetail(null); setEntry(null); setFilters(false); onAdd(info, source, true, index, chapters); }}
                onAdd={info => { setDetail(null); setEntry(null); setFilters(false); onAdd(info, source, false); }}
              />
            ) : entry ? (
              <>
                {listBusy && <View style={s.wait}><ActivityIndicator color="#34D399" /><Text style={s.muted}>正在加载…</Text></View>}
                {!!listError && (
                  <View style={s.darkCard}>
                    <Text style={{color: '#FBBF24'}}>{listError}</Text>
                    <Pressable disabled={listBusy} onPress={() => loadBooks(retryPage.current)} style={s.greenBtn}><Text style={s.greenBtnText}>重试</Text></Pressable>
                  </View>
                )}
                {books.map((book, idx) => <RankBookCard key={book.url} book={book} rank={idx} onPress={() => setDetail(book)} />)}
                {!listBusy && !listError && !books.length && <Text style={s.muted}>这个榜单暂时没有书籍。</Text>}
                {!!books.length && (
                  <Pressable disabled={listBusy || !more} onPress={() => loadBooks(page + 1)} style={[s.greenBtn, (!more || listBusy) && {opacity: 0.45}]}>
                    <Text style={s.greenBtnText}>{more ? '加载更多' : '已显示全部'}</Text>
                  </Pressable>
                )}
              </>
            ) : (
              <View style={{gap: 14}}>
                <Text style={s.muted}>切换支持发现页的书源或具体分类榜单：</Text>
                <View style={s.row}>
                  {supported.map(item => (
                    <Pressable key={item.bookSourceUrl} onPress={() => setSourceId(item.bookSourceUrl)} style={[s.chip, source.bookSourceUrl === item.bookSourceUrl && s.chipActive]}>
                      <Text style={[s.chipText, source.bookSourceUrl === item.bookSourceUrl && {color: '#fff'}]}>{item.bookSourceName}</Text>
                    </Pressable>
                  ))}
                </View>
                {isDhl && (
                  <>
                    <View style={s.row}>
                      {['番茄', '七猫', '书旗', 'QQ阅读', '起点', '得间'].map(value => (
                        <Pressable key={value} onPress={() => { setPlatform(value); setDraft(value); }} style={[s.chip, platform === value && s.chipActive]}>
                          <Text style={[s.chipText, platform === value && {color: '#fff'}]}>{value}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <View style={s.row}>
                      <TextInput value={draft} onChangeText={setDraft} placeholder="其他平台名称" placeholderTextColor="#7A8983" style={s.filterInput} />
                      <Pressable onPress={() => setPlatform(draft.trim() === '全部' ? '番茄' : draft.trim() || '番茄')} style={s.greenBtn}>
                        <Text style={s.greenBtnText}>切换</Text>
                      </Pressable>
                    </View>
                    <View style={s.row}>
                      {['男频', '女频'].map(value => (
                        <Pressable key={value} onPress={() => setChannel(value)} style={[s.chip, channel === value && s.chipActive]}>
                          <Text style={[s.chipText, channel === value && {color: '#fff'}]}>{value}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                )}
                {groups.length > 1 && (
                  <View style={s.row}>
                    {groups.map(value => (
                      <Pressable key={value} onPress={() => setGroup(value)} style={[s.chip, group === value && s.chipActive]}>
                        <Text style={[s.chipText, group === value && {color: '#fff'}]}>{value}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                <View style={s.row}>
                  {categories.filter(item => !group || item.group === group).map(item => (
                    <Pressable key={item.title + ':' + item.url} onPress={() => openEntry(item)} style={s.chip}>
                      <Text style={s.chipText}>{item.title}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  navRow: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(26,30,28,0.88)', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  navIconBtn: {width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center'},
  navIconText: {color: '#FFFFFF', fontSize: 19, fontWeight: '600'},
  navTitle: {flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '600'},
  catBtn: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)'},
  catBtnText: {color: '#E5E7EB', fontSize: 13, fontWeight: '500'},
  quickBar: {gap: 8, paddingVertical: 2},
  quickPill: {paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: 'rgba(24,28,26,0.9)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', maxWidth: 260},
  quickPillActive: {backgroundColor: '#22B07D', borderColor: '#22B07D'},
  quickPillText: {color: '#E5ECE9', fontSize: 12, fontWeight: '500'},
  sectionHeader: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, marginTop: 4},
  sectionTitle: {color: '#1F3A31', fontSize: 17, fontWeight: '700'},
  sectionMore: {color: '#3D5E52', fontSize: 13, fontWeight: '500'},
  rankCard: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(26,30,28,0.88)', borderRadius: 18, padding: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)'},
  rankBadge: {width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center'},
  rankNum: {color: '#FFFFFF', fontSize: 12, fontWeight: '700'},
  cover: {width: 56, height: 76, borderRadius: 8, overflow: 'hidden', backgroundColor: '#2A332F'},
  coverFallback: {flex: 1, padding: 6, justifyContent: 'space-between', backgroundColor: '#2D423A'},
  coverTitle: {color: '#E7F3EC', fontSize: 11, fontWeight: '600'},
  coverFoot: {color: '#8CB0A0', fontSize: 8, textAlign: 'center'},
  bookTitle: {color: '#FFFFFF', fontSize: 16, fontWeight: '600'},
  bookAuthor: {color: '#A1B0AA', fontSize: 12},
  bookIntro: {color: '#CBD5D0', fontSize: 12, lineHeight: 17},
  darkCard: {backgroundColor: 'rgba(26,30,28,0.9)', borderRadius: 20, padding: 18, gap: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  stateCard: {backgroundColor: 'rgba(26,30,28,0.84)', borderRadius: 18, padding: 22, alignItems: 'center', gap: 8},
  heading: {color: '#FFFFFF', fontSize: 18, fontWeight: '700'},
  muted: {color: '#9BA8A2', fontSize: 13, lineHeight: 20},
  mutedDark: {color: '#35544A', fontSize: 13},
  wait: {padding: 20, alignItems: 'center', gap: 8},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center'},
  greenBtn: {backgroundColor: '#22B07D', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, alignSelf: 'flex-start'},
  greenBtnText: {color: '#FFFFFF', fontSize: 14, fontWeight: '600'},
  ghostBtn: {backgroundColor: '#262D2A', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: '#3A4440'},
  ghostBtnText: {color: '#E5E7EB', fontSize: 14},
  modalMask: {flex: 1, backgroundColor: '#00000088', justifyContent: 'center', padding: 20},
  pickerSheet: {backgroundColor: '#1B201EF8', borderRadius: 22, padding: 18, gap: 12, borderWidth: 1, borderColor: '#323B37'},
  serverRow: {padding: 12, borderRadius: 12, backgroundColor: '#121615', borderWidth: 1, borderColor: '#28312D', gap: 3},
  serverRowActive: {borderColor: '#22B07D', backgroundColor: '#132720'},
  serverLabel: {color: '#FFFFFF', fontSize: 14, fontWeight: '600'},
  serverUrl: {color: '#9BA8A2', fontSize: 12},
  modalHeader: {flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, backgroundColor: '#1B201E', borderBottomWidth: 1, borderColor: '#2A332F'},
  chip: {paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: '#232927', borderWidth: 1, borderColor: '#343D39'},
  chipActive: {backgroundColor: '#22B07D', borderColor: '#22B07D'},
  chipText: {color: '#D1D5DB', fontSize: 13},
  filterInput: {flex: 1, minWidth: 140, backgroundColor: '#1E2422', color: '#FFFFFF', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: '#343D39'},
  webCard: {backgroundColor: 'rgba(22,27,25,0.94)', borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)'},
  webBar: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#1B2320', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)'},
  webMiniBtn: {width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center'},
  webMiniText: {color: '#F3F4F6', fontSize: 15, fontWeight: '700'},
  webUrlText: {flex: 1, color: '#CBD5D0', fontSize: 11},
  webTip: {backgroundColor: '#132D23', paddingHorizontal: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: 'rgba(52,211,153,0.2)'},
  webLoadingPill: {position: 'absolute', top: 10, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, backgroundColor: 'rgba(18,25,22,0.88)'}
});

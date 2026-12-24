import ChapterDrawer from './src/ChapterDrawer.jsx';
import SourceSwitchSheet from './src/SourceSwitchSheet.jsx';
import AppUpdateSheet from './src/AppUpdateSheet.jsx';
import {APP_VERSION, APP_VERSION_CODE, checkAppUpdate} from './src/app-update.mjs';
import {applySourceSwitch} from './src/source-switch.mjs';
import {cleanAndRankSearchResults, normalizeSearchText} from './src/search-filter.mjs';
import WebPageExtractor from './src/WebPageExtractor.jsx';
import SourceVerifyModal from './src/SourceVerifyModal.jsx';
import {getVerifiedWebViewOrigins, hydrateVerifiedWebViewOrigins, isCloudflareChallengeError, siteRootForUrl} from './src/web-extract.mjs';
import {mergeRefreshedChapters} from './src/chapter-refresh.mjs';
import SafeAreaView from './src/SafeScreen.jsx';
import {createChapterCache} from './src/chapter-cache.mjs';
import {readingColors,cacheLimit} from './src/reading-policy.mjs';
import {ThemeText as Text} from './src/Glass.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, useColorScheme, Image, ImageBackground, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import * as Picker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import * as Font from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as Speech from 'expo-speech';
import * as Sharing from 'expo-sharing';
import {prepareContent,readerParagraphs,validateReplacementRule} from './src/text-processing.mjs';
import {backupSnapshot} from './src/webdav.mjs';
import {ensureBundledFontFile,loadBundledTheme,mergeBundledTheme,brandLogos} from './src/bundled-theme.js';
import CloudSync from './src/CloudSync.jsx';
import ParagraphNotes from './src/ParagraphNotes.jsx';
import {isDahuilang} from './src/dahuilang.mjs';
import ReaderView from './src/ReaderView.jsx';
import ComicReaderView from './src/ComicReaderView.jsx';
import {FONT_MAX_BYTES, IMAGE_MAX_BYTES, inferAssetExtension, rebaseDocumentUri, resolveUiFontFamily, validateFontHeaderBytes} from './src/media-safety.mjs';
import {createSpeechController} from './src/speech-controller.js';
import {parseTtsSources} from './src/tts.mjs';
import Home from './src/Home.jsx';
import BookDetails from './src/BookDetails.jsx';
import { metadataPatch } from './src/book-metadata.mjs';
import { GlassProvider, AppearanceProvider, GlassSurface } from './src/Glass.jsx';
import {appearanceDefaults,cleanTheme,themeFile,parseTheme} from './src/appearance.mjs';
import {base64ToUint8Array,isZipBytes,parseQithemeArchive,uint8ArrayToBase64} from './src/qitheme.mjs';
import {splitWithRules,validateTocRule} from './src/toc-rules.mjs';
import {ReaderSettings,Choice} from './src/Customize.jsx';
import { recordTime } from './src/stats.mjs';
import DahuilangAccount, { readDahuilangSession } from './src/DahuilangAccount.jsx';
import { configureDahuilangSessionProvider,configureDahuilangRouteListener } from './src/dahuilang.mjs';
import { importSources, splitChapters } from './src/rules.mjs';
import { search, catalog, chapterText, chapterData, bookInfo, isDynamicContentSource } from './src/source.mjs';
import { downloadSourceText } from './src/source-import.mjs';
const LIBRARY = (FS.documentDirectory || '') + 'qidu-library.json';
const WEB_LIBRARY_KEY = 'qidu.library.v1';
configureDahuilangSessionProvider(readDahuilangSession);
const initial = {
  books: [],
  sources: [],
  stats: {},
  settings: {
    ...appearanceDefaults,
    fonts: [],
    tocRules: [],
    prefetch: 5,
    speechRate: 1,
    appImage: null,
    size: 21,
    spacing: 1.85,
    background: '#F5F0E6',
    ink: '#332F29',
    image: null,
    font: null
  }
};
const palettes = [['纸白', '#FAFAF7', '#282C29'], ['羊皮', '#F5F0E6', '#332F29'], ['豆绿', '#DCE8DC', '#283A30'], ['夜读', '#202623', '#CBD4CC']];
function Button({
  children,
  onPress,
  active,
  disabled
}) {
  return <GlassSurface disabled={disabled} onPress={onPress} style={[s.button, active && s.active, disabled && {
    opacity: .4
  }]} dark={active}><Text style={[s.buttonText, active && {
      color: '#fff'
    }]}>{children}</Text></GlassSurface>;
}
function ReaderApp() {
  const [data, setData] = useState(initial),
    [ready, setReady] = useState(false),
    [tab, setTab] = useState('书架');
  const systemScheme=useColorScheme();
  const [voices,setVoices]=useState([]),[startupVisible,setStartupVisible]=useState(false);
  useEffect(()=>{if(!ready||!data.settings.startupEnabled||!data.settings.startupImage)return;setStartupVisible(true);const timer=setTimeout(()=>setStartupVisible(false),1800);return()=>clearTimeout(timer);},[ready]);
  useEffect(() => {
    if (!ready || autoCheckedRef.current) return;
    if (dataRef.current.settings?.autoCheckUpdate === false) return;
    autoCheckedRef.current = true;
    const timer = setTimeout(() => {
      checkAppUpdate({
        currentVersion: APP_VERSION,
        currentVersionCode: APP_VERSION_CODE,
        mirrorPrefix: dataRef.current.settings?.updateMirrorPrefix || ''
      }).then(res => {
        if (!res?.hasUpdate) return;
        setAvailableUpdate(res);
        if (dataRef.current.settings?.ignoredUpdateVersion === res.version) return;
        Alert.alert(
          `发现新版本 v${res.version}`,
          (res.notes ? res.notes.slice(0, 140) : '有新的版本可用，包含最新修复与优化。') +
            (Platform.OS === 'ios' ? '\n\n可一键复制轻松签/全能签软件源或在 Safari 下载更新。' : '\n\n可在应用内直接下载并安装更新。'),
          [
            {text: '稍后', style: 'cancel'},
            {text: '忽略此版', onPress: () => updateSettings({ignoredUpdateVersion: res.version})},
            {text: '立即更新', onPress: () => setUpdateSheetOpen(true)}
          ]
        );
      }).catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, [ready]);
  useEffect(()=>{
    if(!ready)return;
    const timer=setTimeout(()=>{
      Speech.getAvailableVoicesAsync().then(items=>setVoices(items.filter(x=>/^zh|^cmn|^yue/i.test(x.language)))).catch(()=>{});
    },800);
    return()=>clearTimeout(timer);
  },[ready]);
  const [detailTarget, setDetailTarget] = useState(null);
  const [switchTarget, setSwitchTarget] = useState(null);
  const [updateSheetOpen, setUpdateSheetOpen] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState(null);
  const autoCheckedRef = useRef(false);
  const [annotationIndex,setAnnotationIndex]=useState(0);
  const [bookId, setBookId] = useState(null),
    [panel, setPanel] = useState(null),
    [busy, setBusy] = useState(false);
  const [sourceId, setSourceId] = useState(null),
    [keyword, setKeyword] = useState(''),
    [results, setResults] = useState([]),
    [sourceText, setSourceText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('https://sy.langge.uk/api/download/安卓阅读app-大灰狼融合5.0(vip完全版).json');
  const [fontReady, setFontReady] = useState(null),
    [speaking, setSpeaking] = useState(false);
  const speechToken = useRef(0);
  const speechController=useRef(null);if(!speechController.current)speechController.current=createSpeechController();
  const [toolbarVisible,setToolbarVisible]=useState(true),[speechParagraph,setSpeechParagraph]=useState(0);
  const lastParagraph=useRef(0);
  const reader = useRef(null),
    restore = useRef(true),
    lastSave = useRef(0),
    saveQueue = useRef(Promise.resolve()),
    saveAllowed = useRef(true);
  const book = data.books.find(b => b.id === bookId),
    settings = data.settings,
    readerColors=readingColors(settings,systemScheme),
    chapter = book?.chapters[book.index];
  const source = data.sources.find(x => x.bookSourceUrl === sourceId);
  const updateSettings = value => setData(d => ({
    ...d,
    settings: {
      ...d.settings,
      ...value
    }
  }));
  const updateBook = (id, value) => setData(d => ({
    ...d,
    books: d.books.map(b => b.id === id ? {
      ...b,
      ...value
    } : b)
  }));
  useEffect(()=>{configureDahuilangRouteListener((id,patch)=>setData(d=>({...d,sources:d.sources.map(s=>s.bookSourceUrl===id?{...s,dahuilang:{...s.dahuilang,...patch}}:s),books:d.books.map(b=>b.source?.bookSourceUrl===id?{...b,source:{...b.source,dahuilang:{...b.source.dahuilang,...patch}}}:b)})));return()=>configureDahuilangRouteListener(()=>{});},[]);
  const dataRef=useRef(data);dataRef.current=data;
  const [cacheStatus,setCacheStatus]=useState({loading:false,done:0,total:0});
  const [readingActive,setReadingActive]=useState(AppState.currentState==='active');
  const [catalogRefreshing,setCatalogRefreshing]=useState(false);
  const [catalogNote,setCatalogNote]=useState('');
  const [shelfRefreshing,setShelfRefreshing]=useState(false);
  const [shelfNote,setShelfNote]=useState('');
  const [chapterLoadError,setChapterLoadError]=useState('');
  const [chapterChallengeUrl,setChapterChallengeUrl]=useState('');
  const [verifyTarget,setVerifyTarget]=useState(null);
  const [endPrompt,setEndPrompt]=useState(null);
  const autoHealMap=useRef(new Map());
  const catalogDrainSetRef=useRef(new Set());
  const endCheckBusyRef=useRef(false);
  const lastEndCheckRef=useRef({bookId:null,at:0});
  const autoAdvanceSpeechRef=useRef(false);

  const resolveBookSource = item => {
    if (!item?.source) return null;
    const latest = dataRef.current.sources.find(s => s.bookSourceUrl === item.source.bookSourceUrl);
    if (!latest) return item.source;
    return latest.dahuilang || item.source.dahuilang
      ? {...latest, dahuilang: {...(item.source.dahuilang || {}), ...(latest.dahuilang || {})}}
      : latest;
  };

  const performSourceSwitch = async (targetBook, nextSource, candidate) => {
    const resolvedSource = dataRef.current.sources.find(x => x.bookSourceUrl === nextSource.bookSourceUrl) || nextSource;
    let info = candidate;
    try { info = await bookInfo(resolvedSource, candidate); } catch {}
    const freshChapters = await catalog(resolvedSource, info);
    const latestBook = dataRef.current.books.find(b => b.id === targetBook.id) || targetBook;
    const {book: switchedBook, matched} = applySourceSwitch(latestBook, resolvedSource, candidate, freshChapters, info);
    cacheRef.current.invalidate();
    setChapterLoadError('');
    setCatalogNote('');
    setData(d => ({
      ...d,
      books: d.books.map(b => b.id === latestBook.id ? switchedBook : b)
    }));
    setSwitchTarget(null);
    if (detailTarget?.id === latestBook.id) setDetailTarget(switchedBook);
    const matchDesc = matched.matchType === 'exact_title' || matched.matchType === 'partial_title'
      ? `已按章节标题对齐到「${matched.matchedTitle}」`
      : matched.matchType === 'chapter_number'
        ? `已按章号对齐到「${matched.matchedTitle}」`
        : `已定位到第 ${matched.index + 1} 章「${matched.matchedTitle}」`;
    Alert.alert('换源成功', `已切换至「${resolvedSource.bookSourceName}」（共 ${switchedBook.chapters.length} 章）。\n${matchDesc}`);
  };

  const refreshBookCatalog = async (targetBookId, {silent = false, maxPages, drainAll = false} = {}) => {
    const initialTarget = dataRef.current.books.find(item => item.id === targetBookId);
    if (!initialTarget?.source) return {added: 0, book: initialTarget};
    const activeSource = resolveBookSource(initialTarget);
    if (!silent) { setCatalogRefreshing(true); setCatalogNote('正在检查最新章节…'); }
    let totalAdded = 0;
    let latestBook = initialTarget;
    try {
      const maxRounds = drainAll ? 40 : 1;
      for (let round = 0; round < maxRounds; round++) {
        const target = dataRef.current.books.find(item => item.id === targetBookId) || latestBook;
        if (!target?.source) break;
        if (round > 0) {
          if (!target.tocNextUrl) break;
          await new Promise(resolve => setTimeout(resolve, 350));
          if (!silent) setCatalogNote(`正在加载后续目录（当前 ${target.chapters?.length || 0} 章）…`);
        }

        const useNextUrl = !!target.tocNextUrl;
        const useTailUrl = !useNextUrl && !!target.tocLastPageUrl && (target.chapters?.length || 0) > 0;
        let appendMode = useNextUrl || useTailUrl;
        let freshChapters;
        const fetchOpts = maxPages ? {maxPages} : {};

        if (useNextUrl) {
          const fetchTarget = {...target, url: target.originUrl || target.url, tocUrl: target.tocNextUrl};
          freshChapters = await catalog(activeSource, fetchTarget, fetchOpts);
        } else if (useTailUrl) {
          try {
            const fetchTarget = {...target, url: target.originUrl || target.url, tocUrl: target.tocLastPageUrl};
            freshChapters = await catalog(activeSource, fetchTarget, fetchOpts);
          } catch (tailErr) {
            if (isCloudflareChallengeError(tailErr)) throw tailErr;
            appendMode = false;
            const fallbackTarget = {...target, url: target.originUrl || target.url};
            freshChapters = await catalog(activeSource, fallbackTarget, fetchOpts);
          }
        } else {
          const fetchTarget = {...target, url: target.originUrl || target.url};
          freshChapters = await catalog(activeSource, fetchTarget, fetchOpts);
        }

        const currentBook = dataRef.current.books.find(item => item.id === targetBookId) || target;
        const hasMorePages = !!freshChapters.nextTocUrl;
        const merged = mergeRefreshedChapters(
          currentBook.chapters,
          freshChapters,
          currentBook.index,
          {append: appendMode, partial: hasMorePages}
        );
        totalAdded += merged.added;

        // Only update latestChapter to the last loaded chapter once we've reached the real end of the TOC
        // (or if no latestChapter existed yet), so partial pages never overwrite "第4xx章" with "第200章".
        const tailTitle = merged.chapters[merged.chapters.length - 1]?.title || '';
        const latestTitle = hasMorePages
          ? (currentBook.latestChapter || tailTitle)
          : (tailTitle || currentBook.latestChapter);
        const resolvedLastPage = freshChapters.lastTocPageUrl
          || (useNextUrl ? target.tocNextUrl : '')
          || (useTailUrl ? target.tocLastPageUrl : '')
          || currentBook.tocLastPageUrl
          || '';

        const nextBook = {
          ...currentBook,
          source: activeSource,
          chapters: merged.chapters,
          index: merged.index,
          latestChapter: latestTitle,
          tocNextUrl: freshChapters.nextTocUrl || '',
          ...(resolvedLastPage ? {tocLastPageUrl: resolvedLastPage} : {}),
          newChaptersCount: merged.added > 0 ? (currentBook.newChaptersCount || 0) + merged.added : (currentBook.newChaptersCount || 0),
          catalogUpdatedAt: Date.now()
        };
        latestBook = nextBook;
        setData(d => ({
          ...d,
          books: d.books.map(b => b.id === targetBookId ? nextBook : b)
        }));
        if (!hasMorePages) break;
      }

      if (!silent) {
        const stillMore = !!latestBook?.tocNextUrl;
        setCatalogNote(
          totalAdded > 0
            ? `✓ 已刷新：新增 ${totalAdded} 章（共 ${latestBook.chapters.length}${stillMore ? '+' : ''} 章）`
            : `已是最新目录（共 ${latestBook.chapters.length}${stillMore ? '+' : ''} 章）`
        );
      }
      return {added: totalAdded, book: latestBook};
    } catch (e) {
      if (totalAdded > 0 && drainAll) {
        if (!silent) setCatalogNote(`已追加 ${totalAdded} 章（共 ${latestBook.chapters.length} 章，剩余部分可稍后再点刷新）`);
        return {added: totalAdded, book: latestBook};
      }
      if (!silent) setCatalogNote('刷新失败：' + (e.message || String(e)));
      throw e;
    } finally {
      if (!silent) setCatalogRefreshing(false);
    }
  };

  const refreshBookshelf = async () => {
    if (shelfRefreshing) return;
    const onlineBooks = dataRef.current.books.filter(b => b.source);
    if (!onlineBooks.length) {
      setShelfNote('书架中暂无网络连载书籍');
      setTimeout(() => setShelfNote(''), 2000);
      return;
    }
    setShelfRefreshing(true);
    setShelfNote(`正在刷新 ${onlineBooks.length} 本连载书籍…`);
    let updatedBooks = 0, totalAdded = 0, failed = 0, cfFailed = 0, rateFailed = 0;
    try {
      // Refresh serially with gentle pacing so paginated/Cloudflare sites like book.washai.net don't return 429/400.
      for (let idx = 0; idx < onlineBooks.length; idx++) {
        const item = onlineBooks[idx];
        const isDhl = isDahuilang(resolveBookSource(item) || item.source);
        try {
          const res = await refreshBookCatalog(item.id, {silent: true, maxPages: isDhl ? undefined : 5});
          if (res.added > 0) { updatedBooks++; totalAdded += res.added; }
        } catch (err) {
          failed++;
          const m = String(err?.message || err || '');
          if (isCloudflareChallengeError(err) || /403|503|验证/.test(m)) cfFailed++;
          else if (/429|频繁/.test(m)) rateFailed++;
        }
        if (idx < onlineBooks.length - 1) {
          await new Promise(resolve => setTimeout(resolve, isDhl ? 250 : 950));
        }
      }
      const failDetail = cfFailed
        ? `${cfFailed} 本需网页验证或检查代理直连`
        : rateFailed
          ? `${rateFailed} 本请求过频，稍后再试`
          : `${failed} 本暂时无法连接（请检查代理直连或网页验证）`;
      const msg = totalAdded > 0
        ? `✓ 刷新完成：${updatedBooks} 本书共更新 ${totalAdded} 章${failed ? `（${failDetail}）` : ''}`
        : failed
          ? `刷新完成：暂无新章（${failDetail}）`
          : `✓ 已是最新（已检查 ${onlineBooks.length} 本书）`;
      setShelfNote(msg);
      setTimeout(() => setShelfNote(''), 4500);
    } finally {
      setShelfRefreshing(false);
    }
  };

  const fetchSingleChapter = async (activeSource, c) => {
    try {
      return await chapterData(activeSource, c);
    } catch (error) {
      if (!isDahuilang(activeSource) || c?.isComic || c?.dahuilang?.tab === '漫画') throw error;
      return {
        content: c.content || await chapterText(activeSource, c),
        communityReviews: c.communityReviews || [],
        communityLoaded: false,
        communityError: error.message
      };
    }
  };

  const cacheRef=useRef(null);
  if(!cacheRef.current)cacheRef.current=createChapterCache({
    getBook:id=>dataRef.current.books.find(item=>item.id===id),
    patchChapter:(id,index,payload)=>setData(value=>({...value,books:value.books.map(item=>item.id===id?{...item,chapters:item.chapters.map((c,i)=>i===index?{...c,...payload}:c)}:item)})),
    fetchChapter:async (item,c,idx)=>{
      const activeSource = resolveBookSource(item) || item.source;
      try {
        return await fetchSingleChapter(activeSource, c);
      } catch (err) {
        const msg = String(err?.message || err);
        const healKey = `${item.id}:${idx}`;
        // Only auto-refresh catalog on true HTTP 404 (stale chapter URL); never trigger full catalog refetch on 429 or empty body!
        const canHeal = /HTTP\s*404\b|章节信息不完整/.test(msg) && (Date.now() - (autoHealMap.current.get(healKey) || 0) > 60000);
        if (!canHeal) throw err;
        autoHealMap.current.set(healKey, Date.now());
        try {
          const refreshed = await refreshBookCatalog(item.id, {silent: true});
          const freshChapter = refreshed.book?.chapters?.[idx] || refreshed.book?.chapters?.find(x => x.title === c.title);
          if (!freshChapter) throw err;
          return await fetchSingleChapter(resolveBookSource(refreshed.book) || activeSource, freshChapter);
        } catch {
          throw err;
        }
      }
    },
    onStatus:setCacheStatus,
    throttleMs: 120
  });
  useEffect(()=>{const listener=AppState.addEventListener('change',state=>setReadingActive(state==='active'));return()=>listener.remove();},[]);
  useEffect(()=>{
    setChapterLoadError('');
    setChapterChallengeUrl('');
    const target=dataRef.current.books.find(item=>item.id===bookId);if(!ready||!readingActive||!target?.source)return;
    let active=true, prefetchTimer=null;
    const isDhl = isDahuilang(resolveBookSource(target) || target.source);
    cacheRef.current.ensure(target.id,target.index)
      .then(()=>{
        if(!active)return;
        setChapterLoadError('');
        setChapterChallengeUrl('');
        // Wait briefly before background prefetch so jumping straight to the latest chapter won't trigger rate limits on chapter 1..100.
        prefetchTimer = setTimeout(() => {
          if (!active) return;
          const activeSrc = resolveBookSource(target) || target.source;
          const dynamicSite = !isDhl && isDynamicContentSource(activeSrc);
          const effectiveCount = dynamicSite ? Math.min(settings.prefetch ?? 5, 3) : settings.prefetch;
          cacheRef.current.prefetch(target.id, target.index, effectiveCount, {
            concurrency: isDhl ? 2 : 1,
            delayMs: isDhl ? 150 : dynamicSite ? 1400 : 450
          });
        }, 1500);
      })
      .catch(error=>{
        if(active){
          setChapterLoadError(error.message||String(error));
          if (isCloudflareChallengeError(error) && error.challengeUrl) setChapterChallengeUrl(error.challengeUrl);
        }
      });
    return()=>{active=false;if(prefetchTimer)clearTimeout(prefetchTimer);cacheRef.current.cancel();};
  },[ready,readingActive,bookId,book?.index,book?.chapters.length,book?.source?.bookSourceUrl,book?.originUrl,book?.source?.dahuilang?.server,book?.source?.dahuilang?.sessionVersion,settings.prefetch]);
  const run = async action => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await action();
      return res === false ? false : true;
    } catch (e) {
      if (Platform.OS !== 'web' && isCloudflareChallengeError(e) && e.challengeUrl) {
        Alert.alert(
          '需要完成网页人机验证',
          '该站点开启了 Cloudflare 人机验证，后台无法直接读取。\n\n您可以在内置网页窗口中亲自点开完成验证，看到正常小说页面后返回即可继续。',
          [
            {text: '取消', style: 'cancel'},
            {
              text: '打开网页验证',
              onPress: () => setVerifyTarget({
                url: e.challengeUrl,
                title: '网页手动验证',
                retry: () => run(action)
              })
            }
          ]
        );
      } else {
        Alert.alert('未能完成', e.message || String(e));
      }
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    (async () => {
      let bundled = null;
      try {
        bundled = await loadBundledTheme();
      } catch {}
      try {
        let rawText = null;
        if (Platform.OS === 'web') {
          try { rawText = globalThis.localStorage?.getItem(WEB_LIBRARY_KEY) ?? null; } catch {}
        } else {
          const info = await FS.getInfoAsync(LIBRARY);
          if (info.exists) rawText = await FS.readAsStringAsync(LIBRARY);
        }
        if (rawText) {
          const parsed = JSON.parse(rawText);
          if (!Array.isArray(parsed.books) || !Array.isArray(parsed.sources)) throw new Error('数据格式错误');
          hydrateVerifiedWebViewOrigins(parsed.settings?.verifiedOrigins || []);
          setData({
            ...initial,
            ...parsed,
            settings:mergeBundledTheme({...initial.settings,...parsed.settings,...cleanTheme(parsed.settings||{}),readingPolicyVersion:parsed.settings?.readingPolicyVersion||0},bundled)
          });
        }else setData({...initial,settings:mergeBundledTheme(initial.settings,bundled)});
      } catch (e) {
        saveAllowed.current = false;
        Alert.alert('读取存储失败', e.message + '。为保留原数据，本次会话暂停保存。');
      } finally {
        setReady(true);
      }
    })();
  }, []);
  const persistLibraryNow = (snapshotObj = dataRef.current) => {
    if (!saveAllowed.current) return;
    const snapshot = JSON.stringify(snapshotObj);
    saveQueue.current = saveQueue.current.then(async () => {
      if (Platform.OS === 'web') {
        globalThis.localStorage?.setItem(WEB_LIBRARY_KEY, snapshot);
        return;
      }
      await FS.writeAsStringAsync(LIBRARY + '.tmp', snapshot);
      await FS.moveAsync({
        from: LIBRARY + '.tmp',
        to: LIBRARY
      });
    }).catch(e => Alert.alert('保存失败', e.message));
  };
  useEffect(() => {
    if (!ready || !saveAllowed.current) return;
    const timer = setTimeout(() => persistLibraryNow(data), 1500);
    return () => clearTimeout(timer);
  }, [data, ready]);
  useEffect(() => {
    if (!ready) return;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') persistLibraryNow(dataRef.current);
    });
    return () => sub.remove();
  }, [ready]);
  useEffect(() => {
    const f = settings.font;
    if (!f?.name || (!f?.uri && !f?.bundled)) {
      setFontReady(null);
      return;
    }
    let valid = true;
    (async () => {
      try {
        let rawUri = f.uri;
        if (!rawUri && f.bundled) {
          rawUri = await ensureBundledFontFile();
          if (!valid || !rawUri) { if (valid) setFontReady(null); return; }
          updateSettings({
            font: {...f, uri: rawUri},
            fonts: (dataRef.current.settings.fonts || []).map(x => x.bundled ? {...x, uri: rawUri} : x)
          });
        }
        const resolvedUri = Platform.OS === 'web' ? rawUri : rebaseDocumentUri(rawUri, FS.documentDirectory || '');
        if (Platform.OS !== 'web') {
          const info = await FS.getInfoAsync(resolvedUri);
          if (!info?.exists || (info.size !== undefined && info.size <= 0)) {
            if (valid) setFontReady(null);
            return;
          }
        }
        if (Font.isLoaded?.(f.name)) {
          if (valid) setFontReady(f.name);
          return;
        }
        await Font.loadAsync({[f.name]: resolvedUri});
        if (valid) setFontReady(f.name);
      } catch (e) {
        if (valid) {
          setFontReady(null);
          Alert.alert('字体加载失败，已自动恢复系统字体', e?.message || '请确认导入的是有效的 TTF / OTF 字体文件');
        }
      }
    })();
    return () => {
      valid = false;
    };
  }, [settings.font?.name, settings.font?.uri, settings.font?.bundled]);
  useEffect(() => {
    restore.current = true;lastParagraph.current=0;
  }, [bookId, book?.index]);
  useEffect(() => {
    if (!ready || !book?.id || !book?.source || !book?.tocNextUrl) return;
    if (catalogDrainSetRef.current.has(book.id)) return;
    const targetId = book.id;
    catalogDrainSetRef.current.add(targetId);
    const timer = setTimeout(() => {
      refreshBookCatalog(targetId, {silent: true, drainAll: true}).catch(() => {}).finally(() => {
        catalogDrainSetRef.current.delete(targetId);
      });
    }, 500);
    return () => {
      clearTimeout(timer);
      catalogDrainSetRef.current.delete(targetId);
    };
  }, [ready, book?.id, book?.tocNextUrl]);
  useEffect(() => {
    if (autoAdvanceSpeechRef.current) {
      autoAdvanceSpeechRef.current = false;
      return;
    }
    speechToken.current++;
    speechController.current.stop();
    setSpeaking(false);
    return () => {
      if (autoAdvanceSpeechRef.current) return;
      speechToken.current++;
      speechController.current.stop();
    };
  }, [bookId, book?.index]);
  useEffect(() => {
    if (!ready || !bookId || (panel||detailTarget) && !speaking) return;
    let start = Date.now(),
      active = AppState.currentState === 'active';
    const flush = () => {
      const end = Date.now(),
        since = start;
      // Keep counting listen time while playing audio in background or locked screen.
      if ((active || speaking) && end > since) setData(d => ({
        ...d,
        stats: recordTime(d.stats, since, end, speaking ? 'listen' : 'read')
      }));
      start = end;
    };
    const timer = setInterval(flush, 15000);
    const sub = AppState.addEventListener('change', state => {
      flush();
      active = state === 'active';
      // Do NOT stop speech when moving to background/lock screen so background listening stays alive!
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      flush();
    };
  }, [ready, bookId, panel, detailTarget, speaking]);
  const startSpeechForChapter = (targetBook, targetIndex, startPara = 0) => {
    const chap = targetBook?.chapters?.[targetIndex];
    if (!chap?.content) {
      setSpeaking(false);
      Alert.alert('没有正文', '请先加载当前章节');
      return;
    }
    if (targetBook.contentType === 'comic' || targetBook.dahuilang?.tab === '漫画' || chap.isComic) {
      setSpeaking(false);
      Alert.alert('漫画模式', '当前为漫画章节，暂不支持语音朗读');
      return;
    }
    const curSettings = dataRef.current.settings;
    const ttsSource = (curSettings.ttsSources || []).find(x => x.id === curSettings.ttsSourceId) || null;
    const sessionToken = ++speechToken.current;
    setSpeaking(true);
    speechController.current.start({
      content: readerParagraphs(chap.content, curSettings),
      settings: curSettings,
      source: ttsSource,
      startParagraph: startPara,
      onParagraph: index => {
        setSpeechParagraph(index);
        lastParagraph.current = index;
        reader.current?.highlight(index);
      },
      onRange: (index, offset, length) => reader.current?.highlight(index, offset, length),
      onDone: async () => {
        if (sessionToken !== speechToken.current) return;
        reader.current?.clearHighlight();
        const latestBook = dataRef.current.books.find(x => x.id === targetBook.id);
        const nextIndex = targetIndex + 1;
        if (latestBook && nextIndex < latestBook.chapters.length) {
          try {
            autoAdvanceSpeechRef.current = true;
            updateBook(latestBook.id, {index: nextIndex, progress: 0, lastRead: Date.now()});
            lastParagraph.current = 0;
            const loaded = latestBook.source
              ? await cacheRef.current.ensure(latestBook.id, nextIndex)
              : latestBook.chapters[nextIndex];
            if (sessionToken !== speechToken.current) return;
            const refreshedBook = dataRef.current.books.find(x => x.id === latestBook.id) || latestBook;
            const nextChap = loaded?.content ? {...refreshedBook, chapters: refreshedBook.chapters.map((c, i) => i === nextIndex ? {...c, ...loaded} : c)} : refreshedBook;
            if (nextChap.chapters[nextIndex]?.content) {
              startSpeechForChapter(nextChap, nextIndex, 0);
              return;
            }
          } catch (err) {
            autoAdvanceSpeechRef.current = false;
            setSpeaking(false);
            Alert.alert('自动连播下一章失败', err?.message || String(err));
            return;
          }
        }
        setSpeaking(false);
      },
      onError: e => {
        if (sessionToken !== speechToken.current) return;
        setSpeaking(false);
        reader.current?.clearHighlight();
        Alert.alert('朗读失败', e?.message || String(e || '语音引擎启动失败'));
      }
    });
  };
  const toggleSpeech = () => {
    if (speaking) {
      speechToken.current++;
      autoAdvanceSpeechRef.current = false;
      speechController.current.stop();
      setSpeaking(false);
      reader.current?.clearHighlight();
      return;
    }
    startSpeechForChapter(book, book.index, lastParagraph.current || 0);
  };
  const testSpeech = () => {
    const curSettings = dataRef.current.settings;
    const ttsSource = (curSettings.ttsSources || []).find(x => x.id === curSettings.ttsSourceId) || null;
    speechToken.current++;
    setSpeaking(true);
    speechController.current.start({
      content: [{index: 0, text: '众阅听书语音测试成功，当前语速与音色均正常。'}],
      settings: curSettings,
      source: ttsSource,
      startParagraph: 0,
      onDone: () => setSpeaking(false),
      onError: e => {
        setSpeaking(false);
        Alert.alert('试听失败', e?.message || String(e || '请检查手机系统中文 TTS 或自定义语音包地址'));
      }
    });
  };
  const toggleBookmark = () => {
    const marks = book.bookmarks || [];
    updateBook(book.id, {
      bookmarks: marks.includes(book.index) ? marks.filter(i => i !== book.index) : [...marks, book.index]
    });
  };
  const exportBackup = () => run(async () => {
    if (!(await Sharing.isAvailableAsync())) throw new Error('此设备不支持文件分享');
    const uri = FS.cacheDirectory + 'qidu-backup-' + Date.now() + '.json';
    await FS.writeAsStringAsync(uri,JSON.stringify(backupSnapshot(data,{includeNetworkCache:true})));
    await Sharing.shareAsync(uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: '保存众阅备份'
    });
  });
  const applyBackup=backup=>{
    const saved = backup.data;
    if (backup.format !== 'qidu-backup' || backup.version !== 1 || !saved || !Array.isArray(saved.books) || !Array.isArray(saved.sources)) throw new Error('不是有效的众阅备份文件');
    if(saved.settings?.cleanupRules){if(!Array.isArray(saved.settings.cleanupRules)||saved.settings.cleanupRules.length>100)throw Error('净化规则格式错误');for(const rule of saved.settings.cleanupRules)validateReplacementRule(rule);}
    if(saved.settings?.tocRules){if(!Array.isArray(saved.settings.tocRules))throw Error('目录规则格式错误');for(const rule of saved.settings.tocRules)validateTocRule(rule.pattern);}
    if (saved.books.some(b => typeof b.id !== 'string' || typeof b.title !== 'string' || !Array.isArray(b.chapters) || !b.chapters.length || !Number.isInteger(b.index) || b.index < 0 || b.index >= b.chapters.length || b.chapters.some(c => typeof c.title !== 'string' || c.content !== undefined && typeof c.content !== 'string'))) throw new Error('备份书籍数据不完整');
    const sources = saved.sources.length ? importSources(JSON.stringify(saved.sources)) : [];
    const candidate = {
      ...initial,
      ...saved,
      sources,
      settings: {
        ...initial.settings,
        ...saved.settings,...cleanTheme(saved.settings||{}),
        font: null,
        fonts:(settings.fonts||[]).filter(f=>f.bundled),uiFontDefinition:settings.uiFontDefinition,bundledPreset:settings.bundledPreset,brandLogoUris:settings.brandLogoUris,
        image: null,
        appImage: null,startupImage:null,startupEnabled:false,cardImageLight:null,cardImageDark:null,ttsSources:[],ttsSourceId:null
      }
    };
    if (!Number.isFinite(candidate.settings.size) || candidate.settings.size < 14 || candidate.settings.size > 36 || !Number.isFinite(candidate.settings.spacing) || candidate.settings.spacing < 1.2 || candidate.settings.spacing > 2.6) throw new Error('备份排版设置不合法');
    Alert.alert('恢复备份', '这会替换当前书架、书源、统计和设置；备份不包含自定义图片与字体文件。', [{
      text: '取消'
    }, {
      text: '恢复',
      onPress: () => {
        saveAllowed.current = true;
        speechController.current.stop();setSpeaking(false);setBookId(null);setPanel(null);setDetailTarget(null);
        setData(candidate);
      }
    }]);
  };
  const restoreBackup=()=>run(async()=>{const result=await Picker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true});if(result.canceled)return;applyBackup(JSON.parse(await FS.readAsStringAsync(result.assets[0].uri)));});
  const prefetchBook = async () => {
    const target=[...dataRef.current.books].filter(b=>b.source).sort((a,b)=>(b.lastRead||0)-(a.lastRead||0))[0];
    if(!target){Alert.alert('缓存','请先添加一本网络书籍');return;}
    await cacheRef.current.prefetch(target.id,target.index,cacheLimit(settings.prefetch));
  };
  const clearCache = () => {cacheRef.current.invalidate();setData(d => ({
    ...d,
    books: d.books.map(b => b.source ? {
      ...b,
      chapters: b.chapters.map((c, i) => i === b.index ? c : {
        ...c,
        content: undefined,communityReviews:undefined,communityLoaded:false,communityVersion:undefined
      })
    } : b)
  }));};
  const pick = async kind => {
    const result = await Picker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (kind === 'book') {
      if (!/\.txt$/i.test(asset.name)) throw new Error('本版本支持 UTF-8 编码 TXT 文件');
      if (asset.size > 5 * 1024 * 1024) throw new Error('当前版本请导入 5 MB 以内的 TXT');
      const text = await readPickedText(asset);
      if (!text.trim()) throw new Error('文件内容为空');
      const id = String(Date.now());
      const b = {
        id,
        title: asset.name.replace(/\.txt$/i, ''),
        chapters: splitWithRules(text,settings.tocRules||[]),
        index: 0,
        progress: 0
      };
      setData(d => ({
        ...d,
        books: [b, ...d.books]
      }));
    } else if (kind === 'source') {
      addSources(await FS.readAsStringAsync(asset.uri));
    } else {
      const isFont = kind === 'font';
      const ext = inferAssetExtension(asset.name, asset.mimeType, isFont ? 'font' : 'image');
      if (isFont && ext === 'ttc') throw new Error('暂不支持 .ttc 字体合集，请导入单个 .ttf 或 .otf 字体');
      if (!ext) throw new Error(isFont ? '请选择有效的 TTF 或 OTF 字体文件' : '请选择 PNG、JPG 或 WebP 图片');
      const limit = isFont ? FONT_MAX_BYTES : IMAGE_MAX_BYTES;
      if (asset.size && asset.size > limit) {
        throw new Error(isFont ? '字体文件超过 25 MB，请选择体积较小的字体以避免内存不足' : '背景图片超过 12 MB，请先压缩后再导入');
      }
      if (Platform.OS === 'web') {
        if (isFont) throw new Error('网页预览暂不支持导入本地字体，请在手机端导入');
        updateSettings({[kind]: asset.uri});
        return;
      }
      if (isFont) {
        const headB64 = await FS.readAsStringAsync(asset.uri, {encoding: FS.EncodingType.Base64, position: 0, length: 16});
        const check = validateFontHeaderBytes(base64ToUint8Array(headB64));
        if (!check.ok) throw new Error(check.reason);
      }
      const stamp = Date.now();
      const uri = FS.documentDirectory + kind + '-' + stamp + '.' + ext;
      await FS.copyAsync({
        from: asset.uri,
        to: uri
      });
      if (isFont) {
        const fontName = 'UserFont' + stamp;
        // Pre-verify native font registration before switching UI/reader to prevent crash on malformed fonts
        await Font.loadAsync({[fontName]: uri});
        const label = (asset.name || ('自定义字体.' + ext)).replace(/\.(ttf|otf)$/i, '');
        const font = {name: fontName, label, uri};
        setFontReady(fontName);
        updateSettings({font, fonts: [...(dataRef.current.settings.fonts || []), font]});
      } else {
        updateSettings({[kind]: uri});
      }
    }
  };
  const readPickedText = async asset => {
    if (Platform.OS === 'web') {
      if (asset.file?.text) return await asset.file.text();
      return await (await fetch(asset.uri)).text();
    }
    return await FS.readAsStringAsync(asset.uri);
  };
  const pickSourceFileText = async () => {
    const result = await Picker.getDocumentAsync({type: '*/*', copyToCacheDirectory: true});
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (asset.size && asset.size > 16 * 1024 * 1024) throw new Error('书源文件超过 16 MB，请拆分后导入');
    return await readPickedText(asset);
  };
  const saveRecentSourceUrl = url => {
    if (!url) return;
    setData(d => {
      const prev = Array.isArray(d.settings.recentSourceUrls) ? d.settings.recentSourceUrls : [];
      const next = [url, ...prev.filter(x => x !== url)].slice(0, 5);
      return {...d, settings: {...d.settings, recentSourceUrls: next}};
    });
  };
  const commitSources = chosen => {
    if (!Array.isArray(chosen) || !chosen.length) return;
    setData(d => {
      const map = new Map(d.sources.map(x => [x.bookSourceUrl, x]));
      const updatedMap = new Map();
      chosen.forEach(item => {
        const old = map.get(item.bookSourceUrl);
        const merged = old?.dahuilang ? {...item, dahuilang: {...old.dahuilang, ...(item.dahuilang || {})}} : item;
        map.set(item.bookSourceUrl, merged);
        updatedMap.set(item.bookSourceUrl, merged);
      });
      return {
        ...d,
        sources: [...map.values()],
        books: d.books.map(b => b.source?.bookSourceUrl && updatedMap.has(b.source.bookSourceUrl) ? {...b, source: updatedMap.get(b.source.bookSourceUrl)} : b)
      };
    });
    setSourceText('');
  };
  const addSources = text => {
    const imported = importSources(text);
    commitSources(imported);
    Alert.alert('书源已导入', `${imported.length} 个书源。请查看兼容提示后搜索。`);
  };
  const openBook = b => {
    setToolbarVisible(settings.readerStyle!=='极简');lastParagraph.current=0;
    setCatalogNote('');
    setChapterLoadError('');
    setChapterChallengeUrl('');
    setEndPrompt(null);
    updateBook(b.id, {
      lastRead: Date.now(),index:b.index,progress:b.progress||0,newChaptersCount:0
    });
    setBookId(b.id);
  };
  const loadChapter = async (b,index) => {
    setChapterLoadError('');
    setChapterChallengeUrl('');
    try {
      return await cacheRef.current.ensure(b.id,index,{force:true});
    } catch (e) {
      setChapterLoadError(e.message || String(e));
      if (isCloudflareChallengeError(e) && e.challengeUrl) setChapterChallengeUrl(e.challengeUrl);
      throw e;
    }
  };
  const triggerEndOfBookCheck = (current, {force = false} = {}) => {
    if (!current || endCheckBusyRef.current) return;
    const directReturn = (dataRef.current.settings?.endChapterAction || '追更卡片') === '返回书架';
    if (!current.source) {
      if (directReturn) {
        setEndPrompt(null);
        setBookId(null);
      } else {
        setEndPrompt({bookId: current.id, status: 'finished', message: '本地书籍已全部读完。'});
      }
      return;
    }
    const recentlyChecked = !force
      && lastEndCheckRef.current.bookId === current.id
      && Date.now() - lastEndCheckRef.current.at < 20000;
    if (recentlyChecked) {
      if (directReturn) {
        setEndPrompt(null);
        setBookId(null);
      } else {
        setEndPrompt({bookId: current.id, status: 'latest', message: '暂未发现新章节，可返回书架或换源看看其他站点是否已更新。'});
      }
      return;
    }
    endCheckBusyRef.current = true;
    if (!directReturn) {
      setEndPrompt({bookId: current.id, status: 'checking', message: '正在检查最新章节…'});
    }
    refreshBookCatalog(current.id, {silent: true, drainAll: true}).then(res => {
      lastEndCheckRef.current = {bookId: current.id, at: Date.now()};
      if (res.added > 0) {
        setEndPrompt(null);
        updateBook(current.id, {index: current.index + 1, progress: 0, lastRead: Date.now(), newChaptersCount: 0});
      } else if (directReturn) {
        setEndPrompt(null);
        setBookId(null);
      } else {
        setEndPrompt({bookId: current.id, status: 'latest', message: '暂未发现更新章节，可返回书架或换源看看其他站点是否已更新。'});
      }
    }).catch(e => {
      lastEndCheckRef.current = {bookId: current.id, at: Date.now()};
      if (directReturn) {
        setEndPrompt(null);
        setBookId(null);
      } else {
        setEndPrompt({bookId: current.id, status: 'error', message: `检查更新失败：${e?.message || String(e)}`});
      }
    }).finally(() => {
      endCheckBusyRef.current = false;
    });
  };

  const goChapter = index => {
    const current=dataRef.current.books.find(item=>item.id===bookId);
    if(!current)return;
    if(index>=current.chapters.length){
      // Never stack duplicate alerts or concurrent requests when swiping past the last page
      if (endPrompt || endCheckBusyRef.current) return;
      triggerEndOfBookCheck(current);
      return;
    }
    if(index<0)return;
    setEndPrompt(null);
    setChapterLoadError('');
    updateBook(current.id,{index,progress:index < current.index ? .999 : 0,lastRead:Date.now(),newChaptersCount:0});
    setPanel(null);lastParagraph.current=0;
  };
  const commitAddOnline = async (item, resolved, readNow, startIndex, knownChapters) => {
    let info = item;
    const needsBlockingInfo = !knownChapters?.length
      && !isDahuilang(resolved)
      && (!item.title || (!!resolved.ruleBookInfo?.tocUrl && !item.tocUrl))
      && (!item.infoFetchedAt || Date.now() - item.infoFetchedAt > 300000);
    if (needsBlockingInfo) {
      try { info = await bookInfo(resolved, item); } catch (err) {
        if (isCloudflareChallengeError(err)) throw err;
      }
    }
    const chapters = knownChapters?.length ? knownChapters.map(c => ({...c})) : await catalog(resolved, info);
    if (!chapters.length) throw new Error('未能获取到该书目录，请检查书源规则或稍后重试');
    const fallbackTitle = (() => {
      try { return decodeURIComponent(new URL(item.url).pathname.replace(/\/+$/, '').split('/').pop() || '未命名书籍'); } catch { return '未命名书籍'; }
    })();
    const b = {
      ...metadataPatch(info),
      id: String(Date.now()) + '-' + Math.floor(Math.random() * 1000),
      title: info.title || item.title || fallbackTitle,
      author: info.author || item.author || '',
      ...(info.contentType || item.contentType ? {contentType: info.contentType || item.contentType} : {}),
      ...(info.dahuilang || item.dahuilang ? {dahuilang: info.dahuilang || item.dahuilang} : {}),
      ...(info.tocUrl || item.tocUrl ? {tocUrl: info.tocUrl || item.tocUrl} : {}),
      ...(chapters.nextTocUrl || knownChapters?.nextTocUrl ? {tocNextUrl: chapters.nextTocUrl || knownChapters?.nextTocUrl} : {}),
      ...(chapters.lastTocPageUrl || knownChapters?.lastTocPageUrl ? {tocLastPageUrl: chapters.lastTocPageUrl || knownChapters?.lastTocPageUrl} : {}),
      source: resolved,
      originUrl: item.url,
      latestChapter: ((chapters.nextTocUrl || knownChapters?.nextTocUrl) && info.latestChapter)
        ? info.latestChapter
        : (chapters[chapters.length - 1]?.title || info.latestChapter || ''),
      chapters,
      index: Math.max(0, Math.min(chapters.length - 1, startIndex ?? 0)),
      progress: 0,
      lastRead: Date.now()
    };
    setData(d => {
      if (d.books.some(x => x.originUrl === b.originUrl && x.source?.bookSourceUrl === resolved.bookSourceUrl)) return d;
      return {...d, books: [b, ...d.books]};
    });
    if (!needsBlockingInfo && (!info.infoFetchedAt || Date.now() - info.infoFetchedAt > 300000) && !info.intro) {
      bookInfo(resolved, info).then(fresh => {
        if (fresh) updateBook(b.id, metadataPatch(fresh));
      }).catch(() => {});
    }
    if (readNow) {
      setToolbarVisible(settings.readerStyle !== '极简');
      setChapterLoadError('');
      setBookId(b.id);
    } else {
      Alert.alert('已加入书架', `《${b.title}》（共 ${chapters.length}${b.tocNextUrl ? '+' : ''} 章）已加入书架`);
    }
    if (b.tocNextUrl) {
      setTimeout(() => {
        if (catalogDrainSetRef.current.has(b.id)) return;
        catalogDrainSetRef.current.add(b.id);
        refreshBookCatalog(b.id, {silent: true, drainAll: true}).catch(() => {}).finally(() => {
          catalogDrainSetRef.current.delete(b.id);
        });
      }, 600);
    }
  };

  const addOnline = (item, selectedSource = source, readNow = true, startIndex, knownChapters) => run(async () => {
    const resolved = (selectedSource && dataRef.current.sources.find(s => s.bookSourceUrl === selectedSource.bookSourceUrl)) || selectedSource;
    if (!resolved) throw new Error('请先选择书源');
    const existing = dataRef.current.books.find(b =>
      (b.originUrl === item.url && b.source?.bookSourceUrl === resolved.bookSourceUrl)
      || (b.title === item.title && (b.author || '') === (item.author || '') && b.source?.bookSourceUrl === resolved.bookSourceUrl)
    );
    if (existing) {
      if (readNow) openBook(startIndex===undefined?existing:{...existing,index:Math.max(0,Math.min(existing.chapters.length-1,startIndex)),progress:0});
      else Alert.alert('已在书架', `《${existing.title}》已经在你的书架中`);
      return;
    }
    const targetNorm = normalizeSearchText(item.title);
    const sameBookOtherSource = targetNorm ? dataRef.current.books.find(b => {
      if (!b.source) return false;
      if (normalizeSearchText(b.title) !== targetNorm) return false;
      const a1 = normalizeSearchText(b.author || ''), a2 = normalizeSearchText(item.author || '');
      return !a1 || !a2 || a1 === a2;
    }) : null;
    if (sameBookOtherSource) {
      const oldOrigin = sameBookOtherSource.source?.bookSourceName || '原书源';
      const oldChap = sameBookOtherSource.chapters?.[sameBookOtherSource.index]?.title || `第 ${(sameBookOtherSource.index || 0) + 1} 章`;
      Alert.alert(
        `书架已有《${sameBookOtherSource.title}》`,
        `当前书架中已有来自「${oldOrigin}」的同名书（已读至 ${oldChap}）。要直接为它换源并保留阅读进度，还是作为新书再存一本？`,
        [
          {text: '取消', style: 'cancel'},
          {text: '仍保留两本', onPress: () => run(() => commitAddOnline(item, resolved, readNow, startIndex, knownChapters))},
          {
            text: '直接换源（保留进度）',
            onPress: () => run(async () => {
              await performSourceSwitch(sameBookOtherSource, resolved, item);
              if (readNow) {
                const updated = dataRef.current.books.find(x => x.id === sameBookOtherSource.id);
                if (updated) openBook(updated);
              }
            })
          }
        ]
      );
      return false;
    }
    await commitAddOnline(item, resolved, readNow, startIndex, knownChapters);
    return true;
  });

  const addBookByUrl = (rawUrl, selectedSource) => run(async () => {
    const cleanUrl = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) throw new Error('请输入以 http:// 或 https:// 开头的书籍详情页网址');
    const targetRoot = siteRootForUrl(cleanUrl);
    const matched = selectedSource
      || dataRef.current.sources.find(s => siteRootForUrl(s.bookSourceUrl) === targetRoot)
      || dataRef.current.sources.find(s => {
        try { return cleanUrl.includes(new URL(s.bookSourceUrl).hostname); } catch { return false; }
      });
    if (!matched) {
      throw new Error('未在已导入书源中找到匹配该网址的书源，请先导入对应书源或在下方手动选择书源');
    }
    const existing = dataRef.current.books.find(b => b.originUrl === cleanUrl && b.source?.bookSourceUrl === matched.bookSourceUrl);
    if (existing) {
      openBook(existing);
      return;
    }
    await commitAddOnline({title: '', author: '', url: cleanUrl}, matched, true);
  });
  const importTts=(text,{selectFirst=false}={})=>run(async()=>{const imported=parseTtsSources(text);const merged=[...(dataRef.current.settings.ttsSources||[]).filter(x=>!imported.some(y=>y.id===x.id)),...imported];updateSettings({ttsSources:merged,...(selectFirst&&imported[0]?{ttsSourceId:imported[0].id}:{})});Alert.alert('语音包已添加',`已导入 ${imported.length} 个语音包${selectFirst&&imported[0]?`，已自动设为当前语音「${imported[0].name}」`:''}`);});
  const importTtsFile=()=>run(async()=>{const result=await Picker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true});if(result.canceled)return;if(result.assets[0].size>256*1024)throw Error('朗读源配置超过 256KB');const imported=parseTtsSources(await readPickedText(result.assets[0]));const merged=[...(dataRef.current.settings.ttsSources||[]).filter(x=>!imported.some(y=>y.id===x.id)),...imported];updateSettings({ttsSources:merged,...(imported[0]?{ttsSourceId:imported[0].id}:{})});Alert.alert('语音包已导入',`已导入 ${imported.length} 个语音包`);});
  const exportTheme=()=>run(async()=>{
    if(!(await Sharing.isAvailableAsync()))throw Error('此设备不支持分享');const bundle={...themeFile(settings),version:2,assets:[]};let total=0;
    for(const key of ['appImage','image','startupImage','cardImageLight','cardImageDark','font']){const value=settings[key],uri=key==='font'?value?.uri:value;if(!uri)continue;if(key==='font'&&value.bundled){bundle.bundledFont='ZhongXingBi-Regular';continue;}if(!/^(?:file|content):\/\//i.test(uri))continue;const info=await FS.getInfoAsync(uri);if(!info.exists)continue;if(info.size>8*1024*1024)throw Error('单个主题素材超过 8MB，请先更换较小文件');total+=info.size;if(total>24*1024*1024)throw Error('主题素材总量超过 24MB');bundle.assets.push({key,ext:uri.split('.').pop().toLowerCase(),label:key==='font'?value.label:undefined,data:await FS.readAsStringAsync(uri,{encoding:FS.EncodingType.Base64})});}
    const uri=FS.cacheDirectory+'qidu-theme-'+Date.now()+'.json';await FS.writeAsStringAsync(uri,JSON.stringify(bundle));await Sharing.shareAsync(uri,{mimeType:'application/json',UTI:'public.json'});
  });
  const importTheme = () => run(async () => {
    const result = await Picker.getDocumentAsync({type: '*/*', copyToCacheDirectory: true});
    if (result.canceled) return;
    const asset = result.assets[0];
    if (asset.size && asset.size > 50 * 1024 * 1024) throw Error('主题文件不能超过 50MB');

    let bytes = null;
    const looksLikeZip = /\.(qitheme|zip)$/i.test(asset.name || '');
    if (Platform.OS === 'web') {
      const buf = asset.file?.arrayBuffer ? await asset.file.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
      bytes = new Uint8Array(buf);
    } else if (looksLikeZip) {
      const b64 = await FS.readAsStringAsync(asset.uri, {encoding: FS.EncodingType.Base64});
      bytes = base64ToUint8Array(b64);
    }

    if (bytes && isZipBytes(bytes)) {
      const archive = parseQithemeArchive(bytes);
      const config = {...archive.settings};
      if (archive.backgroundAsset) {
        const mime = archive.backgroundAsset.ext === 'png' ? 'image/png' : archive.backgroundAsset.ext === 'webp' ? 'image/webp' : 'image/jpeg';
        const b64 = uint8ArrayToBase64(archive.backgroundAsset.bytes);
        if (Platform.OS === 'web') {
          config.appImage = `data:${mime};base64,${b64}`;
        } else {
          const uri = FS.documentDirectory + 'qitheme-bg-' + Date.now() + '.' + archive.backgroundAsset.ext;
          await FS.writeAsStringAsync(uri, b64, {encoding: FS.EncodingType.Base64});
          config.appImage = uri;
        }
      }
      if (archive.fontAsset) {
        const existingBundled = (settings.fonts || []).find(f => f.bundled && (archive.fontFamily === f.name || /ZhongXingBi/i.test(archive.fontFamily)));
        if (existingBundled) {
          config.font = existingBundled;
        } else if (Platform.OS !== 'web') {
          const uri = FS.documentDirectory + 'qitheme-font-' + Date.now() + '.' + archive.fontAsset.ext;
          await FS.writeAsStringAsync(uri, uint8ArrayToBase64(archive.fontAsset.bytes), {encoding: FS.EncodingType.Base64});
          const font = {uri, name: 'QithemeFont' + Date.now(), label: archive.fontAsset.label || archive.name + '字体'};
          config.font = font;
          config.fonts = [...(settings.fonts || []), font];
        }
      }
      updateSettings(config);
      Alert.alert('主题已导入', `已成功导入主题「${archive.name}」${archive.backgroundAsset ? '（含背景图' + (archive.fontAsset ? '与字体）' : '）') : ''}`);
      return;
    }

    const text = bytes ? new TextDecoder('utf-8').decode(bytes) : await readPickedText(asset);
    const incoming = JSON.parse(text.replace(/^\uFEFF/, ''));
    const config = parseTheme(text);
    if (incoming.assets && !Array.isArray(incoming.assets)) throw Error('主题素材格式错误');
    const assets = incoming.assets || [];
    if (assets.length > 6) throw Error('主题素材过多');
    for (const item of assets) {
      if (!['appImage', 'image', 'startupImage', 'cardImageLight', 'cardImageDark', 'font'].includes(item.key)
        || !(item.key === 'font' ? ['ttf', 'otf'] : ['png', 'jpg', 'jpeg', 'webp']).includes(item.ext)
        || typeof item.data !== 'string'
        || item.data.length > 12 * 1024 * 1024
        || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data)) throw Error('主题素材不合法');
    }
    for (const item of assets) {
      if (Platform.OS === 'web') {
        if (item.key !== 'font') config[item.key] = `data:image/${item.ext === 'jpg' ? 'jpeg' : item.ext};base64,${item.data}`;
      } else {
        const uri = FS.documentDirectory + 'theme-' + item.key + '-' + Date.now() + '.' + item.ext;
        await FS.writeAsStringAsync(uri, item.data, {encoding: FS.EncodingType.Base64});
        if (item.key === 'font') {
          const font = {uri, name: 'UserFont' + Date.now(), label: typeof item.label === 'string' ? item.label : '导入主题字体'};
          config.font = font;
          config.fonts = [...(settings.fonts || []), font];
        } else config[item.key] = uri;
      }
    }
    if (incoming.bundledFont === 'ZhongXingBi-Regular') {
      const font = (settings.fonts || []).find(f => f.bundled);
      if (font) config.font = font;
    }
    updateSettings(config);
    Alert.alert('主题已导入');
  });
  const activeUiFont = resolveUiFontFamily(settings, fontReady);
  const fontPanel=<View style={{gap:12}}><Text style={s.label}>字体管理 · 当前：{settings.font?(settings.font.label||settings.font.name):'系统字体'}</Text><Choice items={[[null,'系统字体'],...(settings.fonts||[]).map(f=>[f.name,f.label||f.name])]} value={settings.font?.name||null} onChange={name=>{const next=(settings.fonts||[]).find(f=>f.name===name)||null;if(!next)setFontReady(null);updateSettings({font:next});}}/><Choice items={[[1,'＋ 导入 TTF / OTF'],[2,settings.uiFont?'界面同步此字体：开':'界面同步此字体：关']]} onChange={v=>v===1?run(()=>pick('font')):updateSettings({uiFont:!settings.uiFont})}/>{(settings.fonts||[]).map(f=><View key={f.name} style={{flexDirection:'row',alignItems:'center',gap:10}}><Text style={{flex:1,color:'#45665F'}}>{f.label||f.name}</Text><Button disabled={!!f.bundled} onPress={()=>{if(settings.font?.name===f.name)setFontReady(null);updateSettings({fonts:(settings.fonts||[]).filter(x=>x.name!==f.name),...(settings.font?.name===f.name?{font:null}:{})});}}>{f.bundled?'内置':'移除'}</Button></View>)}<Text style={{color:'#688077',fontSize:12}}>选“系统字体”或导入新 TTF/OTF 后，正文和界面（开启同步时）会立即替换，不再强行显示内置中性字。</Text></View>;
  const renderSettings=initialTab=><ReaderSettings initialTab={initialTab} settings={settings} update={updateSettings} pickImage={kind=>run(()=>pick(kind))} fontReady={fontReady} fontPanel={fontPanel} voices={voices} speaking={speaking} onTestSpeech={testSpeech} onImportTts={importTts} onImportTtsFile={importTtsFile} onExport={exportTheme} onImport={importTheme}/>;
  const settingView=renderSettings('主题'),speechSettings=renderSettings('朗读');
  const updateSheet = (
    <AppUpdateSheet
      visible={updateSheetOpen}
      initialInfo={availableUpdate}
      settings={settings}
      onUpdateSettings={updateSettings}
      onClose={() => setUpdateSheetOpen(false)}
    />
  );
  const verifySheet = (
    <SourceVerifyModal
      visible={!!verifyTarget}
      url={verifyTarget?.url || ''}
      title={verifyTarget?.title || '网页手动验证'}
      onClose={() => setVerifyTarget(null)}
      onVerified={() => {
        updateSettings({verifiedOrigins: getVerifiedWebViewOrigins()});
        const retryFn = verifyTarget?.retry;
        setVerifyTarget(null);
        if (typeof retryFn === 'function') setTimeout(() => retryFn(), 260);
      }}
      onAddCurrentUrl={currentUrl => {
        updateSettings({verifiedOrigins: getVerifiedWebViewOrigins()});
        const targetSrc = verifyTarget?.source || null;
        setVerifyTarget(null);
        setTimeout(() => addBookByUrl(currentUrl, targetSrc), 260);
      }}
    />
  );
  const switchSheet = (
    <SourceSwitchSheet
      visible={!!switchTarget}
      book={switchTarget ? (data.books.find(b => b.id === switchTarget.id) || switchTarget) : null}
      sources={data.sources}
      onClose={() => setSwitchTarget(null)}
      onSelectCandidate={(nextSource, candidate) => performSourceSwitch(switchTarget, nextSource, candidate)}
    />
  );
  const detailSheet = <Modal visible={!!detailTarget} transparent presentationStyle="overFullScreen" animationType="slide" onRequestClose={() => setDetailTarget(null)}><SafeAreaView style={[s.root, {
      backgroundColor: '#E5F0EC'
    }]}><GlassSurface contentCard={settings.flipFollowAppearance} style={s.readerToolbar} prominent><Text style={s.heading}>作品详情</Text><Button onPress={() => setDetailTarget(null)}>完成</Button></GlassSurface><ScrollView contentContainerStyle={{
        padding: 20
      }}>{detailTarget && <BookDetails book={detailTarget} source={detailTarget.source} busy={busy} onSwitchSource={target => { setDetailTarget(null); setSwitchTarget(target); }} onRemove={target => Alert.alert('移出书架', `确认将《${target.title}》移出书架？`, [{text: '取消', style: 'cancel'}, {text: '移出', style: 'destructive', onPress: () => { setDetailTarget(null); if (bookId === target.id) setBookId(null); setData(d => ({...d, books: d.books.filter(x => x.id !== target.id)})); }}])} onFetched={info => updateBook(detailTarget.id, metadataPatch(info))} onRead={(info,index) => {
          setDetailTarget(null);
          openBook({
            ...detailTarget,
            ...info,
            ...(index===undefined?{}:{index,progress:0})
          });
        }} />}</ScrollView></SafeAreaView></Modal>;
  if (!ready) return <SafeAreaView style={[s.root,{backgroundColor:'#FBF5E8',justifyContent:'center',alignItems:'center',gap:18}]}><Image source={brandLogos.B} resizeMode='contain' style={{width:170,height:170}}/><Text style={s.subtitle}>正在打开众阅…</Text></SafeAreaView>;
  if(startupVisible)return <TouchableOpacity activeOpacity={1} style={{flex:1,backgroundColor:settings.startupBuiltinLogo?'#FBF5E8':settings.appBackground,justifyContent:'center',alignItems:'center'}} onPress={()=>setStartupVisible(false)}><Image source={{uri:settings.startupImage}} style={{width:settings.startupBuiltinLogo?'72%':'100%',height:settings.startupBuiltinLogo?'72%':'100%'}} resizeMode={settings.startupBuiltinLogo?'contain':'cover'}/></TouchableOpacity>;
  if (book) {
    const isLastChapter = book.index >= book.chapters.length - 1;
    const isBookmarked = (book.bookmarks || []).includes(book.index);
    const isComicBook = chapter?.isComic === false ? false : !!(book.contentType === 'comic' || book.dahuilang?.tab === '漫画' || chapter?.isComic || (Array.isArray(chapter?.images) && chapter.images.length > 0));
    return <AppearanceProvider settings={{...settings,uiFontFamily:activeUiFont}}><SafeAreaView style={[s.root, {
      backgroundColor: readerColors.background
    }]}><StatusBar hidden={settings.showStatusBar===false} style={systemScheme==='dark'&&settings.followSystem||['#202623','#1D2237','#1C3027'].includes(readerColors.background)?'light':'dark'} />
    {toolbarVisible && (
      <View style={s.readerTopWrap}>
        <TouchableOpacity onPress={() => setBookId(null)} accessibilityLabel="返回书架" style={s.readerCircleBtn}>
          <Text style={s.readerCircleText}>‹</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setDetailTarget(book)} style={s.readerTitlePill}>
          <Text numberOfLines={1} style={s.readerPillTitle}>{book.title}</Text>
          <Text numberOfLines={1} style={s.readerPillSub}>{book.source?.bookSourceName || '本地书籍'}</Text>
        </TouchableOpacity>
        {!!book.source && (
          <TouchableOpacity
            onPress={() => setSwitchTarget(book)}
            accessibilityLabel="切换书源"
            style={s.readerCircleBtn}
          >
            <Text style={[s.readerCircleText, {fontSize: 18}]}>⇄</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          disabled={catalogRefreshing}
          onPress={() => {
            if (book.source) {
              refreshBookCatalog(book.id, {drainAll: true}).then(res => {
                Alert.alert('目录刷新完成', res.added > 0 ? `发现 ${res.added} 章更新（共 ${res.book.chapters.length} 章）` : `当前已是最新目录（共 ${res.book.chapters.length} 章）`);
              }).catch(e => Alert.alert('刷新失败', e.message || String(e)));
            } else {
              toggleBookmark();
            }
          }}
          accessibilityLabel={book.source ? '刷新最新目录' : '收藏书签'}
          style={s.readerCircleBtn}
        >
          <Text style={s.readerCircleText}>{book.source ? (catalogRefreshing ? '…' : '↻') : (isBookmarked ? '★' : '☆')}</Text>
        </TouchableOpacity>
      </View>
    )}
    <View style={{flex: 1}}>
      {isComicBook ? (
        <ComicReaderView
          key={book.id}
          book={book}
          chapter={chapter}
          error={chapterLoadError}
          onRetry={() => run(() => loadChapter(book, book.index))}
          onSwitchSource={book.source ? () => setSwitchTarget(book) : undefined}
          onProgress={progress => { const n = Date.now(); if (n - lastSave.current > 400) { lastSave.current = n; updateBook(book.id, {progress}); } }}
          onChapter={direction => goChapter(book.index + direction)}
          onMenu={() => setToolbarVisible(v => !v)}
        />
      ) : (
        <ReaderView key={book.id} ref={reader} book={book} chapter={chapter} settings={{...settings,...readerColors,speechHighlight:systemScheme==='dark'?settings.speechHighlightDark:settings.speechHighlightLight}} controlsActive={!panel&&!detailTarget} volumeActive={!speaking} onProgress={progress=>{const n=Date.now();if(n-lastSave.current>400){lastSave.current=n;updateBook(book.id,{progress});}}} onParagraph={index=>{lastParagraph.current=index;}} onBubble={index=>{setAnnotationIndex(index);setPanel('段落批注');}} onChapter={direction=>goChapter(book.index+direction)} onExit={()=>setBookId(null)} onMenu={()=>setToolbarVisible(v=>!v)}/>
      )}
      {!isComicBook && !!chapterLoadError && !chapter?.content && (
        <View style={s.chapterErrCard}>
          <Text style={s.chapterErrTitle}>本章加载失败：{chapterLoadError}</Text>
          <View style={s.row}>
            {!!chapterChallengeUrl && Platform.OS !== 'web' && (
              <Button active onPress={() => setVerifyTarget({
                url: chapterChallengeUrl,
                title: `${book.source?.bookSourceName || '站点'} 网页手动验证`,
                retry: () => run(() => loadChapter(dataRef.current.books.find(x => x.id === book.id) || book, book.index))
              })}>🌐 打开网页验证</Button>
            )}
            <Button onPress={() => run(() => loadChapter(book, book.index))}>↻ 重试本章</Button>
            {!!book.source && (
              <Button active={!chapterChallengeUrl} onPress={() => setSwitchTarget(book)}>⇄ 一键换源</Button>
            )}
            {!!book.source && (
              <Button onPress={() => run(async () => {
                await refreshBookCatalog(book.id, {drainAll: true});
                await loadChapter(dataRef.current.books.find(x => x.id === book.id) || book, book.index);
              })}>↻ 刷新目录后重试</Button>
            )}
          </View>
        </View>
      )}
      {!!endPrompt && endPrompt.bookId === book.id && (
        <View style={s.endOverlay}>
          <TouchableOpacity activeOpacity={1} style={StyleSheet.absoluteFill} onPress={() => endPrompt.status !== 'checking' && setEndPrompt(null)} />
          <View style={s.endSheet}>
            <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10}}>
              <Text style={s.endTitle}>
                {endPrompt.status === 'checking'
                  ? '↻ 正在检查最新章节…'
                  : endPrompt.status === 'finished'
                    ? '✓ 全书已读完'
                    : endPrompt.status === 'error'
                      ? '⚠ 暂无法检查更新'
                      : '✓ 已读到最新章'}
              </Text>
              {endPrompt.status !== 'checking' && (
                <TouchableOpacity onPress={() => setEndPrompt(null)} style={s.endClosePill}>
                  <Text style={{color: '#CBD5D0', fontSize: 12}}>留在本章</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={s.endMeta} numberOfLines={2}>
              《{book.title}》 · {chapter?.title || `第 ${book.index + 1} 章`}（共 {book.chapters.length} 章）
            </Text>
            <Text style={s.endDesc}>{endPrompt.message}</Text>
            <View style={s.endBtnRow}>
              <TouchableOpacity
                onPress={() => { setEndPrompt(null); setBookId(null); }}
                style={s.endPrimaryBtn}
              >
                <Text style={s.endPrimaryText}>返回书架</Text>
              </TouchableOpacity>
              {!!book.source && endPrompt.status !== 'checking' && (
                <TouchableOpacity
                  onPress={() => { setEndPrompt(null); setSwitchTarget(book); }}
                  style={s.endGhostBtn}
                >
                  <Text style={s.endGhostText}>⇄ 换源查更新</Text>
                </TouchableOpacity>
              )}
              {!!book.source && endPrompt.status !== 'checking' && (
                <TouchableOpacity
                  onPress={() => triggerEndOfBookCheck(book, {force: true})}
                  style={s.endGhostBtn}
                >
                  <Text style={s.endGhostText}>↻ 再查更新</Text>
                </TouchableOpacity>
              )}
            </View>
            {endPrompt.status !== 'checking' && (
              <TouchableOpacity
                onPress={() => {
                  updateSettings({endChapterAction: '返回书架'});
                  setEndPrompt(null);
                  setBookId(null);
                }}
              >
                <Text style={s.endTip}>下次末章翻完直接返回书架（点击立即切换并回书架 ›）</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
    {toolbarVisible && (
      <GlassSurface style={s.readerBottomCard} prominent>
        <View style={s.readerBottomRow}>
          <Button disabled={busy || book.index <= 0} onPress={() => goChapter(book.index - 1)}>‹ 上一章</Button>
          <Text style={s.readerCounter}>{book.index + 1} / {book.chapters.length}</Text>
          {isLastChapter && book.source ? (
            <Button disabled={busy || catalogRefreshing} onPress={() => goChapter(book.index + 1)}>
              {catalogRefreshing ? '刷新中…' : '↻ 查更新'}
            </Button>
          ) : (
            <Button disabled={busy || isLastChapter} onPress={() => goChapter(book.index + 1)}>下一章 ›</Button>
          )}
        </View>
        <View style={s.readerBottomRow}>
          <Button onPress={() => { setCatalogNote(''); setPanel('目录'); }}>目录</Button>
          <Button onPress={() => { setAnnotationIndex(lastParagraph.current || 0); setPanel('段落批注'); }}>批注</Button>
          <Button onPress={toggleBookmark} active={isBookmarked}>{isBookmarked ? '已书签' : '书签'}</Button>
          <Button onPress={toggleSpeech} active={speaking}>{speaking ? '停止' : '朗读'}</Button>
          <Button onPress={() => setPanel('排版')}>设置</Button>
        </View>
      </GlassSurface>
    )}
    {!toolbarVisible&&<TouchableOpacity accessibilityLabel='打开阅读菜单和设置' onPress={()=>setToolbarVisible(true)} style={{position:'absolute',top:16,right:8,zIndex:30,padding:10,opacity:.6}}><Text style={{color:readerColors.ink,fontSize:18}}>⋯</Text></TouchableOpacity>}
    {speaking&&settings.speechView==='专注'&&<GlassSurface style={{position:'absolute',bottom:90,left:20,right:20,padding:20}}><Text style={{fontSize:22,color:settings.ink}}>{readerParagraphs(chapter.content,settings).find(p=>p.index===speechParagraph)?.text}</Text><Button onPress={toggleSpeech}>停止朗读</Button></GlassSurface>}
    {panel==='目录'&&<ChapterDrawer
      book={book}
      busy={busy}
      refreshing={catalogRefreshing}
      refreshNote={catalogNote}
      onRefreshCatalog={() => refreshBookCatalog(book.id, {drainAll: true}).catch(() => {})}
      onLoadMoreCatalog={() => refreshBookCatalog(book.id, {drainAll: true}).catch(() => {})}
      onPrefetchAhead={() => {
        setCatalogNote('正在后台缓存后续章节…');
        cacheRef.current.prefetch(book.id, book.index, Math.max(20, settings.prefetch || 20))
          .then(r => setCatalogNote(`缓存完成：已就绪 ${r.done}/${r.total} 章`))
          .catch(e => setCatalogNote('缓存中断：' + (e.message || String(e))));
      }}
      onClose={()=>setPanel(null)}
      onSelect={goChapter}
    />}
    {panel==='段落批注'&&<ParagraphNotes
      visible={panel==='段落批注'}
      book={{...book, source: resolveBookSource(book) || book.source}}
      chapter={chapter}
      index={annotationIndex}
      busy={busy}
      onClose={()=>setPanel(null)}
      onUpdate={paragraphNotes=>updateBook(book.id,{paragraphNotes})}
      onRefresh={()=>run(()=>loadChapter(book,book.index,{preserveProgress:true}))}
    />}
    <Modal visible={!!panel&&panel!=='目录'&&panel!=='段落批注'} animationType="slide" onRequestClose={() => setPanel(null)}><SafeAreaView style={s.root}><GlassSurface style={s.readerToolbar} prominent><Text style={s.heading}>{panel}</Text><Button onPress={() => setPanel(null)}>完成</Button></GlassSurface><ScrollView>{panel === '排版' ? settingView : book.chapters.map((c, i) => <TouchableOpacity disabled={busy} key={i} style={s.catalog} onPress={() => goChapter(i)}><Text style={{
                color: i === book.index ? '#426B56' : '#333'
              }}>{c.title}</Text></TouchableOpacity>)}</ScrollView></SafeAreaView></Modal></SafeAreaView>{detailSheet}{switchSheet}{updateSheet}{verifySheet}</AppearanceProvider>;
  }
  const updateDahuilangConfig = (selected, config) => setData(d => ({
    ...d,
    sources: d.sources.map(s => s.bookSourceUrl === selected.bookSourceUrl ? {...s, dahuilang: config} : s),
    books: d.books.map(b => b.source?.bookSourceUrl === selected.bookSourceUrl ? {...b, source: {...b.source, dahuilang: config}} : b)
  }));
  return <AppearanceProvider settings={{...settings,uiFontFamily:activeUiFont}}><Home availableUpdate={availableUpdate} onOpenUpdate={() => setUpdateSheetOpen(true)} onAddBookByUrl={addBookByUrl} onVerifySource={(src, onDone) => {
    const verifyUrl = src?.bookSourceUrl || '';
    if (!/^https?:\/\//i.test(verifyUrl)) { Alert.alert('无需验证', '该书源未配置网页地址'); return; }
    setVerifyTarget({url: verifyUrl, title: `${src.bookSourceName || '书源'} 网页验证与原站`, source: src, retry: typeof onDone === 'function' ? onDone : undefined});
  }} shelfRefreshing={shelfRefreshing} shelfNote={shelfNote} onRefreshShelf={refreshBookshelf} commitSources={commitSources} pickSourceFileText={pickSourceFileText} onSaveRecentSourceUrl={saveRecentSourceUrl} onUpdateDahuilangConfig={updateDahuilangConfig} onSourceCheck={(invalid,results,restore)=>setData(d=>{if(restore){const map=new Map(d.sources.map(s=>[s.bookSourceUrl,s]));for(const s of d.removedSources||[])if(!map.has(s.bookSourceUrl))map.set(s.bookSourceUrl,s);return {...d,sources:[...map.values()],removedSources:[]};}return {...d,sources:d.sources.filter(s=>!invalid.includes(s.bookSourceUrl)),removedSources:invalid.length?d.sources.filter(s=>invalid.includes(s.bookSourceUrl)):d.removedSources,sourceChecks:{...d.sourceChecks,...results}};})} cloudSync={<CloudSync data={data} onRestore={applyBackup}/>} speechSettings={speechSettings} fontPanel={fontPanel} fontReady={fontReady} onExportTheme={exportTheme} onImportTheme={importTheme} pickImage={kind=>run(()=>pick(kind))} data={data} tab={tab} setTab={setTab} busy={busy} onBookDetails={setDetailTarget} openBook={openBook} removeBook={b => Alert.alert('移除书籍', b.title, [{
      text: '取消'
    }, {
      text: '移除',
      style: 'destructive',
      onPress: () => setData(d => ({
        ...d,
        books: d.books.filter(x => x.id !== b.id)
      }))
    }])} importBook={() => run(() => pick('book'))} sourceId={sourceId} setSourceId={setSourceId} keyword={keyword} setKeyword={setKeyword} results={results} setResults={setResults} sourceText={sourceText} setSourceText={setSourceText} sourceUrl={sourceUrl} setSourceUrl={setSourceUrl} importLink={() => run(async () => addSources(await downloadSourceText(sourceUrl)))} importFile={() => run(() => pick('source'))} importText={() => run(async () => addSources(sourceText))} doSearch={(kwOverride, sourceOverride) => run(async () => {
      const targetKeyword = (kwOverride !== undefined ? kwOverride : keyword).trim();
      if (!targetKeyword) return;
      const isAllMode = sourceOverride === '__ALL__' || (sourceOverride === undefined && sourceId === '__ALL__');
      setResults([]);
      if (isAllMode) {
        if (!data.sources.length) return;
        const settled = await Promise.allSettled(
          data.sources.map(async s => ({source: s, books: await search(s, targetKeyword)}))
        );
        const aggregated = [];
        const failedNames = [];
        let firstCfErr = null;
        for (let i = 0; i < settled.length; i++) {
          const item = settled[i];
          if (item.status === 'fulfilled') {
            for (const b of item.value.books || []) {
              aggregated.push({...b, _source: item.value.source});
            }
          } else {
            failedNames.push(data.sources[i].bookSourceName);
            if (!firstCfErr && isCloudflareChallengeError(item.reason)) firstCfErr = item.reason;
          }
        }
        const ranked = cleanAndRankSearchResults(aggregated, targetKeyword);
        setResults(ranked.all);
        if (!ranked.all.length) {
          if (firstCfErr && Platform.OS !== 'web') throw firstCfErr;
          Alert.alert('没有搜索结果', failedNames.length ? `已尝试全部 ${data.sources.length} 个书源，其中 ${failedNames.join('、')} 连接失败或暂不可用。` : '全部书源均未找到相关书籍，可尝试缩短关键词。');
        }
        return;
      }
      const targetSource = sourceOverride || source || data.sources[0];
      if (!targetSource) return;
      const found = await search(targetSource, targetKeyword);
      const ranked = cleanAndRankSearchResults(found.map(item => ({...item, _source: targetSource})), targetKeyword);
      setResults(ranked.all);
      if (!ranked.all.length) Alert.alert('没有搜索结果', '请检查关键词或切换其他书源 / 选“全部书源”再试。');
    })} addOnline={addOnline} deleteSource={x => {
      setData(d => ({
        ...d,
        sources: d.sources.filter(y => y.bookSourceUrl !== x.bookSourceUrl)
      }));
      setSourceId(null);
      setResults([]);
    }} appearance={settingView} updateSettings={updateSettings} pickAppImage={() => run(() => pick('appImage'))} accountPanel={selected => <DahuilangAccount source={selected} onConfig={config => updateDahuilangConfig(selected, config)} />} onSpeakRate={rate => updateSettings({
      speechRate: rate
    })} cacheStatus={cacheStatus} onPrefetch={prefetchBook} onClearCache={clearCache} onBackup={exportBackup} onRestore={restoreBackup} onBookmark={(b, index) => {
      updateBook(b.id, {
        index,
        progress: 0,
        lastRead: Date.now()
      });
      setBookId(b.id);

    }} />{detailSheet}{switchSheet}{updateSheet}{verifySheet}</AppearanceProvider>;
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAFBF8',
    paddingTop: Platform.OS === 'android' ? 30 : 0
  },
  page: {
    padding: 24,
    paddingBottom: 40,
    maxWidth: 850,
    width: '100%',
    alignSelf: 'center'
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 3,
    color: '#829083',
    marginTop: 12
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 20
  },
  title: {
    fontSize: 34,
    fontWeight: '700',
    color: '#263B30'
  },
  button: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#EBF0E9',
    borderRadius: 22,
    alignSelf: 'flex-start'
  },
  buttonText: {
    color: '#426B56',
    fontSize: 14
  },
  active: {
    backgroundColor: '#426B56'
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  hero: {
    backgroundColor: '#E5EBDF',
    padding: 26,
    borderRadius: 25,
    marginBottom: 28
  },
  heroTitle: {
    fontSize: 24,
    color: '#324B3B',
    fontWeight: '600'
  },
  heroText: {
    fontSize: 14,
    color: '#6B7C6C',
    marginTop: 10
  },
  heroCount: {
    fontSize: 12,
    color: '#6B7C6C',
    marginTop: 36
  },
  heading: {
    fontSize: 19,
    fontWeight: '600',
    color: '#304534',
    marginBottom: 16
  },
  empty: {
    paddingVertical: 35,
    gap: 10
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 22,
    color: '#7B857D',
    marginVertical: 8
  },
  book: {
    flexDirection: 'row',
    gap: 20,
    alignItems: 'center',
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderColor: '#EDF0EA'
  },
  cover: {
    width: 85,
    height: 118,
    borderRadius: 7,
    padding: 13,
    justifyContent: 'space-between'
  },
  coverTitle: {
    fontSize: 17,
    color: '#FFF',
    fontWeight: '500'
  },
  coverLine: {
    color: '#D9E0D6',
    fontSize: 9
  },
  bookTitle: {
    fontSize: 18,
    color: '#304534',
    fontWeight: '500'
  },
  muted: {
    fontSize: 12,
    color: '#90988F'
  },
  track: {
    height: 3,
    backgroundColor: '#E4E9E0',
    marginTop: 18,
    borderRadius: 4
  },
  fill: {
    height: 3,
    backgroundColor: '#6E8B71'
  },
  nav: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: '#E8EDE5',
    paddingVertical: 12,
    backgroundColor: '#FAFBF8'
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4
  },
  navText: {
    fontSize: 12,
    color: '#9A9E98'
  },
  section: {
    padding: 20
  },
  label: {
    fontSize: 14,
    color: '#526451',
    marginTop: 22,
    marginBottom: 12
  },
  input: {
    borderWidth: 1,
    borderColor: '#DCE4D8',
    borderRadius: 14,
    padding: 14,
    fontSize: 15,
    marginVertical: 14,
    color: '#304534'
  },
  source: {
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderColor: '#E6EBE1',
    gap: 8
  },
  readerToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    gap: 8
  },
  readerTopWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10
  },
  readerCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  readerCircleText: {
    color: '#203B35',
    fontSize: 22,
    fontWeight: '600'
  },
  readerTitlePill: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignItems: 'center'
  },
  readerPillTitle: {
    color: '#203B35',
    fontSize: 15,
    fontWeight: '600'
  },
  readerPillSub: {
    color: '#5C7268',
    fontSize: 11,
    marginTop: 1
  },
  readerBottomCard: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 24,
    gap: 8
  },
  readerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6
  },
  readerCounter: {
    color: '#3B584E',
    fontSize: 13,
    fontWeight: '600'
  },
  chapterErrCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: '32%',
    backgroundColor: 'rgba(24,28,26,0.94)',
    borderRadius: 20,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)'
  },
  chapterErrTitle: {
    color: '#FDE68A',
    fontSize: 14,
    lineHeight: 21
  },
  catalog: {
    padding: 20,
    borderBottomWidth: 1,
    borderColor: '#E6EBE1'
  },
  endOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10,14,12,0.52)',
    justifyContent: 'flex-end',
    padding: 14,
    paddingBottom: 24,
    zIndex: 40
  },
  endSheet: {
    backgroundColor: 'rgba(24,30,27,0.97)',
    borderRadius: 24,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)'
  },
  endTitle: {
    color: '#F3F4F6',
    fontSize: 18,
    fontWeight: '700'
  },
  endClosePill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.09)'
  },
  endMeta: {
    color: '#A7F3D0',
    fontSize: 13,
    lineHeight: 19
  },
  endDesc: {
    color: '#9CA3AF',
    fontSize: 13,
    lineHeight: 20
  },
  endBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2
  },
  endPrimaryBtn: {
    backgroundColor: '#199A6E',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 16
  },
  endPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700'
  },
  endGhostBtn: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)'
  },
  endGhostText: {
    color: '#E5E7EB',
    fontSize: 13,
    fontWeight: '600'
  },
  endTip: {
    color: '#6EE7B7',
    fontSize: 12,
    marginTop: 2
  }
});
export default function App() {
  return <GlassProvider><ReaderApp /><WebPageExtractor /></GlassProvider>;
}
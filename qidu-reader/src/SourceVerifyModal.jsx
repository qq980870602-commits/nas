import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {WebView} from 'react-native-webview';
import SafeScreen from './SafeScreen.jsx';
import {isAllowedSiteNavigationUrl, markOriginWebViewVerified, siteRootForUrl} from './web-extract.mjs';

// Passive, read-only status detector: NEVER clicks, solves, or modifies any CAPTCHA/verification widget.
// Only observes page title, visible challenge modals, and real login cookie/avatar state.
const PASSIVE_STATUS_SCRIPT = `
(function(){
  if (window.__zyPassiveObserver) return;
  window.__zyPassiveObserver = true;
  function isVisible(el){
    if (!el) return false;
    try {
      var st = window.getComputedStyle(el);
      return st && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0' && (el.offsetWidth > 0 || el.offsetHeight > 0);
    } catch(e){ return false; }
  }
  function report(){
    try {
      var title = String(document.title || '').trim();
      var htmlHead = String(document.documentElement ? document.documentElement.innerHTML : '').slice(0, 6000);
      var guardEl = document.querySelector('.front-guard-overlay, .front-guard-panel, #frontGuardTitle, [data-front-guard-canvas]');
      var hasGuard = isVisible(guardEl);
      var isChallenge = hasGuard || /challenges\\.cloudflare\\.com|cf_chl_opt|cf-challenge|cf-turnstile|Just a moment|安全验证|请稍候/i.test(title + ' ' + htmlHead);
      var isWashaiHost = /(?:^|\\.)washai\\.net$/i.test(location.hostname || '');
      var loggedIn = false;
      if (isWashaiHost) {
        var hasAuthCookie = /(?:^|;\\s*)Authorization=[^;\\s]+/i.test(String(document.cookie || ''));
        var avatarBtn = document.querySelector('[data-front-account-trigger="1"], .user_avatar_link');
        var loginLink = document.querySelector('a[href*="/user/login"]');
        loggedIn = hasAuthCookie || (isVisible(avatarBtn) && !isVisible(loginLink));
      } else {
        var badge = document.querySelector('a[href*="/user/userinfo"], a[href*="/user/bookshelf"], .user-avatar, .user-name, [data-logged-in="1"]');
        var loginA = document.querySelector('a[href*="/user/login"], a[href*="login.html"]');
        loggedIn = isVisible(badge) && !isVisible(loginA);
      }
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'status',
        title: title,
        url: location.href || '',
        isChallenge: isChallenge,
        hasGuard: hasGuard,
        loggedIn: loggedIn
      }));
    } catch(e){}
  }
  setTimeout(report, 350);
  setTimeout(report, 1500);
  setTimeout(report, 3500);
})();
true;
`;

// Visible in-app browser sheet where the user can manually view the target site and complete
// site login or verification directly in their own UI. No automated challenge-solving scripts are injected.
export default function SourceVerifyModal({visible, url, title, onClose, onVerified, onAddCurrentUrl}) {
  const webRef = useRef(null);
  const [webSourceUri, setWebSourceUri] = useState(url || '');
  const [webKey, setWebKey] = useState(0);
  const [currentUrl, setCurrentUrl] = useState(url || '');
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pageStatus, setPageStatus] = useState({state: 'loading', text: '正在打开网页…'});
  const [httpError, setHttpError] = useState('');
  const [blockedAdNote, setBlockedAdNote] = useState('');

  useEffect(() => {
    if (visible && url) {
      setWebSourceUri(url);
      setWebKey(k => k + 1);
      setCurrentUrl(url);
      setCanGoBack(false);
      setLoading(true);
      setHttpError('');
      setBlockedAdNote('');
      setPageStatus({state: 'loading', text: '正在打开网页…'});
    }
  }, [visible, url]);

  if (!visible || !url) return null;

  const baseRoot = siteRootForUrl(url);
  let baseOrigin = '';
  let isWashai = false;
  try {
    const baseParsed = new URL(url);
    baseOrigin = baseParsed.origin;
    isWashai = /(?:^|\.)washai\.net$/i.test(baseParsed.hostname);
  } catch {}

  let hostLabel = url;
  try {
    const parsed = new URL(currentUrl || url);
    hostLabel = parsed.hostname;
  } catch {}

  const isOffSite = !!(baseRoot && currentUrl && siteRootForUrl(currentUrl) && siteRootForUrl(currentUrl) !== baseRoot);

  const markVerified = () => {
    markOriginWebViewVerified(url);
    if (currentUrl && currentUrl !== url && siteRootForUrl(currentUrl) === baseRoot) {
      markOriginWebViewVerified(currentUrl);
    }
  };

  const handleConfirm = () => {
    markVerified();
    onVerified?.(isOffSite ? url : (currentUrl || url));
  };

  const handleCollect = () => {
    markVerified();
    onAddCurrentUrl?.(isOffSite ? url : (currentUrl || url));
  };

  const jumpToUrl = target => {
    if (!target || Platform.OS === 'web') return;
    setHttpError('');
    setBlockedAdNote('');
    setLoading(true);
    setPageStatus({state: 'loading', text: '正在打开网页…'});
    setCurrentUrl(target);
    // Remount WebView with the target URI so recovery works even from native error screens (e.g. -1005)
    // where injectJavaScript cannot run; sharedCookiesEnabled + useSharedProcessPool preserves all cookies.
    setWebSourceUri(target);
    setWebKey(k => k + 1);
  };

  const openLoginPage = () => {
    if (!baseOrigin || Platform.OS === 'web') return;
    const loginUrl = isWashai ? `${baseOrigin}/user/login.html` : `${baseOrigin}/login`;
    jumpToUrl(loginUrl);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeScreen style={s.root}>
        <KeyboardAvoidingView
          style={{flex: 1}}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={s.header}>
            <TouchableOpacity onPress={onClose} style={s.headerBtn}>
              <Text style={s.headerBtnText}>关闭</Text>
            </TouchableOpacity>
            {Platform.OS !== 'web' && (
              <TouchableOpacity
                disabled={!canGoBack}
                onPress={() => webRef.current?.goBack()}
                style={[s.headerBtn, !canGoBack && {opacity: 0.35}]}
                accessibilityLabel="后退"
              >
                <Text style={s.headerBtnText}>‹</Text>
              </TouchableOpacity>
            )}
            <View style={s.titleWrap}>
              <Text style={s.title} numberOfLines={1}>{title || '网页验证与登录'}</Text>
              <Text style={s.sub} numberOfLines={1}>{hostLabel}</Text>
            </View>
            {isWashai && Platform.OS !== 'web' && (
              <TouchableOpacity onPress={openLoginPage} style={[s.headerBtn, s.loginJumpBtn]}>
                <Text style={[s.headerBtnText, {color: '#A7F3D0'}]}>去登录</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                setHttpError('');
                setBlockedAdNote('');
                if (Platform.OS === 'web') {
                  Linking.openURL(url);
                } else if (isOffSite || httpError) {
                  jumpToUrl(url);
                } else {
                  webRef.current?.reload();
                }
              }}
              style={s.headerBtn}
            >
              <Text style={s.headerBtnText}>{Platform.OS === 'web' ? '打开' : (isOffSite ? '回原站' : '刷新')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => Linking.openURL(isOffSite ? url : (currentUrl || url))}
              style={s.headerBtn}
              accessibilityLabel="用手机浏览器打开"
            >
              <Text style={s.headerBtnText}>↗</Text>
            </TouchableOpacity>
          </View>

          <View style={[
            s.statusBar,
            httpError
              ? s.statusErr
              : blockedAdNote
                ? s.statusWarn
                : pageStatus.state === 'challenge'
                  ? s.statusWarn
                  : pageStatus.state === 'logged' || pageStatus.state === 'ok'
                    ? s.statusOk
                    : s.statusNeutral
          ]}>
            <Text style={s.statusText} numberOfLines={2}>
              {httpError || blockedAdNote || pageStatus.text}
            </Text>
          </View>

          {Platform.OS === 'web' ? (
            <View style={s.webFallback}>
              <Text style={s.webFallbackText}>网页预览模式不支持内置浏览器会话，请在手机端使用内置网页验证，或先在新标签页打开该网址。</Text>
              <TouchableOpacity onPress={() => Linking.openURL(url)} style={s.doneBtn}>
                <Text style={s.doneBtnText}>在浏览器中打开</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{flex: 1}}>
              <WebView
                key={webKey}
                ref={webRef}
                source={{uri: webSourceUri || url}}
                originWhitelist={['*']}
                onShouldStartLoadWithRequest={req => {
                  const isTop = req?.isTopFrame !== false;
                  const allowed = isAllowedSiteNavigationUrl(req?.url, url, {isTopFrame: isTop});
                  if (!allowed && isTop && /^https?:\/\//i.test(String(req?.url || ''))) {
                    let blockedHost = '';
                    try { blockedHost = new URL(req.url).hostname; } catch {}
                    setBlockedAdNote(`🛡️ 已拦截第三方广告跳转（${blockedHost || '外链'}），已保留在原站点`);
                  }
                  return allowed;
                }}
                javaScriptEnabled
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                domStorageEnabled
                cacheEnabled
                useSharedProcessPool
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                allowsInlineMediaPlayback
                // Disable horizontal edge swipe-back so dragging slider CAPTCHAs never triggers accidental back navigation!
                allowsBackForwardNavigationGestures={false}
                bounces={false}
                overScrollMode="never"
                nestedScrollEnabled
                contentMode="mobile"
                injectedJavaScript={PASSIVE_STATUS_SCRIPT}
                onNavigationStateChange={nav => {
                  if (nav?.url) setCurrentUrl(nav.url);
                  setCanGoBack(!!nav?.canGoBack);
                  if (nav?.title) {
                    if (/Just a moment|安全验证|请稍候|Attention Required/i.test(nav.title)) {
                      setPageStatus({state: 'challenge', text: '🛡️ 当前处于安全验证页：请直接点击或拖动完成验证，通过后点底部绿色按钮返回'});
                    }
                  }
                }}
                onMessage={event => {
                  try {
                    const msg = JSON.parse(event.nativeEvent.data);
                    if (msg?.type === 'status') {
                      if (msg.url && baseRoot && siteRootForUrl(msg.url) && siteRootForUrl(msg.url) !== baseRoot && !msg.isChallenge) {
                        return;
                      }
                      if (msg.isChallenge) {
                        setPageStatus({
                          state: 'challenge',
                          text: msg.hasGuard
                            ? '🛡️ 检测到站点滑块安全验证：请在下方直接拖动滑块完成验证（已防侧滑误触）'
                            : '🛡️ 请在下方直接点击或滑动完成人机验证（已关闭侧滑返回防误触）'
                        });
                      } else if (msg.loggedIn) {
                        setPageStatus({state: 'logged', text: '✅ 检测到已登录站点，点击下方「完成并返回」即可生效'});
                      } else if (msg.title) {
                        setPageStatus({state: 'ok', text: `✅ 已打开「${msg.title.slice(0, 22)}」· 如需登录请点右上角「去登录」，完成后点底部返回`});
                      }
                    }
                  } catch {}
                }}
                onLoadStart={() => {
                  setLoading(true);
                  setHttpError('');
                }}
                onLoadEnd={() => {
                  setLoading(false);
                  webRef.current?.injectJavaScript(PASSIVE_STATUS_SCRIPT);
                }}
                onHttpError={event => {
                  const code = event?.nativeEvent?.statusCode;
                  setLoading(false);
                  if (code === 400) {
                    setHttpError('⚠️ 站点返回 HTTP 400：若开了代理，请把小火箭切到「配置模式」并确保本域名走直连（DIRECT）后点「刷新」');
                  } else if (code >= 400 && code !== 403 && code !== 503) {
                    setHttpError(`⚠️ 网页返回 HTTP ${code}，可点右上角「刷新」重试`);
                  }
                }}
                onError={event => {
                  const desc = event?.nativeEvent?.description || '网络连接失败';
                  setLoading(false);
                  setPageStatus({state: 'error', text: `⚠️ 加载失败：${desc}`});
                  setHttpError(`⚠️ 加载失败：${desc}（请点右上角「回原站/刷新」或检查代理设置）`);
                }}
              />
              {loading && (
                <View pointerEvents="none" style={s.loadingPill}>
                  <ActivityIndicator size="small" color="#34D399" />
                  <Text style={s.loadingText}>页面加载中…</Text>
                </View>
              )}
            </View>
          )}

          <View style={s.footer}>
            <TouchableOpacity onPress={handleConfirm} style={[s.doneBtn, {flex: 1}]}>
              <Text style={s.doneBtnText}>✓ 完成验证/登录，返回继续</Text>
            </TouchableOpacity>
            {!!onAddCurrentUrl && (
              <TouchableOpacity onPress={handleCollect} style={s.collectBtn}>
                <Text style={s.collectBtnText}>＋ 收藏当前页</Text>
              </TouchableOpacity>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeScreen>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#121916'},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#1B2521',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    gap: 6
  },
  headerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.09)'
  },
  loginJumpBtn: {
    backgroundColor: '#144332',
    borderWidth: 1,
    borderColor: '#34D39955'
  },
  headerBtnText: {color: '#E5E7EB', fontSize: 13, fontWeight: '600'},
  titleWrap: {flex: 1, alignItems: 'center'},
  title: {color: '#F3F4F6', fontSize: 14, fontWeight: '700'},
  sub: {color: '#9CA3AF', fontSize: 11, marginTop: 1},
  statusBar: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1
  },
  statusNeutral: {backgroundColor: '#18221E', borderBottomColor: 'rgba(255,255,255,0.08)'},
  statusOk: {backgroundColor: '#133126', borderBottomColor: 'rgba(52,211,153,0.28)'},
  statusWarn: {backgroundColor: '#332712', borderBottomColor: 'rgba(251,191,36,0.35)'},
  statusErr: {backgroundColor: '#3B1818', borderBottomColor: 'rgba(248,113,113,0.4)'},
  statusText: {color: '#E5ECE9', fontSize: 12, lineHeight: 17},
  loadingPill: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: 'rgba(18,25,22,0.88)'
  },
  loadingText: {color: '#E5E7EB', fontSize: 12},
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#1B2521',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)'
  },
  doneBtn: {
    backgroundColor: '#1C8C62',
    borderRadius: 22,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  doneBtnText: {color: '#FFFFFF', fontSize: 14, fontWeight: '700'},
  collectBtn: {
    backgroundColor: '#25352E',
    borderRadius: 22,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center'
  },
  collectBtnText: {color: '#6EE7B7', fontSize: 13, fontWeight: '700'},
  webFallback: {flex: 1, padding: 24, justifyContent: 'center', gap: 16},
  webFallbackText: {color: '#D1D5DB', fontSize: 14, lineHeight: 22, textAlign: 'center'}
});

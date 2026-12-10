import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Linking, Modal, Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {markOriginWebViewVerified} from './web-extract.mjs';

function isAllowedWebViewRequest(req) {
  const url = String(req?.url || '').trim();
  if (!url) return false;
  // Allow standard web navigation and internal iframe schemes (about:blank, about:srcdoc, blob:, data:)
  // while blocking external app-launching schemes (e.g. alipays://, weixin://).
  return /^(?:https?:|about:|blob:|data:)/i.test(url);
}

// Visible in-app browser sheet where the user can manually view the target site and complete
// site login or verification directly in their own UI. No automated challenge-solving scripts are injected.
export default function SourceVerifyModal({visible, url, title, onClose, onVerified, onAddCurrentUrl}) {
  const webRef = useRef(null);
  const [currentUrl, setCurrentUrl] = useState(url || '');
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (visible && url) {
      setCurrentUrl(url);
      setCanGoBack(false);
      setLoading(true);
    }
  }, [visible, url]);

  if (!visible || !url) return null;

  let hostLabel = url;
  try { hostLabel = new URL(currentUrl || url).hostname; } catch {}

  const markVerified = () => {
    markOriginWebViewVerified(url);
    if (currentUrl && currentUrl !== url) markOriginWebViewVerified(currentUrl);
  };

  const handleConfirm = () => {
    markVerified();
    onVerified?.(currentUrl || url);
  };

  const handleCollect = () => {
    markVerified();
    onAddCurrentUrl?.(currentUrl || url);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} style={s.headerBtn}>
            <Text style={s.headerBtnText}>关闭</Text>
          </TouchableOpacity>
          {Platform.OS !== 'web' && (
            <TouchableOpacity
              disabled={!canGoBack}
              onPress={() => webRef.current?.goBack()}
              style={[s.headerBtn, !canGoBack && {opacity: 0.35}]}
            >
              <Text style={s.headerBtnText}>‹</Text>
            </TouchableOpacity>
          )}
          <View style={s.titleWrap}>
            <Text style={s.title} numberOfLines={1}>{title || '网页手动验证'}</Text>
            <Text style={s.sub} numberOfLines={1}>{hostLabel}</Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              if (Platform.OS === 'web') Linking.openURL(currentUrl || url);
              else webRef.current?.reload();
            }}
            style={s.headerBtn}
          >
            <Text style={s.headerBtnText}>{Platform.OS === 'web' ? '打开' : '刷新'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => Linking.openURL(currentUrl || url)}
            style={s.headerBtn}
            accessibilityLabel="用手机浏览器打开"
          >
            <Text style={s.headerBtnText}>↗</Text>
          </TouchableOpacity>
        </View>

        <View style={s.tipBar}>
          <Text style={s.tipText}>
            请像平时上网一样在下方窗口手动完成人机验证或登录；看到正常小说页面后点「我已完成验证」，或点进某本书后直接点「收藏当前页」。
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
              ref={webRef}
              source={{uri: url}}
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={isAllowedWebViewRequest}
              javaScriptEnabled
              javaScriptCanOpenWindowsAutomatically
              domStorageEnabled
              cacheEnabled
              useSharedProcessPool
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              allowsInlineMediaPlayback
              allowsBackForwardNavigationGestures
              contentMode="mobile"
              onNavigationStateChange={nav => {
                if (nav?.url) setCurrentUrl(nav.url);
                setCanGoBack(!!nav?.canGoBack);
              }}
              onLoadStart={() => setLoading(true)}
              onLoadEnd={() => setLoading(false)}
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
            <Text style={s.doneBtnText}>✓ 我已完成验证，返回继续</Text>
          </TouchableOpacity>
          {!!onAddCurrentUrl && (
            <TouchableOpacity onPress={handleCollect} style={s.collectBtn}>
              <Text style={s.collectBtnText}>＋ 收藏当前页</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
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
    paddingVertical: 10,
    backgroundColor: '#1B2521',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    gap: 6
  },
  headerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)'
  },
  headerBtnText: {color: '#E5E7EB', fontSize: 13, fontWeight: '600'},
  titleWrap: {flex: 1, alignItems: 'center'},
  title: {color: '#F3F4F6', fontSize: 14, fontWeight: '700'},
  sub: {color: '#9CA3AF', fontSize: 11, marginTop: 2},
  tipBar: {
    backgroundColor: '#153428',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(52,211,153,0.22)'
  },
  tipText: {color: '#A7F3D0', fontSize: 12, lineHeight: 17},
  loadingPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: 'rgba(18,25,22,0.88)'
  },
  loadingText: {color: '#E5E7EB', fontSize: 12},
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    backgroundColor: '#1B2521',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)'
  },
  doneBtn: {
    backgroundColor: '#1C8C62',
    borderRadius: 22,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  doneBtnText: {color: '#FFFFFF', fontSize: 14, fontWeight: '700'},
  collectBtn: {
    backgroundColor: '#25352E',
    borderRadius: 22,
    paddingVertical: 12,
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

import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text} from './Glass.jsx';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View} from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import * as IntentLauncher from 'expo-intent-launcher';
import {
  APP_VERSION,
  APP_VERSION_CODE,
  DEFAULT_ESIGN_SOURCE_URL,
  applyMirrorPrefix,
  checkAppUpdate,
  formatBytes
} from './app-update.mjs';

export default function AppUpdateSheet({
  visible,
  initialInfo = null,
  settings = {},
  onUpdateSettings,
  onClose
}) {
  const [checking, setChecking] = useState(false);
  const [info, setInfo] = useState(initialInfo);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadNote, setDownloadNote] = useState('');
  const [mirrorDraft, setMirrorDraft] = useState(settings.updateMirrorPrefix || '');
  const [copiedNote, setCopiedNote] = useState('');
  const dlRef = useRef(null);

  useEffect(() => {
    setMirrorDraft(settings.updateMirrorPrefix || '');
  }, [settings.updateMirrorPrefix, visible]);

  useEffect(() => {
    if (initialInfo) setInfo(initialInfo);
  }, [initialInfo]);

  const runCheck = async (overrideMirror) => {
    const mirror = overrideMirror !== undefined ? overrideMirror : mirrorDraft;
    setChecking(true);
    setError('');
    try {
      const res = await checkAppUpdate({
        currentVersion: APP_VERSION,
        currentVersionCode: APP_VERSION_CODE,
        mirrorPrefix: mirror
      });
      setInfo(res);
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (visible && !initialInfo) {
      runCheck(settings.updateMirrorPrefix || '');
    }
  }, [visible]);

  const copySourceUrl = async () => {
    const url = info?.appSourceUrl || applyMirrorPrefix(DEFAULT_ESIGN_SOURCE_URL, mirrorDraft);
    try {
      if (Platform.OS === 'web' && globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(url);
      } else {
        await Clipboard.setStringAsync(url);
      }
      setCopiedNote('✓ 已复制软件源链接，请打开轻松签/全能签 → 软件源 → 添加源粘贴');
      setTimeout(() => setCopiedNote(''), 5000);
    } catch {
      Alert.alert('软件源链接', url);
    }
  };

  const openExternal = async (url, label) => {
    if (!url) {
      Alert.alert('暂无链接', `未找到${label}下载地址`);
      return;
    }
    try {
      await Linking.openURL(url);
    } catch (e) {
      Alert.alert('无法打开链接', e?.message || url);
    }
  };

  const downloadAndInstallAndroid = async () => {
    const apkUrl = info?.androidApkUrl;
    if (!apkUrl) {
      Alert.alert('暂无安装包', '更新清单里缺少安卓 APK 地址');
      return;
    }
    if (downloading) return;
    setDownloading(true);
    setProgress(0);
    setError('');
    setDownloadNote('正在连接下载服务器…');
    try {
      const localUri = `${FS.cacheDirectory}zhongyue-v${info.version}.apk`;
      try { await FS.deleteAsync(localUri, {idempotent: true}); } catch {}
      const resumable = FS.createDownloadResumable(apkUrl, localUri, {}, p => {
        if (p.totalBytesExpectedToWrite > 0) {
          const pct = Math.min(100, Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100));
          setProgress(pct);
          setDownloadNote(`已下载 ${formatBytes(p.totalBytesWritten)} / ${formatBytes(p.totalBytesExpectedToWrite)}（${pct}%）`);
        } else {
          setDownloadNote(`正在下载… ${formatBytes(p.totalBytesWritten)}`);
        }
      });
      dlRef.current = resumable;
      const result = await resumable.downloadAsync();
      dlRef.current = null;
      if (!result?.uri) throw new Error('APK 下载未完成');
      setProgress(100);
      setDownloadNote('下载完成，正在拉起系统安装界面…');
      const contentUri = await FS.getContentUriAsync(result.uri);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        flags: 1 | 0x10000000, // FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK
        type: 'application/vnd.android.package-archive'
      });
      setDownloadNote('已唤起系统安装器；若首次安装提示权限，请允许“安装未知应用”后重试。');
    } catch (e) {
      setError('下载或唤起安装失败：' + (e?.message || String(e)));
      setDownloadNote('');
    } finally {
      setDownloading(false);
    }
  };

  const saveMirror = () => {
    const clean = mirrorDraft.trim();
    onUpdateSettings?.({updateMirrorPrefix: clean});
    runCheck(clean);
  };

  const esignUrl = info?.appSourceUrl || applyMirrorPrefix(DEFAULT_ESIGN_SOURCE_URL, mirrorDraft);
  const autoCheckEnabled = settings.autoCheckUpdate !== false;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !downloading && onClose?.()}>
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <View style={{flex: 1}}>
            <Text style={s.title}>软件更新与签名源</Text>
            <Text style={s.sub}>当前版本：v{APP_VERSION}（Build {APP_VERSION_CODE}）</Text>
          </View>
          <Pressable disabled={downloading} onPress={onClose} style={s.closeBtn}>
            <Text style={s.closeText}>完成</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.cardTitle}>
                {checking ? '正在检查最新版本…' : info?.hasUpdate ? `发现新版本 v${info.version}` : info ? `已是最新版本（v${info.version}）` : '检查云端版本'}
              </Text>
              <Pressable disabled={checking || downloading} onPress={() => runCheck()} style={s.miniBtn}>
                {checking ? <ActivityIndicator size="small" color="#34D399" /> : <Text style={s.miniBtnText}>↻ 检查</Text>}
              </Pressable>
            </View>

            {!!error && (
              <View style={s.errBox}>
                <Text style={s.errText}>{error}</Text>
                <Text style={s.hint}>提示：如果手机当前直连 GitHub 较慢，可在下方填写镜像加速前缀后再点「↻ 检查」。</Text>
              </View>
            )}

            {!!info && (
              <>
                {!!info.publishedAt && (
                  <Text style={s.meta}>发布时间：{info.publishedAt.replace('T', ' ').slice(0, 16)}</Text>
                )}
                <View style={s.notesBox}>
                  <Text style={s.notesTitle}>更新内容</Text>
                  <Text style={s.notesText}>{info.notes || `众阅 v${info.version} 常规优化与修复`}</Text>
                </View>

                {Platform.OS === 'android' && (
                  <View style={{gap: 10}}>
                    <Pressable
                      disabled={downloading || !info.androidApkUrl}
                      onPress={downloadAndInstallAndroid}
                      style={[s.primaryBtn, (downloading || !info.androidApkUrl) && {opacity: 0.6}]}
                    >
                      <Text style={s.primaryBtnText}>
                        {downloading
                          ? `正在下载安装中… ${progress}%`
                          : info.hasUpdate
                            ? `⬇ 应用内一键下载并安装 v${info.version}${info.androidApkSize ? `（${formatBytes(info.androidApkSize)}）` : ''}`
                            : `⬇ 重新下载安装包 v${info.version}`}
                      </Text>
                    </Pressable>
                    {downloading && (
                      <View style={s.progressTrack}>
                        <View style={[s.progressFill, {width: `${progress}%`}]} />
                      </View>
                    )}
                    {!!downloadNote && <Text style={s.okText}>{downloadNote}</Text>}
                    <View style={s.rowWrap}>
                      <Pressable onPress={() => openExternal(info.androidApkUrl, '安卓 APK')} style={s.ghostBtn}>
                        <Text style={s.ghostBtnText}>🌐 用浏览器下载 APK</Text>
                      </Pressable>
                      {info.hasUpdate && (
                        <Pressable
                          onPress={() => {
                            onUpdateSettings?.({ignoredUpdateVersion: info.version});
                            onClose?.();
                          }}
                          style={s.ghostBtn}
                        >
                          <Text style={s.ghostBtnText}>暂不提醒此版本</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}

                {Platform.OS === 'ios' && (
                  <View style={{gap: 10}}>
                    <Pressable onPress={copySourceUrl} style={s.primaryBtn}>
                      <Text style={s.primaryBtnText}>📋 一键复制轻松签 / 全能签软件源</Text>
                    </Pressable>
                    <View style={s.rowWrap}>
                      <Pressable onPress={() => openExternal(info.iosIpaUrl, '苹果 IPA')} style={s.ghostBtn}>
                        <Text style={s.ghostBtnText}>⬇ Safari 直接下载 IPA{info.iosIpaSize ? `（${formatBytes(info.iosIpaSize)}）` : ''}</Text>
                      </Pressable>
                      {info.hasUpdate && (
                        <Pressable
                          onPress={() => {
                            onUpdateSettings?.({ignoredUpdateVersion: info.version});
                            onClose?.();
                          }}
                          style={s.ghostBtn}
                        >
                          <Text style={s.ghostBtnText}>暂不提醒此版本</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}

                {Platform.OS === 'web' && (
                  <View style={{gap: 8}}>
                    <Text style={s.hint}>电脑版只需重新双击文件夹中的「启动众阅电脑版.bat」，启动脚本会自动拉取最新网页包。</Text>
                    <View style={s.rowWrap}>
                      {!!info.webZipUrl && (
                        <Pressable onPress={() => openExternal(info.webZipUrl, '电脑版更新包')} style={s.primaryBtn}>
                          <Text style={s.primaryBtnText}>⬇ 下载最新电脑版资源包</Text>
                        </Pressable>
                      )}
                      <Pressable onPress={() => openExternal(info.releaseUrl, 'GitHub 发布页')} style={s.ghostBtn}>
                        <Text style={s.ghostBtnText}>打开 GitHub 发布页</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </>
            )}
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>🍎 苹果签名证书一键更新源（轻松签 / 全能签）</Text>
            <Text style={s.hint}>
              只需添加一次软件源，以后每次发布新版本，直接在签名软件里点「刷新 → 下载并签名安装」，再也不用从电脑传 IPA：
            </Text>
            <View style={s.urlBox}>
              <Text selectable style={s.urlText}>{esignUrl}</Text>
            </View>
            <Pressable onPress={copySourceUrl} style={s.ghostBtn}>
              <Text style={s.ghostBtnText}>📋 复制软件源地址</Text>
            </Pressable>
            {!!copiedNote && <Text style={s.okText}>{copiedNote}</Text>}
            <Text style={s.stepText}>
              1. 打开 轻松签（ESign）/ 全能签（GBox）/ AltStore{'\n'}
              2. 进入「软件源」→ 点击右上角「＋ 添加源」→ 粘贴上方链接{'\n'}
              3. 以后收到众阅更新提醒，直接进软件源点「众阅」即可一键重签覆盖升级（不丢书架数据）
            </Text>
          </View>

          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.cardTitle}>更新偏好与国内加速</Text>
              <Pressable
                onPress={() => onUpdateSettings?.({autoCheckUpdate: !autoCheckEnabled})}
                style={[s.miniBtn, autoCheckEnabled && {backgroundColor: '#199A6E', borderColor: '#199A6E'}]}
              >
                <Text style={[s.miniBtnText, autoCheckEnabled && {color: '#fff'}]}>
                  启动自动检查：{autoCheckEnabled ? '开' : '关'}
                </Text>
              </Pressable>
            </View>
            <Text style={s.hint}>
              如果手机未开代理时连接 GitHub 较慢，可填写 GitHub 加速前缀（留空则直连 GitHub）：
            </Text>
            <TextInput
              value={mirrorDraft}
              onChangeText={setMirrorDraft}
              placeholder="例如 https://gh-proxy.com/（留空直连）"
              placeholderTextColor="#71807A"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.input}
            />
            <View style={s.rowWrap}>
              <Pressable onPress={saveMirror} style={s.miniBtn}>
                <Text style={s.miniBtnText}>保存并重新检查</Text>
              </Pressable>
              {!!mirrorDraft && (
                <Pressable onPress={() => { setMirrorDraft(''); onUpdateSettings?.({updateMirrorPrefix: ''}); runCheck(''); }} style={s.miniBtn}>
                  <Text style={s.miniBtnText}>恢复直连</Text>
                </Pressable>
              )}
            </View>
          </View>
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
  body: {padding: 16, gap: 14, paddingBottom: 48},
  card: {backgroundColor: '#1B211F', borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  rowBetween: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8},
  rowWrap: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  cardTitle: {color: '#F9FAFB', fontSize: 16, fontWeight: '700', flex: 1},
  meta: {color: '#9CA3AF', fontSize: 12},
  hint: {color: '#9CA3AF', fontSize: 13, lineHeight: 20},
  stepText: {color: '#93A49C', fontSize: 12, lineHeight: 20},
  notesBox: {backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: 12, gap: 6},
  notesTitle: {color: '#A7F3D0', fontSize: 12, fontWeight: '700'},
  notesText: {color: '#E5E7EB', fontSize: 13, lineHeight: 21},
  primaryBtn: {backgroundColor: '#199A6E', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13, alignItems: 'center', justifyContent: 'center'},
  primaryBtnText: {color: '#FFFFFF', fontSize: 14, fontWeight: '700'},
  ghostBtn: {backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, alignSelf: 'flex-start', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  ghostBtnText: {color: '#D1FAE5', fontSize: 13, fontWeight: '600'},
  miniBtn: {backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  miniBtnText: {color: '#D1FAE5', fontSize: 12, fontWeight: '600'},
  progressTrack: {height: 6, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 4, overflow: 'hidden'},
  progressFill: {height: 6, backgroundColor: '#34D399', borderRadius: 4},
  urlBox: {backgroundColor: '#101413', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(52,211,153,0.3)'},
  urlText: {color: '#6EE7B7', fontSize: 12, lineHeight: 18},
  input: {backgroundColor: '#121615', color: '#F3F4F6', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  errBox: {backgroundColor: '#3A1F1D', borderRadius: 14, padding: 12, gap: 6, borderWidth: 1, borderColor: '#B94737'},
  errText: {color: '#FCA5A5', fontSize: 13, lineHeight: 19},
  okText: {color: '#34D399', fontSize: 12, lineHeight: 18}
});

import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import {WebView} from 'react-native-webview';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import SafeScreen from './SafeScreen.jsx';
import DahuilangSettingsCenter from './DahuilangSettingsCenter.jsx';
import {
  DAHUILANG_DEFAULT_SOURCE_URL,
  DAHUILANG_PUBLISH_URL,
  dahuilangClient,
  dahuilangConfig,
  dahuilangLineLabel,
  dahuilangServers,
  isOfficialDahuilangHttps,
  measureDahuilangRoutes,
  normalizeServerOrigin,
  resetDahuilangRouteCache
} from './dahuilang.mjs';
import {downloadSourceText} from './source-import.mjs';
import {previewImportSources} from './rules.mjs';
import {
  DAHUILANG_SESSION_KEY,
  DAHUILANG_SESSIONS_KEY,
  clearDahuilangSessionMemoryCache,
  readAllDahuilangSessions,
  readDahuilangSession
} from './DahuilangAccount.jsx';

const EMAIL_KEY = 'qidu.dahuilang.email.v1';

async function storeGet(key) {
  if (Platform.OS === 'web') {
    try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}

async function storeSet(key, value) {
  if (Platform.OS === 'web') {
    try { globalThis.localStorage?.setItem(key, value); } catch {}
    return;
  }
  return SecureStore.setItemAsync(key, value, {keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
}

async function storeDelete(key) {
  if (Platform.OS === 'web') {
    try { globalThis.localStorage?.removeItem(key); } catch {}
    return;
  }
  return SecureStore.deleteItemAsync(key);
}

async function getDeviceId() {
  if (Platform.OS === 'android') { const id = Application.getAndroidId(); if (id) return id; }
  if (Platform.OS === 'ios') { const id = await Application.getIosIdForVendorAsync(); if (id) return id; }
  const key = 'qidu.device.v1';
  let id = await storeGet(key);
  if (!id) {
    id = Platform.OS === 'web' && globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Crypto.randomUUID();
    await storeSet(key, id);
  }
  return id;
}

const PillButton = ({emoji, label, onPress, full = false, accent = false, disabled = false}) => (
  <Pressable
    disabled={disabled}
    onPress={onPress}
    style={({pressed}) => [
      s.pillBtn,
      full && s.pillFull,
      accent && s.pillAccent,
      pressed && {opacity: 0.78},
      disabled && {opacity: 0.45}
    ]}
  >
    <Text style={s.pillEmoji}>{emoji}</Text>
    <Text numberOfLines={1} style={[s.pillLabel, accent && {color: '#7DD3FC'}]}>{label}</Text>
  </Pressable>
);

export default function DahuilangConsole({
  visible,
  source,
  onConfig,
  onUpdateSource,
  onClose
}) {
  if (!source) return null;
  const servers = dahuilangServers(source);
  const cfg = dahuilangConfig(source);
  const raw = source.dahuilang || {};

  const [email, setEmail] = useState(raw.email || '');
  const [password, setPassword] = useState('');
  const [customSources, setCustomSources] = useState(raw.customSources || '');
  const [customServer, setCustomServer] = useState(raw.customServer || '');
  const [commentColor, setCommentColor] = useState(raw.commentColor || '');
  const [fanqieToken, setFanqieToken] = useState(raw.fanqieToken || '');

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [loginNotice, setLoginNotice] = useState(null);
  const toastTimer = useRef(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [browser, setBrowser] = useState(null);
  const [infoDialog, setInfoDialog] = useState(null);
  const [routeLatencies, setRouteLatencies] = useState({});

  const showToast = msg => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => {
    if (!visible) return;
    setCustomSources(raw.customSources || '');
    setCustomServer(raw.customServer || '');
    setCommentColor(raw.commentColor || '');
    setFanqieToken(raw.fanqieToken || '');
    if (!email) {
      storeGet(EMAIL_KEY).then(saved => { if (saved) setEmail(saved); }).catch(() => {});
    }
  }, [visible, source.bookSourceUrl]);

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const openWebPage = (url, title, headers) => {
    if (Platform.OS === 'web') {
      if (globalThis.window?.open) globalThis.window.open(url, '_blank', 'noopener');
      else Linking.openURL(url).catch(() => {});
      return;
    }
    setBrowser({url, title, headers});
  };

  const applyFormInputs = (silent = false) => {
    const nextPatch = {
      ...raw,
      email: email.trim(),
      customSources: customSources.trim(),
      platform: customSources.trim() || raw.platform || '全部',
      commentColor: commentColor.trim() || '#A7A7A7',
      fanqieToken: fanqieToken.trim()
    };
    if (customServer.trim()) {
      const origin = normalizeServerOrigin(customServer.trim());
      if (!origin) {
        showToast('自定义服务器格式不正确，需以 http:// 或 https:// 开头');
        return null;
      }
      nextPatch.customServer = origin;
      nextPatch.server = origin;
      resetDahuilangRouteCache(source.bookSourceUrl);
    } else {
      nextPatch.customServer = '';
    }
    onConfig(nextPatch);
    if (!silent) showToast('✅ 已保存配置');
    return nextPatch;
  };

  const doLogin = async () => {
    Keyboard.dismiss();
    const applied = applyFormInputs(true);
    if (!applied) return;
    if (!email.trim() || !password) {
      const msg = '请先填写邮箱和密码';
      setLoginNotice({type: 'err', text: msg});
      showToast('🚫 ' + msg);
      Alert.alert('无法登录', msg);
      return;
    }
    const targetServer = applied.server || cfg.server;
    const runLogin = async () => {
      setBusy(true);
      setLoginNotice({type: 'info', text: `正在登录 ${dahuilangLineLabel(targetServer)}…`});
      showToast('💞 正在登录中...');
      try {
        const targetSource = {...source, dahuilang: applied};
        const session = await dahuilangClient.login(targetSource, email.trim(), password, await getDeviceId());
        await storeSet(EMAIL_KEY, email.trim());
        await storeSet(DAHUILANG_SESSION_KEY, JSON.stringify(session));
        const all = await readAllDahuilangSessions({force: true});
        all[session.server] = session;
        let synced = 1;
        if (isOfficialDahuilangHttps(session.server)) {
          for (const sv of dahuilangServers(targetSource)) {
            if (isOfficialDahuilangHttps(sv) && sv !== session.server) {
              all[sv] = {token: session.token, deviceId: session.deviceId, server: sv};
              synced++;
            }
          }
        }
        await storeSet(DAHUILANG_SESSIONS_KEY, JSON.stringify(all));
        clearDahuilangSessionMemoryCache();
        onConfig({...applied, sessionVersion: Date.now()});
        setPassword('');
        const okMsg = synced > 1 ? `登录成功，已自动同步 ${synced} 条官方 HTTPS 线路` : '登录成功，会话已保存';
        setLoginNotice({type: 'ok', text: '✅ ' + okMsg});
        showToast('✅ ' + okMsg);
        Alert.alert('登录成功', okMsg);
      } catch (e) {
        const errMsg = e?.message || '登录失败，请检查账号密码或切换线路重试';
        setLoginNotice({type: 'err', text: '❌ ' + errMsg});
        showToast('❌ ' + errMsg);
        Alert.alert('登录失败', errMsg);
      } finally {
        setBusy(false);
      }
    };
    if (targetServer.startsWith('http:')) {
      Alert.alert(
        'HTTP 明文线路登录',
        `当前所选线路 ${targetServer} 使用 HTTP，建议优先使用 HTTPS 线路。是否继续登录？`,
        [{text: '取消', style: 'cancel'}, {text: '继续登录', onPress: runLogin}]
      );
    } else {
      runLogin();
    }
  };

  const doLogout = async () => {
    Keyboard.dismiss();
    setBusy(true);
    try {
      await storeDelete(DAHUILANG_SESSION_KEY);
      await storeDelete(DAHUILANG_SESSIONS_KEY);
      clearDahuilangSessionMemoryCache();
      onConfig({...raw, sessionVersion: Date.now()});
      setLoginNotice({type: 'info', text: '已退出当前账号登录'});
      showToast('退出登录成功');
    } catch (e) {
      const errMsg = e?.message || String(e);
      setLoginNotice({type: 'err', text: '退出失败：' + errMsg});
      showToast('退出失败：' + errMsg);
    } finally {
      setBusy(false);
    }
  };

  const doUserBackend = async () => {
    setBusy(true);
    try {
      const url = await dahuilangClient.handoffUrl(source);
      openWebPage(url, '大灰狼小说后台');
    } catch (e) {
      showToast('🚫 ' + (e.message || '请先登录!'));
    } finally {
      setBusy(false);
    }
  };

  const doCheckLogin = async () => {
    setBusy(true);
    showToast('♻️ 检测中...');
    try {
      const info = await dahuilangClient.userInfo(source);
      if (info.email) {
        setEmail(info.email);
        storeSet(EMAIL_KEY, info.email).catch(() => {});
      }
      setInfoDialog({
        title: '账号与会员状态',
        rows: [
          ['🧢 昵称', info.nickname],
          ['✉️ 邮箱', info.maskedEmail || '未知'],
          ['🔑 密钥', info.maskedKey || '未知'],
          ['📅 注册时间', info.registerTime],
          ['🗒️ 今日阅读', String(info.todayRead)],
          ['📚 累计阅读', String(info.totalRead)],
          ['⏱️ 最后阅读', info.lastReadTime],
          ['📱 在线设备', String(info.onlineDevices)],
          ['👑 会员状态', info.vipStatus],
          ['🛡️ 封禁状态', info.banStatus]
        ]
      });
    } catch (e) {
      showToast('🚫 ' + (e.message || '请先登录!'));
    } finally {
      setBusy(false);
    }
  };

  const doClearDevices = async () => {
    setBusy(true);
    showToast('正在清除在线设备...');
    try {
      const msg = await dahuilangClient.clearDevices(source);
      showToast('📴 ' + msg);
      await doCheckLogin();
    } catch (e) {
      showToast('🚫 ' + (e.message || '清除失败'));
      setBusy(false);
    }
  };

  const doUpdateSource = async () => {
    setBusy(true);
    showToast('❇️ 正在获取最新大灰狼书源...');
    try {
      const text = await downloadSourceText(DAHUILANG_DEFAULT_SOURCE_URL, {maxBytes: 16 * 1024 * 1024, allowPartial: true});
      const preview = previewImportSources(text, [source]);
      const latest = preview.items[0]?.source;
      if (!latest) throw new Error('未解析到有效书源');
      if (onUpdateSource) onUpdateSource(latest);
      showToast(`✅ 已更新至 ${latest.bookSourceName}`);
    } catch (e) {
      showToast('❌ 更新失败：' + (e.message || String(e)));
    } finally {
      setBusy(false);
    }
  };

  const doCheckCurrentServer = async () => {
    setBusy(true);
    showToast(`♻️ 正在检测：${cfg.server}`);
    try {
      const res = await dahuilangClient.checkHealth(source);
      const badge = res.grade === 'excellent'
        ? '💖【网络环境优良】'
        : res.grade === 'fair'
          ? '💛【网络环境一般】'
          : '💔【访问异常提示】';
      const advice = res.grade === 'excellent'
        ? '延迟低，推荐使用此接口，请继续保持状态'
        : res.grade === 'fair'
          ? '延迟偏高，可正常阅读或尝试切换更快线路'
          : '当前接口响应超时或不可用，建议切换其他服务器';
      setInfoDialog({
        title: badge,
        rows: [
          ['🌐 当前线路', `${dahuilangLineLabel(res.server)} (${res.server})`],
          ['⚡ 解析时间', res.latencySec],
          ['📡 状态评估', advice]
        ]
      });
    } finally {
      setBusy(false);
    }
  };

  const doShowConfigSummary = () => {
    setInfoDialog({
      title: '✨ 当前配置',
      rows: [
        ['服务器', cfg.server],
        ['访问模式', '云端'],
        ['阅读模式', cfg.contentType],
        ['本章说', cfg.enableChapterSay ? '✅ 开启' : '关闭'],
        ['书源选择', cfg.platform],
        ['段评显示', cfg.enableReviews ? '✅ 开启' : '关闭'],
        ['强制搜索', cfg.forceSearchAll ? '✅ 开启' : '关闭'],
        ['同步书架', cfg.syncBookshelf ? '✅ 开启' : '关闭'],
        ['完整简介', cfg.fullIntro ? '✅ 开启' : '关闭'],
        ['自动选线', raw.autoRoute === false ? '关闭' : '✅ 开启']
      ]
    });
  };

  const doClearSettings = () => {
    resetDahuilangRouteCache(source.bookSourceUrl);
    onConfig({
      server: servers[0],
      platform: '全部',
      customSources: '',
      customServer: '',
      contentType: '小说',
      enableReviews: true,
      enableChapterSay: true,
      syncBookshelf: false,
      fullIntro: true,
      showImages: true,
      forceSearchAll: false,
      autoRoute: true,
      commentColor: '#A7A7A7',
      fanqieToken: ''
    });
    setCustomSources('');
    setCustomServer('');
    setCommentColor('');
    setFanqieToken('');
    showToast('⛔️ 已清空并恢复默认设置');
  };

  const doMeasureAllServers = async () => {
    setBusy(true);
    showToast('⚡ 正在批量测速全部线路...');
    try {
      resetDahuilangRouteCache(source.bookSourceUrl);
      const rows = await measureDahuilangRoutes(source, {force: true});
      const map = {};
      rows.forEach(r => { map[r.server] = r.available ? `${r.latency}ms` : '不可用'; });
      setRouteLatencies(map);
      const best = rows.find(r => r.available);
      if (best) {
        onConfig({...raw, server: best.server, autoRoute: true});
        showToast(`⚡ 已切到最快线路 ${dahuilangLineLabel(best.server)} (${best.latency}ms)`);
      } else {
        showToast('暂无可用 HTTPS 线路');
      }
    } catch (e) {
      showToast('测速失败：' + (e.message || String(e)));
    } finally {
      setBusy(false);
    }
  };

  const doViewHeader = async () => {
    setMenuOpen(false);
    const session = await readDahuilangSession(source);
    if (!session?.token) {
      showToast('当前线路尚未保存登录头');
      return;
    }
    const maskedToken = session.token.length > 8 ? `${session.token.slice(0, 4)}***${session.token.slice(-4)}` : '***';
    setInfoDialog({
      title: '当前登录头',
      rows: [
        ['线路', session.server || cfg.server],
        ['qttoken', maskedToken],
        ['deviceId', session.deviceId || '未知']
      ]
    });
  };

  const doDeleteHeader = async () => {
    setMenuOpen(false);
    await doLogout();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <SafeScreen style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.topBar}>
            <Pressable onPress={onClose} style={s.topBtn}>
              <Text style={s.topBtnText}>关闭</Text>
            </Pressable>
            <Text numberOfLines={1} style={s.topTitle}>登录 · {source.bookSourceName}</Text>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
              <Pressable onPress={() => setMenuOpen(v => !v)} style={s.moreCircle}>
                <Text style={{color: '#fff', fontSize: 15}}>⋯</Text>
              </Pressable>
              <Pressable onPress={() => { if (applyFormInputs(false)) onClose(); }} style={s.topBtn}>
                <Text style={s.topBtnText}>确认</Text>
              </Pressable>
            </View>
          </View>

          {menuOpen && (
            <View style={s.dropdownMenu}>
              <Pressable onPress={doViewHeader} style={s.menuItem}>
                <Text style={s.menuItemText}>查看登录头</Text>
                <Text style={s.menuItemIcon}>📋</Text>
              </Pressable>
              <Pressable onPress={doDeleteHeader} style={[s.menuItem, {borderBottomWidth: 0}]}>
                <Text style={[s.menuItemText, {color: '#F87171'}]}>删除登录头</Text>
                <Text style={s.menuItemIcon}>🗑</Text>
              </Pressable>
            </View>
          )}

          <ScrollView contentContainerStyle={s.scrollBody} keyboardShouldPersistTaps="handled">
            <View style={s.currentRouteStrip}>
              <Text numberOfLines={1} style={s.currentRouteText}>
                当前线路：{dahuilangLineLabel(cfg.server)} · {cfg.server}
              </Text>
              {busy && <ActivityIndicator size="small" color="#34D399" />}
            </View>

            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="邮箱"
              placeholderTextColor="#9CA3AF"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.darkInput}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="密码"
              placeholderTextColor="#9CA3AF"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              style={s.darkInput}
            />

            <View style={s.btnRow}>
              <PillButton emoji="💙" label={busy ? '登录中…' : '登录书源'} onPress={doLogin} disabled={busy} />
              <PillButton emoji="🔐" label="注册书源" onPress={() => openWebPage(cfg.server + '/register', '大灰狼小说注册')} />
            </View>

            {!!loginNotice?.text && (
              <View style={[
                s.noticeBanner,
                loginNotice.type === 'ok' ? s.noticeOk : loginNotice.type === 'err' ? s.noticeErr : s.noticeInfo
              ]}>
                <Text style={s.noticeText}>{loginNotice.text}</Text>
              </View>
            )}

            <View style={s.btnRow}>
              <PillButton emoji="🔚" label="退出登录" onPress={doLogout} disabled={busy} />
              <PillButton emoji="🏝" label="用户后台" onPress={doUserBackend} disabled={busy} />
            </View>

            <PillButton emoji="⚙️" label="书源设置中心" full accent onPress={() => setSettingsOpen(true)} />

            <View style={s.btnRow}>
              <PillButton emoji="🔮" label="检测登录" onPress={doCheckLogin} disabled={busy} />
              <PillButton emoji="☕" label="打赏享福利" onPress={() => openWebPage(cfg.server + '/coffee', '大灰狼小说会员开通')} />
            </View>

            <View style={s.btnRow}>
              <PillButton emoji="❇️" label="更新书源" onPress={doUpdateSource} disabled={busy} />
              <PillButton emoji="🍅" label="番茄登录" onPress={() => openWebPage('https://fanqienovel.com/', '登录')} />
            </View>

            <View style={s.btnRow}>
              <PillButton emoji="⛔️" label="清空设置" onPress={doClearSettings} />
              <PillButton emoji="✨" label="设置检测" onPress={doShowConfigSummary} />
            </View>

            <View style={s.btnRow}>
              <PillButton emoji="📌" label="永久发布页 📌" onPress={() => openWebPage(DAHUILANG_PUBLISH_URL, '首页')} />
              <PillButton emoji="🗑" label="清除设备" onPress={doClearDevices} disabled={busy} />
            </View>

            <View style={s.btnRow}>
              <PillButton emoji="🎚" label="切换服务器" onPress={() => setServerModalOpen(true)} />
              <PillButton emoji="♻️" label="检测当前服务器" onPress={doCheckCurrentServer} disabled={busy} />
            </View>

            <View style={s.btnRow}>
              <PillButton emoji="📐" label="使用教程" onPress={() => setTutorialOpen(true)} />
              <PillButton
                emoji="📡"
                label={cfg.legacyDiscover ? '发现页：旧版' : '发现页兼容'}
                onPress={() => {
                  const next = !cfg.legacyDiscover;
                  onConfig({...raw, legacyDiscover: next});
                  showToast(next ? '已切换为旧版发现页兼容模式' : '已切换为新版发现页模式');
                }}
              />
            </View>

            <TextInput
              value={customSources}
              onChangeText={setCustomSources}
              placeholder="自定义搜索源(多个用英文,分割)"
              placeholderTextColor="#9CA3AF"
              style={s.darkInput}
            />
            <TextInput
              value={customServer}
              onChangeText={setCustomServer}
              placeholder="自定义服务器(可不填)"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.darkInput}
            />
            <TextInput
              value={commentColor}
              onChangeText={setCommentColor}
              placeholder="自定义评论颜色(可不填，如 #A7A7A7)"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.darkInput}
            />
            <TextInput
              value={fanqieToken}
              onChangeText={setFanqieToken}
              placeholder="手动填写番茄token(可不填)"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.darkInput}
            />
          </ScrollView>

          {!!toast && (
            <View pointerEvents="none" style={s.toastWrap}>
              <View style={s.toastPill}>
                <Text style={s.toastText}>{toast}</Text>
              </View>
            </View>
          )}
        </View>

        <DahuilangSettingsCenter
          visible={settingsOpen}
          source={source}
          onConfig={onConfig}
          onClose={() => setSettingsOpen(false)}
        />

        <Modal visible={serverModalOpen} transparent animationType="fade" onRequestClose={() => setServerModalOpen(false)}>
          <View style={s.dialogBackdrop}>
            <View style={s.dialogCard}>
              <Text style={s.dialogTitle}>🎚 选择服务器线路</Text>
              <Text style={s.dialogSub}>点按即切换；点击下方“一键测速”自动选最快线路</Text>
              <ScrollView style={{maxHeight: 340}} contentContainerStyle={{gap: 8}}>
                {servers.map(sv => {
                  const active = sv === cfg.server;
                  const lat = routeLatencies[sv];
                  return (
                    <Pressable
                      key={sv}
                      onPress={() => {
                        resetDahuilangRouteCache(source.bookSourceUrl);
                        onConfig({...raw, server: sv});
                        setServerModalOpen(false);
                        showToast(`已切换到 ${dahuilangLineLabel(sv)}`);
                      }}
                      style={[s.serverOption, active && s.serverOptionActive]}
                    >
                      <View style={{flex: 1}}>
                        <Text style={[s.serverOptionTitle, active && {color: '#34D399'}]}>
                          {active ? '● ' : ''}{dahuilangLineLabel(sv)}
                        </Text>
                        <Text numberOfLines={1} style={s.serverOptionUrl}>{sv}</Text>
                      </View>
                      {!!lat && <Text style={{color: lat === '不可用' ? '#F87171' : '#34D399', fontSize: 12}}>{lat}</Text>}
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={s.btnRow}>
                <PillButton emoji="⚡" label="一键测速选最快" accent onPress={doMeasureAllServers} disabled={busy} />
                <PillButton emoji="✕" label="关闭" onPress={() => setServerModalOpen(false)} />
              </View>
            </View>
          </View>
        </Modal>

        <Modal visible={!!infoDialog} transparent animationType="fade" onRequestClose={() => setInfoDialog(null)}>
          <Pressable style={s.dialogBackdrop} onPress={() => setInfoDialog(null)}>
            <Pressable style={s.dialogCard} onPress={() => {}}>
              <Text style={s.dialogTitle}>{infoDialog?.title}</Text>
              <View style={{gap: 8}}>
                {(infoDialog?.rows || []).map(([k, v]) => (
                  <View key={k} style={s.infoRow}>
                    <Text style={s.infoKey}>{k}</Text>
                    <Text selectable style={s.infoVal}>{v}</Text>
                  </View>
                ))}
              </View>
              <Pressable onPress={() => setInfoDialog(null)} style={s.dialogCloseBtn}>
                <Text style={{color: '#fff', fontSize: 15, fontWeight: '600'}}>知道了</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal visible={tutorialOpen} animationType="slide" onRequestClose={() => setTutorialOpen(false)}>
          <SafeScreen style={{flex: 1, backgroundColor: '#F3F5F4'}}>
            <View style={[s.topBar, {backgroundColor: '#1E2321'}]}>
              <Pressable onPress={() => setTutorialOpen(false)} style={s.topBtn}>
                <Text style={s.topBtnText}>完成</Text>
              </Pressable>
              <Text style={s.topTitle}>大灰狼书源教程</Text>
              <View style={{width: 48}} />
            </View>
            <ScrollView contentContainerStyle={{padding: 18, gap: 16}}>
              <Text style={{fontSize: 24, fontWeight: '700', color: '#222', textAlign: 'center', marginVertical: 6}}>使用教程</Text>
              <View style={s.tutCard}>
                <Text style={s.tutHeading}>搜索功能</Text>
                <Text style={s.tutLine}>1) 基础搜索：在书源或搜索页直接输入书名，即可搜索当前所选来源的小说。</Text>
                <Text style={s.tutLine}>2) 进阶搜索：在“登录 → 书源设置中心”中选择指定模式或多个搜索来源，即可精准搜索指定平台。</Text>
                <Text style={s.tutLine}>3) 快捷搜索：使用特殊关键词进行搜索：</Text>
                <View style={s.tutCodeBox}>
                  <Text style={s.tutCode}>x:书名@来源（例如：x:十日终焉@番茄）</Text>
                  <Text style={s.tutCode}>t:书名@来源（例如：t:十日终焉@番茄）</Text>
                  <Text style={s.tutCode}>m:书名@来源（例如：m:十日终焉@番茄）</Text>
                  <Text style={s.tutCode}>d:书名@来源（例如：d:十日终焉@番茄）</Text>
                </View>
                <Text style={s.tutLine}>其中，x 表示小说（可省略），t 表示听书，m 表示漫画，d 表示短剧。冒号支持中文和英文。</Text>
              </View>
              <View style={s.tutCard}>
                <Text style={s.tutHeading}>发现页</Text>
                <Text style={s.tutLine}>在发现页顶部可以直接切换服务器线路、来源平台与男/女频，点击左上角齿轮随时打开本控制台。</Text>
              </View>
              <View style={s.tutCard}>
                <Text style={s.tutHeading}>多线路不断章</Text>
                <Text style={s.tutLine}>在官方 HTTPS 线路登录一次后，会话会自动同步到所有官方 HTTPS 线路；开启“自动选线”后，线路拥堵时自动切换最快可用线路。</Text>
              </View>
            </ScrollView>
          </SafeScreen>
        </Modal>

        <Modal visible={!!browser} animationType="slide" onRequestClose={() => setBrowser(null)}>
          <SafeScreen style={{flex: 1, backgroundColor: '#1E2321'}}>
            <View style={[s.topBar, {backgroundColor: '#1E2321'}]}>
              <Pressable onPress={() => setBrowser(null)} style={s.topBtn}>
                <Text style={s.topBtnText}>完成</Text>
              </Pressable>
              <Text numberOfLines={1} style={s.topTitle}>{browser?.title || '网页'}</Text>
              <View style={{width: 48}} />
            </View>
            {browser && Platform.OS !== 'web' && (
              <WebView
                source={{uri: browser.url, headers: browser.headers}}
                style={{flex: 1, backgroundColor: '#1E2321'}}
                startInLoadingState
                renderLoading={() => (
                  <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1E2321'}}>
                    <ActivityIndicator color="#34D399" />
                  </View>
                )}
              />
            )}
          </SafeScreen>
        </Modal>
      </SafeScreen>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {flex: 1, backgroundColor: '#DCE5D7'},
  sheet: {flex: 1, backgroundColor: '#DCE5D7'},
  topBar: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 14, backgroundColor: '#2B302E', gap: 8},
  topBtn: {paddingHorizontal: 6, paddingVertical: 4},
  topBtnText: {color: '#FFFFFF', fontSize: 16, fontWeight: '500'},
  topTitle: {flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '600', textAlign: 'center'},
  moreCircle: {width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: '#FFFFFF55', alignItems: 'center', justifyContent: 'center'},
  dropdownMenu: {position: 'absolute', top: 58, right: 56, zIndex: 50, width: 176, backgroundColor: '#252927', borderRadius: 14, borderWidth: 1, borderColor: '#3E4643', overflow: 'hidden', elevation: 8},
  menuItem: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: 1, borderColor: '#353C39'},
  menuItemText: {color: '#F3F4F6', fontSize: 14, fontWeight: '500'},
  menuItemIcon: {fontSize: 15},
  scrollBody: {padding: 16, paddingBottom: 90, gap: 12},
  currentRouteStrip: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: '#232826CC'},
  currentRouteText: {color: '#A7F3D0', fontSize: 12, flex: 1},
  darkInput: {backgroundColor: '#222725E8', color: '#FFFFFF', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, borderWidth: 1, borderColor: '#FFFFFF1A'},
  btnRow: {flexDirection: 'row', gap: 10},
  pillBtn: {flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#1E2321EB', borderRadius: 24, paddingVertical: 13, paddingHorizontal: 12, borderWidth: 1, borderColor: '#FFFFFF1A'},
  pillFull: {flex: 0, width: '100%'},
  pillAccent: {backgroundColor: '#1A2422F2', borderColor: '#38BDF855'},
  pillEmoji: {fontSize: 16},
  pillLabel: {color: '#60A5FA', fontSize: 14, fontWeight: '600'},
  toastWrap: {position: 'absolute', top: 66, left: 16, right: 16, alignItems: 'center', zIndex: 60},
  toastPill: {backgroundColor: '#161918F5', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 22, borderWidth: 1, borderColor: '#34D39955', maxWidth: '94%'},
  toastText: {color: '#FFFFFF', fontSize: 14, textAlign: 'center'},
  noticeBanner: {paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, borderWidth: 1},
  noticeOk: {backgroundColor: '#123326', borderColor: '#34D399'},
  noticeErr: {backgroundColor: '#3B1818', borderColor: '#F87171'},
  noticeInfo: {backgroundColor: '#1F2937', borderColor: '#60A5FA'},
  noticeText: {color: '#F3F4F6', fontSize: 13, lineHeight: 19, fontWeight: '600'},
  dialogBackdrop: {flex: 1, backgroundColor: '#00000088', justifyContent: 'center', padding: 20},
  dialogCard: {backgroundColor: '#1B201EF5', borderRadius: 20, padding: 18, borderWidth: 1, borderColor: '#323B37', gap: 12},
  dialogTitle: {color: '#FFFFFF', fontSize: 17, fontWeight: '700', textAlign: 'center'},
  dialogSub: {color: '#9CA3AF', fontSize: 12, textAlign: 'center'},
  infoRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 12, backgroundColor: '#121615', borderRadius: 12, gap: 12},
  infoKey: {color: '#D1D5DB', fontSize: 13},
  infoVal: {color: '#34D399', fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right'},
  dialogCloseBtn: {backgroundColor: '#22B07D', borderRadius: 14, paddingVertical: 12, alignItems: 'center', marginTop: 4},
  serverOption: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#121615', borderWidth: 1, borderColor: '#2A332F'},
  serverOptionActive: {borderColor: '#22B07D', backgroundColor: '#132720'},
  serverOptionTitle: {color: '#FFFFFF', fontSize: 14, fontWeight: '600'},
  serverOptionUrl: {color: '#9CA3AF', fontSize: 12, marginTop: 2},
  tutCard: {backgroundColor: '#FFFFFF', borderRadius: 14, padding: 16, gap: 8, borderLeftWidth: 4, borderLeftColor: '#22B07D'},
  tutHeading: {fontSize: 18, fontWeight: '700', color: '#1F6A58'},
  tutLine: {fontSize: 14, color: '#334155', lineHeight: 22},
  tutCodeBox: {backgroundColor: '#F1F5F9', borderRadius: 10, padding: 12, gap: 4},
  tutCode: {fontSize: 13, color: '#0F172A'}
});

import {ThemeText as Text} from './Glass.jsx';
import React,{useEffect,useState} from 'react';
import {Alert,Platform,StyleSheet,Switch,View} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import {
  dahuilangClient,
  dahuilangConfig,
  dahuilangServers,
  dahuilangLineLabel,
  isOfficialDahuilangHttps,
  measureDahuilangRoutes,
  normalizeServerOrigin,
  resetDahuilangRouteCache
} from './dahuilang.mjs';
import {GlassSurface,GlassInput} from './Glass.jsx';

export const DAHUILANG_SESSION_KEY = 'qidu.dahuilang.session.v1';
export const DAHUILANG_SESSIONS_KEY = 'qidu.dahuilang.sessions.v2';

async function secureGet(key) {
  if (Platform.OS === 'web') {
    try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}

async function secureSet(key, value) {
  if (Platform.OS === 'web') {
    try { globalThis.localStorage?.setItem(key, value); } catch {}
    return;
  }
  return SecureStore.setItemAsync(key, value, {keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
}

async function secureDelete(key) {
  if (Platform.OS === 'web') {
    try { globalThis.localStorage?.removeItem(key); } catch {}
    return;
  }
  return SecureStore.deleteItemAsync(key);
}

let sessionMapCache = null;

export function clearDahuilangSessionMemoryCache() {
  sessionMapCache = null;
}

export async function readAllDahuilangSessions({force = false} = {}) {
  if (!force && sessionMapCache) return {...sessionMapCache};
  const map = {};
  try {
    const raw = await secureGet(DAHUILANG_SESSIONS_KEY);
    const parsed = JSON.parse(raw || '{}');
    if (parsed && typeof parsed === 'object') Object.assign(map, parsed);
  } catch {}
  try {
    const legacy = await secureGet(DAHUILANG_SESSION_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (parsed?.server && parsed?.token && !map[parsed.server]) map[parsed.server] = parsed;
    }
  } catch {}
  sessionMapCache = map;
  return {...map};
}

export async function readDahuilangSession(source) {
  const map = await readAllDahuilangSessions();
  const targetServer = source?.dahuilang?.server;
  if (targetServer && map[targetServer]?.token) return map[targetServer];
  const entries = Object.values(map).filter(x => x?.token);
  if (entries.length === 1 && (!targetServer || entries[0].server === targetServer)) return entries[0];
  return targetServer ? (map[targetServer] || null) : (entries[0] || null);
}

async function deviceId() {
  if (Platform.OS === 'android') { const id = Application.getAndroidId(); if (id) return id; }
  if (Platform.OS === 'ios') { const id = await Application.getIosIdForVendorAsync(); if (id) return id; }
  const key = 'qidu.device.v1';
  let id = await secureGet(key);
  if (!id) {
    id = Platform.OS === 'web' && globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Crypto.randomUUID();
    await secureSet(key, id);
  }
  return id;
}

const Tap = ({children, onPress, disabled, active}) => (
  <GlassSurface
    disabled={disabled}
    onPress={onPress}
    dark={active}
    style={[s.tap, active && s.tapActive, disabled && {opacity: .4}]}
  >
    <Text style={{color: active ? '#fff' : '#2B6E60', fontSize: 13}}>{children}</Text>
  </GlassSurface>
);

const PLATFORMS = ['全部', '番茄', '七猫', '书旗', 'QQ阅读', '起点'];

export default function DahuilangAccount({source, onConfig}) {
  const servers = dahuilangServers(source);
  let config;
  try { config = {...source.dahuilang, ...dahuilangConfig(source)}; }
  catch { config = {...source.dahuilang, server: servers[0], platform: '全部'}; }

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [platform, setPlatform] = useState(config.platform || '全部');
  const [customServer, setCustomServer] = useState(config.customServer || '');
  const [syncHttps, setSyncHttps] = useState(true);
  const [sessions, setSessions] = useState({});
  const [latencies, setLatencies] = useState({});
  const [busy, setBusy] = useState(false);

  const logged = !!sessions[config.server]?.token;
  const loggedHttpsCount = servers.filter(sv => isOfficialDahuilangHttps(sv) && sessions[sv]?.token).length;

  useEffect(() => {
    setPlatform(config.platform || '全部');
  }, [config.platform]);

  useEffect(() => {
    setCustomServer(config.customServer || '');
  }, [config.customServer]);

  const refreshSessions = async () => {
    try {
      const all = await readAllDahuilangSessions();
      setSessions(all);
    } catch {
      setSessions({});
    }
  };

  useEffect(() => {
    let active = true;
    readAllDahuilangSessions()
      .then(all => { if (active) setSessions(all); })
      .catch(() => { if (active) setSessions({}); });
    return () => { active = false; };
  }, [config.server, config.sessionVersion]);

  const performLogin = async () => {
    setBusy(true);
    try {
      const session = await dahuilangClient.login({...source, dahuilang: config}, email, password, await deviceId());
      await secureSet(DAHUILANG_SESSION_KEY, JSON.stringify(session));
      const all = await readAllDahuilangSessions();
      all[session.server] = session;
      let syncedCount = 1;
      if (syncHttps && isOfficialDahuilangHttps(session.server)) {
        for (const sv of servers) {
          if (isOfficialDahuilangHttps(sv) && sv !== session.server) {
            all[sv] = {token: session.token, deviceId: session.deviceId, server: sv};
            syncedCount++;
          }
        }
      }
      await secureSet(DAHUILANG_SESSIONS_KEY, JSON.stringify(all));
      sessionMapCache = {...all};
      setSessions(all);
      onConfig({...config, sessionVersion: Date.now()});
      Alert.alert(
        '登录成功',
        syncedCount > 1
          ? `会话已保存，并已自动同步到 ${syncedCount} 条官方 HTTPS 线路；切线看正文无需重复登录。`
          : '会话已保存到本机安全存储。搜索和正文访问权限仍由大灰狼服务验证。'
      );
    } catch (e) {
      Alert.alert('登录失败', e.message || '请稍后重试');
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const login = () => {
    if (config.server.startsWith('http:')) {
      Alert.alert(
        'HTTP 线路登录',
        '此线路使用明文 HTTP，账号密码和会话的传输不加密。建议优先选择上方 HTTPS 线路。是否仍登录所选 HTTP 线路？',
        [{text: '取消', style: 'cancel'}, {text: '继续登录', onPress: performLogin}]
      );
    } else {
      performLogin();
    }
  };

  const runSpeedTest = async () => {
    setBusy(true);
    try {
      resetDahuilangRouteCache(source.bookSourceUrl);
      const rows = await measureDahuilangRoutes(source, {force: true});
      const nextLat = {};
      rows.forEach(r => { nextLat[r.server] = r.available ? `${r.latency}ms` : '不可用'; });
      setLatencies(nextLat);
      const best = rows.find(r => r.available);
      if (best) onConfig({...config, server: best.server, autoRoute: true});
      Alert.alert(
        '线路测速完成',
        (best ? `已自动切换到最快线路：${dahuilangLineLabel(best.server)}（${best.latency}ms）\n\n` : '暂无可用线路：\n\n')
          + rows.map(r => `${dahuilangLineLabel(r.server)}：${r.available ? r.latency + 'ms' : '不可用'}`).join('\n')
      );
    } catch (e) {
      Alert.alert('测速失败', e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveCustomServer = () => {
    const trimmed = customServer.trim();
    if (!trimmed) {
      const nextServers = dahuilangServers({...source, dahuilang: {...config, customServer: ''}});
      const nextServer = nextServers.includes(config.server) ? config.server : nextServers[0];
      resetDahuilangRouteCache(source.bookSourceUrl);
      onConfig({...config, customServer: '', server: nextServer});
      Alert.alert('已清除自定义服务器', '已恢复使用书源声明线路');
      return;
    }
    const origin = normalizeServerOrigin(trimmed);
    if (!origin) {
      Alert.alert('地址格式不正确', '请输入完整的 http:// 或 https:// 服务器地址，不能包含账号密码');
      return;
    }
    resetDahuilangRouteCache(source.bookSourceUrl);
    onConfig({...config, customServer: origin, server: origin});
    Alert.alert('已切换自定义服务器', origin);
  };

  const selectServer = server => {
    resetDahuilangRouteCache(source.bookSourceUrl);
    onConfig({...config, server});
  };

  const logout = async () => {
    try {
      await secureDelete(DAHUILANG_SESSION_KEY);
      await secureDelete(DAHUILANG_SESSIONS_KEY);
      sessionMapCache = {};
      setSessions({});
      onConfig({...config, sessionVersion: Date.now()});
      Alert.alert('已清除登录', '本机保存的大灰狼会话已全部清除');
    } catch (e) {
      Alert.alert('退出失败', e.message || String(e));
    }
  };

  const selectPlatform = next => {
    const clean = (next || '').trim() || '全部';
    setPlatform(clean);
    onConfig({...config, platform: clean});
  };

  return (
    <View style={{gap: 16}}>
      <GlassSurface style={s.card}>
        <Text style={s.title}>大灰狼账号与服务器</Text>
        <Text style={s.detail}>当前书源：{source.bookSourceName}</Text>
        <View style={s.statusBox}>
          <Text style={[s.statusText, {color: logged ? '#1F6A58' : '#9B5D2E'}]}>
            {logged ? '● 当前线路已登录' : '○ 当前线路未登录'} · {dahuilangLineLabel(config.server)}
          </Text>
          <Text style={s.detail}>
            {config.server}
            {loggedHttpsCount > 0 ? `\n已在本机登录 ${loggedHttpsCount} 条官方 HTTPS 线路` : ''}
          </Text>
        </View>
        <View style={s.row}>
          <Tap disabled={busy} active onPress={runSpeedTest}>{busy ? '测速中…' : '⚡ 一键测速选最快'}</Tap>
          <Tap
            disabled={busy}
            active={config.autoRoute !== false}
            onPress={() => onConfig({...config, autoRoute: config.autoRoute === false})}
          >
            {config.autoRoute === false ? '自动选线：关' : '自动选线：开'}
          </Tap>
        </View>
      </GlassSurface>

      <GlassSurface style={s.card}>
        <Text style={s.label}>选择服务器线路</Text>
        <Text style={s.detail}>带 ✓ 表示该线路已有本机登录会话；优先推荐 HTTPS 线路，iOS 17 以下不支持 HTTP IP 线路。</Text>
        <View style={s.row}>
          {servers.map(server => {
            const disabled = busy || (Platform.OS === 'ios' && parseInt(Platform.Version, 10) < 17 && server.startsWith('http:'));
            const selected = config.server === server;
            const hasSession = !!sessions[server]?.token;
            const lat = latencies[server];
            return (
              <Tap key={server} disabled={disabled} active={selected} onPress={() => selectServer(server)}>
                {selected ? '● ' : ''}{dahuilangLineLabel(server)}{hasSession ? ' ✓' : ''}{lat ? ` · ${lat}` : ''}
              </Tap>
            );
          })}
        </View>
        <Text style={s.label}>自定义服务器（可选）</Text>
        <GlassInput
          style={s.input}
          value={customServer}
          onChangeText={setCustomServer}
          placeholder="例如 https://v5.langge.uk（留空可清除）"
          placeholderTextColor="#657E81"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        <Tap disabled={busy} onPress={saveCustomServer}>保存自定义服务器</Tap>
      </GlassSurface>

      <GlassSurface style={s.card}>
        <Text style={s.label}>账号登录</Text>
        <Text style={s.detail}>密码仅发送到所选服务器，不保存在书架或备份文件中。</Text>
        <GlassInput
          style={s.input}
          value={email}
          onChangeText={setEmail}
          placeholder="大灰狼账号邮箱"
          placeholderTextColor="#657E81"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        <GlassInput
          style={s.input}
          value={password}
          onChangeText={setPassword}
          placeholder="账号密码"
          placeholderTextColor="#657E81"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        <View style={s.switchRow}>
          <Text style={{flex: 1, color: '#395A5E', fontSize: 13, lineHeight: 20}}>
            登录成功后自动同步到全部官方 HTTPS 线路（切线不断章；不含明文 HTTP）
          </Text>
          <Switch value={syncHttps} onValueChange={setSyncHttps} />
        </View>
        <View style={s.row}>
          <Tap disabled={busy || !email.trim() || !password} active onPress={login}>
            {busy ? '正在登录…' : '登录当前线路'}
          </Tap>
          <Tap disabled={busy} onPress={logout}>清除本机登录</Tap>
        </View>
      </GlassSurface>

      <GlassSurface style={s.card}>
        <Text style={s.label}>搜索来源平台</Text>
        <View style={s.row}>
          {PLATFORMS.map(item => (
            <Tap key={item} active={platform === item} onPress={() => selectPlatform(item)}>{item}</Tap>
          ))}
        </View>
        <GlassInput
          style={s.input}
          value={platform}
          onChangeText={setPlatform}
          placeholder="或输入其他平台名称"
          placeholderTextColor="#657E81"
        />
        <Tap onPress={() => { selectPlatform(platform); Alert.alert('已保存', '当前搜索来源：' + ((platform || '').trim() || '全部')); }}>
          保存自定义平台
        </Tap>
        <Text style={s.detail}>支持文字小说搜索、发现推荐与书源段评；请勿将账号密码发到聊天中。</Text>
      </GlassSurface>
    </View>
  );
}

const s = StyleSheet.create({
  card: {padding: 18, borderRadius: 22, backgroundColor: 'transparent', gap: 12},
  title: {color: '#203B42', fontSize: 18, fontWeight: '600'},
  detail: {color: '#536F74', fontSize: 13, lineHeight: 21},
  label: {color: '#294A50', fontSize: 15, fontWeight: '600'},
  statusBox: {padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF66', gap: 4},
  statusText: {fontSize: 14, fontWeight: '600'},
  switchRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
  input: {backgroundColor: 'transparent', color: '#203B42', padding: 14, borderRadius: 14, fontSize: 15},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  tap: {alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: 'transparent'},
  tapActive: {backgroundColor: '#2A6A60'}
});

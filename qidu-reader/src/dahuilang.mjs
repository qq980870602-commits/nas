import {rankRoutes,routeFailure} from './route-health.mjs';
import {extractComicImages,parseReviewContent,reviewAddress} from './paragraphs.mjs';
import {parseDocument} from 'htmlparser2';
import {textContent} from 'domutils';

export const DAHUILANG_DEFAULT_SOURCE_URL = 'https://sy.langge.uk/api/download/安卓阅读app-大灰狼融合5.0(vip完全版).json';
export const DAHUILANG_PUBLISH_URL = 'http://svip.langge.uk';

export const DAHUILANG_SEARCH_SOURCES = [
  '全部', '番茄', '七猫', '书旗', '69书吧', '百度', '得间', '塔读',
  'QQ', 'QQ阅读', '猫眼', '搜书神器', '得奇', '伪69', '笔下电子书', '小米',
  '顶点', '幻梦轻小说', '江湖', '知乎', '久久小说', '追书人', '52书库', '腐小说',
  '完本小说', '福书网', '疾风小说', '小说超人', '腐霸', '阅友小说', '星空小说', '听小说',
  '夜读小说', '小姐姐', '冷冷文学', '万相书城', '独步小说', '建雄谷', '书斋阁', '全本同人',
  'vip', 'svip', '超全专题小说'
];

export function normalizeServerOrigin(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const u = new URL(input.trim());
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function isOfficialDahuilangHttps(server) {
  try {
    const u = new URL(server);
    return u.protocol === 'https:' && (u.hostname === 'langge.uk' || u.hostname.endsWith('.langge.uk'));
  } catch {
    return false;
  }
}

// Native adapter for the published Dahuilang 5.x protocol family; never evaluate source scripts.
export function isDahuilang(source) {
  return source?.bookSourceUrl === '大灰狼融合VIP5.0'
    && /大灰狼聚合\s*5\.\d+(?:\.\d+)?/.test(source.bookSourceName || '')
    && dahuilangServers(source).length > 0;
}

export function dahuilangServers(source) {
  const declaration = /\b(?:var|let|const)\s+host\s*=\s*\[([\s\S]*?)\]/.exec(source?.jsLib || '');
  const servers = [...new Set([...(declaration?.[1] || '').matchAll(/['"](https?:\/\/[^'"\s]+)['"]/g)].map(m => {
    try {
      const u = new URL(m[1]);
      return !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash ? u.origin : null;
    } catch {
      return null;
    }
  }).filter(Boolean))];
  if (servers.some(value => new URL(value).hostname.endsWith('.langge.uk')) && !servers.includes('https://v1.langge.uk')) {
    servers.push('https://v1.langge.uk');
  }
  const custom = normalizeServerOrigin(source?.dahuilang?.customServer);
  if (custom && !servers.includes(custom)) servers.unshift(custom);
  return servers;
}

export function dahuilangLineLabel(server) {
  const u = new URL(server);
  if (u.hostname === '219.154.201.122') return 'VIP1 · 国内';
  const m = /^v(\d+)\.langge\.uk$/.exec(u.hostname);
  if (m) return 'VIP' + ({1: 2, 2: 3}[m[1]] || m[1]);
  return u.host;
}

export function dahuilangConfig(source) {
  if (!isDahuilang(source)) throw new Error('专用适配仅支持大灰狼聚合 5.x 协议；其他版本需要重新核对规则');
  const servers = dahuilangServers(source);
  const server = source.dahuilang?.server || servers[0];
  if (!server || !servers.includes(server)) throw new Error('请从这份书源、发布页或已保存的自定义服务器中选择线路');
  const d = source.dahuilang || {};
  return {
    server,
    platform: (d.customSources || d.platform || '全部').trim() || '全部',
    contentType: d.contentType || '小说',
    forceSearchAll: !!d.forceSearchAll,
    enableReviews: d.enableReviews !== false,
    enableChapterSay: d.enableChapterSay !== false,
    syncBookshelf: !!d.syncBookshelf,
    fullIntro: d.fullIntro !== false,
    showImages: d.showImages !== false,
    shuqiTone: d.shuqiTone || 'multi_role',
    fanqieTone: d.fanqieTone || '默认音色',
    bubbleStyle: d.bubbleStyle || '0',
    commentColor: d.commentColor || '#A7A7A7',
    legacyDiscover: !!d.legacyDiscover
  };
}

export function formatDahuilangVip(res) {
  const vipEndTime = Number(res?.vip_end_time || 0);
  if (!vipEndTime) return '您尚未开通VIP';
  const d = new Date(vipEndTime * 1000);
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const days = Math.ceil((vipEndTime - nowSec) / 86400);
  const tier = Number(res?.vip_level) === 1 ? 'VIP' : 'SVIP';
  if (nowSec > vipEndTime) return `${tier} (已过期)`;
  if (days <= 7) return `${tier} 剩余${days}天`;
  if (vipEndTime < 1912946812) return `${tier} (${dateStr})`;
  return `${tier} (永久)`;
}

export function parseDahuilangSearchQuery(keyword, defaultPlatform = '全部', defaultTab = '小说') {
  let title = String(keyword || '');
  let tab = defaultTab || '小说';
  let platform = defaultPlatform || '全部';

  const prefix = /^([xtmd])[:：]([\s\S]+)$/i.exec(title.trim());
  if (prefix) {
    tab = ({x: '小说', t: '听书', m: '漫画', d: '短剧'})[prefix[1].toLowerCase()] || tab;
    title = prefix[2].trim();
  }
  const atIdx = title.lastIndexOf('@');
  if (atIdx > 0 && atIdx < title.length - 1) {
    platform = title.slice(atIdx + 1).trim() || platform;
    title = title.slice(0, atIdx).trim();
  }
  return {title, tab, platform};
}

function formatTs(sec) {
  if (!sec) return '暂无记录';
  const d = new Date(Number(sec) * 1000);
  if (Number.isNaN(d.getTime())) return '暂无记录';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function plainText(content) {
  return textContent(parseDocument(content.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?\s*>|<\/p\s*>|<\/div\s*>/gi, '\n'))).trim();
}

function requireId(value, label) {
  if (value === undefined || value === null || String(value) === '') throw new Error('书源响应缺少' + label);
  return String(value);
}

function mapBooks(items, fallbackTab = '小说') {
  return items.filter(x => x && x.book_id !== undefined && x.book_name && (!x.tab || x.tab === '小说' || x.tab === '漫画')).map(x => {
    const resolvedTab = x.tab === '漫画' || (!x.tab && fallbackTab === '漫画') ? '漫画' : '小说';
    const metadata = {book_id: requireId(x.book_id, '书籍 ID'), source: requireId(x.source, '来源平台'), tab: resolvedTab, url: x.toc_url || ''};
    let coverUrl = '';
    try {
      const url = new URL(x.thumb_url);
      if (url.protocol === 'https:' && !url.username && !url.password) coverUrl = url.href;
    } catch {}
    return {
      title: String(x.book_name).replace(/（别名：.*?）/g, ''),
      author: String(x.author || ''),
      intro: plainText(String(x.abstract || '')),
      coverUrl,
      category: String(x.category || x.tags || (resolvedTab === '漫画' ? '漫画' : '')),
      wordCount: String(x.word_number ?? ''),
      status: String(x.status || ''),
      updatedAt: String(x.last_chapter_update_time || ''),
      latestChapter: String(x.last_chapter_title || ''),
      contentType: resolvedTab === '漫画' ? 'comic' : 'novel',
      url: 'dahuilang:' + encodeURIComponent(JSON.stringify(metadata)),
      dahuilang: metadata
    };
  });
}

function discoveryAddress(source, input, page = 1) {
  if (!Number.isInteger(page) || page < 1) throw new Error('页码必须为正整数');
  const {server} = dahuilangConfig(source);
  const url = new URL(String(input).replace(/\{\{page\}\}/g, String(page)), server);
  const tab = url.searchParams.get('tab');
  if (url.origin !== server || url.pathname !== '/get_discover' || url.username || url.password || url.hash || !['小说', '漫画'].includes(tab)) {
    throw new Error('暂不支持此发现入口，仅接受当前线路的小说或漫画推荐地址');
  }
  url.searchParams.set('page', String(page));
  return url;
}

export function createDahuilangClient({fetcher = (...args) => fetch(...args), sessionProvider = async () => null, timeout = 10000} = {}) {
  async function request(source, path, {method = 'GET', query, body, session, publicRequest = false, allowAnonymous = false, form = false, rawResult = false} = {}) {
    const {server} = dahuilangConfig(source);
    if (!publicRequest) {
      session = session || await sessionProvider(source);
      if (!session?.token || !session.deviceId) {
        if (!allowAnonymous) throw new Error('请先在“账号与线路”中登录当前大灰狼线路');
        session = null;
      } else {
        if (session.server !== server) throw new Error('请先在“账号与线路”中登录当前大灰狼线路');
        if (/[\r\n;]/.test(session.token + session.deviceId)) throw new Error('会话格式无效，请重新登录');
      }
    }
    const url = new URL(path, server);
    if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    const headers = {Accept: 'application/json'};
    if (session && !publicRequest) headers.Cookie = `qttoken=${session.token}; deviceId=${session.deviceId}`;
    if (body !== undefined) headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json';
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetcher(url.href, {
        method,
        headers,
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
        body: body === undefined ? undefined : form ? new URLSearchParams(body).toString() : JSON.stringify(body)
      });
      if (!response.ok) {
        throw new Error(response.status === 401 || response.status === 403 ? '登录已失效或当前账号没有访问权限，请在应用中重新登录' : '大灰狼请求失败 HTTP ' + response.status);
      }
      let result;
      try { result = JSON.parse(await response.text()); } catch { throw new Error('大灰狼线路返回的不是 JSON，可能需要重新登录或更换线路'); }
      if (!result || typeof result !== 'object') throw new Error('大灰狼响应格式无效');
      if (!rawResult && result.code !== undefined && Number(result.code) !== 0) throw new Error(String(result.msg || '大灰狼拒绝了本次请求'));
      return result;
    } catch (e) {
      if (controller.signal.aborted) throw new Error('大灰狼请求超时，请重试或更换线路后登录');
      if (e instanceof TypeError) throw new Error('无法连接大灰狼线路，请检查网络或更换线路后登录');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    async userInfo(source) {
      const res = await request(source, '/user_api', {method: 'POST', rawResult: true});
      if (res.id === undefined) throw new Error(String(res.msg || '未检测到有效登录状态，请先登录'));
      let devices = 0;
      try { devices = Object.keys(JSON.parse(res.device)).length; }
      catch { devices = res.device ? 1 : 0; }
      const todayKey = formatTs(Math.floor(Date.now() / 1000)).slice(0, 10);
      const lastReadStr = formatTs(res.last_read_time);
      const todayRead = lastReadStr.slice(0, 10) === todayKey ? Number(res.day_read_count || 0) : 0;
      const email = String(res.email || '');
      const userKey = String(res.user_key || '');
      return {
        raw: res,
        nickname: String(res.nickname || '未设置'),
        email,
        maskedEmail: email.replace(/(.{3}).*?@/, '$1***@'),
        maskedKey: userKey.length > 8 ? `${userKey.slice(0, 4)}***${userKey.slice(-4)}` : userKey,
        registerTime: formatTs(res.register_time),
        todayRead,
        totalRead: Number(res.all_read_count ?? res.read_count ?? res.total_read_count ?? 0),
        lastReadTime: lastReadStr,
        onlineDevices: devices,
        vipStatus: formatDahuilangVip(res),
        banStatus: Number(res.status ?? 0) === 0 || res.ban === 0 || !res.is_banned ? '正常' : '异常'
      };
    },
    async clearDevices(source) {
      const res = await request(source, '/clear', {method: 'POST', rawResult: true});
      if (res.code !== undefined && Number(res.code) !== 0) throw new Error(String(res.msg || '清除设备失败'));
      return String(res.msg || '设备清除成功');
    },
    async handoffUrl(source) {
      const {server} = dahuilangConfig(source);
      const session = await sessionProvider(source);
      if (!session?.token || !session.deviceId || session.server !== server) throw new Error('请先登录当前大灰狼线路');
      const res = await request(source, '/source_login_handoff', {
        method: 'POST',
        publicRequest: true,
        body: {qttoken: session.token, deviceId: session.deviceId}
      });
      if (!res.handoff) throw new Error(String(res.msg || '获取后台免登链接失败'));
      return `${server}/source_login_handoff?code=${encodeURIComponent(res.handoff)}`;
    },
    async checkHealth(source, probeTimeout = 4000) {
      const {server} = dahuilangConfig(source);
      const start = Date.now();
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), probeTimeout);
      try {
        const resp = await fetcher(new URL('/health', server).href, {
          method: 'GET',
          headers: {Accept: 'application/json'},
          credentials: 'omit',
          signal: controller.signal
        });
        const latencyMs = Math.max(1, Date.now() - start);
        let res = {};
        try { res = JSON.parse(await resp.text()); } catch {}
        const healthy = resp.ok && (res.status === 'healthy' || res.code === 0);
        const grade = !healthy || latencyMs > 5000 ? 'bad' : latencyMs < 1000 ? 'excellent' : latencyMs < 2000 ? 'fair' : 'slow';
        return {server, ok: healthy, latencyMs, latencySec: (latencyMs / 1000).toFixed(3) + 's', grade};
      } catch (e) {
        const latencyMs = Math.max(1, Date.now() - start);
        return {server, ok: false, latencyMs, latencySec: (latencyMs / 1000).toFixed(3) + 's', grade: 'bad', error: e.message || String(e)};
      } finally {
        clearTimeout(timer);
      }
    },
    async bookInfo(source, book) {
      let meta = book.dahuilang || book.chapters?.[0]?.dahuilang;
      if (!meta) {
        const url = book.url || book.originUrl || '';
        if (url.startsWith('dahuilang:')) {
          try { meta = JSON.parse(decodeURIComponent(url.slice(10))); } catch {}
        }
      }
      if (!meta?.book_id || !meta.source) throw new Error('旧书籍缺少详情标识，请重新搜索这本书');
      const effectiveTab = meta.tab === '漫画' ? '漫画' : '小说';
      const result = await request(source, '/detail', {
        method: 'POST',
        allowAnonymous: true,
        query: {book_id: meta.book_id, source: meta.source, tab: effectiveTab, variable: JSON.stringify({custom: ''})},
        body: {html: ''},
        form: true
      });
      if (!result.data || Array.isArray(result.data) || typeof result.data !== 'object') throw new Error('书籍详情响应不完整');
      const parsed = mapBooks([{...result.data, book_id: result.data.book_id ?? meta.book_id, book_name: result.data.book_name || book.title, source: result.data.source || meta.source, tab: result.data.tab || effectiveTab}], effectiveTab)[0];
      if (!parsed) throw new Error('书籍详情缺少名称或来源');
      return {...book, ...parsed, infoFetchedAt: Date.now()};
    },
    async login(source, email, password, deviceId) {
      if (!email.trim() || !password || !deviceId) throw new Error('请填写邮箱和密码');
      const result = await request(source, '/login_api', {method: 'POST', publicRequest: true, body: {register_email: email.trim(), password}});
      if (typeof result.key !== 'string' || !result.key || /[\r\n;]/.test(result.key)) throw new Error('登录响应缺少有效会话，请重试');
      return {token: result.key, deviceId, server: dahuilangConfig(source).server};
    },
    async search(source, keyword, page = 1) {
      const config = dahuilangConfig(source);
      const defaultTab = config.contentType === '漫画' ? '漫画' : '小说';
      const parsed = parseDahuilangSearchQuery(keyword, config.platform, defaultTab);
      const result = await request(source, '/search', {
        allowAnonymous: true,
        query: {
          title: parsed.title,
          tab: parsed.tab,
          source: parsed.platform,
          page,
          disabled_sources: config.forceSearchAll ? '1' : '0'
        }
      });
      if (!Array.isArray(result.data)) throw new Error('搜索响应缺少书籍列表');
      return mapBooks(result.data, parsed.tab);
    },
    async discoveryCategories(source, {platform, channel = '男频', tab} = {}) {
      const cfg = dahuilangConfig(source);
      platform = platform || cfg.platform;
      if (platform === '全部' || platform.includes(',')) platform = '番茄';
      const effectiveTab = (tab || cfg.contentType) === '漫画' ? '漫画' : '小说';
      if (!['男频', '女频'].includes(channel)) throw new Error('请选择男频或女频');
      const result = await request(source, '/discovestyle', {allowAnonymous: true, query: {source: platform, source_type: channel, tab: effectiveTab}});
      if (!Array.isArray(result.data)) throw new Error('发现响应缺少分类列表');
      const seen = new Set();
      let group = '推荐';
      const entries = [];
      for (const item of result.data) {
        if (!item || typeof item.title !== 'string') continue;
        if (!item.url) {
          if (/排行|分类|标签/.test(item.title)) group = plainText(item.title).replace(/[°・*.☆]/g, '').trim();
          continue;
        }
        try {
          const url = discoveryAddress(source, item.url);
          const identity = url.href;
          if (seen.has(identity)) continue;
          seen.add(identity);
          entries.push({title: plainText(item.title), url: item.url, group});
        } catch {}
      }
      return entries;
    },
    async discover(source, entry, page = 1) {
      const url = discoveryAddress(source, entry.url, page);
      const entryTab = url.searchParams.get('tab') === '漫画' ? '漫画' : '小说';
      const result = await request(source, url.pathname, {allowAnonymous: true, query: Object.fromEntries(url.searchParams)});
      if (!Array.isArray(result.data)) throw new Error('推荐响应缺少书籍列表');
      return mapBooks(result.data, entryTab);
    },
    async catalog(source, book) {
      const meta = book.dahuilang;
      if (!meta?.book_id || !meta.source) throw new Error('大灰狼书籍信息不完整，请重新搜索并添加');
      const effectiveTab = meta.tab === '漫画' ? '漫画' : '小说';
      const result = await request(source, '/catalog', {
        method: 'POST',
        allowAnonymous: true,
        query: {book_id: meta.book_id, source: meta.source, tab: effectiveTab, variable: JSON.stringify({custom: ''})},
        body: {html: ''},
        form: true
      });
      if (!Array.isArray(result.data)) throw new Error('目录响应缺少章节列表');
      const chapters = result.data.filter(x => x && x.source !== '卷' && x.item_id !== undefined && x.title).map(x => {
        const metadata = {...meta, tab: effectiveTab, item_id: requireId(x.item_id, '章节 ID'), title: String(x.title), source: x.source || meta.source, url: x.toc_url || ''};
        return {title: metadata.title, url: 'dahuilang:' + encodeURIComponent(JSON.stringify(metadata)), dahuilang: metadata, ...(effectiveTab === '漫画' ? {isComic: true} : {})};
      });
      if (!chapters.length) throw new Error('目录为空，可能是访问权限或平台返回异常');
      return chapters;
    },
    async communityPage(source, url) {
      const {server} = dahuilangConfig(source);
      let targetUrl = url;
      try {
        const parsed = new URL(String(url), server);
        const serverUrl = new URL(server);
        const knownOrigins = new Set(dahuilangServers(source).map(s => { try { return new URL(s).origin; } catch { return ''; } }).filter(Boolean));
        const sameLanggeFamily = /(?:^|\.)langge\.uk$/i.test(parsed.hostname) && /(?:^|\.)langge\.uk$/i.test(serverUrl.hostname);
        if (parsed.origin !== server && ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password && (knownOrigins.has(parsed.origin) || sameLanggeFamily)) {
          targetUrl = server + parsed.pathname + parsed.search;
        }
      } catch {}
      const uri = reviewAddress(targetUrl, server);
      const session = await sessionProvider(source);
      if (!session?.token || !session.deviceId || session.server !== server) throw Error('请先登录当前大灰狼线路');
      if (/[\r\n;]/.test(session.token + session.deviceId)) throw Error('会话格式无效，请重新登录');
      return {uri, headers: {Cookie: 'qttoken=' + session.token + '; deviceId=' + session.deviceId}};
    },
    async chapterData(source, chapter) {
      const meta = chapter.dahuilang;
      if (!meta?.item_id || !meta.source) throw Error('章节信息不完整，请重新加载书籍');
      const cfg = dahuilangConfig(source);
      const effectiveTab = meta.tab === '漫画' || chapter.isComic ? '漫画' : '小说';
      const result = await request(source, '/content', {
        method: 'POST',
        query: cfg.enableReviews && effectiveTab === '小说' ? {review: '1'} : undefined,
        body: {html: '', item_id: meta.item_id, source: meta.source, tab: effectiveTab, tone_id: '4', variable: JSON.stringify({custom: ''}), version: '4.11.5.1', app: '阅读神评表情', god: cfg.enableReviews && effectiveTab === '小说'}
      });
      const rawContent = result.content ?? result.data?.content ?? result.images ?? result.data?.images ?? (Array.isArray(result.data) ? result.data : undefined);
      if (effectiveTab === '漫画') {
        const images = extractComicImages(rawContent, cfg.server);
        if (images.length) {
          return {
            content: images.map((_, i) => `[漫画第 ${i + 1} 页]`).join('\n'),
            images,
            isComic: true,
            communityReviews: [],
            communityLoaded: true,
            communityVersion: 2,
            communityError: null
          };
        }
        if (typeof result.content === 'string' && result.content.trim()) {
          const parsedText = parseReviewContent(result.content, cfg.server, meta);
          if (parsedText.content && parsedText.content.length >= 60 && !/请先登录|会员|权限|vip|失败|错误/i.test(parsedText.content.slice(0, 40))) {
            return {...parsedText, isComic: false, images: [], communityVersion: 2, communityError: null};
          }
        }
        throw Error(String(result.msg || '未解析到漫画图片，请检查大灰狼登录/VIP权限或换其他漫画来源'));
      }
      if (typeof result.content !== 'string' || !result.content.trim()) throw Error(String(result.msg || '正文为空，请检查访问权限'));
      const parsed = parseReviewContent(result.content, cfg.server, meta);
      if (!parsed.content) {
        const fallbackImages = extractComicImages(result.content, cfg.server);
        if (fallbackImages.length) {
          return {
            content: fallbackImages.map((_, i) => `[漫画第 ${i + 1} 页]`).join('\n'),
            images: fallbackImages,
            isComic: true,
            communityReviews: [],
            communityLoaded: true,
            communityVersion: 2,
            communityError: null
          };
        }
        throw Error('本章节没有可显示的正文');
      }
      return {...parsed, communityVersion: 2, communityError: null};
    },
    async chapterText(source, chapter) {
      const meta = chapter.dahuilang;
      if (!meta?.item_id || !meta.source) throw new Error('章节信息不完整，请重新加载书籍');
      const effectiveTab = meta.tab === '漫画' || chapter.isComic ? '漫画' : '小说';
      const result = await request(source, '/content', {
        method: 'POST',
        body: {html: '', item_id: meta.item_id, source: meta.source, tab: effectiveTab, tone_id: '4', variable: JSON.stringify({custom: ''}), version: '4.11.5.1', app: '众阅', god: false}
      });
      if (typeof result.content !== 'string' || !result.content.trim()) throw new Error(String(result.msg || '正文为空，请检查登录及付费权限'));
      const content = plainText(result.content);
      if (!content) {
        const fallbackImages = extractComicImages(result.content, dahuilangConfig(source).server);
        if (fallbackImages.length) return fallbackImages.map((_, i) => `[漫画第 ${i + 1} 页]`).join('\n');
        throw new Error('本章节没有可显示的文字正文');
      }
      return content;
    }
  };
}

let sessionProvider = async () => null;
export function configureDahuilangSessionProvider(provider) { sessionProvider = provider; }
const rawClient = createDahuilangClient({sessionProvider: source => sessionProvider(source)});
let routeListener = () => {};
export function configureDahuilangRouteListener(fn) { routeListener = fn; }

const rankings = new Map(), inflight = new Map();
export function resetDahuilangRouteCache(sourceId) {
  if (sourceId) rankings.delete(sourceId);
  else rankings.clear();
}

export async function measureDahuilangRoutes(source, {force = false, fetcher} = {}) {
  const id = source.bookSourceUrl;
  if (!force && inflight.has(id)) return inflight.get(id);
  const servers = dahuilangServers(source).filter(server => server.startsWith('https:') || server === source.dahuilang?.server);
  const probeClient = createDahuilangClient({...(fetcher ? {fetcher} : {}), timeout: 2500});
  const task = rankRoutes(servers, {
    probe: async server => {
      const health = await probeClient.checkHealth({...source, dahuilang: {...source.dahuilang, server}}, 2500);
      if (!health.ok) throw Error(health.error || '线路不可用');
    }
  }).then(rows => {
    rankings.set(id, {rows, at: Date.now()});
    return rows;
  }).finally(() => {
    if (inflight.get(id) === task) inflight.delete(id);
  });
  inflight.set(id, task);
  return task;
}

const DIRECT_METHODS = new Set(['login', 'communityPage', 'userInfo', 'clearDevices', 'handoffUrl', 'checkHealth']);

export function createSmartDahuilangClient(client, {getSession = source => sessionProvider(source), onRouteChange = (id, patch) => routeListener(id, patch), measureRoutes = measureDahuilangRoutes} = {}) {
  return new Proxy(client, {
    get(target, key) {
      const method = target[key];
      if (typeof method !== 'function' || DIRECT_METHODS.has(key)) return method;
      return async (source, ...args) => {
        if (source.dahuilang?.autoRoute === false) return method(source, ...args);
        const privateRequest = key === 'chapterData' || key === 'chapterText';
        const current = dahuilangConfig(source).server;
        const knownServers = dahuilangServers(source);
        const invokeOn = async server => {
          const selected = {...source, dahuilang: {...source.dahuilang, server}};
          const callArgs = [...args];
          if (key === 'discover' && callArgs[0]?.url) {
            const u = new URL(callArgs[0].url, current);
            if (knownServers.includes(u.origin)) callArgs[0] = {...callArgs[0], url: u.pathname + u.search};
          }
          const value = await method(selected, ...callArgs);
          if (server !== current) onRouteChange(source.bookSourceUrl, {server});
          return value;
        };

        // Fast path: send directly to the active/cached server with ZERO blocking route probes!
        const cache = rankings.get(source.bookSourceUrl);
        const freshAvailable = cache && Date.now() - cache.at < 300000 ? cache.rows.filter(r => r.available).map(r => r.server) : [];
        let primary = current;
        if (freshAvailable.length && !freshAvailable.includes(current)) {
          primary = freshAvailable[0];
        }
        const tried = new Set();
        let last;
        try {
          tried.add(primary);
          return await invokeOn(primary);
        } catch (e) {
          last = e;
          if (!routeFailure(e)) throw e;
          const cachedRow = cache?.rows?.find(r => r.server === primary);
          if (cachedRow) cachedRow.available = false;
        }

        // Failover path: share any in-flight route measurement so concurrent discover sections don't stampede!
        const rows = await measureRoutes(source, {force: !inflight.has(source.bookSourceUrl)});
        let candidates = rows.filter(r => r.available && !tried.has(r.server)).map(r => r.server);
        if (privateRequest && candidates.length) {
          const checked = await Promise.all(candidates.map(async server => {
            const session = await getSession({...source, dahuilang: {...source.dahuilang, server}});
            return session?.server === server && session.token ? server : null;
          }));
          candidates = checked.filter(Boolean);
        }
        for (const server of candidates) {
          tried.add(server);
          try {
            return await invokeOn(server);
          } catch (e) {
            last = e;
            if (!routeFailure(e)) throw e;
            const row = rows.find(r => r.server === server);
            if (row) row.available = false;
          }
        }
        throw Error((last?.message || '没有可用线路') + (privateRequest ? '；请登录当前线路或开启同步官方 HTTPS 线路。' : ''));
      };
    }
  });
}

export const dahuilangClient = createSmartDahuilangClient(rawClient);

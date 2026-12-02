import SourceCheck from './SourceCheck.jsx';
import SourceImportSheet from './SourceImportSheet.jsx';
import SafeAreaView from './SafeScreen.jsx';
import {ThemeText as Text} from './Glass.jsx';
import React, { useState } from 'react';
import { Alert, View, TextInput, TouchableOpacity, ScrollView, StyleSheet, Modal, useColorScheme, Image, ImageBackground } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { dayKey, recentDays, streak } from './stats.mjs';
import { isDahuilang, dahuilangConfig, dahuilangLineLabel } from './dahuilang.mjs';
import {isSudugu} from './source-types.mjs';
import Discover from './Discover.jsx';
import ReplacementSettings from './ReplacementSettings.jsx';
import {AppearanceSettings,TocSettings,Step} from './Customize.jsx';
import {appearanceDefaults} from './appearance.mjs';
import {bundledCovers} from './bundled-theme.js';
import BookDetails from './BookDetails.jsx';
import { GlassSurface, GlassInput, GlassTabs, GlassMaterial } from './Glass.jsx';
const green = '#2A6A60';
const duration = seconds => seconds > 0 && seconds < 60 ? `${Math.floor(seconds)}秒` : seconds >= 3600 ? `${Math.floor(seconds / 3600)}时${Math.floor(seconds % 3600 / 60)}分` : `${Math.floor(seconds / 60)}分钟`;
function Action({
  children,
  onPress,
  disabled
}) {
  return <GlassSurface disabled={disabled} onPress={onPress} style={[u.action, disabled && {
    opacity: .4
  }]}><Text style={{
      color: green,
      fontSize: 14
    }}>{children}</Text></GlassSurface>;
}
function Row({
  icon,
  title,
  detail,
  onPress
}) {
  return <TouchableOpacity style={u.settingRow} onPress={onPress}><Text style={u.rowIcon}>{icon}</Text><Text style={u.rowTitle}>{title}</Text><Text style={u.rowDetail}>{detail}</Text><Text style={u.chevron}>›</Text></TouchableOpacity>;
}
function Bars({
  days
}) {
  const max = Math.max(60, ...days.map(d => d.read + d.listen));
  return <View style={u.bars}>{days.map(d => <View key={d.key} style={u.barColumn}><View style={{
        height: 110,
        width: '100%',
        justifyContent: 'flex-end'
      }}><LinearGradient colors={['#B88E50', '#238DF2']} style={{
          height: Math.max(2, (d.read + d.listen) / max * 110),
          borderRadius: 4
        }} /></View>{days.length <= 7 && <Text style={u.axis}>{d.label}</Text>}</View>)}</View>;
}
function Statistics({
  stats
}) {
  const today = stats[dayKey()] || {
      read: 0,
      listen: 0
    },
    week = recentDays(stats),
    total = week.reduce((n, d) => n + d.read + d.listen, 0);
  return <><GlassSurface contentCard style={u.statsCard}><View style={u.ring}><Text style={u.total}>{duration(today.read + today.listen)}</Text><Text style={u.secondary}>今日合计</Text></View><View style={u.blueLine} /><Text style={[u.secondary, {
        textAlign: 'center',
        marginVertical: 16
      }]}>● 阅读 {duration(today.read)}　● 听书 {duration(today.listen)}</Text><View style={u.metrics}>{[['▤', duration(today.read), '阅读'], ['♬', duration(today.listen), '听书'], ['♨', `${streak(stats)}天`, '连续']].map(([icon, value, label]) => <View key={label} style={{
          alignItems: 'center',
          flex: 1
        }}><Text style={{
            color: green,
            fontSize: 26
          }}>{icon}</Text><Text style={u.metric}>{value}</Text><Text style={u.secondary}>{label}</Text></View>)}</View></GlassSurface><GlassSurface contentCard style={u.statsCard}><Text style={u.cardHeading}>最近 7 天</Text><Bars days={week} /><Text style={u.total}>{duration(total)}</Text><Text style={u.secondary}>总时长　·　{week.filter(d => d.read + d.listen > 0).length} 个活跃日</Text></GlassSurface><GlassSurface contentCard style={u.statsCard}><Text style={u.cardHeading}>▥ 近 30 日</Text><Bars days={recentDays(stats, 30)} /><Text style={u.secondary}>只统计前台打开阅读器的时间，朗读单独计时。</Text></GlassSurface></>;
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
    sourceText,
    setSourceText,
    sourceUrl,
    setSourceUrl,
    importLink,
    importFile,
    importText,
    doSearch,
    addOnline,
    deleteSource,
    appearance,
    onSpeakRate,
    onPrefetch,
    onClearCache,
    onBackup,
    onRestore,
    onBookmark
  } = p;
  const [onlineDetails,setOnlineDetails]=useState(null);
  const [query, setQuery] = useState(''),
    [siteQuery, setSiteQuery] = useState(''),
    [sheet, setSheet] = useState(null),
    [selectedGroup, setSelectedGroup] = useState('全部');
  const scheme=useColorScheme();const appAppearance={...appearanceDefaults,...data.settings,...(scheme==='dark'&&data.settings.appFollowSystem?{appBackground:data.settings.appDarkBackground,uiInk:data.settings.appDarkInk}:{})};
  const source = data.sources.find(x => x.bookSourceUrl === sourceId);
  const openSearch=()=>{const target=source||data.sources[0];if(!target){setTab('书源');setSheet('导入');return;}setSourceId(target.bookSourceUrl);setResults([]);setSheet('详情');};
  const groups = ['全部', ...new Set(data.sources.map(x => x.bookSourceGroup || '未分组'))];
  const cacheCount = data.books.filter(b => b.source).reduce((n, b) => n + b.chapters.filter(c => c.content).length, 0);
  const bookmarkCount = data.books.reduce((n, b) => n + (b.bookmarks?.length || 0), 0);
  const close = () => setSheet(null);
  const openAccountSheet = target => {
    setSourceId(target.bookSourceUrl);
    setResults([]);
    setSheet('账号线路');
  };
  const openSearchForSource = target => {
    setSourceId(target.bookSourceUrl);
    setResults([]);
    setSheet('详情');
  };
  const confirmDeleteSource = target => {
    Alert.alert('移除书源', `确认移除“${target.bookSourceName}”？书架中已收藏的书籍不会被删除。`, [
      {text: '取消', style: 'cancel'},
      {text: '移除', style: 'destructive', onPress: () => { deleteSource(target); if (sheet === '详情' || sheet === '账号线路') close(); }}
    ]);
  };
  const dahuilangRouteText = target => {
    try {
      const cfg = dahuilangConfig(target);
      return `${dahuilangLineLabel(cfg.server)} · ${target.dahuilang?.autoRoute === false ? '手动选线' : '自动选线'}`;
    } catch {
      return '待选服务器';
    }
  };
  const sheetTitle = sheet === '导入' ? '导入书源' : sheet === '账号线路' ? '账号与服务器' : sheet === '详情' ? (source ? '搜书 · ' + source.bookSourceName : '搜书') : sheet;
  return <ImageBackground source={data.settings.appImage ? {
    uri: data.settings.appImage
  } : undefined} style={{
    flex: 1,
    backgroundColor: appAppearance.appBackground
  }} imageStyle={{
    opacity: 1
  }}><StatusBar style="dark" /><LinearGradient colors={['#FFFFFF66', '#FFFFFF11', '#FFFFFF22']} style={StyleSheet.absoluteFill} /><View pointerEvents="none" style={[u.decoration,{opacity:appAppearance.glow/100}]}><LinearGradient colors={['#95D8BE88', '#BDDEE100']} style={u.orbOne} /><LinearGradient colors={['#9EC8EB88', '#DBE6F000']} style={u.orbTwo} /><LinearGradient colors={['#F1DDAD88', '#EFF0DD00']} style={u.orbThree} /></View><SafeAreaView style={{
      flex: 1
    }}><ScrollView contentContainerStyle={u.page}><View style={u.header}><Text style={[u.title,{color:appAppearance.uiInk||appAppearance.accent},appAppearance.uiFont&&{fontFamily:p.fontReady||undefined}]}>{tab==='书架'?(appAppearance.shelfTop==='分组与搜索'?'全部':'书架'):tab}</Text><View style={{
            flexDirection: 'row',
            gap: 10
          }}>{['书架','发现','书源'].includes(tab)&&<Action onPress={openSearch}>搜书</Action>}{tab === '书架' && <Action disabled={busy} onPress={importBook}>＋ 导入</Action>}{tab === '书源' && <Action onPress={() => setSheet('导入')}>＋</Action>}{tab === '设置' && <Text style={u.version}>众阅 0.10.8</Text>}</View></View>{busy && <GlassSurface style={u.notice}><Text style={{
            color: green
          }}>正在处理，请稍候…</Text></GlassSurface>}
  {tab === '书架' && <>{appAppearance.shelfTop!=='简洁'&&<GlassInput value={query} onChangeText={setQuery} placeholder="⌕ 搜索书名或作者" placeholderTextColor="#697E81" style={u.search} />}{data.books.length === 0 && <GlassSurface contentCard style={u.statsCard}><Text style={u.cardHeading}>你的随身书房</Text><Text style={u.secondary}>导入一本书，或选择书源搜索。{'\n'}背景与字体，都可以换成喜欢的样子。</Text><View style={u.chips}><Action onPress={importBook}>导入 TXT</Action><Action onPress={() => setTab('书源')}>选择书源</Action></View></GlassSurface>}<View style={appAppearance.shelfLayout==='网格'?{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between'}:undefined}>{data.books.filter(b => (b.title + (b.author || '')).toLowerCase().includes(query.toLowerCase())).map((b, i) => {
            const progress = Math.min(100, Math.round((b.index + (b.progress || 0)) / b.chapters.length * 100));
            return <GlassSurface key={b.id} onPress={() => openBook(b)} onLongPress={() => removeBook(b)} contentCard style={[u.bookCard,appAppearance.shelfLayout==='网格'?{width:(100/appAppearance.shelfColumns-2)+'%',padding:8}:{minHeight:appAppearance.shelfSize,padding:appAppearance.shelfSize<118?12:20}]}><View style={[u.bookBody,appAppearance.shelfLayout==='网格'&&{flexDirection:'column',gap:8,alignItems:'stretch'}]}>{(b.coverUrl||appAppearance.bundledThemeEnabled)?<Image resizeMode='contain' source={appAppearance.bundledThemeEnabled&&(appAppearance.forceDefaultCover||!b.coverUrl)?bundledCovers[appAppearance.defaultCover||0]:{uri:b.coverUrl}} style={[u.cover,appAppearance.shelfLayout==='网格'?{width:'100%',height:Math.max(65,200/appAppearance.shelfColumns)}:{height:Math.max(65,appAppearance.shelfSize-45),width:Math.max(45,(appAppearance.shelfSize-45)*.68)}]}/>:<LinearGradient colors={[['#FAFBF1','#ABC38E'],['#DCE9F4','#7089A7'],['#F2DFD2','#BA8C70'],['#EADFF0','#987BAC'],['#E0ECE6','#71998D'],['#F0E7C9','#B29960']][appAppearance.defaultCover]} style={[u.cover,appAppearance.shelfLayout==='网格'?{width:'100%',height:Math.max(65,200/appAppearance.shelfColumns)}:{height:Math.max(65,appAppearance.shelfSize-45),width:Math.max(45,(appAppearance.shelfSize-45)*.68)}]}><Text style={u.coverMark}>⸙</Text><Text numberOfLines={4} style={u.coverTitle}>{b.title}</Text><Text style={u.coverFooter}>众 · 阅</Text></LinearGradient>}<View style={{
                  flex: 1,
                  gap: appAppearance.shelfSize<118?3:9
                }}><View style={{
                    flexDirection: 'row',
                    gap: 8
                  }}><Text numberOfLines={appAppearance.shelfLayout==='网格'?2:1} style={[u.bookTitle,appAppearance.shelfLayout==='网格'&&{fontSize:14}, {
                      flex: 1
                    }]}>{b.title}</Text>{appAppearance.shelfLayout!=='网格'&&<Text style={u.percent}>{progress}%</Text>}</View><Text numberOfLines={1} style={u.secondary}>{b.author || '本地藏书'}</Text><Text numberOfLines={1} style={u.chapter}>▣ {b.chapters[b.index]?.title}</Text><TouchableOpacity accessibilityLabel={'查看作品详情：'+b.title} onPress={event=>{event.stopPropagation?.();if(p.onBookDetails)p.onBookDetails(b);else{setOnlineDetails({book:b,source:b.source});setSheet('作品详情');}}}><Text style={{fontSize:12,color:'#2B6E60'}}>作品详情 ›</Text></TouchableOpacity>{appAppearance.showTags&&appAppearance.shelfSize>=118&&appAppearance.shelfLayout!=='网格'&&<View style={u.chips}><Text style={[u.badge,{color:appAppearance.tagMode==='自定义'?appAppearance.tagColor:appAppearance.tagMode==='文字色'?'#203B42':'#4C8A67'}]}>{b.chapters.length} 章</Text><Text style={u.badge}>{b.source ? '网络书籍' : 'TXT'}</Text>{!!b.bookmarks?.length && <Text style={u.badge}>{b.bookmarks.length} 书签</Text>}</View>}</View></View><View style={u.progress}><LinearGradient colors={appAppearance.progressFollowAppearance?[appAppearance.accent,appAppearance.accent]:['#B4CD98','#748D61']} style={{
                  width: progress + '%',
                  height: 8,
                  borderRadius: 8
                }} /></View></GlassSurface>;
          })}</View></>}
  {tab === '书源' && <><SourceCheck sources={data.sources} settings={data.settings} onSettings={p.updateSettings} onApply={p.onSourceCheck||(()=>{})}/><GlassInput value={siteQuery} onChangeText={setSiteQuery} placeholder="⌕ 搜索站点或分组" placeholderTextColor="#697E81" style={u.search} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={u.chips}>{groups.map(g => <Action key={g} onPress={() => setSelectedGroup(g)}>{selectedGroup === g ? '● ' : ''}{g}</Action>)}</ScrollView><View style={{gap:14}}>{data.sources.filter(x => (selectedGroup === '全部' || (x.bookSourceGroup || '未分组') === selectedGroup) && (x.bookSourceName + (x.bookSourceGroup || '') + x.bookSourceUrl).toLowerCase().includes(siteQuery.toLowerCase())).map((x, i) => {
            const isDhl = isDahuilang(x);
            const isSdg = isSudugu(x);
            return <GlassSurface key={x.bookSourceUrl} contentCard style={u.sourceCard}><View style={u.sourceCardTop}><View style={[u.sourceIcon, {
                backgroundColor: isDhl ? '#C8644B' : ['#9565A2', '#CA9350', '#4B8FAD'][i % 3]
              }]}><Text style={{
                  color: '#fff',
                  fontSize: 24,
                  fontWeight: '700'
                }}>{isDhl ? '🍅' : x.bookSourceName.replace(/[^\u4e00-\u9fa5A-Za-z]/g, '').slice(0, 1) || '源'}</Text></View><View style={{flex:1,gap:4}}><Text numberOfLines={1} style={u.sourceCardTitle}>{x.bookSourceName}</Text><Text numberOfLines={1} style={u.secondary}>{x.bookSourceGroup || '未分组'}{isDhl ? ' · ' + dahuilangRouteText(x) : isSdg ? ' · 速读谷专用适配' : x.warnings?.length ? ' · 含未兼容规则' : ' · 通用规则'}</Text>{data.sourceChecks?.[x.bookSourceUrl]&&<Text style={[u.secondary,{fontSize:12}]}>{data.sourceChecks[x.bookSourceUrl].message}</Text>}</View></View><View style={u.sourceActions}>{isDhl && <Action onPress={() => openAccountSheet(x)}>登录 / 选线</Action>}<Action onPress={() => openSearchForSource(x)}>搜书</Action>{(isDhl || isSdg) && <Action onPress={() => { setSourceId(x.bookSourceUrl); setTab('发现'); }}>推荐</Action>}<Action onPress={() => confirmDeleteSource(x)}>移除</Action></View></GlassSurface>;
          })}</View>{!data.sources.length && <GlassSurface contentCard style={u.statsCard}><Text style={u.cardHeading}>添加你的书源</Text><Text style={u.secondary}>支持书源网址、legado:// 链接、分享文本、JSON 文件与粘贴导入，导入前可预览勾选。</Text><Action onPress={() => setSheet('导入')}>＋ 导入书源</Action></GlassSurface>}</>}
  {tab === '发现' && <Discover selectedSourceId={sourceId} client={p.discoveryClient} sources={data.sources} onAdd={addOnline} onSources={(selected) => {const target=selected?.bookSourceUrl?selected:data.sources.find(item=>isDahuilang(item)||isSudugu(item));if(target){if(isDahuilang(target))openAccountSheet(target);else openSearchForSource(target);}else{setTab('书源');setSheet('导入');}}} busy={busy}/> }
  {tab === '统计' && <Statistics stats={data.stats || {}} />}
  {tab === '设置' && <><GlassSurface style={u.settingsCard}><Row icon="▣" title="我的书签" detail={`${bookmarkCount} 个`} onPress={() => setTab('书签')} /><Row icon="▤" title="书源配置" detail={`${data.sources.length} 个`} onPress={() => setTab('书源')} /><Row icon="♬" title="朗读设置" detail={`${data.settings.speechRate || 1} 倍速`} onPress={() => setSheet('朗读设置')} /></GlassSurface><GlassSurface style={u.settingsCard}><Row icon="▣" title="阅读设置" detail="背景 / 字体 / 排版" onPress={() => setSheet('阅读设置')} /><Row icon="Aa" title="字体管理" detail={(data.settings.fonts||[]).length+' 个'} onPress={() => setSheet('字体管理')} /><Row icon="≋" title="替换净化" detail={(data.settings.cleanupRules||[]).length+' 条'} onPress={()=>setSheet('替换净化')}/><Row icon="☷" title="目录规则" detail={'内置 + '+(data.settings.tocRules||[]).length+' 条'} onPress={() => setSheet('目录规则')} /><View style={{
              padding: 22
            }}><Step title='自动向后缓存' value={data.settings.prefetch??5} min={0} max={100} step={1} unit=' 章' onChange={prefetch=>p.updateSettings({prefetch})}/><View style={u.chips}>{[0,5,20,50,100].map(n=><Action key={n} onPress={()=>p.updateSettings({prefetch:n})}>{n} 章</Action>)}</View><Text style={u.secondary}>阅读时自动缓存下一批章节和段评，0 为关闭；切章和调整数量后立即生效，最多 100 章。</Text><Text style={u.secondary}>{p.cacheStatus?.error?'预缓存中断：'+p.cacheStatus.error:p.cacheStatus?.total?(p.cacheStatus.loading?'正在预缓存 ':'预缓存就绪 ')+p.cacheStatus.done+'/'+p.cacheStatus.total+' 章':''}</Text><Action disabled={p.cacheStatus?.loading||!data.settings.prefetch} onPress={onPrefetch}>缓存最近阅读书籍</Action></View></GlassSurface><GlassSurface style={u.settingsCard}><Row icon="◉" title="外观主题" detail="主题 / 书架 / 卡片 / 效果" onPress={() => setSheet('外观主题')} /><Row icon="▥" title="统计" detail="阅读 / 听书" onPress={() => setTab('统计')} /><Row icon="▧" title="本地书籍" detail={`${data.books.filter(b => !b.source).length} 本`} onPress={importBook} /></GlassSurface><GlassSurface style={u.settingsCard}><Row icon="☁" title="备份与同步" detail="WebDAV" onPress={()=>setSheet('备份与同步')}/><Row icon="⇧" title="导出备份" detail="文件分享" onPress={onBackup} /><Row icon="⇩" title="恢复备份" detail="从 JSON 文件" onPress={onRestore} /><Row icon="▱" title="缓存管理" detail={`${cacheCount} 章`} onPress={() => setSheet('缓存管理')} /></GlassSurface><GlassSurface style={u.settingsCard}><Row icon="ⓘ" title="关于众阅" detail="0.10.8" onPress={() => setSheet('关于众阅')} /></GlassSurface></>}
  {tab === '书签' && <>{!bookmarkCount && <GlassSurface contentCard style={u.statsCard}><Text style={u.cardHeading}>收藏读到的片刻</Text><Text style={u.secondary}>在阅读器中点“书签”保存当前章节。</Text></GlassSurface>}{data.books.flatMap(b => (b.bookmarks || []).map(index => <GlassSurface key={b.id + ':' + index} style={u.statsCard} onPress={() => onBookmark(b, index)}><Text style={u.cardHeading}>{b.title}</Text><Text style={u.secondary}>▣ {b.chapters[index]?.title}</Text></GlassSurface>))}</>}
  </ScrollView><GlassTabs items={['书架', '发现', '书源', '统计', '设置']} value={tab === '书签' ? '书架' : tab} onChange={setTab} style={u.nav} />
  <Modal visible={!!sheet} transparent presentationStyle="overFullScreen" animationType="slide" onRequestClose={close}><SafeAreaView style={{
          flex: 1,
          backgroundColor: '#E3EFEDDD'
        }}><GlassMaterial radius={0} prominent /><View style={u.sheetHeader}><Text style={u.cardHeading}>{sheetTitle}</Text><Action onPress={close}>完成</Action></View><ScrollView contentContainerStyle={{
            padding: 22,
            paddingBottom: 60
          }} keyboardShouldPersistTaps="handled">
  {sheet === '导入' && <SourceImportSheet existingSources={data.sources} recentUrls={data.settings.recentSourceUrls || []} onSaveRecentUrl={p.onSaveRecentSourceUrl} onPickFileText={p.pickSourceFileText} onCommit={p.commitSources} onOpenDahuilangAccount={openAccountSheet} onClose={close} />}
  {sheet === '账号线路' && source && isDahuilang(source) && <View style={{gap:16}}>{p.accountPanel(source)}<View style={u.chips}><Action onPress={() => openSearchForSource(source)}>去搜书</Action><Action onPress={() => { close(); setTab('发现'); }}>去发现推荐</Action><Action onPress={() => confirmDeleteSource(source)}>移除此书源</Action></View></View>}
  {sheet === '详情' && source && <><Text style={u.cardHeading}>选择书源搜索</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={u.chips}>{data.sources.map(item=><Action key={item.bookSourceUrl} onPress={()=>{setSourceId(item.bookSourceUrl);setResults([]);}}>{item.bookSourceUrl===sourceId?'● ':''}{item.bookSourceName}</Action>)}</ScrollView>{isDahuilang(source) && <GlassSurface style={u.dhlBar}><View style={{flex:1}}><Text style={{color:'#203B42',fontSize:14,fontWeight:'600'}}>大灰狼线路：{dahuilangRouteText(source)}</Text><Text style={{color:'#536F74',fontSize:12,marginTop:2}}>点右侧按钮可登录账号、测速或切换服务器</Text></View><Action onPress={() => setSheet('账号线路')}>登录 / 选线</Action></GlassSurface>}<GlassInput style={u.input} value={keyword} onChangeText={setKeyword} placeholder={isSudugu(source)?'书名、作者或速读谷书籍链接':'搜索书名或作者'} placeholderTextColor="#697E81" /><Action disabled={busy || !keyword.trim()} onPress={doSearch}>{busy ? '正在搜索…' : '搜索'}</Action><Text selectable style={[u.secondary,{marginTop:10}]}>{source.bookSourceUrl}</Text><Text style={[u.secondary, {
                color: '#71634A',
                marginVertical: 12
              }]}>{isDahuilang(source) ? '已接入大灰狼 5.x 专用小说适配；支持自动选线与一键同步官方 HTTPS 线路。' : isSudugu(source) ? '已接入速读谷专用解析，支持新版域名、目录分页和正文分页。' : source.warnings?.length ? source.warnings.join('；') : '通用规则已就绪（支持 GET/POST、正则替换与备选组合），实际可用性请搜索验证'}</Text>{results.map((item, i) => <GlassSurface key={item.url + i} style={u.statsCard}><Text style={u.cardHeading}>{item.title}</Text><Text style={u.secondary}>{item.author}</Text>{!!item.intro&&<Text numberOfLines={2} style={u.secondary}>{item.intro}</Text>}<View style={u.chips}><Action onPress={()=>{setOnlineDetails({book:item,source});setSheet('作品详情');}}>作品详情</Action><Action disabled={busy} onPress={() => {
                  close();
                  addOnline(item);
                }}>加入书架并阅读</Action></View></GlassSurface>)}<View style={{
                height: 25
              }} /><Action onPress={() => confirmDeleteSource(source)}>移除此书源</Action></>}
  {sheet === '作品详情' && onlineDetails && <BookDetails loadInfo={p.discoveryClient?.bookInfo} loadCatalog={p.discoveryClient?.catalog} book={onlineDetails.book} source={onlineDetails.source} busy={busy} onRead={(info,index,chapters)=>{close();addOnline(info,onlineDetails.source,true,index,chapters);}} onAdd={info=>{close();addOnline(info,onlineDetails.source,false);}}/>}
  {sheet === '阅读设置' && appearance}
  {sheet==='备份与同步'&&p.cloudSync}
  {sheet==='朗读设置'&&(p.speechSettings||appearance)}
  {sheet==='字体管理'&&p.fontPanel}
  {sheet==='替换净化'&&<ReplacementSettings rules={data.settings.cleanupRules||[]} onChange={cleanupRules=>p.updateSettings({cleanupRules})}/>}
  {sheet==='目录规则'&&<TocSettings rules={data.settings.tocRules||[]} onChange={tocRules=>p.updateSettings({tocRules})}/>}
  {sheet==='外观主题'&&<AppearanceSettings settings={data.settings} update={p.updateSettings} pickImage={p.pickImage||p.pickAppImage} onExport={p.onExportTheme} onImport={p.onImportTheme}/>}
  {sheet === '缓存管理' && <><Text style={u.secondary}>已有 {cacheCount} 章网络正文缓存。清理时保留每本书当前阅读章节，本地 TXT 与书签会保留。</Text><Action disabled={busy} onPress={() => {
                onClearCache();
                close();
              }}>清理其他章节缓存</Action></>}
  {sheet === '关于众阅' && <><Text style={u.total}>众阅</Text><Text style={u.secondary}>版本 0.10.8 · 安卓 / iOS / 电脑网页版{'\n'}独立实现，持续打磨跨平台阅读体验。{'\n'}{'\n'}本机保存书架与统计，支持系统朗读、WebDAV 同步和文件备份。大灰狼 5.x 已有专用小说适配与自动选线；通用 JS/XPath 书源尚未完全兼容。{'\n'}{'\n'}不提供书籍内容。复杂聚合源的兼容状态以实际验证结果为准。</Text></>}
  </ScrollView></SafeAreaView></Modal></SafeAreaView></ImageBackground>;
}
const u=StyleSheet.create({
page:{paddingHorizontal:20,paddingTop:28,paddingBottom:140,maxWidth:850,width:'100%',alignSelf:'center'},
decoration:{...StyleSheet.absoluteFillObject,overflow:'hidden'},
orbOne:{position:'absolute',width:440,height:440,borderRadius:230,right:-130,top:-50,transform:[{rotate:'25deg'}]},
orbTwo:{position:'absolute',width:460,height:560,borderRadius:250,left:-230,top:280,transform:[{rotate:'-30deg'}]},
orbThree:{position:'absolute',width:360,height:440,borderRadius:230,right:-130,bottom:-80},
header:{height:86,flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:3},title:{fontSize:33,fontWeight:'700',letterSpacing:1,color:'#203B42'},version:{color:'#526E72',fontSize:12},
search:{borderRadius:27,fontSize:16,paddingHorizontal:20,paddingVertical:16,marginBottom:18},
bookCard:{borderRadius:28,padding:20,marginBottom:16},bookBody:{flexDirection:'row',gap:19,alignItems:'center'},
cover:{width:76,height:110,borderRadius:8,borderWidth:3,borderColor:'#FFFFFFE0',padding:7,justifyContent:'space-between'},coverMark:{position:'absolute',fontSize:88,color:'#FCFFF0',opacity:.55,right:-5,top:0},coverTitle:{fontSize:14,color:'#49603C',lineHeight:19},coverFooter:{fontSize:8,color:'#5D774A',textAlign:'center'},
bookTitle:{color:'#203B42',fontSize:18,fontWeight:'600'},percent:{color:'#2A6A60',fontSize:11,backgroundColor:'#FFFFFF70',borderWidth:1,borderColor:'#FFFFFFCC',paddingHorizontal:8,paddingVertical:4,borderRadius:15,alignSelf:'flex-start'},
secondary:{fontSize:13,color:'#526B71',lineHeight:23},chapter:{fontSize:12,color:'#526C71'},chips:{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:14},badge:{fontSize:11,color:'#2A6A60',backgroundColor:'#FFFFFF6E',borderWidth:1,borderColor:'#FFFFFF99',paddingHorizontal:10,paddingVertical:5,borderRadius:18},
progress:{height:6,backgroundColor:'#748F871A',borderRadius:8,marginTop:18,overflow:'hidden'},action:{paddingHorizontal:16,paddingVertical:12,borderRadius:25,alignSelf:'flex-start',shadowOpacity:.04},
grid:{flexDirection:'row',flexWrap:'wrap',gap:12},sourceTile:{width:'30.5%',minHeight:158,borderRadius:25,padding:13,alignItems:'center',gap:9},sourceCard:{borderRadius:24,padding:16,gap:12},sourceCardTop:{flexDirection:'row',alignItems:'center',gap:14},sourceCardTitle:{fontSize:16,fontWeight:'600',color:'#203B42'},sourceActions:{flexDirection:'row',flexWrap:'wrap',gap:8},dhlBar:{borderRadius:20,padding:14,marginBottom:8,flexDirection:'row',alignItems:'center',gap:10},sourceIcon:{width:46,height:46,borderRadius:14,alignItems:'center',justifyContent:'center'},tileTitle:{color:'#254149',fontSize:14,fontWeight:'500',textAlign:'center',lineHeight:21},
statsCard:{borderRadius:28,padding:24,marginBottom:18,gap:12},cardHeading:{fontSize:19,fontWeight:'600',color:'#26434A'},ring:{width:180,height:180,borderRadius:100,borderWidth:14,borderColor:'#A4CFC05C',justifyContent:'center',alignItems:'center',alignSelf:'center',marginVertical:10},total:{fontSize:28,fontWeight:'700',color:'#24454B'},blueLine:{height:7,backgroundColor:'#64A6BE',borderRadius:8,marginTop:12},metrics:{flexDirection:'row',marginVertical:10},metric:{fontSize:18,color:'#27464C',marginVertical:10},bars:{height:140,flexDirection:'row',alignItems:'flex-end',gap:6,marginBottom:8},barColumn:{flex:1,alignItems:'center'},axis:{fontSize:11,color:'#60797B',marginTop:7},
settingsCard:{borderRadius:28,marginBottom:20},settingRow:{flexDirection:'row',alignItems:'center',paddingHorizontal:20,paddingVertical:18,gap:12,minHeight:66},rowIcon:{width:32,color:'#3E796F',fontSize:25},rowTitle:{fontSize:17,color:'#26454B',flex:1},rowDetail:{fontSize:12,color:'#5B7478',maxWidth:'43%'},chevron:{color:'#728C8E',fontSize:26},
nav:{position:'absolute',bottom:24,alignSelf:'center',borderRadius:38,width:'88%',maxWidth:460,shadowOpacity:.17,shadowRadius:28,shadowOffset:{width:0,height:10}},
notice:{padding:14,borderRadius:20,marginBottom:12},sheetHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:20,gap:10},input:{borderRadius:20,padding:15,fontSize:15,marginVertical:16}
});

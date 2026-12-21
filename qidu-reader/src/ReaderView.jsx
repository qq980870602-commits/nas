import React,{forwardRef,useEffect,useImperativeHandle,useMemo,useRef,useState} from 'react';
import {Alert,AppState,Platform,View,Text,ActivityIndicator} from 'react-native';
import {WebView} from 'react-native-webview';
import * as FS from 'expo-file-system/legacy';
import * as Brightness from 'expo-brightness';
import * as Awake from 'expo-keep-awake';
import {VolumeManager} from 'react-native-volume-manager';
import * as Battery from 'expo-battery';
import {bubbleCounts} from './paragraphs.mjs';
import {readerParagraphs} from './text-processing.mjs';
import {readerDocument} from './reader-document.mjs';
import {resolveBrightnessOverride,resolveBrightnessRestore} from './reading-policy.mjs';
import {fontCssFamilyName,fontMimeFormat,rebaseDocumentUri,relativeAssetPath,toSafeFileUri} from './media-safety.mjs';
export default forwardRef(function ReaderView({book,chapter,settings,onProgress,onChapter,onExit,onMenu,onParagraph,onBubble,controlsActive=true,volumeActive=true},ref){
 const view=useRef(null),callbacks=useRef({}),readyRef=useRef(false);callbacks.current={onProgress,onChapter,onExit,onMenu,onParagraph,onBubble};const [assets,setAssets]=useState(null),[frameState,setFrameState]=useState({mode:'pending',uri:null,rev:0}),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  setError('');
  const docDir=Platform.OS==='web'?'':(FS.documentDirectory||'');
  const resolveAsset=async(rawUri,type)=>{
   if(!rawUri)return null;
   if(Platform.OS==='web'||/^data:/i.test(rawUri))return rawUri;
   try{
    let uri=rebaseDocumentUri(rawUri,docDir);
    let info=await FS.getInfoAsync(uri);
    if(!info?.exists||(info.size!==undefined&&info.size<=0))return null;
    // Ensure the file lives inside FS.documentDirectory so iOS WKWebView and Android WebView can load it via relative path from qidu-reader-frame.html without Base64 OOM.
    if(docDir&&!uri.startsWith(docDir)){
     const cleanExt=(uri.split(/[?#]/)[0].split('.').pop()||(type==='font'?'ttf':'jpg')).toLowerCase().replace(/[^a-z0-9]/g,'')||'bin';
     const cacheDir=docDir+'reader-assets/';
     await FS.makeDirectoryAsync(cacheDir,{intermediates:true});
     const target=cacheDir+type+'-'+String(info.size||0)+'.'+cleanExt;
     const tInfo=await FS.getInfoAsync(target);
     if(!tInfo?.exists||tInfo.size!==info.size)await FS.copyAsync({from:uri,to:target});
     uri=target;
    }
    return docDir?relativeAssetPath(uri,docDir):toSafeFileUri(uri);
   }catch{
    return null;
   }
  };
  Promise.all([resolveAsset(settings.font?.uri,'font'),resolveAsset(settings.image,'image')])
   .then(([fontData,imageData])=>{
    if(active)setAssets({
     fontData,
     fontFamily:fontData?fontCssFamilyName(settings.font):'',
     fontFormat:fontData?fontMimeFormat(settings.font?.uri):'truetype',
     imageData
    });
   })
   .catch(()=>{if(active)setAssets({fontData:null,fontFamily:'',fontFormat:'truetype',imageData:null});});
  return()=>{active=false;};
 },[settings.font?.name,settings.font?.uri,settings.image]);
 const counts=bubbleCounts(book,chapter),countsKey=JSON.stringify(counts),countsRef=useRef(counts),batteryRef=useRef(null);countsRef.current=counts;
 const settingsKey=JSON.stringify(settings);
 const document=useMemo(()=>assets?readerDocument({title:book.title,chapterTitle:chapter.title,content:chapter.content,settings:{...settings,ttsSources:undefined,ttsSourceId:undefined,savedThemes:undefined,fonts:undefined},progress:book.progress||0,bubbles:counts,bookIndex:book.index,chapterCount:book.chapters.length,...assets}):null,[assets,book.id,settingsKey]);
 useEffect(()=>{
  if(Platform.OS==='web'||!document||!FS.documentDirectory){setFrameState({mode:'html',uri:null,rev:0});return;}
  let alive=true;
  const target=FS.documentDirectory+'qidu-reader-frame.html';
  FS.writeAsStringAsync(target,document)
   .then(()=>{if(alive)setFrameState(prev=>({mode:'file',uri:target,rev:prev.rev+1}));})
   .catch(()=>{if(alive)setFrameState(prev=>({mode:'html',uri:null,rev:prev.rev+1}));});
  return()=>{alive=false;};
 },[document]);
 const chapterKey=JSON.stringify([book.index,book.chapters.length,chapter.url,chapter.title,chapter.content]);
 const chapterRef=useRef(null);chapterRef.current={type:'replaceChapter',loaded:!!chapter.content,title:chapter.title,paragraphs:readerParagraphs(chapter.content||'正在加载本章…',settings),progress:book.progress||0,bubbles:counts,bookIndex:book.index,chapterCount:book.chapters.length};
 const command=message=>{if(Platform.OS==='web')view.current?.contentWindow?.postMessage(message,'*');else view.current?.injectJavaScript('window.qiduCommand&&window.qiduCommand('+JSON.stringify(message)+');true;');};
 useEffect(()=>{if(readyRef.current)command(chapterRef.current);},[chapterKey,document]);
 useImperativeHandle(ref,()=>({turn:direction=>command({type:'turn',direction}),highlight:(index,offset,length)=>command({type:'highlight',index,offset,length}),clearHighlight:()=>command({type:'clearHighlight'})}));
 const receive=message=>{try{const data=typeof message==='string'?JSON.parse(message):message;if(data.type==='ready'){readyRef.current=true;setError('');}if(data.type==='progress'&&chapterRef.current?.loaded&&(data.bookIndex===undefined||data.bookIndex===chapterRef.current?.bookIndex))callbacks.current.onProgress?.(Math.max(0,Math.min(.999,data.progress||0)));if(data.type==='chapter'&&(data.bookIndex===undefined||data.bookIndex===chapterRef.current?.bookIndex))callbacks.current.onChapter?.(data.direction);if(data.type==='exit')callbacks.current.onExit?.();if(data.type==='menu')callbacks.current.onMenu?.();if(data.type==='paragraph')callbacks.current.onParagraph?.(data.index);if(data.type==='bubble'&&Number.isInteger(data.index)&&data.index>=0)callbacks.current.onBubble?.(data.index);if(data.type==='error'){setError(String(data.message||'阅读脚本未能初始化'));}}catch{}};
 useEffect(()=>{if(Platform.OS!=='web')return;const fn=e=>{if(e.source===view.current?.contentWindow&&e.data?.qiduReader)receive(e.data);};window.addEventListener('message',fn);return()=>window.removeEventListener('message',fn);},[]);
 useEffect(()=>{
  if(Platform.OS==='web'||!controlsActive||!settings.keepAwake)return;
  Awake.activateKeepAwakeAsync('qidu-reader').catch(()=>{});
  return()=>{Awake.deactivateKeepAwake('qidu-reader').catch(()=>{});};
 },[controlsActive,settings.keepAwake]);
 useEffect(()=>{
  if(Platform.OS==='web'||!controlsActive)return;
  const targetBrightness=resolveBrightnessOverride(settings.brightness);
  // Follow system brightness by default: never read or touch OS brightness APIs.
  if(targetBrightness===null)return;
  let alive=true,original=null,didModify=false;
  const restoreNow=()=>{
    const action=resolveBrightnessRestore(Platform.OS,original,didModify);
    if(action.type==='restoreSystem'){
      Brightness.restoreSystemBrightnessAsync?.().catch(()=>{});
    }else if(action.type==='set'){
      Brightness.setBrightnessAsync(action.value).catch(()=>{});
    }
    didModify=false;
  };
  Brightness.getBrightnessAsync().then(value=>{
    if(!alive)return;
    if(typeof value==='number'&&Number.isFinite(value)&&value>0.01&&value<=1)original=value;
    didModify=true;
    Brightness.setBrightnessAsync(targetBrightness).catch(()=>{});
  }).catch(()=>{});
  const sub=AppState.addEventListener('change',state=>{
    if(state==='active'){
      didModify=true;
      Brightness.setBrightnessAsync(targetBrightness).catch(()=>{});
    }else{
      restoreNow();
    }
  });
  return()=>{alive=false;sub.remove();restoreNow();};
 },[controlsActive,settings.brightness]);
 useEffect(()=>{if(Platform.OS==='web'||!settings.volumeKeys||!controlsActive||!volumeActive)return;let active=true,listener=null,last=null,originalVolume=null,ignoreUntil=0;VolumeManager.getVolume().then(result=>{if(!active)return;originalVolume=result.volume;last=Math.max(.05,Math.min(.95,result.volume));ignoreUntil=Date.now()+400;VolumeManager.showNativeVolumeUI({enabled:false});VolumeManager.setVolume(last,{showUI:false});listener=VolumeManager.addVolumeListener(event=>{if(!active||AppState.currentState!=='active'||Date.now()<ignoreUntil||event.volume===last)return;const direction=event.volume>last?-1:1;ignoreUntil=Date.now()+160;command({type:'turn',direction});VolumeManager.setVolume(last,{showUI:false});});}).catch(e=>Alert.alert('音量键翻页不可用',e.message));return()=>{active=false;listener?.remove();VolumeManager.showNativeVolumeUI({enabled:true}).catch(()=>{});if(originalVolume!==null)VolumeManager.setVolume(originalVolume,{showUI:false}).catch(()=>{});};},[settings.volumeKeys,controlsActive,volumeActive]);
 useEffect(()=>{if(document)command({type:'bubbles',bubbles:countsRef.current});},[countsKey,document]);
 useEffect(()=>{if(Platform.OS==='web')return;let active=true;const update=level=>{if(!active)return;batteryRef.current=level>=0?level:null;command({type:'status',batteryLevel:batteryRef.current});};Battery.getBatteryLevelAsync().then(update).catch(()=>{});const listener=Battery.addBatteryLevelListener(event=>update(event.batteryLevel));return()=>{active=false;listener.remove();};},[]);
 useEffect(()=>{readyRef.current=false;if(!document)return;setError('');const timer=setTimeout(()=>{if(!readyRef.current)setError('阅读交互尚未就绪，请返回书架重新打开；可通过右上角菜单打开设置。');},10000);return()=>clearTimeout(timer);},[document]);
 if(!document||(Platform.OS!=='web'&&FS.documentDirectory&&frameState.mode==='pending'))return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator color='#4D806F'/></View>;
 const localBaseUrl=Platform.OS==='web'?'about:blank':(FS.documentDirectory||'about:blank');
 const webSource=frameState.mode==='file'&&frameState.uri?{uri:frameState.uri}:{html:document,baseUrl:localBaseUrl};
 const webKey=`${book.id}:${assets?.fontFamily||'sys'}:${frameState.mode}:${frameState.rev}`;
 return <View style={{flex:1}}>{Platform.OS==='web'?React.createElement('iframe',{ref:view,srcDoc:document,title:'阅读正文',sandbox:'allow-scripts allow-same-origin',onLoad:()=>command(chapterRef.current),style:{border:0,width:'100%',height:'100%'}}):<WebView key={webKey} ref={view} source={webSource} originWhitelist={['about:*','file:*']} allowingReadAccessToURL={FS.documentDirectory||undefined} onShouldStartLoadWithRequest={r=>r.url==='about:blank'||r.url.startsWith('data:')||r.url.startsWith('file://')} onMessage={e=>receive(e.nativeEvent.data)} onLoadEnd={()=>{command(chapterRef.current);command({type:'bubbles',bubbles:countsRef.current});command({type:'status',batteryLevel:batteryRef.current});}} javaScriptEnabled allowFileAccess={true} allowFileAccessFromFileURLs={true} allowUniversalAccessFromFileURLs={true} scrollEnabled={true} bounces={false} style={{flex:1,backgroundColor:settings.background}} onError={e=>setError(e.nativeEvent.description)}/ >}{!!error&&<View pointerEvents='none' style={{position:'absolute',left:12,right:12,bottom:32,padding:12,borderRadius:12,backgroundColor:'#FFF4E8'}}><Text selectable style={{fontSize:13,color:'#6C3026'}}>{error}</Text></View>}</View>;
});

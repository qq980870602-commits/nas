import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTtsSources,ttsRequest,requestTtsAudio,speechSegments} from '../src/tts.mjs';
import {createSpeechController} from '../src/speech-controller-core.mjs';
const source=parseTtsSources(JSON.stringify({name:'测试',url:'https://voice.example/speak?text={{text}}&rate={{speakSpeed}}'}))[0];
test('HTTP TTS 配置、占位符与 JSON 请求体保留特殊字符',()=>{const request=ttsRequest(source,'你好 & "世界"',{rate:1.2});assert.equal(new URL(request.url).searchParams.get('text'),'你好 & "世界"');const post=parseTtsSources(JSON.stringify({name:'POST',url:'https://voice.example',method:'POST',body:{text:'{{text}}',speed:'{{speakSpeed}}'}}))[0];assert.deepEqual(JSON.parse(ttsRequest(post,'"\n中',{rate:1.3}).init.body),{text:'"\n中',speed:'1.3'});for(const value of [{...source,url:'http://voice.example/{{text}}'},{...source,url:'https://user:pass@voice.example/{{text}}'},{...source,url:'https://voice.example',body:null}])assert.throws(()=>parseTtsSources(JSON.stringify(value)));});
test('HTTP 音频响应验证、跨站音频不带原接口凭证、错误与超时',async()=>{const calls=[];const json={...source,responseType:'json',audioPath:'data.audio',headers:{Authorization:'Bearer sample'}};const result=await requestTtsAudio(json,'文本',{},async(url,init)=>{calls.push({url,init});return calls.length===1?Response.json({data:{audio:'https://audio.example/sample.mp3'}}):new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'audio/mpeg'}});});assert.equal(result.bytes.length,3);assert.equal(calls[1].init.headers,undefined);await assert.rejects(()=>requestTtsAudio(source,'x',{},async()=>new Response('bad',{status:403})),/403/);await assert.rejects(()=>requestTtsAudio(source,'x',{},async()=>Response.json({error:'bad'})),/未返回音频/);await assert.rejects(()=>requestTtsAudio(source,'x',{timeoutMs:10},async(_,init)=>new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(Error('abort'))))),/超时/);});
function harness(overrides={}){const files=new Map(),modes=[],players=[];const FS={cacheDirectory:'cache/',EncodingType:{Base64:'base64'},writeAsStringAsync:async(uri,data)=>files.set(uri,data),deleteAsync:async uri=>files.delete(uri),...overrides.FS};const Speech={stop(){},speak(text,options){queueMicrotask(()=>{options.onBoundary?.({charIndex:2,charLength:1});options.onDone();});}};const createAudioPlayer=()=>{let listener;const player={removed:0,addListener(_,fn){listener=fn;return{remove(){}};},play(){queueMicrotask(()=>listener({didJustFinish:true}));},pause(){},remove(){this.removed++;}};players.push(player);return player;};const core=createSpeechController({FS,Speech,createAudioPlayer,setAudioModeAsync:async mode=>modes.push(mode),requestAudio:overrides.requestAudio|| (async()=>({bytes:new Uint8Array([1,2]),mime:'audio/mpeg'}))});return {core,files,modes,players};}
test('系统朗读按段和字数切块，边界事件保留原段落字符位置',async()=>{const {core,modes}=harness();const content='中'.repeat(405)+'\n第二段';assert.deepEqual(speechSegments(content).map(x=>[x.paragraph,x.offset,x.text.length]),[[0,0,400],[0,400,5],[1,0,3]]);const ranges=[],paragraphs=[];let done=0;await core.start({content,settings:{mixAudio:true},onParagraph:i=>paragraphs.push(i),onRange:(...args)=>ranges.push(args),onDone:()=>done++});assert.deepEqual(paragraphs,[0,0,1]);assert.deepEqual(ranges,[[0,2,1],[0,402,1],[1,2,1]]);assert.equal(done,1);assert.equal(modes[0].interruptionMode,'mixWithOthers');});
test('云端朗读提前请求多个段落，顺序播放后释放播放器和缓存',async()=>{let calls=0;let release;const gate=new Promise(r=>release=r);const {core,files,players}=harness({requestAudio:async()=>{calls++;if(calls===1)await gate;return {bytes:new Uint8Array([1]),mime:'audio/mpeg'};}});let done=0;const running=core.start({content:'一\n二\n三\n四',source,settings:{speechPreload:3},onDone:()=>done++});await new Promise(setImmediate);assert.equal(calls,3);release();await running;assert.equal(done,1);assert.equal(players.length,4);assert.ok(players.every(p=>p.removed===1));assert.equal(files.size,0);});
test('停止时正在落盘的预加载音频不会遗留，也不会继续播放',async()=>{let release;const gate=new Promise(r=>release=r);let map;const h=harness({FS:{writeAsStringAsync:async(uri,data)=>{await gate;map.set(uri,data);}}});map=h.files;let done=0,error=0;const running=h.core.start({content:'一',source,settings:{speechPreload:1},onDone:()=>done++,onError:()=>error++});await new Promise(setImmediate);h.core.stop();release();await running;assert.equal(map.size,0);assert.equal(h.players.length,0);assert.equal(done,0);assert.equal(error,0);});
test('支持 Legado 语音包占位符、本机/局域网 HTTP 语音包、后台保活与段落越界回退',async()=>{
  const lan = parseTtsSources(JSON.stringify({name:'MultiTTS本机',url:'http://127.0.0.1:8774/forward?text={{java.encodeURI(speakText)}}&speed={{speakSpeed}}'}))[0];
  const req = ttsRequest(lan, '你好听书', {rate: 1.5});
  assert.equal(new URL(req.url).hostname, '127.0.0.1');
  assert.equal(new URL(req.url).searchParams.get('speed'), '1.5');
  assert.match(req.url, /%E4%BD%A0%E5%A5%BD%E5%90%AC%E4%B9%A6/);

  const legadoPost = parseTtsSources(JSON.stringify({name:'LegadoPOST',url:'https://tts.example/api,{"method":"POST","body":"text={{speakText}}&rate={{rate}}"}'}))[0];
  assert.equal(legadoPost.method, 'POST');
  assert.equal(ttsRequest(legadoPost, '正文', {rate: 1.2}).init.body, 'text=正文&rate=1.2');

  const h = harness();
  let done = 0;
  const paras = [];
  await h.core.start({
    content: '第一段\n第二段',
    settings: {mixAudio: false},
    startParagraph: 99,
    onParagraph: i => paras.push(i),
    onDone: () => done++
  });
  assert.equal(h.modes[0].shouldPlayInBackground, true);
  assert.deepEqual(paras, [0, 1]);
  assert.equal(done, 1);
});

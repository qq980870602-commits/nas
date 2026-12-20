import test from 'node:test';import assert from 'node:assert/strict';
import {createChapterCache} from '../src/chapter-cache.mjs';
import {readingDefaults,cacheLimit,migrateReadingPolicy,readingColors} from '../src/reading-policy.mjs';
function fixture(fetcher,count=130){let book={id:'b',source:{bookSourceName:'大灰狼聚合',dahuilang:{server:'https://test.example'}},index:0,progress:.4,chapters:Array.from({length:count},(_,i)=>({title:'章'+i,url:'chapter:'+i}))};const status=[];const client=createChapterCache({getBook:()=>book,patchChapter:(_,index,payload)=>{book={...book,chapters:book.chapters.map((c,i)=>i===index?{...c,...payload}:c)};},fetchChapter:fetcher,onStatus:s=>status.push(s)});return {client,status,get book(){return book;},move(index){book={...book,index,progress:0};},server(server){book={...book,source:{...book.source,dahuilang:{server}}};}};}
const payload=()=>({content:'正文',communityLoaded:true,communityVersion:2,communityReviews:[{index:0,count:8,url:'https://test.example/fanqie_comment'}]});
test('默认缓存真实请求五章并保存段评，命中不重复请求、不改变阅读位置',async()=>{let calls=0;const f=fixture(async()=>{calls++;return payload();});await f.client.prefetch('b',0,readingDefaults.prefetch);assert.equal(calls,5);assert.equal(f.book.chapters.filter(c=>c.content).length,5);assert.equal(f.book.chapters[1].communityReviews[0].count,8);await f.client.ensure('b',1);assert.equal(calls,5);assert.equal(f.book.index,0);assert.equal(f.book.progress,.4);assert.equal(f.status.at(-1).loading,false);});
test('上限100真实执行，并发最多两个；调整立即使用新数量',async()=>{let calls=0,active=0,max=0;const f=fixture(async()=>{calls++;active++;max=Math.max(max,active);await Promise.resolve();active--;return payload();});await f.client.prefetch('b',0,500);assert.equal(calls,100);assert.ok(max<=2);f.move(105);await f.client.prefetch('b',105,2);assert.equal(calls,102);assert.equal(f.book.chapters[108].content,undefined);});
test('前台和预缓存共用请求，晚到结果不覆盖新的阅读位置',async()=>{let finish,calls=0;const f=fixture(async()=>{calls++;return new Promise(resolve=>{finish=resolve;});});const a=f.client.ensure('b',1),b=f.client.ensure('b',1);f.move(8);finish(payload());await Promise.all([a,b]);assert.equal(calls,1);assert.equal(f.book.index,8);assert.equal(f.book.chapters[1].content,'正文');});
test('取消停止后续队列，清空缓存后在途结果不回写',async()=>{const pending=[];let calls=0;const f=fixture(async()=>{calls++;return new Promise(resolve=>pending.push(resolve));});const work=f.client.prefetch('b',0,100);assert.equal(calls,2);f.client.invalidate();pending.forEach(resolve=>resolve(payload()));await work;assert.equal(calls,2);assert.equal(f.book.chapters.filter(c=>c.content).length,0);});
test('缓存失败中止队列并保留真实错误',async()=>{const f=fixture(async()=>{throw Error('账号未登录');});await f.client.prefetch('b',0,5);assert.equal(f.status.at(-1).error,'账号未登录');assert.equal(f.status.at(-1).loading,false);});
test('缓存保留段评版本，旧配置迁移为系统昼夜配色',async()=>{const f=fixture(async()=>payload());await f.client.ensure('b',1);assert.equal(f.book.chapters[1].communityVersion,2);const s=migrateReadingPolicy({followSystem:false,bindReaderTheme:true,prefetch:100,size:24});assert.equal(s.followSystem,true);assert.equal(s.bindReaderTheme,false);assert.equal(s.prefetch,100);assert.equal(s.size,24);assert.equal(readingColors(s,'light').background,'#DCE8DC');assert.equal(readingColors({...s,bindReaderTheme:true},'dark').background,'#1C1C1E');assert.equal(readingColors(s,'dark').image,null);assert.equal(cacheLimit(0),0);assert.equal(cacheLimit(1000),100);assert.equal(cacheLimit('bad'),5);});

test('更换线路后补取段评，不复用旧线路地址或重复请求新线路',async()=>{let calls=0;const f=fixture(async()=>{calls++;return payload();});await f.client.ensure('b',1);f.server('https://next.example');await f.client.ensure('b',1);assert.equal(calls,2);assert.equal(f.book.chapters[1].cacheSourceOrigin,'https://next.example');await f.client.ensure('b',1);assert.equal(calls,2);});

test('漫画章节旧缓存缺少图片数组时自动重新拉取，不被占位文字卡死',async()=>{
  let book={id:'c',contentType:'comic',source:{bookSourceName:'大灰狼聚合',dahuilang:{server:'https://test.example'}},index:0,chapters:[{title:'第1话',url:'comic:1',isComic:true,content:'[漫画第 1 页]'}]};
  let calls=0;
  const cache=createChapterCache({
    getBook:()=>book,
    patchChapter:(_,idx,p)=>{book={...book,chapters:book.chapters.map((c,i)=>i===idx?{...c,...p}:c)};},
    fetchChapter:async()=>{calls++;return {content:'[漫画第 1 页]',images:['https://img.example/1.jpg'],isComic:true};}
  });
  const res=await cache.ensure('c',0);
  assert.equal(calls,1);
  assert.deepEqual(res.images,['https://img.example/1.jpg']);
  await cache.ensure('c',0);
  assert.equal(calls,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {downloadSourceText,extractSourceUrl,classifyImportInput} from '../src/source-import.mjs';
import {previewImportSources} from '../src/rules.mjs';
const sample = JSON.stringify({bookSourceName:'测试书源',bookSourceUrl:'https://example.org'});
test('链接下载验证 JSON，支持 BOM 并保留规则', async()=>{
  let requested;
  const text=await downloadSourceText(' https://example.org/source.json ',{fetcher:async(url,options)=>{requested=url;assert.match(options.headers.Accept,/json/);return new Response('\uFEFF'+sample);}});
  assert.equal(requested,'https://example.org/source.json');assert.equal(text,sample);
});
test('拒绝错误地址、非书源 JSON、网页和 HTTP 错误',async()=>{
  for(const input of ['not a url','file:///tmp/source.json','https://user:pass@example.org/source.json'])
    await assert.rejects(()=>downloadSourceText(input));
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>new Response('<html>登录</html>')}),/网页/);
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>new Response('{}')}),/缺少/);
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>new Response('not json')}),/有效/);
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>new Response('',{status:403})}),/403/);
});
test('下载断网、超时、超大文件有明确错误',async()=>{
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>{throw new TypeError('fetch failed');}}),/无法连接/);
  await assert.rejects(()=>downloadSourceText('https://example.org',{timeout:5,fetcher:async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))))}),/超时/);
  await assert.rejects(()=>downloadSourceText('https://example.org',{fetcher:async()=>new Response(sample,{headers:{'content-length':String(5*1024*1024)}})}),/4 MB/);
});
test('智能识别 legado 链接、分享文本网址与书源 JSON',()=>{
  assert.equal(
    extractSourceUrl('legado://import/bookSource?src=https%3A%2F%2Fexample.org%2Fs.json'),
    'https://example.org/s.json'
  );
  assert.equal(
    extractSourceUrl('好用书源分享 https://example.org/pack.json 复制导入'),
    'https://example.org/pack.json'
  );
  assert.deepEqual(classifyImportInput('https://example.org/a.json'),{kind:'url',url:'https://example.org/a.json'});
  assert.equal(classifyImportInput(sample).kind,'json');
});
test('导入预览单条容错、区分新增覆盖，并正确识别大灰狼 5.11.14 专用适配',()=>{
  const pack=JSON.stringify([
    {bookSourceName:'🍅大灰狼聚合5.11.14(vip完全版)',bookSourceUrl:'大灰狼融合VIP5.0',jsLib:"var host=['https://v5.langge.uk'];",loginUi:'[]'},
    {bookSourceName:'已有普通源',bookSourceUrl:'https://old.example',ruleContent:{content:'#c@text'}},
    {bookSourceName:'坏条目缺地址'}
  ]);
  const preview=previewImportSources(pack,[{bookSourceName:'已有普通源',bookSourceUrl:'https://old.example'}]);
  assert.equal(preview.summary.total,3);
  assert.equal(preview.summary.valid,2);
  assert.equal(preview.summary.added,1);
  assert.equal(preview.summary.updated,1);
  assert.equal(preview.summary.skipped,1);
  const dhl=preview.items.find(x=>x.source.bookSourceUrl==='大灰狼融合VIP5.0');
  assert.equal(dhl.compatibility,'dedicated');
  assert.deepEqual(dhl.source.warnings,[]);
  const old=preview.items.find(x=>x.source.bookSourceUrl==='https://old.example');
  assert.equal(old.status,'update');
  assert.equal(old.compatibility,'ready');
});

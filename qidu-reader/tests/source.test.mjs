import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {search,catalog,chapterText,isDynamicContentSource} from '../src/source.mjs';
import {configureDynamicHtmlRenderer,extractCssSelectorForWait} from '../src/web-extract.mjs';
test('CSS 书源完整搜索、目录、正文流程',async()=>{
  const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(req.url.startsWith('/search')?'<div class="book"><a href="/book">测试书</a><span>作者甲</span></div>':req.url==='/book'?'<a class="toc" href="/toc">目录</a>':req.url==='/toc'?'<div class="chapter"><a href="/chapter">第一章</a></div>':'<div id="content"><p>测试段落一。</p><p>测试段落二。</p></div>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {const source={bookSourceUrl:base,searchUrl:'/search?q={{key}}',ruleSearch:{bookList:'.book',name:'a@text',author:'span@text',bookUrl:'a@href'},ruleBookInfo:{tocUrl:'.toc@href'},ruleToc:{chapterList:'.chapter',chapterName:'a@text',chapterUrl:'a@href'},ruleContent:{content:'#content p@text'}};
    const books=await search(source,'测试');assert.equal(books[0].title,'测试书');assert.equal(books[0].url,base+'/book');
    const chapters=await catalog(source,books[0]);assert.equal(chapters[0].title,'第一章');assert.equal(await chapterText(source,chapters[0]),'测试段落一。\n\n测试段落二。');
    const legacy={...source,ruleSearch:{bookList:'class.book',name:'tag.a.0@text',author:'tag.span@text',bookUrl:'tag.a.0@href'}};
    assert.equal((await search(legacy,'测试'))[0].title,'测试书');
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('JSON 书源完整流程及分页合并与循环保护',async()=>{
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url.startsWith('/s?'))res.end(JSON.stringify({books:[{name:'JSON书',url:'/b'}]}));
    else if(req.url==='/b')res.end(JSON.stringify({chapters:[{name:'第一节',url:'/c'}]}));
    else if(req.url==='/c')res.end(JSON.stringify({body:'JSON 正文第一页',next:'/c2'}));
    else if(req.url==='/c2')res.end(JSON.stringify({body:'JSON 正文第二页'}));
    else res.end(JSON.stringify({body:'循环页',next:'/loop'}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const source={bookSourceUrl:base,searchUrl:'/s?q={{key}}',ruleSearch:{bookList:'$.books',name:'$.name',bookUrl:'$.url'},ruleToc:{chapterList:'$.chapters',chapterName:'$.name',chapterUrl:'$.url'},ruleContent:{content:'$.body'}};
    const books=await search(source,'测试');assert.equal(books[0].title,'JSON书');
    const chapters=await catalog(source,books[0]);
    assert.equal(await chapterText(source,chapters[0]),'JSON 正文第一页');
    assert.equal(await chapterText({...source,ruleContent:{content:'$.body',nextContentUrl:'$.next'}},chapters[0]),'JSON 正文第一页\n\nJSON 正文第二页');
    await assert.rejects(()=>chapterText({...source,ruleContent:{content:'$.body',nextContentUrl:'$.next'}},{url:base+'/loop'}),/循环/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('支持 XPath 与多页目录自动合并（书海阁风格）',async()=>{
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/toc1'){
      res.end('<ul id="bookIndexList"><li><a href="/c1">第1章</a></li><li><a href="/c2">第2章</a></li></ul><div id="indexPager"><a href="/toc2">下一页</a></div>');
    }else if(req.url==='/toc2'){
      res.end('<ul id="bookIndexList"><li><a href="/c2">第2章</a></li><li><a href="/c3">第3章</a></li></ul><div id="indexPager"><span>末页</span></div>');
    }else{
      res.end('<div class="body"><p>正文内容</p></div>');
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const source={
      bookSourceUrl:base,
      ruleToc:{
        chapterList:'@css:#bookIndexList li',
        chapterName:'@css:a@text',
        chapterUrl:'@css:a@href',
        nextTocUrl:'//div[@id="indexPager"]/a[normalize-space(.)="下一页"]/@href'
      }
    };
    const chapters=await catalog(source,{url:base+'/toc1'});
    assert.deepEqual(chapters.map(c=>c.title),['第1章','第2章','第3章']);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('支持 POST 搜索、正则替换、|| 备选与 && 合并规则',async()=>{
  const server=http.createServer((req,res)=>{
    let raw='';
    req.on('data',c=>{raw+=c;});
    req.on('end',()=>{
      res.setHeader('Content-Type','text/html; charset=utf-8');
      if(req.url==='/post-search'){
        assert.equal(req.method,'POST');
        assert.match(raw,/q=%E6%B5%8B%E8%AF%95/);
        res.end('<div class="item"><a class="title" href="/b1">【精选】测试书</a><span class="alt-author">作者：张三</span></div>');
      }else{
        res.end('<div id="c"><p>正文一广告词</p><p>正文二</p></div>');
      }
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const source={
      bookSourceUrl:base,
      searchUrl:'/post-search,{"method":"POST","body":"q={{key}}&p={{page}}"}',
      ruleSearch:{
        bookList:'.item',
        name:'.title@text##【精选】##',
        author:'.missing@text||.alt-author@text##作者：##',
        bookUrl:'.title@href'
      },
      ruleContent:{content:'#c p@text##广告词##'}
    };
    const books=await search(source,'测试');
    assert.equal(books[0].title,'测试书');
    assert.equal(books[0].author,'张三');
    const text=await chapterText(source,{url:base+'/c1'});
    assert.equal(text,'正文一\n\n正文二');
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('静态HTML为空骨架时自动触发动态WebView渲染兜底并记忆该域名',async()=>{
  assert.equal(extractCssSelectorForWait('@css:.readChapterAppendBody > p@text'),'.readChapterAppendBody > p');
  let staticHits=0, dynamicHits=0;
  const server=http.createServer((req,res)=>{
    staticHits++;
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<div id="showReading" class="readBox"></div>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  configureDynamicHtmlRenderer(async(url,{waitSelector})=>{
    dynamicHits++;
    assert.equal(waitSelector,'.readChapterAppendBody > p');
    return '<div class="readChapterAppendBody"><p>动态渲染第一段</p><p>动态渲染第二段</p></div>';
  });
  try {
    const source={bookSourceUrl:base,ruleContent:{content:'@css:.readChapterAppendBody > p@text'}};
    const text1=await chapterText(source,{url:base+'/c1'});
    assert.equal(text1,'动态渲染第一段\n\n动态渲染第二段');
    assert.equal(isDynamicContentSource(source),true);
    assert.equal(staticHits,1);
    assert.equal(dynamicHits,1);
    // Second chapter on the same origin goes straight to dynamic renderer without wasting a static request
    const text2=await chapterText(source,{url:base+'/c2'});
    assert.equal(text2,'动态渲染第一段\n\n动态渲染第二段');
    assert.equal(staticHits,1);
    assert.equal(dynamicHits,2);
  }finally{
    configureDynamicHtmlRenderer(null);
    await new Promise(resolve=>server.close(resolve));
  }
});

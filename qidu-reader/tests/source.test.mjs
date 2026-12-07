import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {search,catalog,chapterText,isDynamicContentSource,hasDiscovery,parseExploreEntries,discoveryCategories,discover} from '../src/source.mjs';
import {parseSearchRequest} from '../src/rules.mjs';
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

test('通用书源发现页：解析换行/JSON分类、自动支持书海阁、翻页与 ruleSearch 回退',async()=>{
  const shuhai = {
    bookSourceUrl: 'https://book.washai.net',
    bookSourceName: '书海阁（v4）',
    enabledExplore: false,
    ruleSearch: {bookList: 'article.classBookCard', name: 'h4@text', bookUrl: 'a@href'}
  };
  assert.equal(hasDiscovery(shuhai), true);
  const shuhaiEntries = parseExploreEntries(shuhai);
  assert.equal(shuhaiEntries.length, 9);
  assert.equal(shuhaiEntries[0].title, '全部书库');
  assert.match(shuhaiEntries[1].url, /c=1&page=\{\{page\}\}/);

  const jsonExploreSource = {
    bookSourceUrl: 'https://example.test',
    exploreUrl: JSON.stringify([
      {title: '男频分组', url: ''},
      {title: '玄幻榜', url: '/rank/1?p={{page}}'},
      {title: '跳过JS', url: '@js:bad()'}
    ]),
    ruleExplore: {bookList: '.item', name: '.n@text', bookUrl: 'a@href'}
  };
  const jsonEntries = parseExploreEntries(jsonExploreSource);
  assert.equal(jsonEntries.length, 1);
  assert.equal(jsonEntries[0].group, '男频分组');
  assert.equal(jsonEntries[0].title, '玄幻榜');

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/list/1_1.html') {
      res.end('<div class="b"><a href="/book/1" title="发现书一">发现书一</a><span class="au">作者A</span><img src="/c1.jpg"></div>');
    } else if (req.url === '/list/1_2.html') {
      res.end('<div class="b"><a href="/book/2" title="发现书二">发现书二</a><span class="au">作者B</span></div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const source = {
      bookSourceUrl: base,
      exploreUrl: '分类头部::\n玄幻::/list/1_{{page}}.html\n无翻页::/list/1_1.html',
      ruleExplore: {bookList: '.b', name: 'a@text', author: '.au@text', bookUrl: 'a@href', coverUrl: 'img@src'}
    };
    assert.equal(hasDiscovery(source), true);
    const cats = await discoveryCategories(source);
    assert.equal(cats.length, 2);
    assert.equal(cats[0].group, '分类头部');

    const p1 = await discover(source, cats[0], 1);
    assert.equal(p1.length, 1);
    assert.equal(p1[0].title, '发现书一');
    assert.equal(p1[0].author, '作者A');
    assert.equal(p1[0].coverUrl, base + '/c1.jpg');

    const p2 = await discover(source, cats[0], 2);
    assert.equal(p2.length, 1);
    assert.equal(p2[0].title, '发现书二');

    // 不含 {{page}} 的分类翻第 2 页返回空数组，避免重复刷出第 1 页
    const p2NoPage = await discover(source, cats[1], 2);
    assert.deepEqual(p2NoPage, []);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('小原文学网风格：id.newlist@tag.a 链式目录、@title/href、@html 正文转纯文本与 POST 表单静态提取',async()=>{
  const jsSearch = `@js:\nvar U = 'https://www.min-yuan.com';\nvar options = { method: 'POST', body: 'searchkey=' + java.encodeURI(key) };\nU + '/search/,' + JSON.stringify(options)`;
  const req = parseSearchRequest({bookSourceUrl: 'https://www.min-yuan.com', searchUrl: jsSearch}, '剑来');
  assert.equal(req.url, 'https://www.min-yuan.com/search/');
  assert.equal(req.method, 'POST');
  assert.equal(req.body, 'searchkey=%E5%89%91%E6%9D%A5');

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/book/100/') {
      res.end('<div id="newlist"><a href="/book/100/1.html" title="第1章 初入江湖">第1章</a><a href="/book/100/2.html" title="第2章 风云起">第2章</a></div>');
    } else if (req.url === '/book/100/1.html') {
      res.end('<div id="booktxt"><p>第一段内容。</p><br><p>第二段内容。</p><script>bad()</script></div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const source = {
      bookSourceUrl: base,
      ruleToc: {
        chapterList: 'id.newlist@tag.a',
        chapterName: '@title',
        chapterUrl: 'href'
      },
      ruleContent: {
        content: 'id.booktxt@html'
      }
    };
    const chapters = await catalog(source, {url: base + '/book/100/'});
    assert.deepEqual(chapters.map(c => c.title), ['第1章 初入江湖', '第2章 风云起']);
    assert.equal(chapters[0].url, base + '/book/100/1.html');

    const text = await chapterText(source, chapters[0]);
    assert.equal(text, '第一段内容。\n\n第二段内容。');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('支持宽松 JSON 搜索参数、302 直达书籍详情页与小原文学网无误报搜索警告', async () => {
  const {importSources} = await import('../src/rules.mjs');
  const [imported] = importSources(JSON.stringify([{
    bookSourceName: '小原文学网测试',
    bookSourceUrl: 'https://www.min-yuan.com',
    searchUrl: `@js:\nvar U = 'https://www.min-yuan.com';\nvar options = { method: 'POST', body: 'searchkey=' + java.encodeURI(key) };\nU + '/search/,' + JSON.stringify(options)`,
    ruleSearch: {bookList: '.item', name: 'a@title', bookUrl: 'a@href'}
  }]));
  assert.equal(imported.warnings.some(w => w.includes('当前无法搜索')), false);

  const looseReq = parseSearchRequest({
    bookSourceUrl: 'https://example.test',
    searchUrl: `/s.php,{method: 'POST', body: 'q={{key}}',}`
  }, '神宠');
  assert.equal(looseReq.url, 'https://example.test/s.php');
  assert.equal(looseReq.method, 'POST');
  assert.equal(looseReq.body, 'q=%E7%A5%9E%E5%AE%A0');

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/search')) {
      res.writeHead(302, {Location: '/book/999/'});
      res.end();
    } else if (req.url === '/book/999/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<h1>神宠供应商</h1><span class="au">作者乙</span><div class="desc">精准直达简介</div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const source = {
      bookSourceUrl: base,
      searchUrl: '/search?q={{key}}',
      ruleSearch: {bookList: '.never-exists', name: 'a@text', bookUrl: 'a@href'},
      ruleBookInfo: {name: 'h1@text', author: '.au@text', intro: '.desc@text'}
    };
    const books = await search(source, '神宠供应商');
    assert.equal(books.length, 1);
    assert.equal(books[0].title, '神宠供应商');
    assert.equal(books[0].author, '作者乙');
    assert.equal(books[0].url, base + '/book/999/');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

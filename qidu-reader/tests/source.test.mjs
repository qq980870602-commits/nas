import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {bookInfo,search,catalog,chapterText,isDynamicContentSource,hasDiscovery,parseExploreEntries,discoveryCategories,discover} from '../src/source.mjs';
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

test('XIU2 通用规则：模板插值 {{$.id}}、ruleBookInfo.init、安全 @js 变换、CSS 简写索引与 replaceRegex', async () => {
  const {importSources} = await import('../src/rules.mjs');
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/search')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({data: [{book_id: '777', title: '酷我测试', author_name: '作者丙', category_name: '玄幻', status: '30'}]}));
    } else if (req.url === '/api/book/777') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({data: {book_id: '777', title: '酷我测试', intro: '简介内容'}}));
    } else if (req.url === '/api/book/777/chapters') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({data: [{book_id: '777', chapter_id: '10', chapter_title: '第1章 开篇'}]}));
    } else if (req.url === '/api/book/777/chapters/10') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({data: {content: '第一段正文。\n(本章完)'}}));
    } else if (req.url.startsWith('/html/search')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<div class="item" onclick="go(\'/b/9.html\', \'\', \'\')"><span class="t">阅友测试</span><div class="meta"><span>作者丁</span><span>玄幻</span><span>连载</span></div></div>');
    } else if (req.url === '/b/9.html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<div id="lbks"><dl><dt>最新</dt><dd><a href="/old">跳过</a></dd><dt>正文卷</dt><dd><a href="/c/1">第1章</a></dd><dd><a href="/c/2">第2章</a></dd></dl></div>');
    } else if (req.url === '/c/1') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<div class="word_read"><p>正文一</p><p>正文二</p><p>尾标广告</p></div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const [apiSource] = importSources(JSON.stringify([{
      bookSourceName: '酷我风格API',
      bookSourceUrl: base,
      searchUrl: '/api/search?k={{key}}',
      ruleSearch: {
        bookList: '$.data',
        name: '$.title',
        author: '$.author_name',
        kind: '{{$.category_name}},{{$.status}}@js:result.replace(/30/,"连载").replace(/50/,"完结")',
        bookUrl: '/api/book/{{$.book_id}}'
      },
      ruleBookInfo: {init: '$.data', name: '$.title', intro: '$.intro', tocUrl: '/api/book/{{$.book_id}}/chapters'},
      ruleToc: {chapterList: '$.data', chapterName: '$.chapter_title', chapterUrl: '/api/book/{{$.book_id}}/chapters/{{$.chapter_id}}'},
      ruleContent: {content: '$.data.content', replaceRegex: '##\\(本章完\\)$'}
    }]));
    assert.deepEqual(apiSource.warnings, []);
    const books = await search(apiSource, '酷我');
    assert.equal(books[0].title, '酷我测试');
    assert.equal(books[0].category, '玄幻,连载');
    assert.equal(books[0].url, base + '/api/book/777');
    const chaps = await catalog(apiSource, books[0]);
    assert.equal(chaps.length, 1);
    assert.equal(chaps[0].url, base + '/api/book/777/chapters/10');
    const body = await chapterText(apiSource, chaps[0]);
    assert.equal(body, '第一段正文。');

    const [htmlSource] = importSources(JSON.stringify([{
      bookSourceName: '阅友与XPath风格',
      bookSourceUrl: base,
      searchUrl: '/html/search?k={{key}}',
      ruleSearch: {
        bookList: '.item',
        name: '.t@text',
        author: '.meta span.0@text',
        kind: '.meta span.1:2@text',
        bookUrl: "@onclick@js:result.match(/\\('(.*?)', '', ''\\)/)[1]"
      },
      ruleToc: {
        chapterList: '//div[@id="lbks"]/dl/dt[last()]/following-sibling::dd/a',
        chapterName: 'text',
        chapterUrl: 'href'
      },
      ruleContent: {content: 'class.word_read.0@tag.p.!-1@text'}
    }]));
    assert.deepEqual(htmlSource.warnings, []);
    const hbooks = await search(htmlSource, '阅友');
    assert.equal(hbooks[0].url, base + '/b/9.html');
    assert.equal(hbooks[0].author, '作者丁');
    const hchaps = await catalog(htmlSource, hbooks[0]);
    assert.deepEqual(hchaps.map(c => c.title), ['第1章', '第2章']);
    const hbody = await chapterText(htmlSource, hchaps[0]);
    assert.equal(hbody, '正文一\n\n正文二');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('美阅书屋风格：XPath 末尾直拼 @text/@href/@src、following:: 轴与 Cloudflare 403 清晰提示', async () => {
  const {importSources} = await import('../src/rules.mjs');
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/cf')) {
      res.writeHead(403, {'Content-Type': 'text/html; charset=utf-8'});
      res.end('<html><head><title>Just a moment...</title></head><body>challenges.cloudflare.com</body></html>');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url.startsWith('/search')) {
      res.end('<main><article><h3><a href="/book/1">国民律师</a></h3><a href="/author/1">青衫</a><img src="/c.jpg"/></article></main>');
    } else if (req.url === '/book/1') {
      res.end('<h1>国民律师</h1><article><p>简介文本</p></article><section><h2>最新章节</h2><a href="/read/999">跳过最新</a></section><section><h2>全部章节</h2><div><a href="/read/1">第1章 开庭</a><a href="/read/2">第2章 辩护</a></div></section>');
    } else if (req.url === '/read/1') {
      res.end('<h1>第1章 开庭</h1><article><p>第一段正文。</p><p>第二段正文。</p></article>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const [meiSource] = importSources(JSON.stringify([{
      bookSourceName: '美阅书屋',
      bookSourceUrl: base,
      searchUrl: base + '/search?searchkey={{key}}',
      ruleSearch: {
        bookList: '//main//article',
        name: '//h3/a@text',
        bookUrl: '//h3/a@href',
        author: "//a[contains(@href,'/author/')]@text",
        coverUrl: '//img@src'
      },
      ruleBookInfo: {name: '//h1@text', intro: '//article/p@text'},
      ruleToc: {
        chapterList: "//h2[contains(text(),'全部章节')]/following::a[contains(@href,'/read/')]",
        chapterName: 'text',
        chapterUrl: '@href'
      },
      ruleContent: {content: '//article/p@text'}
    }]));
    assert.deepEqual(meiSource.warnings, []);
    const books = await search(meiSource, '国民律师');
    assert.equal(books.length, 1);
    assert.equal(books[0].title, '国民律师');
    assert.equal(books[0].author, '青衫');
    assert.equal(books[0].coverUrl, base + '/c.jpg');

    const chaps = await catalog(meiSource, books[0]);
    assert.deepEqual(chaps.map(c => c.title), ['第1章 开庭', '第2章 辩护']);

    const body = await chapterText(meiSource, chaps[0]);
    assert.equal(body, '第一段正文。\n\n第二段正文。');

    await assert.rejects(
      () => search({...meiSource, searchUrl: base + '/cf?q={{key}}'}, '国民律师'),
      /Cloudflare 人机验证/
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('目录自愈：自动跟进折叠目录页并在 following:: 锚点变动时兜底提取章节', async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/book/folded') {
      res.end('<h1>国民律师</h1><a href="/book/folded/chapters">查看全部章节</a>');
    } else if (req.url === '/book/folded/chapters') {
      res.end('<h3>章节列表</h3><ul><li><a href="/read/1">第1章 庭审</a></li><li><a href="/read/2">第2章 胜诉</a></li></ul>');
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
        chapterList: "//h2[contains(text(),'全部章节')]/following::a[contains(@href,'/read/')]",
        chapterName: 'text',
        chapterUrl: '@href'
      }
    };
    const chaps = await catalog(source, {url: base + '/book/folded'});
    assert.deepEqual(chaps.map(c => c.title), ['第1章 庭审', '第2章 胜诉']);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('正文自愈与目录正序去重：XPath 等待选择器、放宽 /p->//p、容器兜底与顶部最新章归位', async () => {
  const {extractCssSelectorForWait} = await import('../src/web-extract.mjs');
  assert.equal(extractCssSelectorForWait('//article/p@text'), 'article p, article');
  assert.equal(extractCssSelectorForWait('//div[@id="content"]//p@text'), '#content p, #content');
  assert.equal(extractCssSelectorForWait('id.chaptercontent@text'), '#chaptercontent');

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/book/mixed-order') {
      // 顶部倒序最新 3 章 + 下方正序 1..5 章，且标题不是 <h2>全部章节</h2>
      res.end(
        '<h1>国民律师</h1>' +
        '<div class="latest"><a href="/read/5">第5章 宣判</a><a href="/read/4">第4章 辩论</a><a href="/read/3">第3章 举证</a></div>' +
        '<div class="list"><a href="/read/1">第1章 受理</a><a href="/read/2">第2章 立案</a><a href="/read/3">第3章 举证</a><a href="/read/4">第4章 辩论</a><a href="/read/5">第5章 宣判</a></div>'
      );
    } else if (req.url === '/read/nested-p') {
      res.end('<h1>第1章 受理</h1><article><div class="inner"><p>法庭内一片安静，所有人都在等待书记员宣读纪律。</p><p>徐德整理好卷宗，神色从容地走上辩护席。</p></div></article>');
    } else if (req.url === '/read/br-only') {
      res.end('<h1>第2章 立案</h1><article><h1>第2章 立案</h1>法官敲响法槌，宣布今日庭审正式开始。<br><br>原告代理律师率先起立发表起诉意见，情绪颇为激动。</article>');
    } else if (req.url === '/read/alt-container') {
      res.end(
        '<header><nav><a href="/">首页</a><a href="/rank">榜单</a><a href="/shelf">书架</a></nav></header>' +
        '<div id="chaptercontent">午后的阳光透过审判庭高大的落地窗洒在实木桌面上，灰尘在光柱里缓缓浮动。徐德翻开证据目录第三页，沉稳地指出对方提交的复印件缺少关键签章，依法不应采信。旁听席上顿时响起一阵低低的议论声。</div>'
      );
    } else if (req.url === '/read/tailwind-cluster') {
      res.end(
        '<header><p>顶部小标语</p></header>' +
        '<section class="tw-a91x space-y-4">' +
        '<p>庭审进入辩论阶段，公诉人重新梳理了案发当晚的时间线，并展示了关键的监控截图。</p>' +
        '<p>徐德微微颔首，不急不缓地提出三点质疑：首先，监控录像存在十二分钟的剪辑空缺；其次，证人笔录前后矛盾。</p>' +
        '<p>随着最后一份原始通话清单投射到大屏幕上，法庭内鸦雀无声，审判长神情凝重地记录下全部质证要点。</p>' +
        '</section>'
      );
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
        chapterList: "//h2[contains(text(),'全部章节')]/following::a[contains(@href,'/read/')]",
        chapterName: 'text',
        chapterUrl: '@href'
      },
      ruleContent: {
        content: '//article/p@text'
      }
    };
    const chaps = await catalog(source, {url: base + '/book/mixed-order'});
    assert.deepEqual(chaps.map(c => c.title), ['第1章 受理', '第2章 立案', '第3章 举证', '第4章 辩论', '第5章 宣判']);

    const nestedBody = await chapterText(source, {title: '第1章 受理', url: base + '/read/nested-p'});
    assert.match(nestedBody, /法庭内一片安静/);
    assert.match(nestedBody, /徐德整理好卷宗/);

    const brBody = await chapterText(source, {title: '第2章 立案', url: base + '/read/br-only'});
    assert.match(brBody, /法官敲响法槌/);
    assert.match(brBody, /原告代理律师率先起立/);

    const altBody = await chapterText(source, {title: '第3章 举证', url: base + '/read/alt-container'});
    assert.match(altBody, /午后的阳光透过审判庭/);
    assert.match(altBody, /旁听席上顿时响起一阵低低的议论声/);

    const clusterBody = await chapterText(source, {title: '第4章 辩论', url: base + '/read/tailwind-cluster'});
    assert.match(clusterBody, /庭审进入辩论阶段/);
    assert.match(clusterBody, /审判长神情凝重/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('笔说阁与手动网页验证会话：Cloudflare 拦截带 challengeUrl、验证后复用 WebView 会话并恢复正序目录', async () => {
  const {
    clearVerifiedWebViewOrigins,
    configureDynamicHtmlRenderer,
    isCloudflareChallengeError,
    isCloudflareChallengeHtml,
    isOriginWebViewVerified,
    markOriginWebViewVerified,
    siteRootForUrl
  } = await import('../src/web-extract.mjs');

  assert.equal(isCloudflareChallengeHtml('<title>Just a moment...</title><div>cf_chl_opt</div>'), true);
  assert.equal(isCloudflareChallengeHtml('<title>正常小说</title><script src="https://static.cloudflareinsights.com/beacon.min.js"></script>'), false);
  assert.equal(siteRootForUrl('https://m.biqugexs9.com/search.php'), 'biqugexs9.com');
  assert.equal(siteRootForUrl('https://www.biqugexs9.com/175_175436/'), 'biqugexs9.com');

  const server = http.createServer((req, res) => {
    res.writeHead(403, {'Content-Type': 'text/html; charset=utf-8'});
    res.end('<html><head><title>Just a moment...</title></head><body>challenges.cloudflare.com</body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const src = {
    bookSourceName: '笔说阁',
    bookSourceUrl: base,
    searchUrl: `${base}/search.php,{'method':'POST','body':'keyword={{key}}'}`,
    ruleSearch: {
      bookList: 'class.bookbox',
      name: 'class.bookname.0@tag.a.0@text',
      author: 'class.author.0@text##作者：',
      bookUrl: 'tag.a.0@href'
    },
    ruleBookInfo: {
      name: "//meta[@property='og:novel:book_name']/@content",
      author: "//meta[@property='og:novel:author']/@content"
    },
    ruleToc: {
      chapterList: 'id.list.0@tag.dd',
      chapterName: 'tag.a.0@text',
      chapterUrl: 'tag.a.0@href'
    },
    ruleContent: {
      content: 'id.content.0@textNodes'
    }
  };
  try {
    clearVerifiedWebViewOrigins();
    let caught = null;
    try {
      await search(src, '律师');
    } catch (e) {
      caught = e;
    }
    assert.equal(isCloudflareChallengeError(caught), true);
    assert.equal(caught.challengeUrl, `${base}/search.php`);

    // 模拟用户在可见弹窗手动完成验证后，切换至 WebView 共享会话
    markOriginWebViewVerified(`${base}/175_175436/`);
    assert.equal(isOriginWebViewVerified(`${base}/search.php`), true);

    const calls = [];
    configureDynamicHtmlRenderer(async (url, opts) => {
      calls.push({url, method: opts.method || 'GET', body: opts.body || ''});
      if (url.endsWith('/search.php')) {
        return {
          finalUrl: url,
          html: '<div class="bookbox"><a href="/175_175436/"><h4 class="bookname"><a href="/175_175436/">律师：从合法报复出轨开始！</a></h4></a><div class="author">作者：青衫仗剑行天涯</div></div>'
        };
      }
      if (url.endsWith('/175_175436/')) {
        // 顶部最新 2 章 + 底部正序 1..3 章，验证自动归位正序
        return {
          finalUrl: url,
          html: '<head><meta property="og:novel:book_name" content="律师：从合法报复出轨开始！"/><meta property="og:novel:author" content="青衫仗剑行天涯"/></head>' +
            '<div id="list"><dl><dt>最新</dt><dd><a href="/175_175436/3.html">第3章</a></dd><dd><a href="/175_175436/2.html">第2章</a></dd>' +
            '<dt>正文</dt><dd><a href="/175_175436/1.html">第1章</a></dd><dd><a href="/175_175436/2.html">第2章</a></dd><dd><a href="/175_175436/3.html">第3章</a></dd></dl></div>'
        };
      }
      if (url.endsWith('/1.html')) {
        return {finalUrl: url, html: '<div id="content">第一段正文。<br/><br/>第二段正文。</div>'};
      }
      if (url.endsWith('/expired.html')) {
        return {finalUrl: url, html: '<title>Just a moment...</title><div>cf-turnstile</div>'};
      }
      return '';
    });

    const books = await search(src, '律师');
    assert.equal(books.length, 1);
    assert.equal(books[0].title, '律师：从合法报复出轨开始！');
    assert.equal(calls[0].method, 'POST');
    assert.match(calls[0].body, /keyword=/);

    const chaps = await catalog(src, books[0]);
    assert.deepEqual(chaps.map(c => c.title), ['第1章', '第2章', '第3章']);

    const body = await chapterText(src, chaps[0]);
    assert.match(body, /第一段正文/);
    assert.match(body, /第二段正文/);

    // 若验证过期再次遇到 Cloudflare 挑战页，必须立刻中止报错，绝不静默绕过
    await assert.rejects(
      () => chapterText(src, {title: '过期章', url: `${base}/expired.html`}),
      err => isCloudflareChallengeError(err)
    );
  } finally {
    configureDynamicHtmlRenderer(null);
    clearVerifiedWebViewOrigins();
    await new Promise(resolve => server.close(resolve));
  }
});

test('新版书海阁（m.shuhaige.net）：POST搜索、tocUrl多页目录与 replaceRegex 去广告压缩空行', async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/search.html') {
      res.end('<ul class="list"><li><a href="/shu_100.html"><img src="/c.jpg"/></a><p class="bookname"><a href="/shu_100.html">龙族</a></p><p class="data"><a href="/author/jn">江南</a><span>玄幻</span></p><p class="intro">龙族简介</p></li></ul>');
    } else if (req.url === '/shu_100.html') {
      res.end('<h1>龙族</h1><a href="/100_1/">开始阅读</a>');
    } else if (req.url === '/100_1/') {
      res.end('<ul class="read"><li><a href="/100/1.html">第1章 序幕</a></li></ul><div class="caption"><a href="/100_2/">下一页</a></div>');
    } else if (req.url === '/100_2/') {
      res.end('<ul class="read"><li><a href="/100/2.html">第2章 学院</a></li></ul>');
    } else if (req.url === '/100/1.html') {
      res.end('<h1>第1章 序幕</h1><div class="content"><p>雨夜降临。</p><p>喜欢龙族请大家收藏：(m.shuhaige.net)书海阁</p><p>列车进站。</p></div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const src = {
      bookSourceName: '书海阁',
      bookSourceUrl: base,
      searchUrl: `${base}/search.html,{"method":"POST","body":"searchkey={{key}}"}`,
      ruleSearch: {
        bookList: "//ul[@class='list']/li",
        name: "//p[@class='bookname']/a@text",
        author: "//a[contains(@href,'/author/')]@text",
        bookUrl: "//a[contains(@href,'/shu_')]@href"
      },
      ruleBookInfo: {tocUrl: "//a[contains(text(),'阅读')]@href"},
      ruleToc: {
        chapterList: "//ul[@class='read']/li/a",
        chapterName: 'text',
        chapterUrl: '@href',
        nextTocUrl: "//div[@class='caption']//a[contains(text(),'下一页')]@href"
      },
      ruleContent: {
        content: "//div[@class='content']/p@text",
        replaceRegex: '##喜欢.{0,40}请大家收藏：.*|\\(m\\.shuhaige\\.net\\).*##'
      }
    };
    const books = await search(src, '龙族');
    assert.equal(books.length, 1);
    const chaps = await catalog(src, books[0]);
    assert.deepEqual(chaps.map(c => c.title), ['第1章 序幕', '第2章 学院']);
    const body = await chapterText(src, chaps[0]);
    assert.equal(body, '雨夜降临。\n\n列车进站。');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('带 JS 正文规则的书海阁/网页书源：安全剥离脚本并从已渲染页面自动提取正文（不执行未知 JS）', async () => {
  const {
    clearVerifiedWebViewOrigins,
    configureDynamicHtmlRenderer,
    extractCssSelectorForWait,
    markOriginWebViewVerified
  } = await import('../src/web-extract.mjs');

  assert.equal(
    extractCssSelectorForWait('@css:.readChapterAppendBody > p@text\n@js:java.webView(null, baseUrl, null)'),
    '.readChapterAppendBody > p'
  );

  let seenWaitSelector = '';
  try {
    markOriginWebViewVerified('https://book.washai.net/book/1/1.html');
    configureDynamicHtmlRenderer(async (url, opts) => {
      seenWaitSelector = opts.waitSelector || '';
      return {
        finalUrl: url,
        html: '<div id="showReading"><div class="readChapterAppendBody"><p>夜色深沉，府中灯火通明。</p><p>她推开雕花木门，目光平静地望向堂中众人。</p></div></div>'
      };
    });

    const jsShuhaiSource = {
      bookSourceName: '书海阁',
      bookSourceUrl: 'https://book.washai.net',
      ruleContent: {
        content: '<js>java.webView(null, baseUrl, ".readChapterAppendBody")</js>'
      }
    };
    const body = await chapterText(jsShuhaiSource, {title: '第1章', url: 'https://book.washai.net/book/1/1.html'});
    assert.equal(seenWaitSelector, '.readChapterAppendBody > p, .readChapterAppendBody, #showReading p');
    assert.match(body, /夜色深沉/);
    assert.match(body, /目光平静地望向堂中众人/);

    const prefixJsSource = {
      bookSourceName: '带尾部JS网页源',
      bookSourceUrl: 'https://book.washai.net',
      ruleContent: {
        content: '@css:.readChapterAppendBody > p@text\n@js:result.split("\\n").filter(Boolean).join("\\n")'
      }
    };
    const body2 = await chapterText(prefixJsSource, {title: '第1章', url: 'https://book.washai.net/book/1/1.html'});
    assert.match(body2, /夜色深沉/);
  } finally {
    configureDynamicHtmlRenderer(null);
    clearVerifiedWebViewOrigins();
  }
});

test('已验证站点若 WebView 动态渲染超时，发现页与正文自动降级直连且不重复触发第二次超时', async () => {
  const {
    clearVerifiedWebViewOrigins,
    configureDynamicHtmlRenderer,
    markOriginWebViewVerified
  } = await import('../src/web-extract.mjs');

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/rank/1') {
      res.end('<div class="item"><a href="/book/1">降级成功的书</a><span class="author">测试作者</span></div>');
    } else if (req.url === '/chapter/1') {
      res.end('<div id="content"><p>直连兜底成功读出的正文第一段。</p><p>第二段内容完整可读。</p></div>');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let webViewCalls = 0;
  try {
    markOriginWebViewVerified(base);
    configureDynamicHtmlRenderer(async () => {
      webViewCalls++;
      throw new Error('页面动态渲染超时，请稍后重试');
    });
    const src = {
      bookSourceName: '测试验证站',
      bookSourceUrl: base,
      exploreUrl: '热榜::/rank/1',
      ruleExplore: {bookList: 'class.item', name: 'tag.a.0@text', author: 'class.author.0@text', bookUrl: 'tag.a.0@href'},
      ruleContent: {content: 'id.content@p@text'}
    };
    const found = await discover(src, {title: '热榜', url: '/rank/1'}, 1);
    assert.equal(found.length, 1);
    assert.equal(found[0].title, '降级成功的书');
    assert.equal(webViewCalls, 1);

    const body = await chapterText(src, {title: '第1章', url: `${base}/chapter/1`});
    assert.match(body, /直连兜底成功读出的正文/);
    // Must only try WebView once for chapterText, NOT twice via load()!
    assert.equal(webViewCalls, 2);
  } finally {
    configureDynamicHtmlRenderer(null);
    clearVerifiedWebViewOrigins();
    await new Promise(resolve => server.close(resolve));
  }
});

test('超长分页目录首屏限制页数秒开，且后续分页报错时保留已抓取章节并记录下一页地址', async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/book/1.html') {
      res.end('<h1>长篇大作</h1><a id="allIndexLink" href="/toc/1.html">全部目录</a>');
    } else if (req.url === '/toc/1.html') {
      res.end('<link rel="next" href="/toc/2.html"/><ul id="list"><li><a href="/c/1">第1章</a></li><li><a href="/c/2">第2章</a></li></ul>');
    } else if (req.url === '/toc/2.html') {
      res.end('<link rel="next" href="/toc/3.html"/><ul id="list"><li><a href="/c/3">第3章</a></li></ul>');
    } else if (req.url === '/toc/3.html') {
      res.writeHead(429);
      res.end('Too Many Requests');
    } else {
      res.end('');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const src = {
      bookSourceName: '分页测试源',
      bookSourceUrl: base,
      ruleBookInfo: {name: 'h1@text', tocUrl: '@css:#allIndexLink@href'},
      ruleToc: {
        chapterList: '@css:#list li a',
        chapterName: 'text',
        chapterUrl: '@href',
        nextTocUrl: '@css:link[rel=next]@href'
      }
    };
    const info = await bookInfo(src, {title: '长篇大作', url: `${base}/book/1.html`});
    assert.equal(info.tocUrl, `${base}/toc/1.html`);
    const chaps = await catalog(src, info);
    assert.deepEqual(chaps.map(c => c.title), ['第1章', '第2章', '第3章']);
    assert.equal(chaps.nextTocUrl, `${base}/toc/3.html`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('已验证站点根域持久化恢复，且书海阁 VIP 未登录章返回明确引导而非模糊空正文', async () => {
  const {
    clearVerifiedWebViewOrigins,
    configureDynamicHtmlRenderer,
    getVerifiedWebViewOrigins,
    hydrateVerifiedWebViewOrigins,
    isOriginWebViewVerified
  } = await import('../src/web-extract.mjs');

  try {
    clearVerifiedWebViewOrigins();
    hydrateVerifiedWebViewOrigins(['washai.net', 'biqugexs9.com']);
    assert.equal(isOriginWebViewVerified('https://book.washai.net/book/1/2.html'), true);
    assert.ok(getVerifiedWebViewOrigins().includes('washai.net'));

    configureDynamicHtmlRenderer(async url => ({
      finalUrl: url,
      html: '<div id="showReading"></div><div id="vipPanel" class="txtwrap"><h3>此章为VIP章节，需要订阅后才能继续阅读</h3></div>'
    }));
    const src = {
      bookSourceName: '书海阁',
      bookSourceUrl: 'https://book.washai.net',
      ruleContent: {content: '@css:.readChapterAppendBody > p@text'}
    };
    await assert.rejects(
      () => chapterText(src, {title: '第299章', url: 'https://book.washai.net/book/1/299.html'}),
      /需登录\/VIP章节/
    );
  } finally {
    configureDynamicHtmlRenderer(null);
    clearVerifiedWebViewOrigins();
  }
});

test('分页目录增量合并与部分刷新绝不截断已有章节（避免 400+ 章回退为 200 章）', async () => {
  const {mergeRefreshedChapters} = await import('../src/chapter-refresh.mjs');
  const existing = Array.from({length: 200}, (_, i) => ({
    title: `第${i + 1}章`,
    url: `https://book.washai.net/c/${i + 1}`,
    ...(i === 97 ? {content: '已缓存的第98章正文'} : {})
  }));
  const page3And4 = Array.from({length: 200}, (_, i) => ({
    title: `第${i + 201}章`,
    url: `https://book.washai.net/c/${i + 201}`
  }));

  // 1) Continuation page append keeps chapters 1-200 and appends 201-400 while preserving reading index & cache
  const appended = mergeRefreshedChapters(existing, page3And4, 97, {append: true});
  assert.equal(appended.chapters.length, 400);
  assert.equal(appended.added, 200);
  assert.equal(appended.index, 97);
  assert.equal(appended.chapters[0].title, '第1章');
  assert.equal(appended.chapters[97].content, '已缓存的第98章正文');
  assert.equal(appended.chapters[399].title, '第400章');

  // 2) Partial refresh returning only pages 1-2 (200 chapters) never truncates a 400-chapter book back to 200
  const partialMerged = mergeRefreshedChapters(appended.chapters, existing, 350, {partial: true});
  assert.equal(partialMerged.chapters.length, 400);
  assert.equal(partialMerged.index, 350);
  assert.equal(partialMerged.chapters[399].title, '第400章');

  // 3) Tail-page check updates existing tail and appends brand new chapters (401-405)
  const tailWithNew = [
    {title: '第400章', url: 'https://book.washai.net/c/400'},
    {title: '第401章', url: 'https://book.washai.net/c/401'},
    {title: '第402章', url: 'https://book.washai.net/c/402'}
  ];
  const tailMerged = mergeRefreshedChapters(appended.chapters, tailWithNew, 97, {append: true});
  assert.equal(tailMerged.chapters.length, 402);
  assert.equal(tailMerged.added, 2);
  assert.equal(tailMerged.index, 97);
});

test('已验证多页目录默认一次拉取 5 页（覆盖 500 章）并记录末页地址 lastTocPageUrl', async () => {
  const {clearVerifiedWebViewOrigins, configureDynamicHtmlRenderer, hydrateVerifiedWebViewOrigins} = await import('../src/web-extract.mjs');
  try {
    clearVerifiedWebViewOrigins();
    hydrateVerifiedWebViewOrigins(['washai.net']);
    configureDynamicHtmlRenderer(async url => {
      const m = url.match(/\/list_(\d+)\.html/);
      const page = m ? Number(m[1]) : 1;
      const next = page < 5 ? `<a class="next" href="/list_${page + 1}.html">下一页</a>` : '';
      return {
        finalUrl: url,
        html: `<ul id="list"><li><a href="/c/${page}a">第${page}页A</a></li><li><a href="/c/${page}b">第${page}页B</a></li></ul>${next}`
      };
    });
    const src = {
      bookSourceName: '书海阁',
      bookSourceUrl: 'https://book.washai.net',
      ruleToc: {
        chapterList: '@css:#list li a',
        chapterName: 'text',
        chapterUrl: '@href',
        nextTocUrl: '@css:a.next@href'
      }
    };
    const chaps = await catalog(src, {title: '神宠供应商', url: 'https://book.washai.net/list_1.html'});
    assert.equal(chaps.length, 10);
    assert.equal(chaps.nextTocUrl, undefined);
    assert.equal(chaps.lastTocPageUrl, 'https://book.washai.net/list_5.html');
  } finally {
    configureDynamicHtmlRenderer(null);
    clearVerifiedWebViewOrigins();
  }
});

test('书海阁网页验证拦截第三方广告跳转（如 2.s9191hu.cc）并识别站内滑块验证弹窗', async () => {
  const {isAllowedSiteNavigationUrl, isCloudflareChallengeHtml} = await import('../src/web-extract.mjs');
  const base = 'https://book.washai.net/user/login.html';
  assert.equal(isAllowedSiteNavigationUrl('https://book.washai.net/book/123.html', base, {isTopFrame: true}), true);
  assert.equal(isAllowedSiteNavigationUrl('https://challenges.cloudflare.com/cdn-cgi/challenge-platform', base, {isTopFrame: true}), true);
  assert.equal(isAllowedSiteNavigationUrl('https://2.s9191hu.cc/ad/jump', base, {isTopFrame: true}), false);
  assert.equal(isAllowedSiteNavigationUrl('weixin://dl/business/', base, {isTopFrame: true}), false);
  assert.equal(isAllowedSiteNavigationUrl('https://2.s9191hu.cc/pixel.js', base, {isTopFrame: false}), true);

  assert.equal(isCloudflareChallengeHtml('<div class="front-guard-overlay"><h3 id="frontGuardTitle">需要安全验证</h3></div>'), true);
  assert.equal(isCloudflareChallengeHtml('<div>浏览器验证未完成，请刷新后重试</div>'), true);
  assert.equal(isCloudflareChallengeHtml('<div id="showReading"><p>正常小说正文内容</p></div>'), false);
});

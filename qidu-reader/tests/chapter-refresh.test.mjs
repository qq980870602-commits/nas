import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeRefreshedChapters} from '../src/chapter-refresh.mjs';

test('刷新目录新增最新连载章节，同时保留旧章缓存正文、段评和当前阅读位置', () => {
  const existing = [
    {title: '第1127章 旧章', url: 'u:1127', content: '正文1127', communityReviews: [{index: 0, count: 5}], communityLoaded: true},
    {title: '第1128章 当前章', url: 'u:1128', content: '正文1128', communityVersion: 2, cacheSourceOrigin: 'https://v5.langge.uk'}
  ];
  const fresh = [
    {title: '第1127章 旧章', url: 'u:1127'},
    {title: '第1128章 当前章', url: 'u:1128'},
    {title: '第1129章 你嫌疑很大！', url: 'u:1129'},
    {title: '第1130章 幽罗炼狱', url: 'u:1130'},
    {title: '第1131章 你怎么敢的？', url: 'u:1131'}
  ];
  const res = mergeRefreshedChapters(existing, fresh, 1);
  assert.equal(res.added, 3);
  assert.equal(res.chapters.length, 5);
  assert.equal(res.index, 1);
  assert.equal(res.chapters[0].content, '正文1127');
  assert.equal(res.chapters[0].communityReviews[0].count, 5);
  assert.equal(res.chapters[1].content, '正文1128');
  assert.equal(res.chapters[1].cacheSourceOrigin, 'https://v5.langge.uk');
  assert.equal(res.chapters[2].title, '第1129章 你嫌疑很大！');
  assert.equal(res.chapters[2].content, undefined);
});

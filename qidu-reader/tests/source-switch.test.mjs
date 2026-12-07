import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chineseToNumber,
  parseChapterNumber,
  normalizeChapterTitle,
  matchChapterIndex,
  rankSwitchCandidates,
  applySourceSwitch
} from '../src/source-switch.mjs';

test('换源章节号解析与标题归一化支持中英文数字与常见尾标', () => {
  assert.equal(chineseToNumber('二百五十四'), 254);
  assert.equal(chineseToNumber('一千零八'), 1008);
  assert.equal(chineseToNumber('十二'), 12);
  assert.equal(parseChapterNumber('第254章：诡异的研究所 [免费]'), 254);
  assert.equal(parseChapterNumber('第二百五十四章 诡异的研究所'), 254);
  assert.equal(parseChapterNumber('Chapter 42 Dawn'), 42);
  assert.equal(normalizeChapterTitle('第254章：诡异的研究所 [免费]'), '诡异的研究所');
  assert.equal(normalizeChapterTitle('第二百五十四章 诡异的研究所（1/2）'), '诡异的研究所');
});

test('换源智能对齐阅读进度：精确标题 > 包含标题 > 章号 > 兜底下标', () => {
  const oldChapters = [
    {title: '第1章 开局', url: '/1'},
    {title: '第254章：诡异的研究所 [免费]', url: '/254'}
  ];
  const newChaptersWithOffset = [
    {title: '楔子 序幕', url: '/n0'},
    {title: '第1章 开局', url: '/n1'},
    {title: '第253章 过渡', url: '/n253'},
    {title: '第二百五十四章 诡异的研究所', url: '/n254'},
    {title: '第255章 后续', url: '/n255'}
  ];
  const exact = matchChapterIndex(oldChapters, 1, newChaptersWithOffset);
  assert.equal(exact.index, 3);
  assert.equal(exact.matchType, 'exact_title');

  // 标题改动但章号一致时按章号匹配
  const byNumberChapters = [
    {title: '楔子', url: '/a'},
    {title: '第254章 新的标题写法', url: '/b'},
    {title: '第255章 结尾', url: '/c'}
  ];
  const numMatch = matchChapterIndex(oldChapters, 1, byNumberChapters);
  assert.equal(numMatch.index, 1);
  assert.equal(numMatch.matchType, 'chapter_number');
});

test('换源候选排序优先精确书名与作者，并正确应用新书源与保留原书批注', () => {
  const currentBook = {
    id: 'book-1',
    title: '神宠供应商',
    author: '作者甲',
    source: {bookSourceUrl: 'https://book.washai.net', bookSourceName: '书海阁'},
    originUrl: 'https://book.washai.net/book/1',
    chapters: [
      {title: '第1章 初遇', url: '/c1', content: '旧正文'},
      {title: '第254章：诡异的研究所 [免费]', url: '/c254', content: '旧正文2'}
    ],
    index: 1,
    progress: 0.6,
    paragraphNotes: {'1': [{paragraph: 0, text: '精彩'}]}
  };

  const candidates = [
    {source: {bookSourceUrl: 'https://book.washai.net', bookSourceName: '书海阁'}, book: {title: '神宠供应商', author: '作者甲', url: 'https://book.washai.net/book/1'}},
    {source: {bookSourceUrl: 'https://alt1.test', bookSourceName: '备用源A'}, book: {title: '神宠供应商同人', author: '他人', url: 'https://alt1.test/b/2'}},
    {source: {bookSourceUrl: 'https://alt2.test', bookSourceName: '大灰狼'}, book: {title: '神宠供应商', author: '作者甲', url: 'https://alt2.test/b/9', latestChapter: '第500章 完结'}}
  ];

  const ranked = rankSwitchCandidates(currentBook, candidates);
  assert.equal(ranked[0].source.bookSourceName, '大灰狼');
  assert.equal(ranked[0].isCurrent, false);
  assert.equal(ranked.find(x => x.source.bookSourceName === '书海阁').isCurrent, true);

  const newChapters = [
    {title: '第1章 初遇', url: 'https://alt2.test/c1'},
    {title: '第254章 诡异的研究所', url: 'https://alt2.test/c254'},
    {title: '第255章 下一章', url: 'https://alt2.test/c255'}
  ];
  const {book: switched, matched} = applySourceSwitch(currentBook, ranked[0].source, ranked[0].book, newChapters);
  assert.equal(switched.id, 'book-1');
  assert.equal(switched.source.bookSourceName, '大灰狼');
  assert.equal(switched.originUrl, 'https://alt2.test/b/9');
  assert.equal(switched.index, 1);
  assert.equal(switched.progress, 0);
  assert.equal(switched.chapters.length, 3);
  assert.equal(switched.chapters[1].content, undefined);
  assert.deepEqual(switched.paragraphNotes, currentBook.paragraphNotes);
  assert.equal(matched.matchType, 'exact_title');
});

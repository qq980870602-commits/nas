import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNoiseSearchItem,
  scoreSearchRelevance,
  cleanAndRankSearchResults
} from '../src/search-filter.mjs';

test('剔除“没有找到包含xxx的书籍”等假提示条目并过滤完全无关的推荐热书', () => {
  assert.equal(isNoiseSearchItem({title: '没有找到包含“国民律师”的书籍'}), true);
  assert.equal(isNoiseSearchItem({title: '暂无搜索结果'}), true);
  assert.equal(isNoiseSearchItem({title: '国民律师（起点）'}), false);

  const raw = [
    {title: '请君入我怀', author: '木小玥', url: '/1'},
    {title: '闪婚七日，律师老公太粘人', author: '尾狐呀', url: '/2'},
    {title: '没有找到包含国民律师的书籍', author: '', url: '/3'},
    {title: '国民小律师', author: '织语画', url: '/4'},
    {title: '国民律师（起点）', author: '青衫仗剑行天涯', latestChapter: '第414章', url: '/5'},
    {title: '国民律师：开局接大案', author: '辰鱼', url: '/6'},
    {title: '实习律师', author: '田建宏', url: '/7'}
  ];

  const out = cleanAndRankSearchResults(raw, '国民律师');
  // 假条目被彻底剔除
  assert.equal(out.removedNoise, 1);
  assert.equal(out.all.some(x => x.title.includes('没有找到')), false);

  // 正版带括号书名排第 1（精确命中），其次是完整包含、顺序包含
  assert.equal(out.relevant[0].title, '国民律师（起点）');
  assert.equal(out.relevant[0]._tier, 'exact');
  assert.equal(out.relevant[1].title, '国民律师：开局接大案');
  assert.equal(out.relevant[2].title, '国民小律师');

  // 完全不相关的《请君入我怀》《闪婚七日》《实习律师》被归入不相关过滤掉
  assert.equal(out.relevant.some(x => x.title === '请君入我怀'), false);
  assert.equal(out.relevant.some(x => x.title === '实习律师'), false);
  assert.equal(out.irrelevantCount >= 2, true);
});

test('当单源全部返回不相关随机书时标记 allIrrelevant=true 以便提醒用户', () => {
  const randomList = [
    {title: '口袋账', author: '', url: '/a'},
    {title: '同时穿越：怎么就成了大佬', author: '', url: '/b'},
    {title: '绝世神王在都市', author: '', url: '/c'}
  ];
  const out = cleanAndRankSearchResults(randomList, '国民律师');
  assert.equal(out.relevant.length, 0);
  assert.equal(out.allIrrelevant, true);
  assert.equal(out.irrelevantCount, 3);
});

test('支持大灰狼快捷搜索语法（x:书名@平台）准确匹配书名', () => {
  const rel = scoreSearchRelevance({title: '国民律师（完结）', author: '青衫仗剑行天涯'}, 'x:国民律师@起点');
  assert.equal(rel.tier, 'exact');
  assert.ok(rel.score >= 120);
});

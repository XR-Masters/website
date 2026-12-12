import test from 'node:test';
import assert from 'node:assert/strict';
import { newest, bySection, byTag, related, exclude, sorted, solutionsInOrder, projectsForSolution, allTags } from '../src/lib/index-query.js';

const item = (type, slug, date, extra = {}) => ({
  type, slug, date, title: slug, url: `/${type}/${slug}/`, tags: [], sections: [], ...extra
});

const INDEX = [
  item('news', 'a', '2026-03-01', { tags: ['x'], sections: ['featured'] }),
  item('news', 'b', '2026-02-01', { tags: ['x', 'y'] }),
  item('news', 'c', '2026-01-01', { sections: ['media'] }),
  item('news', 'same-date-b', '2026-04-01', { title: 'Beta' }),
  item('news', 'same-date-a', '2026-04-01', { title: 'Alpha' }),
  item('projects', 'p1', '2026-05-01', { relatedSolutions: ['s1'] }),
  item('solutions', 's1', '2026-01-01', { order: 2 }),
  item('solutions', 's2', '2026-01-01', { order: 1 })
];

test('newest sorts by date, then title, then slug', () => {
  const news = newest(INDEX, { type: 'news', limit: 5 }).map((i) => i.slug);
  assert.deepEqual(news, ['same-date-a', 'same-date-b', 'a', 'b', 'c']);
});

test('a list never contains the page it is on', () => {
  const current = INDEX.find((i) => i.slug === 'a');
  const got = newest(INDEX, { type: 'news', limit: 99, not: current });
  assert.ok(!got.some((i) => i.slug === 'a'));
  assert.equal(exclude(INDEX, current).length, INDEX.length - 1);
});

test('exclude also drops an item that resolves to the same URL', () => {
  const twin = { ...item('news', 'a', '2026-03-01'), slug: 'different', url: '/news/a/' };
  const got = exclude([...INDEX, twin], INDEX[0]);
  assert.equal(got.filter((i) => i.url === '/news/a/').length, 0);
});

test('section and tag filters only return what carries the value', () => {
  assert.deepEqual(bySection(INDEX, 'featured').map((i) => i.slug), ['a']);
  assert.deepEqual(bySection(INDEX, 'media').map((i) => i.slug), ['c']);
  assert.deepEqual(byTag(INDEX, 'y').map((i) => i.slug), ['b']);
  assert.deepEqual(bySection(INDEX, 'nothing-here'), []);
});

test('a featured or media post is still in the newest list', () => {
  const recent = newest(INDEX, { type: 'news', limit: 9 }).map((i) => i.slug);
  assert.ok(recent.includes('a'), 'featured post vanished from Most Recent');
  assert.ok(recent.includes('c'), 'media post vanished from Most Recent');
});

test('related prefers items sharing a tag and never includes the current item', () => {
  const current = INDEX.find((i) => i.slug === 'a');
  const got = related(INDEX, current, 3);
  assert.equal(got[0].slug, 'b', 'the post sharing tag "x" should come first');
  assert.ok(!got.some((i) => i.slug === 'a'));
  assert.ok(got.every((i) => i.type === 'news'));
});

test('solutions come back in their declared order, not by date', () => {
  assert.deepEqual(solutionsInOrder(INDEX).map((i) => i.slug), ['s2', 's1']);
});

test('a solution finds the projects that name it', () => {
  assert.deepEqual(projectsForSolution(INDEX, 's1').map((i) => i.slug), ['p1']);
  assert.deepEqual(projectsForSolution(INDEX, 's2'), []);
});

test('sorting does not mutate the index it was given', () => {
  const before = INDEX.map((i) => i.slug);
  sorted(INDEX);
  assert.deepEqual(INDEX.map((i) => i.slug), before);
});

test('tags are counted, most used first', () => {
  assert.deepEqual(allTags(INDEX), [{ tag: 'x', count: 2 }, { tag: 'y', count: 1 }]);
});

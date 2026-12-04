import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePicks, blockedReason, isWeekKey, isTreat } from '../public/rules.js';
import { defaultState } from '../lib/defaults.js';

const settings = () => defaultState().eaters[0];
const box = (o = {}) => ({ starch: 'Wholemeal wrap', protein: 'Chicken', veg: 'Pepper strips', fruit: 'Grapes', dairy: 'Cheese cubes', ...o });

test('a balanced, varied week passes', () => {
  const r = validatePicks(settings(), { tue: box(), wed: box({ starch: 'Pasta salad', protein: 'Hummus' }), thu: box({ starch: 'Pitta pocket', protein: 'Ham', veg: 'Sweetcorn', fruit: 'Pear', dairy: 'Yoghurt pot', extra: 'Crisps' }) });
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.clean.thu.extra, 'Crisps');
});

test('every food group is required', () => {
  const r = validatePicks(settings(), { tue: box({ dairy: '' }), wed: box(), thu: box({ starch: 'Pitta pocket' }) });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(), /tue: pick dairy/);
});

test('only menu items are accepted, and nuts are refused when nut-free', () => {
  const s = settings(); s.menu.protein.push('Peanut butter');
  const r = validatePicks(s, { tue: box({ protein: 'Peanut butter' }), wed: box({ fruit: 'Chocolate' }), thu: box({ starch: 'Pitta pocket' }) });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(), /Peanut butter/);
  assert.match(r.errors.join(), /Chocolate/);
});

test('treat and repeat limits hold', () => {
  const r = validatePicks(settings(), { tue: box({ extra: 'Crisps' }), wed: box({ extra: 'Chocolate biscuit' }), thu: box() });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(), /Too many treats/);
  assert.match(r.errors.join(), /picked 3 times/);
});

test('days outside the lunch days are refused', () => {
  const r = validatePicks(settings(), { mon: box(), tue: box(), wed: box({ starch: 'Pasta salad', protein: 'Ham' }), thu: box({ starch: 'Oatcakes', protein: 'Hummus' }) });
  assert.match(r.errors.join(), /mon is not a packed-lunch day/);
});

test('picker greys out used-up choices', () => {
  const s = settings(), week = { tue: box({ extra: 'Crisps' }), wed: box() };
  assert.equal(blockedReason(s, week, 'thu', 'starch', 'Wholemeal wrap'), 'Had enough this week');
  assert.equal(blockedReason(s, week, 'thu', 'extra', 'Chocolate biscuit'), 'Treat already picked');
  assert.equal(blockedReason(s, week, 'thu', 'extra', 'Rice cakes'), '');
});

test('helpers', () => {
  assert.equal(isWeekKey('2026-12-07'), true);
  assert.equal(isWeekKey('2026-12-08'), false);
  assert.equal(isTreat('Rice cakes'), false);
  assert.equal(isTreat('Oatcakes'), false);
  assert.equal(isTreat('Fairy cake'), true);
});

test('a grown-up can have fewer required groups', () => {
  const s = settings(); s.required = ['starch', 'protein'];
  const r = validatePicks(s, { tue: { starch: 'Pitta pocket', protein: 'Ham' }, wed: { starch: 'Oatcakes', protein: 'Hummus' }, thu: { starch: 'Mini bagel', protein: 'Chicken' } });
  assert.equal(r.ok, true, r.errors.join('; '));
});

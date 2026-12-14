import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, keyOf, sectionOf, buildShopping, lunchLines, ingredientsFor } from '../public/shopping.js';
import { newEater } from '../public/defaults.js';

const flat = groups => Object.fromEntries(groups.flatMap(g => g.items.map(i => [i.name, `${g.id}: ${i.amount}`])));

test('reading amounts', () => {
  assert.deepEqual(parseLine('2 onions'), { qty: 2, unit: '', name: 'onions', key: 'onion' });
  assert.deepEqual(parseLine('500g beef mince'), { qty: 500, unit: 'g', name: 'beef mince', key: 'beef mince' });
  assert.deepEqual(parseLine('1 tin of chopped tomatoes'), { qty: 1, unit: 'tin', name: 'chopped tomatoes', key: 'chopped tomato' });
  assert.deepEqual(parseLine('2 x 400g tins chopped tomatoes'), { qty: 2, unit: 'tin', name: 'chopped tomatoes', key: 'chopped tomato' });
  assert.deepEqual(parseLine('1.5 kg potatoes'), { qty: 1.5, unit: 'kg', name: 'potatoes', key: 'potato' });
  assert.deepEqual(parseLine('½ lemon'), { qty: 0.5, unit: '', name: 'lemon', key: 'lemon' });
  assert.deepEqual(parseLine('Garlic'), { qty: null, unit: '', name: 'Garlic', key: 'garlic' });
  assert.equal(parseLine('  '), null);
});

test('singular and plural are one thing', () => {
  assert.equal(keyOf('Potatoes'), keyOf('potato'));
  assert.equal(keyOf('Strawberries'), 'strawberry');
  assert.equal(keyOf('Hummus'), 'hummus');
  assert.equal(keyOf('Raisins (small boxes)'), 'raisin');
});

test('shop sections, with overrides', () => {
  assert.equal(sectionOf('chopped tomato'), 'dry');
  assert.equal(sectionOf('cherry tomato'), 'veg');
  assert.equal(sectionOf('beef mince'), 'meat');
  assert.equal(sectionOf('frozen pea'), 'frozen');
  assert.equal(sectionOf('sugar snap pea'), 'veg');
  assert.equal(sectionOf('pitta bread'), 'bakery');
  assert.equal(sectionOf('yoghurt pot'), 'dairy');
  assert.equal(sectionOf('hummus'), 'chilled');
  assert.equal(sectionOf('washing-up liquid'), 'other');
  assert.equal(sectionOf('hummus', { hummus: 'dairy' }), 'dairy');
});

test('amounts are added up across dinners and lunches', () => {
  const g = buildShopping([
    { text: '1 onion', from: 'dinner' }, { text: '2 onions', from: 'dinner' },
    { text: '500g beef mince', from: 'dinner' }, { text: '0.5kg beef mince', from: 'dinner' },
    { text: '1 tin chopped tomatoes', from: 'dinner' }, { text: '2 x 400g tins chopped tomatoes', from: 'dinner' },
    { text: 'Cucumber', from: 'lunch' }, { text: 'Cucumber', from: 'lunch' }, { text: 'Cucumber', from: 'dinner' },
    { text: 'Garlic', from: 'dinner' }, { text: 'Garlic', from: 'dinner' },
    { text: 'Milk', from: 'dinner' }, { text: '1 pint milk', from: 'dinner' },
    { text: 'Olive oil', from: 'dinner' }, { text: 'Bin bags', from: 'extra' }
  ], {});
  const f = flat(g);
  assert.equal(f.Onions, 'veg: × 3');
  assert.equal(f['Beef mince'], 'meat: 1 kg');
  assert.equal(f['Chopped tomatoes'], 'dry: 3 tins');
  assert.equal(f.Cucumber, 'veg: 2 lunches + 1 dinner');
  assert.equal(f.Garlic, 'veg: 2 dinners');
  assert.equal(f.Milk, 'dairy: 1 pint + 1 dinner', 'one dinner gave an amount, another just said milk');
  assert.equal(f['Olive oil'], 'staples: ', 'a cupboard staple');
  assert.equal(f['Bin bags'], 'other: ');
  assert.deepEqual(g.map(x => x.id), ['veg', 'meat', 'dairy', 'dry', 'other', 'staples'], 'shop order, staples last');
});

test('cupboard staples can be changed', () => {
  const g = buildShopping([{ text: 'Olive oil', from: 'dinner' }, { text: 'Mayonnaise', from: 'lunch' }], { staples: ['Mayonnaise'] });
  assert.equal(flat(g)['Olive oil'], 'dry: ');
  assert.equal(flat(g).Mayonnaise, 'staples: 1 lunch');
});

test('lunch items become their ingredients, counted per lunch, skipping skipped days', () => {
  const huey = newEater({ id: 'p1', days: ['tue', 'wed', 'thu'] });
  const state = { eaters: [huey], itemIngredients: { 'pitta pocket': ['Wholemeal pitta'] }, weeks: { w: {
    skip: { p1: ['thu'] },
    lunch: { p1: {
      tue: { starch: 'Pitta pocket', protein: 'Tuna & sweetcorn', veg: 'Carrot & cucumber sticks' },
      wed: { starch: 'Pitta pocket', protein: 'Egg mayo', veg: 'Cucumber sticks' },
      thu: { starch: 'Oatcakes', protein: 'Ham' }
    } }
  } } };
  assert.deepEqual(ingredientsFor(state, 'Pitta pocket'), ['Wholemeal pitta'], 'own ingredients win');
  assert.deepEqual(ingredientsFor(state, 'Banana'), ['Banana'], 'otherwise itself');
  const f = flat(buildShopping(lunchLines(state, 'w').map(text => ({ text, from: 'lunch' })), {}));
  assert.equal(f['Wholemeal pitta'], 'bakery: 2 lunches');
  assert.equal(f.Cucumber, 'veg: 2 lunches');
  assert.equal(f.Mayonnaise, 'staples: 2 lunches');
  assert.equal(f['Tinned tuna'], 'dry: 1 lunch');
  assert.equal(f.Ham, undefined, 'Thursday skipped');
});

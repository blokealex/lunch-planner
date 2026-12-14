// The plan a new install starts with, and the shape older plans are brought up to.
// Grown-ups can change all of it in the app.

export const SUGGESTIONS = {
  starch: ['Wholemeal sandwich', 'Wholemeal wrap', 'Pitta pocket', 'Mini bagel', 'Pasta salad', 'Rice salad', 'Couscous salad', 'Oatcakes', 'Wholegrain crackers', 'Wholemeal roll', 'Potato salad', 'Cold pizza slice'],
  protein: ['Ham', 'Chicken', 'Turkey slices', 'Tuna & sweetcorn', 'Egg mayo', 'Hard-boiled egg', 'Hummus', 'Falafel', 'Salmon', 'Three-bean salad', 'Cheese'],
  veg: ['Cucumber sticks', 'Carrot sticks', 'Carrot & cucumber sticks', 'Cherry tomatoes', 'Pepper strips', 'Sugar snap peas', 'Sweetcorn', 'Celery sticks', 'Edamame beans', 'Lettuce & cucumber', 'Beetroot'],
  fruit: ['Apple slices', 'Satsuma', 'Grapes', 'Banana', 'Strawberries', 'Blueberries', 'Pear', 'Melon chunks', 'Kiwi', 'Pineapple chunks', 'Small box of raisins', 'Peaches in juice'],
  dairy: ['Yoghurt pot', 'Cheese cubes', 'Mini Babybel', 'Cheese string', 'Greek yoghurt'],
  extra: ['Plain popcorn', 'Rice cakes', 'Breadsticks', 'Malt loaf slice', 'Fruit scone', 'Homemade flapjack', 'Crisps', 'Chocolate biscuit']
};

export const ADULT_SUGGESTIONS = {
  starch: ['Sourdough sandwich', 'Wholemeal wrap', 'Bagel', 'Pasta salad', 'Grain bowl (rice or quinoa)', 'Couscous salad', 'Jacket potato', 'Soup with bread', 'Oatcakes', 'Rye crackers'],
  protein: ['Chicken', 'Tuna', 'Smoked salmon', 'Egg', 'Halloumi', 'Falafel', 'Hummus', 'Chickpeas', 'Tofu', 'Ham', 'Feta'],
  veg: ['Mixed salad', 'Spinach', 'Roasted vegetables', 'Cherry tomatoes', 'Cucumber', 'Pepper strips', 'Carrot sticks', 'Beetroot', 'Rocket', 'Sugar snap peas'],
  fruit: ['Apple', 'Banana', 'Satsuma', 'Grapes', 'Berries', 'Pear', 'Kiwi', 'Melon'],
  dairy: ['Greek yoghurt', 'Natural yoghurt', 'Cheese', 'Cottage cheese'],
  extra: ['Oatcakes', 'Rice cakes', 'Popcorn', 'Dark chocolate square', 'Crisps']
};

const NEED = ['starch', 'protein', 'veg', 'fruit', 'dairy']; // same as rules.js

/** When to remind someone to pick their lunches (see lib/reminders.js). */
export const DEFAULT_REMIND = { on: true, day: 'sun', time: '17:00', nudge: false };

/** A new lunch eater. kind is 'child' or 'adult'. */
export function newEater({ id, name = '', login = '', kind = 'child', days = ['tue', 'wed', 'thu'] } = {}) {
  return {
    id: id || 'p' + Math.random().toString(36).slice(2, 8),
    name, login, kind, days,
    nutFree: kind === 'child',
    dislikes: '',
    treats: 1,
    maxRep: 2,
    required: kind === 'child' ? NEED.slice() : ['starch', 'protein', 'veg', 'fruit'],
    menu: structuredClone(kind === 'child' ? SUGGESTIONS : ADULT_SUGGESTIONS),
    remind: { ...DEFAULT_REMIND }
  };
}

export function defaultState() {
  return {
    eaters: [newEater({ id: 'p1', kind: 'child' })],
    favourites: [
      { name: 'Spaghetti bolognese', ingr: 'Beef mince\nSpaghetti\nChopped tomatoes\nOnion\nCarrots\nGarlic' },
      { name: 'Chicken fajitas', ingr: 'Chicken breast\nPeppers\nTortilla wraps\nSoured cream\nSalsa' },
      { name: 'Fish pie with peas', ingr: 'Fish pie mix\nPotatoes\nMilk\nFrozen peas' },
      { name: 'Veggie chilli and rice', ingr: 'Kidney beans\nChopped tomatoes\nPeppers\nRice\nSweetcorn' },
      { name: 'Roast chicken', ingr: 'Whole chicken\nPotatoes\nBroccoli\nCarrots\nGravy granules' }
    ],
    picked: {},
    weeks: {}
  };
}

/**
 * Brings a plan saved by an older version up to date, without losing anything.
 * Older plans had one child: kidName, kidDays, menu... and weeks[w].kid.
 * firstChildLogin links that child to their picker login.
 */
export function migrate(state, firstChildLogin = '') {
  const s = structuredClone(state || defaultState());
  if (!Array.isArray(s.eaters)) {
    const e = newEater({ id: 'p1', kind: 'child', name: s.kidName || '', login: firstChildLogin });
    if (Array.isArray(s.kidDays)) e.days = s.kidDays;
    if (s.menu) e.menu = s.menu;
    for (const k of ['nutFree', 'dislikes', 'treats', 'maxRep']) if (s[k] !== undefined) e[k] = s[k];
    s.eaters = [e];
    for (const w of Object.values(s.weeks || {})) {
      if (w.kid) { w.lunch = { ...(w.lunch || {}), p1: w.kid }; delete w.kid; }
    }
    for (const [wk, v] of Object.entries(s.picked || {})) if (typeof v === 'string') s.picked[wk] = { p1: v };
    for (const k of ['kidName', 'kidDays', 'menu', 'nutFree', 'dislikes', 'treats', 'maxRep', 'pin']) delete s[k];
  }
  s.weeks ||= {}; s.picked ||= {}; s.favourites ||= [];
  for (const e of s.eaters) e.remind = { ...DEFAULT_REMIND, ...(e.remind || {}) };
  return s;
}

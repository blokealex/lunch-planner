// The shopping list's logic, shared by the browser and the server.
//
// Lines come from dinner ingredients ("2 onions", "500g beef mince"), from lunch items (expanded to
// their ingredients: "Tuna & sweetcorn" -> tinned tuna, sweetcorn, mayonnaise) and from items added
// by hand. They are merged by ingredient (singular and plural count as one), amounts are added up
// (grams with kilos, millilitres with litres, tins with tins), then grouped by shop section.
// Cupboard staples go under "Check you have" at the end.

export const SECTIONS = [
  ['veg', 'Fruit & veg'], ['bakery', 'Bakery'], ['meat', 'Meat & fish'], ['dairy', 'Dairy & eggs'],
  ['chilled', 'Chilled'], ['dry', 'Tins & cupboard'], ['frozen', 'Frozen'], ['other', 'Other']
];
export const SECTION_IDS = SECTIONS.map(s => s[0]);

export const DEFAULT_STAPLES = ['Salt', 'Black pepper', 'Olive oil', 'Vegetable oil', 'Stock cubes', 'Gravy granules', 'Mayonnaise', 'Tomato ketchup', 'Flour', 'Sugar'];

// What to buy for each lunch menu item. Anything not listed is bought as itself.
export const DEFAULT_ITEM_INGREDIENTS = {
  'wholemeal sandwich': ['Wholemeal bread'], 'wholemeal wrap': ['Wholemeal wraps'], 'pitta pocket': ['Pitta bread'],
  'mini bagel': ['Mini bagels'], 'pasta salad': ['Pasta'], 'rice salad': ['Rice'], 'couscous salad': ['Couscous'],
  'wholemeal roll': ['Wholemeal rolls'], 'potato salad': ['Potatoes', 'Mayonnaise'], 'cold pizza slice': ['Pizza'],
  chicken: ['Cooked chicken'], 'tuna & sweetcorn': ['Tinned tuna', 'Sweetcorn', 'Mayonnaise'], 'egg mayo': ['Eggs', 'Mayonnaise'],
  'hard-boiled egg': ['Eggs'], salmon: ['Salmon fillets'], 'three-bean salad': ['Tinned mixed beans'], cheese: ['Cheddar'],
  'cucumber sticks': ['Cucumber'], 'carrot sticks': ['Carrots'], 'carrot & cucumber sticks': ['Carrots', 'Cucumber'],
  'pepper strips': ['Peppers'], 'celery sticks': ['Celery'], 'edamame beans': ['Frozen edamame beans'], 'lettuce & cucumber': ['Lettuce', 'Cucumber'],
  'apple slices': ['Apples'], 'small box of raisins': ['Raisins (small boxes)'], 'peaches in juice': ['Tinned peaches'],
  'melon chunks': ['Melon'], 'pineapple chunks': ['Pineapple'],
  'yoghurt pot': ['Yoghurt pots'], 'cheese cubes': ['Cheddar'], 'cheese string': ['Cheese strings'],
  'plain popcorn': ['Popcorn'], 'malt loaf slice': ['Malt loaf'], 'homemade flapjack': ['Flapjack'],
  'sourdough sandwich': ['Sourdough bread'], bagel: ['Bagels'], 'grain bowl (rice or quinoa)': ['Rice or quinoa'],
  'jacket potato': ['Baking potatoes'], 'soup with bread': ['Soup', 'Bread'], tuna: ['Tinned tuna'], egg: ['Eggs'],
  chickpeas: ['Tinned chickpeas'], 'mixed salad': ['Salad leaves'], 'roasted vegetables': ['Peppers', 'Courgette', 'Red onion'],
  'dark chocolate square': ['Dark chocolate']
};

const SECTION_WORDS = [
  ['frozen', ['frozen', 'ice cream', 'fish finger', 'edamame']],
  ['dry', ['tin', 'tinned', 'chopped tomato', 'passata', 'baked bean', 'kidney bean', 'mixed bean', 'chickpea', 'sweetcorn']],
  ['meat', ['chicken', 'beef', 'mince', 'pork', 'ham', 'turkey', 'sausage', 'bacon', 'lamb', 'salmon', 'fish', 'prawn', 'cod', 'haddock', 'chorizo', 'steak']],
  ['dairy', ['milk', 'cheese', 'cheddar', 'yoghurt', 'yogurt', 'butter', 'cream', 'egg', 'babybel', 'fromage', 'halloumi', 'feta', 'mozzarella', 'parmesan', 'creme fraiche']],
  ['bakery', ['bread', 'roll', 'wrap', 'tortilla', 'pitta', 'bagel', 'loaf', 'sourdough', 'scone', 'pizza base', 'crumpet', 'naan', 'baguette', 'croissant']],
  ['chilled', ['hummus', 'falafel', 'pesto', 'tofu', 'soup', 'coleslaw', 'pizza']],
  ['veg', ['apple', 'banana', 'pear', 'grape', 'berry', 'berrie', 'strawberry', 'blueberry', 'raspberry', 'melon', 'kiwi', 'pineapple', 'satsuma', 'clementine', 'orange', 'lemon', 'lime', 'mango', 'peach', 'onion', 'garlic', 'carrot', 'potato', 'pepper', 'tomato', 'cucumber', 'lettuce', 'spinach', 'rocket', 'broccoli', 'leek', 'mushroom', 'courgette', 'celery', 'beetroot', 'sugar snap', 'pea', 'salad', 'herb', 'coriander', 'parsley', 'avocado', 'cabbage', 'cauliflower', 'squash', 'ginger', 'aubergine']],
  ['dry', ['rice', 'pasta', 'spaghetti', 'penne', 'couscous', 'quinoa', 'noodle', 'stock', 'flour', 'oil', 'sauce', 'gravy', 'salsa', 'jar', 'honey', 'jam', 'cereal', 'oat', 'oatcake', 'cracker', 'rice cake', 'crisp', 'popcorn', 'biscuit', 'raisin', 'nut', 'sugar', 'salt', 'spice', 'mayonnaise', 'ketchup', 'vinegar', 'syrup', 'flapjack', 'chocolate', 'seed', 'lentil', 'bean', 'breadstick']]
];

const UNITS = {
  g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilo: 'kg', kilos: 'kg', ml: 'ml', l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  tin: 'tin', tins: 'tin', can: 'tin', cans: 'tin', pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack',
  jar: 'jar', jars: 'jar', bag: 'bag', bags: 'bag', bunch: 'bunch', bunches: 'bunch', clove: 'clove', cloves: 'clove',
  slice: 'slice', slices: 'slice', pint: 'pint', pints: 'pint', tsp: 'tsp', tbsp: 'tbsp', bottle: 'bottle', bottles: 'bottle', box: 'box', boxes: 'box'
};
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

/** "potatoes" -> "potato", "berries" -> "berry", "hummus" stays. Used for keys only, never shown. */
export function singular(word) {
  const w = word.toLowerCase();
  if (w.length <= 3 || /(ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
  if (/oes$/.test(w)) return w.slice(0, -2);
  if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** The merge key for an ingredient name: lower case, no brackets, last word singular. */
export function keyOf(name) {
  const words = String(name).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9&' -]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  words[words.length - 1] = singular(words[words.length - 1]);
  return words.join(' ');
}

const num = s => FRACTIONS[s] ?? (s.includes('/') ? s.split('/').reduce((a, b) => +a / +b) : parseFloat(s.replace(',', '.')));

/** "2 x 400g tins chopped tomatoes" -> { qty: 2, unit: 'tin', name: 'chopped tomatoes' }. qty is null when none is given. */
export function parseLine(line) {
  let text = String(line).trim().replace(/\s+/g, ' ');
  const N = '(\\d+(?:[.,]\\d+)?|\\d+\\/\\d+|[½¼¾⅓⅔])';
  let qty = null, unit = '';
  const m = text.match(new RegExp(`^${N}\\s*(.*)$`));
  if (m) {
    qty = num(m[1]); text = m[2];
    const u = text.match(/^([a-zA-Z]+)\.?(?:\s+|$)(.*)$/);
    if (u && u[1].toLowerCase() === 'x') {
      // "2 x 400g tins ...": a count of packs; the pack size doesn't change what you buy.
      text = u[2].replace(new RegExp(`^${N}\\s*(g|kg|ml|l)\\b\\s*`, 'i'), '');
      const u2 = text.match(/^([a-zA-Z]+)\.?\s+(.*)$/);
      if (u2 && UNITS[u2[1].toLowerCase()] && !['g', 'kg', 'ml', 'l'].includes(UNITS[u2[1].toLowerCase()])) { unit = UNITS[u2[1].toLowerCase()]; text = u2[2]; }
    } else if (u && UNITS[u[1].toLowerCase()] && u[2]) {
      unit = UNITS[u[1].toLowerCase()]; text = u[2];
    }
    text = text.replace(/^of\s+/i, '');
  }
  if (!text) return null;
  return { qty: Number.isFinite(qty) ? qty : null, unit, name: text, key: keyOf(text) };
}

export function sectionOf(key, overrides = {}) {
  if (overrides[key] && SECTION_IDS.includes(overrides[key])) return overrides[key];
  for (const [id, words] of SECTION_WORDS) if (words.some(w => new RegExp(`(^|\\s)${w}($|\\s)`).test(key))) return id;
  return 'other';
}

/** What to buy for one lunch menu item. */
export function ingredientsFor(state, item) {
  const k = String(item || '').trim().toLowerCase();
  const own = state?.itemIngredients?.[k];
  return (Array.isArray(own) && own.length ? own : DEFAULT_ITEM_INGREDIENTS[k] || [String(item).trim()]).filter(v => String(v).trim());
}

const LEFTOVER = /^(water|leftover)/i;

/** Every ingredient line for a week's lunches: one entry per lunch it's needed for. Skipped days are left out. */
export function lunchLines(state, k) {
  const w = state.weeks?.[k] || {}, out = [];
  for (const e of state.eaters || []) {
    const skip = w.skip?.[e.id] || [];
    for (const d of e.days || []) {
      if (skip.includes(d)) continue;
      for (const v of Object.values(w.lunch?.[e.id]?.[d] || {})) if (typeof v === 'string' && v.trim() && !LEFTOVER.test(v)) out.push(...ingredientsFor(state, v));
    }
  }
  for (const b of Object.values(w.me || {})) for (const v of Object.values(b || {})) if (typeof v === 'string' && v.trim() && !LEFTOVER.test(v)) out.push(v.trim());
  return out;
}

const plural = (n, word) => `${+n.toFixed(2)} ${word}${n === 1 ? '' : word.endsWith('ch') || word.endsWith('x') ? 'es' : 's'}`;
function amountText(a) {
  const parts = [];
  if (a.g) parts.push(a.g >= 1000 ? `${+(a.g / 1000).toFixed(2)} kg` : `${+a.g.toFixed(0)} g`);
  if (a.ml) parts.push(a.ml >= 1000 ? `${+(a.ml / 1000).toFixed(2)} l` : `${+a.ml.toFixed(0)} ml`);
  for (const [u, n] of Object.entries(a.units)) parts.push(plural(n, u));
  if (a.count) parts.push(`× ${+a.count.toFixed(2)}`);
  const plain = [];
  if (a.lunches) plain.push(`${a.lunches} lunch${a.lunches === 1 ? '' : 'es'}`);
  // Dinners without an amount are only worth counting when there's something else to add them to.
  if (a.dinners && (a.dinners > 1 || a.lunches || parts.length)) plain.push(`${a.dinners} dinner${a.dinners === 1 ? '' : 's'}`);
  return [...parts, ...plain].join(' + ');
}

/**
 * Builds the list. lines: [{ text, from: 'dinner' | 'lunch' | 'extra' }].
 * Returns [{ id, title, items: [{ key, name, amount, section }] }], sections in shop order, then
 * { id: 'staples', title: 'Check you have' } for cupboard staples.
 */
export function buildShopping(lines, { sections = {}, staples = DEFAULT_STAPLES } = {}) {
  const items = new Map();
  for (const { text, from } of lines) {
    const p = parseLine(text);
    if (!p || !p.key) continue;
    const it = items.get(p.key) || { key: p.key, names: [], a: { g: 0, ml: 0, count: 0, units: {}, lunches: 0, dinners: 0 } };
    it.names.push(p.name);
    const a = it.a;
    if (p.qty !== null) {
      if (p.unit === 'g' || p.unit === 'kg') a.g += p.qty * (p.unit === 'kg' ? 1000 : 1);
      else if (p.unit === 'ml' || p.unit === 'l') a.ml += p.qty * (p.unit === 'l' ? 1000 : 1);
      else if (p.unit) a.units[p.unit] = (a.units[p.unit] || 0) + p.qty;
      else a.count += p.qty;
    } else if (from === 'lunch') a.lunches++;
    else if (from === 'dinner') a.dinners++;
    items.set(p.key, it);
  }
  const stapleKeys = new Set(staples.map(keyOf));
  const groups = [...SECTIONS.map(([id, title]) => ({ id, title, items: [] })), { id: 'staples', title: 'Check you have', items: [] }];
  for (const it of items.values()) {
    const section = sectionOf(it.key, sections);
    // Show the plural spelling ("Onions") when there's more than one, if anyone wrote it that way.
    const many = it.a.count > 1 || it.a.lunches + it.a.dinners > 1;
    const name = (many && it.names.find(n => /s$/i.test(n))) || it.names[0];
    const out = { key: it.key, name: name.charAt(0).toUpperCase() + name.slice(1), amount: amountText(it.a), section };
    groups.find(g => g.id === (stapleKeys.has(it.key) ? 'staples' : section)).items.push(out);
  }
  for (const g of groups) g.items.sort((x, y) => x.name.localeCompare(y.name));
  return groups.filter(g => g.items.length);
}

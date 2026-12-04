// The plan a new install starts with. Parents can change all of it in the app.

export const SUGGESTIONS = {
  starch: ['Wholemeal sandwich', 'Wholemeal wrap', 'Pitta pocket', 'Mini bagel', 'Pasta salad', 'Rice salad', 'Couscous salad', 'Oatcakes', 'Wholegrain crackers', 'Wholemeal roll', 'Potato salad', 'Cold pizza slice'],
  protein: ['Ham', 'Chicken', 'Turkey slices', 'Tuna & sweetcorn', 'Egg mayo', 'Hard-boiled egg', 'Hummus', 'Falafel', 'Salmon', 'Three-bean salad', 'Cheese'],
  veg: ['Cucumber sticks', 'Carrot sticks', 'Carrot & cucumber sticks', 'Cherry tomatoes', 'Pepper strips', 'Sugar snap peas', 'Sweetcorn', 'Celery sticks', 'Edamame beans', 'Lettuce & cucumber', 'Beetroot'],
  fruit: ['Apple slices', 'Satsuma', 'Grapes', 'Banana', 'Strawberries', 'Blueberries', 'Pear', 'Melon chunks', 'Kiwi', 'Pineapple chunks', 'Small box of raisins', 'Peaches in juice'],
  dairy: ['Yoghurt pot', 'Cheese cubes', 'Mini Babybel', 'Fromage frais', 'Cheese string', 'Greek yoghurt'],
  extra: ['Plain popcorn', 'Rice cakes', 'Breadsticks', 'Malt loaf slice', 'Fruit scone', 'Homemade flapjack', 'Crisps', 'Chocolate biscuit']
};

export function defaultState() {
  return {
    kidName: '',
    kidDays: ['tue', 'wed', 'thu'],
    nutFree: true,
    dislikes: '',
    treats: 1,
    maxRep: 2,
    menu: structuredClone(SUGGESTIONS),
    picked: {},
    favourites: [
      { name: 'Spaghetti bolognese', ingr: 'Beef mince\nSpaghetti\nChopped tomatoes\nOnion\nCarrots\nGarlic' },
      { name: 'Chicken fajitas', ingr: 'Chicken breast\nPeppers\nTortilla wraps\nSoured cream\nSalsa' },
      { name: 'Fish pie with peas', ingr: 'Fish pie mix\nPotatoes\nMilk\nFrozen peas' },
      { name: 'Veggie chilli and rice', ingr: 'Kidney beans\nChopped tomatoes\nPeppers\nRice\nSweetcorn' },
      { name: 'Roast chicken', ingr: 'Whole chicken\nPotatoes\nBroccoli\nCarrots\nGravy granules' }
    ],
    weeks: {}
  };
}

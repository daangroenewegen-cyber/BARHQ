const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { plan, apply } = require('../public/ingredient-links');
const { createPrep } = require('../public/event-prep');

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const units = html.slice(html.indexOf('function unitFactor('), html.indexOf('function recipeLinkOptions('));
const familyFor = new Function(units + 'return unit => unitFactor(unit)?.[0]')();

test('groups compatible units and only suggests unique names without conflicting preparation sources', () => {
  const workspace = {
    stock: [
      { id: 'coffee', name: 'Kahlúa Original', unit: 'l' },
      { id: 'lime-a', name: 'Lime juice', unit: 'ml' },
      { id: 'lime-b', name: 'Lime juice', unit: 'l' },
      { id: 'syrup', name: 'Vanilla syrup', unit: 'ml' },
      { id: 'lime', name: 'Lime', unit: 'piece' }
    ],
    recipes: [
      { id: 'a', ingredients: [
        { name: 'KAHLUA   ORIGINAL', unit: 'ml' },
        { name: 'Lime juice', unit: 'ml' },
        { name: 'Lime', unit: 'piece' },
        { name: 'Lime', unit: 'g' },
        { name: 'Vanilla syrup', unit: 'cl' }
      ] },
      { id: 'b', ingredients: [{ name: 'kahlúa original', unit: 'cl' }] },
      { id: 'prep', name: 'Vanilla syrup', preparation: { unit: 'l', yield: 1 }, ingredients: [] }
    ]
  };

  const groups = plan(workspace, familyFor);
  const coffee = groups.find(group => group.suggested === 'coffee');
  assert.equal(coffee.count, 2);
  assert.equal(coffee.recipeIds.size, 2);
  assert.deepEqual([...coffee.units], ['ml', 'cl']);
  assert.equal(groups.find(group => group.name === 'Lime juice').suggested, '');
  assert.equal(groups.find(group => group.name === 'Vanilla syrup').suggested, '');
  assert.deepEqual(groups.filter(group => group.name === 'Lime').map(group => group.suggested), ['lime', '']);
  assert.equal(groups.find(group => group.units.has('g')).choices.length, 0);
});

test('stores reviewed links as recipe data without changing stock or ingredient quantities', () => {
  const workspace = {
    stock: [
      { id: 'lime-juice', name: 'Fresh lime juice', unit: 'l', quantity: 0.1 },
      { id: 'lime', name: 'Limes', unit: 'piece', quantity: 5 }
    ],
    recipes: [
      { id: 'a', name: 'Sour', servings: 1, ingredients: [
        { name: 'Lime juice', qty: 15, unit: 'ml' },
        { name: 'House syrup', qty: 10, unit: 'ml', link: 'prep:existing' }
      ] },
      { id: 'b', name: 'Highball', servings: 1, ingredients: [
        { name: 'Lime juice', qty: 2, unit: 'cl', link: '' },
        { name: 'Lime juice', qty: 10, unit: 'g', link: '' }
      ] }
    ]
  };
  const original = structuredClone(workspace);
  const groups = plan(workspace, familyFor);
  const group = groups.find(item => item.units.has('ml'));
  const mass = groups.find(item => item.units.has('g'));
  assert.equal(apply(workspace, new Map([[group.key, 'lime']]), familyFor).count, 0);
  const result = apply(workspace, new Map([[group.key, 'lime-juice'], [mass.key, 'lime-juice']]), familyFor);
  assert.equal(result.count, 2);
  assert.deepEqual(workspace, original);
  assert.deepEqual(result.recipes[0].ingredients, [
    { name: 'Lime juice', qty: 15, unit: 'ml', link: 'stock:lime-juice' },
    original.recipes[0].ingredients[1]
  ]);
  assert.deepEqual(result.recipes[1].ingredients, [
    { name: 'Lime juice', qty: 2, unit: 'cl', link: 'stock:lime-juice' },
    original.recipes[1].ingredients[1]
  ]);
  const updated = { ...workspace, recipes: result.recipes };
  assert.equal(apply(updated, new Map([[group.key, 'lime-juice']]), familyFor).count, 0);
  const menu = [{ recipeId: 'a', planned: 5 }, { recipeId: 'b', planned: 5 }];
  const combined = createPrep({ menu }, updated).items.find(row => row.status === 'checked');
  assert.equal(combined.name, 'Fresh lime juice');
  assert.equal(combined.required, 175);
  assert.equal(combined.shortage, 75);
});

(function (root, factory) {
  const links = factory();
  if (typeof module === 'object' && module.exports) module.exports = links;
  else root.ingredientLinks = links;
})(globalThis, function () {
  'use strict';

  const nameKey = name => name.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/gu, ' ');
  const keyFor = (name, family) => JSON.stringify([nameKey(name), family]);

  function unlinkedKey(ingredient, familyFor) {
    const family = familyFor(ingredient.unit);
    return !ingredient.link && family && ingredient.name?.trim() ? keyFor(ingredient.name, family) : null;
  }

  function plan(workspace, familyFor) {
    const groups = new Map();
    const stockByFamily = new Map();
    const stockByName = new Map();

    for (const stock of workspace.stock) {
      const family = familyFor(stock.unit);
      if (!family) continue;
      if (!stockByFamily.has(family)) stockByFamily.set(family, []);
      stockByFamily.get(family).push(stock);
      const key = keyFor(stock.name, family);
      if (!stockByName.has(key)) stockByName.set(key, []);
      stockByName.get(key).push(stock);
    }
    for (const choices of stockByFamily.values()) choices.sort((a, b) => a.name.localeCompare(b.name));

    const preparations = new Set();
    for (const recipe of workspace.recipes) {
      const yieldFamily = familyFor(recipe.preparation?.unit);
      if (yieldFamily && recipe.preparation.yield > 0) preparations.add(keyFor(recipe.name, yieldFamily));
      for (const ingredient of recipe.ingredients) {
        const key = unlinkedKey(ingredient, familyFor);
        if (!key) continue;
        if (!groups.has(key)) {
          const matches = stockByName.get(key);
          groups.set(key, {
            key,
            name: ingredient.name.trim(),
            units: new Set(),
            recipeIds: new Set(),
            count: 0,
            choices: stockByFamily.get(familyFor(ingredient.unit)) || [],
            suggested: matches?.length === 1 ? matches[0].id : ''
          });
        }
        const group = groups.get(key);
        group.units.add(ingredient.unit);
        group.recipeIds.add(recipe.id);
        group.count++;
      }
    }
    for (const key of preparations) {
      if (groups.has(key)) groups.get(key).suggested = '';
    }
    return [...groups.values()].sort((a, b) =>
      Number(Boolean(b.suggested)) - Number(Boolean(a.suggested)) || a.name.localeCompare(b.name));
  }

  function apply(workspace, selected, familyFor) {
    const stockById = new Map(workspace.stock.map(stock => [stock.id, stock]));
    let count = 0;
    const recipes = workspace.recipes.map(recipe => {
      let changed = false;
      const ingredients = recipe.ingredients.map(ingredient => {
        const key = unlinkedKey(ingredient, familyFor);
        const stock = stockById.get(selected.get(key));
        if (!key || !stock || familyFor(stock.unit) !== familyFor(ingredient.unit)) return ingredient;
        changed = true;
        count++;
        return { ...ingredient, link: 'stock:' + stock.id };
      });
      return changed ? { ...recipe, ingredients } : recipe;
    });
    return { recipes, count };
  }

  return { plan, apply, nameKey };
});

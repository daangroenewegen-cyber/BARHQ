'use strict';

const menuPrep = (() => {
  const units = {
    ml: ['ml', 1], cl: ['ml', 10], l: ['ml', 1000], 'fl oz': ['ml', 29.5735295625],
    g: ['g', 1], kg: ['g', 1000], oz: ['g', 28.349523125], lb: ['g', 453.59237],
    piece: ['piece', 1], bottle: ['bottle', 1], can: ['can', 1],
    dash: ['dash', 1], drop: ['drop', 1]
  };

  function unitFactor(unit) {
    return Object.hasOwn(units, unit) ? units[unit] : undefined;
  }

  function estimatedServes(guests, drinks) {
    return Math.max(0, Math.ceil(guests * drinks) || 0);
  }

  function build(event, { recipes, stock }, extraPercent, stockAmount) {
    const recipesById = new Map(recipes.map(recipe => [recipe.id, recipe]));
    const stockById = new Map(stock.map(item => [item.id, item]));
    const usesMenu = Boolean(event.menu?.length);
    const targets = usesMenu ? event.menu : event.recipe ? [
      {recipeId: event.recipe, planned: estimatedServes(event.guests, event.drinks)}
    ] : [];
    const totals = new Map();
    const menu = [];

    for (const target of targets) {
      const recipe = recipesById.get(target.recipeId);
      menu.push({
        name: recipe?.name || target.name || '',
        planned: target.planned,
        missing: !recipe && target.planned > 0
      });
      if (!recipe || !target.planned) continue;

      const scale = target.planned / recipe.servings * (1 + extraPercent / 100);
      for (const ingredient of recipe.ingredients) {
        const [type, sourceId] = (ingredient.link || '').split(':');
        const source = type === 'stock' ? stockById.get(sourceId) : recipesById.get(sourceId);
        const [unit, factor] = unitFactor(ingredient.unit) || [ingredient.unit, 1];
        const sourceUnit = unitFactor(type === 'stock' ? source?.unit : source?.preparation?.unit);
        const compatible = Boolean(sourceUnit && sourceUnit[0] === unit);
        let status = 'unlinked';
        if (ingredient.link) {
          if (!source || (type === 'prep' && !source.preparation?.yield)) status = 'unavailable';
          else if (!compatible) status = 'check-unit';
          else status = type === 'prep' ? 'prepare' : 'stock';
        }
        const linked = status === 'stock' || status === 'prepare';
        const name = linked ? source.name : ingredient.name;
        const key = JSON.stringify([status, ingredient.link || '', unit, linked ? '' : name.trim().toLowerCase()]);
        if (!totals.has(key)) {
          const available = status === 'stock' ? stockAmount(source) * sourceUnit[1] : null;
          totals.set(key, {name, unit, status, needed: 0, available, shortage: null});
        }
        totals.get(key).needed += ingredient.qty * factor * scale;
      }
    }

    const items = [...totals.values()];
    for (const item of items) {
      if (item.available === null) continue;
      const difference = item.needed - item.available;
      const roundingNoise = Math.max(item.needed, item.available) * 8 * Number.EPSILON;
      item.shortage = difference > roundingNoise ? difference : 0;
    }
    return {usesMenu, menu, items, planned: menu.reduce((sum, item) => sum + item.planned, 0)};
  }

  return {build, estimatedServes, unitFactor};
})();

if (typeof module !== 'undefined') module.exports = menuPrep;

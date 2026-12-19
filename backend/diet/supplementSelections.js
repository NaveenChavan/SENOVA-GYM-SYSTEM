const options = require("../../shared/diet-supplements.json");

function validSelections(selections) {
  return Array.isArray(selections)
    && selections.length <= options.length
    && selections.every(item => item && typeof item === "object" && !Array.isArray(item)
      && Object.keys(item).every(key => ["id", "name", "instructions"].includes(key))
      && options.includes(item.id)
      && (item.name == null || typeof item.name === "string" && item.name.length <= 100)
      && (item.instructions == null || typeof item.instructions === "string" && item.instructions.length <= 120))
    && new Set(selections.map(item => item.id)).size === selections.length;
}

function selectionsForPlan(selections) {
  if (!validSelections(selections)) throw Error("INVALID_INPUT");
  return selections.map(item => ({
    id: item.id,
    ...(item.name?.trim() ? { name: item.name.trim() } : {}),
    ...(item.instructions?.trim() ? { instructions: item.instructions.trim() } : {})
  }));
}

module.exports = { validSelections, selectionsForPlan };

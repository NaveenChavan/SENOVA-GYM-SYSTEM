const E=require("./exact");

function portionLimitFits(entries,foods,policy){
  if(!policy.portionCaps)return true;
  const groups=Object.entries(policy.portionCaps);
  const totals=new Map(groups.map(([key])=>[key,E.q(0)]));
  const byId=new Map(foods.map(food=>[food.id,food]));
  function add(id,grams,skip=new Set()){
    const food=byId.get(id);
    if(!food)return false;
    const next=new Set(skip);
    for(const [key,group] of groups){
      const source=group.sources[id];
      if(!source||skip.has(key))continue;
      const quantity=E.div(E.mul(grams,E.q(source.quantity)),E.q(source.grams));
      const value=E.add(totals.get(key),quantity);
      if(E.cmp(value,E.q(group.max))>0)return false;
      totals.set(key,value);next.add(key);
    }
    if(food.recipe){
      if(!Number.isFinite(food.yieldG)||food.yieldG<=0)return false;
      return food.recipe.every(part=>add(part.id,E.div(E.mul(E.mul(grams,E.q(part.purchasedG)),E.q(part.edibleFraction)),E.q(food.yieldG)),next));
    }
    return true;
  }
  return entries.every(entry=>add(entry.id,E.q(entry.grams)));
}

function rawRecipeInputs(recipe,foods){
  if(!recipe||!Array.isArray(recipe.parts)||!recipe.parts.length)throw Error("INVALID_INPUT");
  let protein=E.q(0);
  const provenance=[];
  for(const part of recipe.parts){
    const f=foods.find(food=>food.id===part.id);
    if(!f||f.source!=="USDA FoodData Central"||f.basis!=="raw"||f.recipe||!Number.isFinite(part.grams)||part.grams<=0)throw Error("SOURCE_MISMATCH");
    protein=E.add(protein,E.div(E.mul(E.q(f.exactPer100?.[1]??f.per100[1]),E.q(part.grams)),E.q(100)));
    provenance.push({id:f.id,source:f.provenance,grams:part.grams});
  }
  // Raw-input totals are not cooked nutrients or measured household servings.
  return {proteinG:E.number(protein),exactProteinG:E.serialize(protein),generationEligible:false,provenance};
}
module.exports={portionLimitFits,rawRecipeInputs};

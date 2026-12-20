// Print raw ingredient definitions for dietitian review. No catalog import.
const {previewAssets}=require("../backend/diet/catalog");
const {rawRecipeInputs}=require("../backend/diet/portionLimits");
const {recipes,status}=require("../backend/diet/seeds/proposed-raw-recipes.json");
const {foods}=previewAssets();
for(const recipe of recipes){
  const {proteinG,provenance,generationEligible}=rawRecipeInputs(recipe,foods);
  console.log(JSON.stringify({id:recipe.id,status,proteinG,rawInputs:provenance.map(part=>({id:part.id,description:part.source.description,grams:part.grams,sourceVersion:"sr-legacy-2018-04"})),cookedYieldG:recipe.cookedYieldG,generationEligible},null,2));
}

const fs=require("node:fs");
const {compileCatalog}=require("../backend/diet/catalog");
const {check,hash}=require("../backend/diet/engine");
const levels=["vegan","vegetarian","eggetarian","non_vegetarian"];
function buildStandardRecipes(source,spec){
  const foods=compileCatalog(source),byId=new Map(foods.map(f=>[f.id,f]));
  const rows=spec.recipes.map(r=>{
    check(r.standardPortion?.approximate===true&&["katori","plate"].includes(r.standardPortion.unit)&&Number.isSafeInteger(r.standardPortion.grams)&&r.standardPortion.grams>0);
    check(["south","north","mixed"].includes(r.cuisine)&&Array.isArray(r.foodSources)&&r.foodSources.length&&r.foodSources.every(v=>["home","mess","hostel"].includes(v)));
    check(Array.isArray(r.parts)&&r.parts.length>=2&&r.parts.length<=12);
    const ingredients=r.parts.map(p=>{
      const f=byId.get(p.id);
      check(f?.source==="USDA FoodData Central"&&!f.recipe&&!f.referenceOnly&&!f.manualOnly&&(!f.ingredientOnly||f.oil)&&Number.isSafeInteger(p.grams)&&p.grams>0&&p.grams<=1000,"SOURCE_MISMATCH");
      return f;
    });
    const recipe=r.parts.map((p,j)=>({id:p.id,basis:ingredients[j].basis,purchasedG:p.grams,edibleFraction:1,retention:[1,1,1,1,1]}));
    const plate=r.standardPortion.unit==="plate";
    if(plate)check(r.standardPortion.grams===recipe.reduce((sum,part)=>sum+part.purchasedG,0),"SOURCE_MISMATCH");
    const allergens=plate?Object.fromEntries(["milk","egg","soy","peanut","tree_nut","wheat"].map(key=>{
      const values=ingredients.map(f=>f.allergens?.[key]??"unknown");
      return [key,["contains","may_contain","unknown","absent"].find(value=>values.includes(value))];
    })):{};
    return {id:r.id,label:r.label,source:"SENOVA standard recipe",sourceVersion:spec.version,license:"SENOVA-STANDARD",basis:"cooked",diet:levels[Math.max(...ingredients.map(f=>levels.indexOf(f.diet)))],ingredients:[...new Set(ingredients.map(f=>f.id))],allergens,servingG:r.standardPortion.grams,servingLabel:plate?"Standard plate (approximate)":"Standard katori (approximate)",standardPortion:r.standardPortion,portionsG:Array.from({length:24},(_,j)=>75+25*j),yieldG:recipe.reduce((a,p)=>a+p.purchasedG,0),recipe,slots:r.slots,cuisine:r.cuisine,foodSources:r.foodSources,method:spec.method,provenance:{kind:"SENOVA standard recipe",recordId:r.id,reviewStatus:"pending",sourceIds:r.parts.map(p=>p.id),standardRecipeHash:hash(r)}};
  });
  const result={version:spec.version,reviewStatus:"pending",release:source.release,rows:[...source.rows,...rows]};
  compileCatalog(result);
  result.manifest={contentHash:hash(result.rows),items:result.rows.map(row=>({id:row.id,source:row.source,sourceVersion:row.sourceVersion,recordId:row.provenance.recordId,reviewStatus:"pending"}))};
  return result;
}
if(require.main===module){
  const output=process.argv[2];
  if(!output)throw Error("Expected output path");
  const source=require("../backend/diet/seeds/fdc-indian-seed.json"),spec=require("../backend/diet/seeds/standard-recipes.json");
  fs.writeFileSync(output,JSON.stringify(buildStandardRecipes(source,spec),null,2)+"\n",{flag:"wx"});
}
module.exports={buildStandardRecipes};

const E = require("./exact");
const {check,hash} = require("./engine");
const key = s => typeof s==="string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s);
function permittedSource(row,synthetic){
  const identity=JSON.stringify([row.source,row.provenance]);
  if(/\bIFCT\b|ICMR|National Institute of Nutrition|\bINDB\b|nin\.res\.in|Indian Food Composition Tables/i.test(identity))return false;
  if(synthetic && row.license==="synthetic")return true;
  if(row.source==="USDA FoodData Central"){
    const pr=row.provenance;
    if(row.license!=="CC0-1.0"||!pr||row.id!=="fdc-"+pr.recordId||row.label!==pr.description||row.recipe)return false;
    if(row.sourceVersion==="sr-legacy-2018-04")return pr.kind==="USDA SR Legacy";
    const portion=pr.sourcePortion;
    if(!portion||portion.grams!==row.servingG||portion.grams!==row.sourcePortion?.grams||portion.description!==row.sourcePortion?.description||!pr.sourceNote)return false;
    if(row.sourceVersion==="fndds-2021-2023")return pr.kind==="USDA FNDDS"&&/^[0-9]{8}$/.test(pr.foodCode)&&Array.isArray(pr.inputFoods)&&pr.inputFoods.length>0;
    if(row.sourceVersion==="branded-2026-10")return pr.kind==="USDA Branded label"&&!!pr.brandOwner&&!!pr.ingredientsText&&!!pr.gtinUpc;
    return false;
  }
  if(row.source==="SENOVA standard recipe")return row.license==="SENOVA-STANDARD" && row.provenance?.kind==="SENOVA standard recipe" && row.provenance?.recordId===row.id && row.standardPortion?.approximate===true && !!row.recipe;
  if(row.source==="Owner measured")return row.license==="OWNER-MEASURED" && row.provenance?.kind==="Owner measured" && !!row.recipe && !!row.provenance.cookedBy && !!row.provenance.date;
  return row.source==="member-supplied product label" && row.license==="STAFF-LABEL" && row.provenance?.kind==="label" && !row.recipe;
}
function compileCatalog(c, synthetic=false) {
  check(key(c.version)&&Array.isArray(c.rows)&&c.rows.length>0&&c.rows.length<=10000,"CATALOG_UNAVAILABLE");
  const foods=[];
  for(const row of c.rows) {
    check(key(row.id)&&!foods.some(f=>f.id===row.id)&&typeof row.label==="string"&&row.label.trim()&&row.label.length<=200);
    check(typeof row.source==="string"&&row.source.trim() && key(row.sourceVersion) && permittedSource(row,synthetic));
    check(["raw","cooked"].includes(row.basis)&&["vegan","vegetarian","eggetarian","non_vegetarian"].includes(row.diet));
    check(Array.isArray(row.ingredients)&&row.ingredients.every(key)&&row.allergens && Object.values(row.allergens).every(v=>["absent","contains","may_contain","unknown"].includes(v)));
    check(Number.isSafeInteger(row.servingG)&&row.servingG>0&&row.servingG<=3000 && (row.paisePer100==null||Number.isSafeInteger(row.paisePer100)&&row.paisePer100>=0));
    if(row.slots)check(Array.isArray(row.slots)&&row.slots.length>0&&new Set(row.slots).size===row.slots.length&&row.slots.every(v=>["breakfast","lunch","dinner","snack"].includes(v)));
    if(row.portionsG) check(Array.isArray(row.portionsG) && row.portionsG.length>0 && row.portionsG.length<=24 && row.portionsG.every(n=>Number.isSafeInteger(n)&&n>0&&n<=3000));
    check(require("./prices").validPrices(row.prices??[]));
    if(!synthetic) check(row.provenance && typeof row.provenance==="object" && typeof row.provenance.recordId==="string" && row.provenance.recordId.trim());
    if(row.cookMinutes!=null) check(Number.isInteger(row.cookMinutes)&&row.cookMinutes>=0&&row.cookMinutes<=240);
    let food={...row};
    delete food.exactPer100;
    delete food.exactNaturalFibrePer100;
    if(row.recipe) {
      check(row.basis==="cooked" && Number.isFinite(row.yieldG)&&row.yieldG>0 && row.recipe.length>0);
      if(row.source==="SENOVA standard recipe")check(row.recipe.every(part=>part.edibleFraction===1&&part.retention.every(n=>n===1))&&row.recipe.reduce((sum,part)=>sum+part.purchasedG,0)===row.yieldG);
      const nutrients=Array.from({length:5},()=>E.q(0));
      let naturalFibre=E.q(0);
      for(const part of row.recipe) {
        const f=foods.find(x=>x.id===part.id);
        if(row.source==="SENOVA standard recipe")check(f?.source==="USDA FoodData Central"&&!f.recipe&&(!f.ingredientOnly||f.oil),"SOURCE_MISMATCH");
        check(f && (!f.manualOnly||f.provenance?.kind==="label") && f.basis===part.basis && Number.isFinite(part.purchasedG)&&part.purchasedG>0
          && part.edibleFraction>0 && part.edibleFraction<=1 && Array.isArray(part.retention)&&part.retention.length===5
          && part.retention.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
        check(f.ingredients.every(k=>row.ingredients.includes(k))&&row.ingredients.includes(f.id));
        for(const k of Object.keys(row.allergens)) if(row.allergens[k]==="absent") check(f.allergens[k]==="absent");
        const levels=["vegan","vegetarian","eggetarian","non_vegetarian"];
        check(levels.indexOf(row.diet)>=levels.indexOf(f.diet));
        if(f.naturalFibrePer100==null) naturalFibre=null;
        else if(naturalFibre!=null) naturalFibre=E.add(naturalFibre,E.div(E.mul(E.mul(E.mul(E.q(f.exactNaturalFibrePer100??f.naturalFibrePer100),E.q(part.purchasedG)),E.q(part.edibleFraction)),E.q(part.retention[4])),E.q(row.yieldG)));
        (f.exactPer100??f.per100).forEach((v,k)=>{
          const retained=E.div(E.mul(E.mul(E.mul(E.q(v),E.q(part.purchasedG)),E.q(part.edibleFraction)),E.q(part.retention[k])),E.q(row.yieldG));
          nutrients[k]=E.add(nutrients[k],retained);
        });
      }
      food.per100=nutrients.map(E.number);
      food.exactPer100=nutrients.map(E.serialize);
      food.naturalFibrePer100=naturalFibre==null?null:E.number(naturalFibre);
      food.exactNaturalFibrePer100=naturalFibre==null?null:E.serialize(naturalFibre);
    }
    check(Array.isArray(food.per100)&&food.per100.length===5&&food.per100.every(n=>Number.isFinite(n)&&n>=0&&n<=1000));
    if(food.naturalFibrePer100!=null) check(Number.isFinite(food.naturalFibrePer100) && food.naturalFibrePer100>=0 && food.naturalFibrePer100<=food.per100[4]);
    if(synthetic && !food.provenance) food.provenance={recordId:food.id,kind:"synthetic test fixture"};
    foods.push(food);
  }
  return foods;
}
function approved(bundle, digest) {
  return !!(digest && bundle?.approval?.approver && /^\d{4}-\d{2}-\d{2}$/.test(bundle.approval.date)
    && hash(bundle.content)===bundle.approval.hash && hash(bundle)===digest);
}
function releasePolicyAccepted(bundle,digest){
  if(!approved(bundle,digest))return false;
  if(bundle.content?.status==="approved")return bundle.approval.kind!=="owner-general-guidance";
  return bundle.content?.status==="owner-reviewed general guidance"&&bundle.content.reviewMode==="owner-general-guidance"&&bundle.approval.kind==="owner-general-guidance";
}
function previewAssets({proposed=false,regional=false}={}){
  if(regional){
    const catalog=require("./seeds/regional-catalog.json");
    check(hash(catalog.rows)===catalog.manifest.contentHash,"CATALOG_UNAVAILABLE");
    return {policy:require("./policy-general-candidate.json"),foods:compileCatalog(catalog),catalogVersion:catalog.version,mode:"proposed"};
  }
const catalog=require("./seeds/standard-catalog.json");check(hash(catalog.rows)===catalog.manifest.contentHash,"CATALOG_UNAVAILABLE");return {policy:proposed?require("./policy-proposed.json"):require("./policy.json"),foods:compileCatalog(catalog),catalogVersion:catalog.version,mode:proposed?"proposed":"preview"};}
function reviewedAssets(manifest,policy,catalog){
  if(manifest?.enabled!==true)return null;
  if(!releasePolicyAccepted(policy,manifest.policyDigest)||!approved(catalog,manifest.catalogDigest))return null;
  if(policy.approval.kind==="owner-general-guidance"&&(catalog.approval.kind!=="owner-general-guidance"||catalog.content.reviewStatus!=="owner-reviewed"))return null;
  return {policy:policy.content,policyApproval:policy.approval,foods:compileCatalog(catalog.content),catalogVersion:catalog.content.version};
}
function assets(packaged,env) {
  if(!packaged && env.SENOVA_DIET_SYNTHETIC==="1") {
    const catalog=require("../../tests/fixtures/diet/catalog.json");
    return {policy:require("./policy.json"),foods:compileCatalog(catalog,true),catalogVersion:catalog.version,mode:"test"};
  }
  const manifest=require("./release.json");
  if(manifest.enabled!==true)return null;
  return reviewedAssets(manifest,require("./approved-policy.json"),require("./approved-catalog.json"));
}
module.exports={compileCatalog,approved,releasePolicyAccepted,assets,previewAssets,reviewedAssets};

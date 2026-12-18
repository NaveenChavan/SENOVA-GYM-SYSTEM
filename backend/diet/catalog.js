const {check,hash} = require("./engine");
const key = s => typeof s==="string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s);
function compileCatalog(c, synthetic=false) {
  check(key(c.version)&&Array.isArray(c.rows)&&c.rows.length>0&&c.rows.length<=10000,"CATALOG_UNAVAILABLE");
  const foods=[];
  for(const row of c.rows) {
    check(key(row.id)&&!foods.some(f=>f.id===row.id)&&typeof row.label==="string"&&row.label.trim()&&row.label.length<=100);
    check(typeof row.source==="string"&&row.source.trim() && key(row.sourceVersion) && (row.license==="CC0-1.0" || (synthetic && row.license==="synthetic")));
    check(["raw","cooked"].includes(row.basis)&&["vegetarian","eggetarian","non_vegetarian"].includes(row.diet));
    check(Array.isArray(row.ingredients)&&row.ingredients.every(key)&&row.allergens && Object.values(row.allergens).every(v=>["absent","contains","may_contain","unknown"].includes(v)));
    check(Number.isSafeInteger(row.servingG)&&row.servingG>0&&row.servingG<=3000 && (row.paisePer100==null||Number.isSafeInteger(row.paisePer100)&&row.paisePer100>=0));
    if(row.portionsG) check(Array.isArray(row.portionsG) && row.portionsG.length>0 && row.portionsG.length<=24 && row.portionsG.every(n=>Number.isSafeInteger(n)&&n>0&&n<=3000));
    check(require("./prices").validPrices(row.prices??[]));
    let food={...row};
    if(row.recipe) {
      check(row.basis==="cooked" && Number.isFinite(row.yieldG)&&row.yieldG>0 && row.recipe.length>0);
      const nutrients=[0,0,0,0,0];
      let naturalFibre=0;
      for(const part of row.recipe) {
        const f=foods.find(x=>x.id===part.id);
        check(f && !f.manualOnly && f.basis===part.basis && Number.isFinite(part.purchasedG)&&part.purchasedG>0
          && part.edibleFraction>0 && part.edibleFraction<=1 && Array.isArray(part.retention)&&part.retention.length===5
          && part.retention.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
        check(f.ingredients.every(k=>row.ingredients.includes(k))&&row.ingredients.includes(f.id));
        for(const k of Object.keys(row.allergens)) if(row.allergens[k]==="absent") check(f.allergens[k]==="absent");
        const levels=["vegetarian","eggetarian","non_vegetarian"];
        check(levels.indexOf(row.diet)>=levels.indexOf(f.diet));
        if(f.naturalFibrePer100==null) naturalFibre=null;
        else if(naturalFibre!=null) naturalFibre+=f.naturalFibrePer100*part.purchasedG*part.edibleFraction*part.retention[4]/row.yieldG;
        f.per100.forEach((v,k)=>nutrients[k]+=v*part.purchasedG*part.edibleFraction*part.retention[k]/row.yieldG);
      }
      food.per100=nutrients;
      food.naturalFibrePer100=naturalFibre;
    }
    check(Array.isArray(food.per100)&&food.per100.length===5&&food.per100.every(n=>Number.isFinite(n)&&n>=0&&n<=1000));
    if(food.naturalFibrePer100!=null) check(Number.isFinite(food.naturalFibrePer100) && food.naturalFibrePer100>=0 && food.naturalFibrePer100<=food.per100[4]);
    foods.push(food);
  }
  return foods;
}
function approved(bundle, digest) {
  return !!(digest && bundle?.approval?.approver && /^\d{4}-\d{2}-\d{2}$/.test(bundle.approval.date)
    && hash(bundle.content)===bundle.approval.hash && hash(bundle)===digest);
}
function assets(packaged,env) {
  if(!packaged && env.SENOVA_DIET_SYNTHETIC==="1") {
    const catalog=require("../../tests/fixtures/diet/catalog.json");
    return {policy:require("./policy.json"),foods:compileCatalog(catalog,true),catalogVersion:catalog.version};
  }
  const manifest=require("./release.json");
  if(!manifest.enabled)return null;
  const policy=require("./approved-policy.json"), catalog=require("./approved-catalog.json");
  if(policy.content?.status!=="approved" || !approved(policy,manifest.policyDigest)||!approved(catalog,manifest.catalogDigest))return null;
  return {policy:policy.content,policyApproval:policy.approval,foods:compileCatalog(catalog.content),catalogVersion:catalog.content.version};
}
module.exports={compileCatalog,approved,assets};

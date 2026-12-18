const E=require("./exact");
const {hash,check}=require("./engine");
const {addDays}=require("../../shared/dates");
const positive=(v,max)=>Number.isFinite(v)&&v>0&&v<=max;
const text=(v,max)=>typeof v==="string"&&v.trim()&&v.length<=max;
const levels=["vegan","vegetarian","eggetarian","non_vegetarian"];
function buildMeasuredRecipe(x,foods){
  check(text(x.label,80)&&text(x.method,150)&&text(x.servingLabel,60)&&text(x.cookedBy,80),"MEASUREMENT_INCOMPLETE");
  check(typeof x.date==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(x.date)&&addDays(x.date,0)===x.date,"MEASUREMENT_INCOMPLETE");
  check(positive(x.yieldG,100000)&&Number.isSafeInteger(x.servingG)&&positive(x.servingG,3000)&&x.servingG<=x.yieldG,"MEASUREMENT_YIELD");
  check(x.cookMinutes==null||Number.isInteger(x.cookMinutes)&&x.cookMinutes>=0&&x.cookMinutes<=240,"MEASUREMENT_INCOMPLETE");
  check(Array.isArray(x.recipe)&&x.recipe.length>0&&x.recipe.length<=60,"MEASUREMENT_INCOMPLETE");
  check(x.slots==null||Array.isArray(x.slots)&&x.slots.length>0&&new Set(x.slots).size===x.slots.length&&x.slots.every(v=>["breakfast","lunch","dinner","snack"].includes(v)),"MEASUREMENT_INCOMPLETE");
  const nutrients=Array.from({length:5},()=>E.q(0)),ingredients=[],parts=[];
  let oilTotal=E.q(0),edibleTotal=E.q(0),diet=0;
  for(const part of x.recipe){
    const f=foods.find(v=>v.id===part.id&&!v.recipe&&(!v.manualOnly||v.provenance?.kind==="label"));
    check(f&&f.provenance&&f.basis===part.basis,"MEASUREMENT_SOURCE");
    const oil=part.oilG??0;
    check(Number.isFinite(oil)&&oil>=0&&(!oil||f.oil===true)&&(!f.oil||oil>0)&&(!oil||part.purchasedG==null||part.purchasedG===0),"MEASUREMENT_OIL");
    const grams=oil||part.purchasedG;
    check(positive(grams,100000)&&positive(part.edibleFraction,1)&&Array.isArray(part.retention)&&part.retention.length===5&&part.retention.every(n=>Number.isFinite(n)&&n>=0&&n<=1),"MEASUREMENT_INCOMPLETE");
    oilTotal=E.add(oilTotal,E.q(oil));
    const edible=E.mul(E.q(grams),E.q(part.edibleFraction));
    edibleTotal=E.add(edibleTotal,edible);
    (f.exactPer100??f.per100).forEach((v,k)=>{nutrients[k]=E.add(nutrients[k],E.div(E.mul(E.mul(E.q(v),edible),E.q(part.retention[k])),E.q(x.yieldG)));});
    parts.push({id:f.id,basis:f.basis,purchasedG:grams,oilG:oil,edibleFraction:part.edibleFraction,retention:part.retention});
    ingredients.push(f);
    diet=Math.max(diet,levels.indexOf(f.diet));
  }
  check(E.cmp(oilTotal,E.q(x.yieldG))<=0,"MEASUREMENT_OIL");
  check(E.cmp(E.q(x.yieldG),edibleTotal)<=0,"MEASUREMENT_YIELD");
  check(nutrients.every(n=>E.cmp(n,E.q(1000))<=0),"MEASUREMENT_YIELD");
  const provenance={kind:"Owner measured",recordId:hash([x.label,x.date,x.cookedBy,parts,x.yieldG,x.servingG]),cookedBy:x.cookedBy,date:x.date,ingredients:ingredients.map(f=>({id:f.id,source:f.source,provenance:f.provenance}))};
  return {id:"measured-"+provenance.recordId.slice(0,32),label:x.label,basis:"cooked",diet:levels[diet],ingredients:[...new Set(ingredients.flatMap(f=>[f.id,...f.ingredients]))],allergens:{},source:"Owner measured",sourceVersion:"owner-measured-v1",license:"OWNER-MEASURED",provenance,recipe:parts,yieldG:x.yieldG,servingG:x.servingG,servingLabel:x.servingLabel,method:x.method,cookMinutes:x.cookMinutes??null,...(x.slots?{slots:x.slots}:{}),per100:nutrients.map(E.number),exactPer100:nutrients.map(E.serialize)};
}
module.exports={buildMeasuredRecipe};

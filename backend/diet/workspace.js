const {randomUUID}=require("node:crypto");
const {check,targets}=require("./engine");
const {compileCatalog}=require("./catalog");
const E=require("./exact");
const {addDays,daysBetween}=require("../../shared/dates");
const supplementNames=["creatine","protein powder","multivitamin","fish oil","zinc","other"];
function readLocal(db,id,consent){
  return db.prepare("SELECT id,kind,payload FROM diet_local_entries WHERE member_id=? AND consent_version=? ORDER BY rowid").all(id,consent).map(r=>({...r,data:JSON.parse(r.payload)}));
}
function readProgress(db,id,consent){
  const records=db.prepare("SELECT id,taken_on,payload FROM diet_progress WHERE member_id=? AND consent_version=? ORDER BY taken_on,id").all(id,consent).map(r=>({id:r.id,date:r.taken_on,...JSON.parse(r.payload)}));
  const days=new Map();for(const r of records)if(r.weight!=null)days.set(r.date,r.weight);
  const trend=[...days].map(([date])=>{const weights=[...days].filter(([d])=>d>=addDays(date,-6)&&d<=date).map(([,v])=>v);return {date,average:weights.reduce((a,b)=>a+b,0)/weights.length,count:weights.length};});
  let reason="Optional weight entries can reveal trends over time. Review other progress measures as well.";
  const latest=trend.at(-1);
  if(latest){
    const prior=[...days].filter(([date])=>date>=addDays(latest.date,-13)&&date<=addDays(latest.date,-7)).map(([,v])=>v);
    if(prior.length){
      const previous=prior.reduce((a,b)=>a+b,0)/prior.length;
      const direction=latest.average>previous?"rose":latest.average<previous?"fell":"was unchanged";
      reason="The latest seven-day weight average "+direction+" versus the prior seven days. Review the current plan against the member’s goal, adherence, recovery and measurements with a dietitian before adjusting targets. No automatic calorie change.";
    }else reason="Two separate weeks of optional measurements are needed for trend-based review. No automatic calorie change.";
  }
  return {records,trend,reason};
}
function saveProgress(db,id,consent,x,today){
  check(typeof x.date==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(x.date)&&addDays(x.date,0)===x.date&&x.date<=today);
  for(const [key,max] of [["weight",500],["waist",300],["chest",300],["hips",300],["adherence",100]]) if(x[key]!=null)check(Number.isFinite(x[key])&&x[key]>=0&&x[key]<=max&&(key==="adherence"||x[key]>0));
  check([x.notes,x.strength].every(v=>v==null||typeof v==="string"&&v.length<=500));
  const data=Object.fromEntries(["weight","waist","chest","hips","adherence","notes","strength"].filter(k=>x[k]!=null).map(k=>[k,x[k]]));
  check(Object.keys(data).length);
  db.prepare("INSERT INTO diet_progress(member_id,consent_version,taken_on,payload) VALUES (?,?,?,?)").run(id,consent,x.date,JSON.stringify(data));
  return readProgress(db,id,consent);
}
function addEntry(db,id,consent,kind,data){
  const entryId="local-"+randomUUID();
  db.prepare("INSERT INTO diet_local_entries VALUES (?,?,?,?,?)").run(entryId,id,consent,kind,JSON.stringify({...data,id:entryId}));
  return {id:entryId};
}
function localLabel(db,id,consent,x){
  check(typeof x.label==="string"&&x.label.trim()&&x.label.length<=100&&Number.isInteger(x.servingG)&&x.servingG>0&&x.servingG<=3000);
  check(Array.isArray(x.nutrients)&&x.nutrients.length===5&&x.nutrients.every(n=>Number.isFinite(n)&&n>=0&&n<=3000));
  check(["vegan","vegetarian","eggetarian","non_vegetarian"].includes(x.diet)&&Array.isArray(x.ingredients)&&x.ingredients.length&&x.ingredients.every(v=>typeof v==="string"&&/^[a-z0-9._-]{1,64}$/.test(v)));
  const exactPer100=x.nutrients.map(n=>E.serialize(E.div(E.mul(E.q(n),E.q(100)),E.q(x.servingG))));
  return addEntry(db,id,consent,"label",{label:x.label.trim()+" (label entered by staff)",source:"member-supplied product label",provenance:{kind:"label",recordId:x.label.trim()},manualOnly:true,basis:"raw",diet:x.diet,ingredients:x.ingredients,allergens:{},servingG:x.servingG,per100:exactPer100.map(v=>E.number(E.q(v))),exactPer100});
}
function localRecipe(db,id,consent,x,foods){
  check(typeof x.label==="string"&&x.label.trim()&&x.label.length<=80&&typeof x.method==="string"&&x.method.trim()&&x.method.length<=150&&typeof x.servingLabel==="string"&&x.servingLabel.length<=60);
  check(Array.isArray(x.recipe)&&x.recipe.length>0&&x.recipe.length<=20);
  const ingredients=x.recipe.map(part=>{const f=foods.find(v=>v.id===part.id&&!v.manualOnly&&!v.recipe);check(f,"INVALID_INPUT");return f;});
  const diet=["vegan","vegetarian","eggetarian","non_vegetarian"].findLast(k=>ingredients.some(f=>f.diet===k));
  const keys=[...new Set(ingredients.flatMap(f=>[f.id,...f.ingredients]))];
  const compiled=compileCatalog({version:"local",rows:[...[...new Map(ingredients.map(f=>[f.id,f])).values()].map(f=>({...f,license:"synthetic"})),{id:"recipe-local",label:x.label,basis:"cooked",diet,ingredients:keys,allergens:{},source:"staff recipe",sourceVersion:"local",license:"synthetic",recipe:x.recipe,yieldG:x.yieldG,servingG:x.servingG,cookMinutes:x.cookMinutes}]},true).at(-1);
  return addEntry(db,id,consent,"recipe",{...compiled,manualOnly:true,method:x.method,servingLabel:x.servingLabel,provenance:{kind:"staff recipe",recordId:x.label,ingredients:ingredients.map(f=>({id:f.id,source:f.source,provenance:f.provenance}))}});
}
function pickSupplement(db,id,consent,x,policy,today){
  const plan=db.prepare("SELECT intake_json FROM diet_plan_revisions WHERE member_id=? AND consent_version=? AND revision=? AND state='draft'").get(id,consent,x.revision);
  check(plan,"INVALID_STATE");const intake=JSON.parse(plan.intake_json);targets(intake,policy);check(daysBetween(intake.screenedOn,today)<=policy.screenDays,"SCREENING_EXPIRED");
  check(supplementNames.includes(x.name)&&typeof x.dose==="string"&&x.dose.trim()&&x.dose.length<=120&&typeof x.label==="string"&&x.label.trim()&&x.label.length<=100);
  check(x.labelValues==null||typeof x.labelValues==="string"&&x.labelValues.length<=250);
  return addEntry(db,id,consent,"supplement",{name:x.name,label:x.label.trim(),dose:x.dose.trim(),labelValues:x.labelValues??"",revision:x.revision,source:"trainer-entered label and dose",provenance:{kind:"staff label",recordId:x.label.trim()}});
}
module.exports={readLocal,readProgress,saveProgress,localLabel,localRecipe,pickSupplement,supplementNames};

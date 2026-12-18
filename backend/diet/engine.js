const { createHash } = require("node:crypto");
const { screenKeys } = require("./evidence");
const { addDays } = require("../../shared/dates.js");
function check(ok, code = "INVALID_INPUT") { if (!ok) throw new Error(code); }
function between(n, [lo, hi]) { return Number.isFinite(n) && n >= lo && n <= hi; }
function canonical(x) {
  if (Array.isArray(x)) return x.map(canonical);
  if (x && typeof x === "object") return Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])]));
  return x;
}
function hash(x) { return createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex"); }
function targets(i,p) {
  check(i && Object.keys(i).every(k=>["age","kg","cm","sex","goal","activity","workouts","diet","screen","allergies","exclude","weeklyCap","proteinRate","screenedOn","region","mealTimes"].includes(k)));
  check(i.screen && Object.keys(i.screen).every(k=>screenKeys(p).includes(k)));
  check(i && screenKeys(p).every(k => i.screen?.[k] === "no"), "REFERRAL_REQUIRED");
  check(Number.isInteger(i.age) && i.age >= 19 && between(i.age,p.age) && between(i.kg,p.weightKg) && between(i.cm,p.heightCm),"OUTSIDE_POLICY");
  if(i.region!=null) check(typeof i.region==="string" && /^[a-z0-9._-]{1,64}$/.test(i.region));
  if(i.mealTimes!=null) check(Array.isArray(i.mealTimes) && i.mealTimes.length>=1 && i.mealTimes.length<=6 && i.mealTimes.every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)));
  const bmi = i.kg / (i.cm / 100) ** 2;
  check(between(bmi,p.bmi) && (bmi < p.highBmi || p.adjustedWeightEnabled),"REFERRAL_REQUIRED");
  check(Object.hasOwn(p.equation.offset,i.sex) && Object.hasOwn(p.goals,i.goal) && Object.hasOwn(p.activity,i.activity));
  check(Array.isArray(i.workouts) && i.workouts.length <= 7 && new Set(i.workouts.map(w=>w.day)).size === i.workouts.length);
  let load = 0;
  for (const w of i.workouts) {
    check(Object.keys(w).every(k=>["day","minutes","intensity"].includes(k)) && Number.isInteger(w.day) && between(w.day,[1,7]) && Number.isInteger(w.minutes) && between(w.minutes,[1,300]) && Object.hasOwn(p.loadPoints,w.intensity));
    load += w.minutes*p.loadPoints[w.intensity];
  }
  const tier = p.loadUpper.findIndex(x=>load<=x);
  check(tier >= 0,"OUTSIDE_POLICY");
  const maintenance = (i.kg*p.equation.kg+i.cm*p.equation.cm+i.age*p.equation.years+p.equation.offset[i.sex])*p.activity[i.activity][tier];
  const kcal = maintenance*(1+p.goals[i.goal]);
  const band = load ? p.protein.training : p.protein.rest;
  const rate = i.proteinRate ?? band[1];
  check(between(rate,[band[0],band[2]]) && Number.isInteger(rate*10));
  const kg = bmi >= p.highBmi ? Math.min(i.kg,p.referenceBmi*(i.cm/100)**2) : i.kg;
  const energy = [Math.max(p.floor[i.sex],kcal*(1-p.energyTolerance),maintenance*(1-p.deficitCap)),Math.min(kcal*(1+p.energyTolerance),maintenance*(1+p.surplusCap))];
  check(energy[0]<=energy[1],"OUTSIDE_POLICY");
  check(["vegetarian","eggetarian","non_vegetarian"].includes(i.diet) && [i.allergies,i.exclude].every(a=>Array.isArray(a)&&a.length<=64&&a.every(k=>typeof k==="string"&&k.length<=64)));
  if(i.weeklyCap!=null) check(Number.isSafeInteger(i.weeklyCap)&&i.weeklyCap>0);
  return {kcal,energy,protein:[Math.max(rate*(1-p.proteinTolerance),band[0])*kg,Math.min(rate*(1+p.proteinTolerance),band[2])*kg],fibre:p.fibreG};
}
function compatible(f,i) {
  const dietLevels=["vegetarian","eggetarian","non_vegetarian"];
  return dietLevels.includes(f.diet) && dietLevels.indexOf(f.diet)<=dietLevels.indexOf(i.diet)
    && ![f.id,...f.ingredients].some(k=>i.exclude.includes(k)) && i.allergies.every(k=>f.allergens[k]==="absent");
}
function total(entries,foods) {
  const sums=[0,0,0,0,0];
  for(const {id,grams} of entries) {
    const f=foods.find(x=>x.id===id);
    check(f && Number.isSafeInteger(grams) && between(grams,[1,3000]));
    f.per100.forEach((v,k)=>{sums[k]+=grams*v/100;});
  }
  return sums;
}
function fits(t,target,p) {
  return between(t[0],target.energy) && between(t[1],target.protein) && t[3]*p.fatKcalPerG>=Math.max(t[0],target.kcal)*p.fatFloor;
}
function validate(schedule,i,p,foods,complete) {
  const target=targets(i,p);
  check([7,14,21,28].includes(schedule.length));
  let weekly=0;
  return schedule.map((day,d)=>{
    check(Array.isArray(day)&&day.length<=24 && (!complete || day.length>=1),"PLAN_INVALID");
    if(d%7===0) weekly=0;
    for(const e of day) {
      check(Object.keys(e).every(k=>["id","grams"].includes(k)));
      const f=foods.find(x=>x.id===e.id);
      check(f && compatible(f,i),"UNSAFE_INGREDIENT");
      check(i.weeklyCap==null || f.paisePer100!=null,"PRICE_UNKNOWN");
      weekly+=e.grams*(f.paisePer100??0)/100;
    }
    const sums=total(day,foods);
    check(!complete || (fits(sums,target,p) && (i.weeklyCap==null || weekly<=i.weeklyCap)),"PLAN_INVALID");
    return sums;
  });
}
function rotationSeed(i,p,foods,start) {
  const preferences={...i};
  delete preferences.screenedOn;
  // New required safety answers are checked before rotation. Preserve the
  // existing seed for an otherwise identical, eligible plan.
  preferences.screen = Object.fromEntries(p.flags.map(key => [key, i.screen[key]]));
  const numericPolicy = {...p};
  delete numericPolicy.evidence;
  return hash(["rotation.v1",numericPolicy,foods.filter(f=>!f.manualOnly).sort((a,b)=>a.id<b.id?-1:1),start,
    {...preferences,exclude:[...i.exclude].sort(),allergies:[...i.allergies].sort(),workouts:[...i.workouts].sort((a,b)=>a.day-b.day)}]);
}
function rotate(i,p,foods,start,limit=80000) {
  const target=targets(i,p);
  const pool=foods.filter(f=>!f.manualOnly && compatible(f,i)).sort((a,b)=>a.id<b.id?-1:1);
  const seed=rotationSeed(i,p,foods,start);
  const portions=pool.flatMap(food=>(food.portionsG??[food.servingG]).map(grams=>({id:food.id,grams})));
  const options=[];
  let trials=0;
  for(const a of portions) for(const b of portions) for(const c of portions) {
    if(++trials>limit) throw new Error("SEARCH_LIMIT");
    const day=[a,b,c];
    if(fits(total(day,foods),target,p) && (i.weeklyCap==null || day.every(e=>pool.find(f=>f.id===e.id).paisePer100!=null))) options.push(day);
  }
  check(options.length,"NO_FIT");
  const cost=day=>day.reduce((s,e)=>s+foods.find(f=>f.id===e.id).paisePer100*e.grams/100,0);
  const cheapest=options.reduce((best,day)=>Math.min(best,cost(day)),Infinity);
  let spent=0;
  return Array.from({length:28},(_,d)=>{
    if(d%7===0) spent=0;
    const picks=options.filter(day=>i.weeklyCap==null || spent+cost(day)+(6-d%7)*cheapest<=i.weeklyCap);
    check(picks.length,"NO_FIT");
    const day=picks[parseInt(hash([seed,addDays(start,d)]).slice(0,8),16)%picks.length];
    spent+=cost(day);
    return day;
  });
}
module.exports={rotationSeed,check,hash,targets,total,compatible,validate,rotate};

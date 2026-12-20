const { createHash } = require("node:crypto");
const { screenKeys } = require("./evidence");
const E = require("./exact");
const {validSelections}=require("./supplementSelections");
const {portionLimitFits}=require("./portionLimits");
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
  check(i && Object.keys(i).every(k=>["age","kg","cm","sex","goal","activity","workouts","diet","screen","allergies","exclude","weeklyCap","proteinRate","trainingExperience","screenedOn","region","mealTimes","flexibleTimes","maxCookMinutes","preferences"].includes(k)));
  if(i.preferences!=null)check(Object.keys(i.preferences).every(k=>["foodSource","cuisine","budget","supplement","supplements","variant"].includes(k))&&["home","mess","hostel"].includes(i.preferences.foodSource)&&["south","north","mixed"].includes(i.preferences.cuisine)&&["economical","moderate","flexible"].includes(i.preferences.budget)&&["yes","no","later"].includes(i.preferences.supplement)&&(i.preferences.supplements==null||validSelections(i.preferences.supplements))&&(i.preferences.variant==null||Number.isSafeInteger(i.preferences.variant)&&i.preferences.variant>=0));
  check(i.screen && Object.keys(i.screen).every(k=>screenKeys(p).includes(k)));
  check(i && screenKeys(p).every(k => i.screen?.[k] === "no"), "REFERRAL_REQUIRED");
  check(Number.isInteger(i.age) && i.age >= 19 && between(i.age,p.age) && between(i.kg,p.weightKg) && between(i.cm,p.heightCm),"OUTSIDE_POLICY");
  if(i.region!=null) check(typeof i.region==="string" && /^[a-z0-9._-]{1,64}$/.test(i.region));
  if(i.mealTimes!=null) check(Array.isArray(i.mealTimes) && i.mealTimes.length>=1 && i.mealTimes.length<=6 && i.mealTimes.every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) && i.mealTimes.every((t,j)=>j===0||t>i.mealTimes[j-1]));
  if(i.flexibleTimes!=null) check(typeof i.flexibleTimes==="boolean");
  if(i.maxCookMinutes!=null) check(Number.isInteger(i.maxCookMinutes)&&between(i.maxCookMinutes,[0,240]));
  const height=E.div(E.q(i.cm),E.q(100));
  const heightSquare=E.mul(height,height);
  const bmiExact=E.div(E.q(i.kg),heightSquare);

  check(E.within(bmiExact,p.bmi.map(E.q)) && (E.cmp(bmiExact,E.q(p.highBmi))<0 || p.adjustedWeightEnabled),"REFERRAL_REQUIRED");
  check(Object.hasOwn(p.equation.offset,i.sex) && Object.hasOwn(p.goals,i.goal) && Object.hasOwn(p.activity,i.activity));
  check(Array.isArray(i.workouts) && i.workouts.length <= 7 && new Set(i.workouts.map(w=>w.day)).size === i.workouts.length);
  let load = 0;
  for (const w of i.workouts) {
    check(Object.keys(w).every(k=>["day","minutes","intensity"].includes(k)) && Number.isInteger(w.day) && between(w.day,[1,7]) && Number.isInteger(w.minutes) && between(w.minutes,[1,300]) && Object.hasOwn(p.loadPoints,w.intensity));
    load += w.minutes*p.loadPoints[w.intensity];
  }
  const tier = p.loadUpper.findIndex(x=>load<=x);
  check(tier >= 0,"OUTSIDE_POLICY");
  const maintenance=E.mul(E.add(E.add(E.add(E.mul(E.q(i.kg),E.q(p.equation.kg)),E.mul(E.q(i.cm),E.q(p.equation.cm))),E.mul(E.q(i.age),E.q(p.equation.years))),E.q(p.equation.offset[i.sex])),E.q(p.activity[i.activity][tier]));
  const kcal=E.mul(maintenance,E.add(E.q(1),E.q(p.goals[i.goal])));
  check(i.trainingExperience==null||["none","beginner","intermediate","experienced"].includes(i.trainingExperience));
  let experienceTier=null;
  if(p.proteinExperience){
    check(Number.isFinite(p.proteinCapGKg)&&p.proteinCapGKg>0);
    for(const level of ["none","beginner","intermediate","experienced"]){
      const band=p.proteinExperience[level];
      check(Array.isArray(band)&&band.length===3&&band.every(v=>Number.isFinite(v)&&v>0)&&band[0]<=band[1]&&band[1]<=band[2]&&band[2]<=p.proteinCapGKg);
    }
    experienceTier=!load?"none":i.trainingExperience==="none"?"beginner":i.trainingExperience??"legacy";
  }
  const band=p.proteinExperience?.[experienceTier]??(load?p.protein.training:p.protein.rest);
  const maxRate=p.proteinCapGKg==null?band[2]:Math.min(band[2],p.proteinCapGKg);
  const rate=i.proteinRate??band[1];
  check(between(rate,[band[0],maxRate]) && E.mul(E.q(rate),E.q(10))[1]===1n);
  const kg=E.cmp(bmiExact,E.q(p.highBmi))>=0?E.min(E.q(i.kg),E.mul(E.q(p.referenceBmi),heightSquare)):E.q(i.kg);
  const lower=(x,t)=>E.mul(x,E.sub(E.q(1),E.q(t)));
  const upper=(x,t)=>E.mul(x,E.add(E.q(1),E.q(t)));
  const energy=[E.max(E.q(p.floor[i.sex]),lower(kcal,p.energyTolerance),lower(maintenance,p.deficitCap)),E.min(upper(kcal,p.energyTolerance),upper(maintenance,p.surplusCap))];
  check(E.cmp(energy[0],energy[1])<=0,"OUTSIDE_POLICY");
  check(["vegan","vegetarian","eggetarian","non_vegetarian"].includes(i.diet) && [i.allergies,i.exclude].every((a,j)=>Array.isArray(a)&&a.length<=(j?1024:64)&&a.every(k=>typeof k==="string"&&k.length<=64)));
  if(i.weeklyCap!=null) check(Number.isSafeInteger(i.weeklyCap)&&i.weeklyCap>0);
  const protein=[E.mul(E.max(lower(E.q(rate),p.proteinTolerance),E.q(band[0])),kg),E.mul(E.min(upper(E.q(rate),p.proteinTolerance),E.q(maxRate)),kg)];
  const proteinInfo=experienceTier?{tier:experienceTier,rate,weightKg:E.number(kg),targetG:E.number(E.mul(E.q(rate),kg)),adjusted:E.cmp(kg,E.q(i.kg))<0}:null;
  return {kcal:E.number(kcal),energy:energy.map(E.number),protein:protein.map(E.number),fibre:p.fibreG,...(proteinInfo?{proteinInfo}:{}),exact:{kcal:E.serialize(kcal),energy:energy.map(E.serialize),protein:protein.map(E.serialize)}};
}
const dietLevels=["vegan","vegetarian","eggetarian","non_vegetarian"];
function generationReason(f){
  if(f.recipe&&(!Number.isFinite(f.yieldG)||f.yieldG<=0))return "Missing measured cooked yield";
  if(f.referenceOnly)return "Reference only — source preparation or label needs verification";
  if(f.ingredientOnly)return "Ingredient only — measure a prepared recipe";
  if(f.manualOnly)return "Manual entry — catalog review required";
  return null;
}
function slotKind(time){
  const h=Number(time.split(":")[0]);
  return h>=6&&h<11?"breakfast":h>=11&&h<15?"lunch":h>=18&&h<22?"dinner":"snack";
}
function slotAllows(f,i,p,j){return !f.slots||f.slots.includes(slotKind((i.mealTimes??p.mealTimes)[j]));}
function compatible(f,i) {
  return !(f.recipe&&(!Number.isFinite(f.yieldG)||f.yieldG<=0))&&!f.ingredientOnly&&!f.referenceOnly&&dietLevels.includes(f.diet) && dietLevels.indexOf(f.diet)<=dietLevels.indexOf(i.diet)
    && ![f.id,...f.ingredients].some(k=>i.exclude.includes(k)) && i.allergies.every(k=>f.allergens[k]==="absent")
    && (i.maxCookMinutes==null || Number.isFinite(f.cookMinutes)&&f.cookMinutes<=i.maxCookMinutes);
}
function exactTotal(entries,foods) {
  const sums=Array.from({length:5},()=>E.q(0));
  for(const {id,grams} of entries) {
    const f=foods.find(x=>x.id===id);
    check(f && Number.isSafeInteger(grams) && between(grams,[1,3000]));
    const values=f.exactPer100??f.per100;
    values.forEach((v,k)=>{sums[k]=E.add(sums[k],E.div(E.mul(E.q(v),E.q(grams)),E.q(100)));});
  }
  return sums;
}
function total(entries,foods){return exactTotal(entries,foods).map(E.number);}
function proteinFits(value,range,allowGap){return E.cmp(value,E.q(range[1]))<=0&&(allowGap||E.cmp(value,E.q(range[0]))>=0);}
function fits(t,target,p,allowGap=false) {
  const e=target.exact;
  return E.within(t[0],e.energy.map(E.q)) && proteinFits(t[1],e.protein,allowGap) && E.cmp(E.mul(t[3],E.q(p.fatKcalPerG)),E.mul(E.max(t[0],E.q(e.kcal)),E.q(p.fatFloor)))>=0;
}
function slotCount(i,p){return (i.mealTimes??p.mealTimes).length;}
function slotTarget(target,n) {
  const divide=x=>E.serialize(E.div(E.q(x),E.q(n)));
  const exact={kcal:divide(target.exact.kcal),energy:target.exact.energy.map(divide),protein:target.exact.protein.map(divide)};
  return {...target,kcal:target.kcal/n,energy:exact.energy.map(x=>E.number(E.q(x))),protein:exact.protein.map(x=>E.number(E.q(x))),exact};
}
function slotFits(t,target,allowGap=false){return E.within(t[0],target.exact.energy.map(E.q))&&proteinFits(t[1],target.exact.protein,allowGap);}
function weekday(date){const [y,m,d]=date.split("-").map(Number);return (new Date(Date.UTC(y,m-1,d)).getUTCDay()+6)%7+1;}
function dayTarget(i,p,date){
  const target=targets(i,p), training=i.workouts.some(w=>w.day===weekday(date));
  // Rank within approved daily ranges. The hard bounds and nominal weekly policy remain unchanged.
  const preferredEnergy=i.workouts.length?(training?target.energy[1]:target.energy[0]):target.kcal;
  const preferredProtein=i.workouts.length?(training?target.protein[1]:target.protein[0]):(target.protein[0]+target.protein[1])/2;
  return {...target,training,preferredEnergy,preferredProtein};
}
function validate(schedule,i,p,foods,complete,options={}) {
  const allowGap=p.proteinGapPreview===true&&options.allowProteinGap===true;
  const target=targets(i,p),count=slotCount(i,p),slot=slotTarget(target,count);
  check([7,14,21,28].includes(schedule.length));
  let weekly=E.q(0);
  return schedule.map((day,d)=>{
    check(Array.isArray(day)&&day.length<=24 && (!complete || day.length>=1),"PLAN_INVALID");
    if(d%7===0)weekly=E.q(0);
    const groups=Array.from({length:count},()=>[]);
    for(const [j,e] of day.entries()){
      check(Object.keys(e).every(k=>["id","grams","slot"].includes(k)));
      const slotIndex=e.slot??j;
      check(Number.isInteger(slotIndex)&&slotIndex>=0&&slotIndex<count,"PLAN_INVALID");
      groups[slotIndex].push(e);
      const f=foods.find(x=>x.id===e.id);
      check(f && compatible(f,i)&&(!i.preferences||f.source==="SENOVA standard recipe"),"UNSAFE_INGREDIENT");
      check(i.weeklyCap==null || f.paisePer100!=null,"PRICE_UNKNOWN");
      weekly=E.add(weekly,E.div(E.mul(E.q(e.grams),E.q(f.paisePer100??0)),E.q(100)));
    }
    check(groups.every(g=>portionLimitFits(g,foods,p)),"PORTION_LIMIT");
    const sums=exactTotal(day,foods);
    check(!complete || (fits(sums,target,p,allowGap) && groups.every(g=>g.length&&slotFits(exactTotal(g,foods),slot,allowGap)) &&
      (i.weeklyCap==null || E.cmp(weekly,E.q(i.weeklyCap))<=0)),"PLAN_INVALID");
    return sums.map(E.number);
  });
}

function rotationSeed(i,p,foods,start) {
  const preferences={...i};
  delete preferences.screenedOn;
  if(preferences.preferences){
    const {supplement: _interest, supplements: _selections, ...mealPreferences}=preferences.preferences;
    preferences.preferences=mealPreferences;
  }
  // New required safety answers are checked before rotation. Preserve the
  // existing seed for an otherwise identical, eligible plan.
  preferences.screen = Object.fromEntries(p.flags.map(key => [key, i.screen[key]]));
  const numericPolicy = {...p};
  delete numericPolicy.evidence;
  return hash(["rotation.v2",numericPolicy,foods.filter(f=>!f.manualOnly).sort((a,b)=>a.id<b.id?-1:1),start,
    {...preferences,exclude:[...i.exclude].sort(),allergies:[...i.allergies].sort(),workouts:[...i.workouts].sort((a,b)=>a.day-b.day)}]);
}
function rotate(i,p,foods,start,limit=80000,reviewOptions={}) {
  const allowGap=p.proteinGapPreview===true&&reviewOptions.allowProteinGap===true;
  const target=targets(i,p), count=slotCount(i,p), slot=slotTarget(target,count);
  const pool=foods.filter(f=>(!i.preferences||f.source==="SENOVA standard recipe")&&!generationReason(f)&&compatible(f,i)&&(i.weeklyCap==null||f.paisePer100!=null)).sort((a,b)=>a.id<b.id?-1:1);
  const seed=rotationSeed(i,p,foods,start);
  const candidates=[];
  let trials=0,truncated=false;
  for(const food of pool)for(const grams of [...new Set(food.portionsG??[food.servingG])].sort((a,b)=>a-b)){
    if(++trials>limit)throw Error("SEARCH_LIMIT");
    const entry={id:food.id,grams};
    if(!portionLimitFits([entry],foods,p))continue;
    const exact=exactTotal([entry],pool);
    if(slotFits(exact,slot,allowGap))candidates.push({entry,exact,numbers:exact.map(E.number),cost:E.div(E.mul(E.q(grams),E.q(food.paisePer100??0)),E.q(100))});
  }
  const slotSpecific=foods.some(f=>f.slots);
  check(candidates.length,slotSpecific?"CATALOG_TOO_SMALL":"NO_FIT");
  const byId=new Map(pool.map(f=>[f.id,f]));
  if(slotSpecific)for(let j=0;j<count;j++){
    const countInSlot=new Set(candidates.filter(c=>slotAllows(byId.get(c.entry.id),i,p,j)).map(c=>c.entry.id)).size;
    check(countInSlot>=(allowGap?1:3),"CATALOG_TOO_SMALL");
  }
  const compare=(a,b)=>a.score-b.score||(a.key<b.key?-1:a.key>b.key?1:0);
  // The proposal's distribution guide only ranks candidates in a 3–5 slot plan.
  // It never replaces the daily or per-slot hard limits.
  const guide=p.proteinMealGuide&&target.proteinInfo&&count>=3&&count<=5?p.proteinMealGuide.map(rate=>rate*target.proteinInfo.weightKg):null;
  function rankProtein(grams,preferred){
    const gap=allowGap?Math.max(0,slot.protein[0]-grams):0;
    const guideDistance=guide?Math.max(0,guide[0]-grams,grams-guide[1]):0;
    return 4*Math.abs(grams-preferred/count)+100*gap+0.25*guideDistance;
  }
  // Rank fibre gently around the existing daily guidance; this is not an
  // upper intake or a reason to invalidate an otherwise eligible plan.
  const fibreScore=c=>p.fibreRanking===true?3*Math.abs(c.numbers[4]-p.fibreG/count):0;
  // With a larger curated catalog, construct each day after excluding the
  // previous two days' slot choices. A fixed pool of best days can otherwise
  // prune all alternatives for an early slot.
  if(i.weeklyCap==null&&pool.some(f=>f.source==="SENOVA standard recipe")){
    const days=[];
    for(let d=0;d<28;d++){
      const preferred=dayTarget(i,p,addDays(start,d));
      const pricePreference=i.preferences?.budget!=="flexible"&&i.preferences&&pool.every(f=>Number.isFinite(f.paisePer100));
      function construct(strict,distinctDay,allowRepeats=false){
        let beam=[{entries:[],sums:Array.from({length:5},()=>E.q(0)),score:0,key:""}];
        for(let j=0;j<count;j++){
          const blocked=new Set(allowRepeats?[]:strict?days.slice(-2).flatMap(day=>day.map(e=>e.id)):days.slice(-2).map(day=>day[j].id));
          const ranked=candidates.filter(c=>!blocked.has(c.entry.id)&&slotAllows(byId.get(c.entry.id),i,p,j))
            .map(c=>({...c,score:Math.abs(c.numbers[0]-preferred.preferredEnergy/count)+rankProtein(c.numbers[1],preferred.preferredProtein)+fibreScore(c),key:hash([seed,d,j,c.entry]),variation:i.preferences?.variant?parseInt(hash([seed,d,j,c.entry]).slice(0,4),16)/65535*30:0,preference:(i.preferences&&i.preferences.cuisine!=="mixed"&&byId.get(c.entry.id).cuisine!==i.preferences.cuisine?1:0)+(i.preferences&&!byId.get(c.entry.id).foodSources?.includes(i.preferences.foodSource)?1:0),budgetRank:pricePreference?E.number(c.cost)/100*(i.preferences.budget==="economical"?1:.25):0})).sort((a,b)=>a.preference-b.preference||compare(a,b));
          const distinct=[...new Map(ranked.slice().reverse().map(c=>[c.entry.id,c])).values()].sort(compare);
          const choices=[...distinct,...ranked.filter(c=>!distinct.includes(c))].slice(0,24);
          const next=[];
          for(const b of beam)for(const c of choices){
            if(++trials>limit)throw Error("SEARCH_LIMIT");
            if(distinctDay&&b.entries.some(e=>e.id===c.entry.id))continue;
            const entries=[...b.entries,c.entry],sums=b.sums.map((v,k)=>E.add(v,c.exact[k]));
            if(j===count-1&&!fits(sums,target,p,allowGap))continue;
            next.push({entries,sums,score:b.score+c.score+(i.preferences?c.preference*5:0)+c.variation+c.budgetRank,key:hash([seed,d,entries])});
          }
          beam=next.sort(compare).slice(0,24);
          if(!beam.length)return null;
        }
        return beam[0].entries;
      }
      const chosen=construct(true,true)??construct(false,true)??construct(false,false)??(allowGap?construct(false,false,true):null);
      check(chosen,"CATALOG_TOO_SMALL");
      days.push(chosen);
    }
    validate(days,i,p,foods,true,{allowProteinGap:allowGap});
    return days;
  }
  const optionsByType=new Map();
  function options(training,date){
    if(optionsByType.has(training))return optionsByType.get(training);
    const preferred=dayTarget(i,p,date);
    const rankedAll=candidates.map(c=>({...c,score:Math.abs(c.numbers[0]-preferred.preferredEnergy/count)+rankProtein(c.numbers[1],preferred.preferredProtein)+fibreScore(c),key:hash([seed,training,c.entry])})).sort(compare);
    if(rankedAll.length>48)truncated=true;

    let beam=[{entries:[],sums:Array.from({length:5},()=>E.q(0)),cost:E.q(0),score:0,key:""}];
    for(let slotIndex=0;slotIndex<count;slotIndex++){
      const next=[];
      const matching=rankedAll.filter(c=>slotAllows(byId.get(c.entry.id),i,p,slotIndex));
      const distinct=[...new Map(matching.slice().reverse().map(c=>[c.entry.id,c])).values()].sort(compare);
      const ranked=(slotSpecific?[...distinct,...matching.filter(c=>!distinct.includes(c))]:matching).slice(0,48);
      for(const b of beam)for(const c of ranked){
        if(++trials>limit)throw new Error("SEARCH_LIMIT");
        const entries=[...b.entries,c.entry],sums=b.sums.map((v,k)=>E.add(v,c.exact[k]));
        if(slotIndex===count-1&&!fits(sums,target,p,allowGap))continue;
        next.push({entries,sums,cost:E.add(b.cost,c.cost),score:b.score+c.score,key:hash([seed,training,entries])});
      }
      const unique=new Map();
      for(const candidate of next.sort(compare)){
        const composition=(slotSpecific?candidate.entries.map(e=>e.id+":"+e.grams):candidate.entries.map(e=>e.id+":"+e.grams).sort()).join("|");
        if(!unique.has(composition))unique.set(composition,candidate);
        if(unique.size>64){truncated=true;break;}
      }
      beam=[...unique.values()].slice(0,64);
      check(beam.length,truncated?"SEARCH_LIMIT":"NO_FIT");
    }
    optionsByType.set(training,beam);
    return beam;
  }
  const types=Array.from({length:28},(_,d)=>{const date=addDays(start,d);return options(i.workouts.some(w=>w.day===weekday(date)),date);});
  let plans=[{days:[],recent:[],spent:E.q(0),score:0,repeats:0,key:""}];
  for(const [d,choices] of types.entries()){
    const future=types.slice(d+1,d+7-d%7).reduce((acc,list)=>E.add(acc,E.min(...list.map(v=>v.cost))),E.q(0));
    const candidates=choices.map(c=>({...c,signature:c.entries.map(e=>e.id).sort().join("|"),tie:hash([seed,d,c.key])}));
    const next=[];
    let budgetFit=false;
    for(const plan of plans){
      const spent=d%7===0?E.q(0):plan.spent;
      for(const c of candidates){
        if(++trials>limit)throw Error("SEARCH_LIMIT");
        const cost=i.weeklyCap==null?E.q(0):E.add(spent,c.cost);
        if(i.weeklyCap!=null&&E.cmp(E.add(cost,future),E.q(i.weeklyCap))>0)continue;
        budgetFit=true;
        if(plan.recent.slice(slotSpecific?-2:-6).some(day=>day.signature===c.signature))continue;
        if(slotSpecific&&plan.recent.slice(-2).some(day=>c.entries.some((e,j)=>day.entries[j]?.id===e.id)))continue;
        const repeated=plan.recent.reduce((n,r)=>n+c.entries.filter((e,j)=>r.entries[j]?.id===e.id).length,0);
        next.push({days:[...plan.days,c.entries],recent:[...plan.recent,c].slice(-6),spent:cost,score:plan.score+c.score,repeats:plan.repeats+repeated,key:plan.key+c.tie});
      }
    }
    check(next.length,slotSpecific&&budgetFit?"CATALOG_TOO_SMALL":truncated?"SEARCH_LIMIT":budgetFit?"VARIETY_UNAVAILABLE":"NO_FIT");
    next.sort((a,b)=>a.repeats-b.repeats||a.score-b.score||(a.key<b.key?-1:a.key>b.key?1:0));
    if(next.length>8)truncated=true;
    plans=next.slice(0,8);
  }
  const result=plans[0].days;
  validate(result,i,p,foods,true,{allowProteinGap:allowGap});
  return result;
}
function rotateReview(i,p,foods,start,limit=80000){
  try{return rotate(i,p,foods,start,limit);}
  catch(error){
    if(!p.proteinGapPreview||!["NO_FIT","CATALOG_TOO_SMALL","VARIETY_UNAVAILABLE"].includes(error.message))throw error;
    return rotate(i,p,foods,start,limit,{allowProteinGap:true});
  }
}
function proteinGaps(schedule,i,p,foods){
  if(!p.proteinGapPreview)return null;
  const target=targets(i,p),count=slotCount(i,p),slot=slotTarget(target,count);
  const deficit=(entries,minimum)=>E.max(E.q(0),E.sub(E.q(minimum),exactTotal(entries,foods)[1]));
  const days=schedule.map(day=>{
    const daily=deficit(day,target.exact.protein[0]);
    const slots=Array.from({length:count},(_,j)=>deficit(day.filter((e,k)=>(e.slot??k)===j),slot.exact.protein[0]));
    return {grams:E.number(daily),slotGrams:slots.map(E.number),hasGap:E.cmp(daily,E.q(0))>0||slots.some(gap=>E.cmp(gap,E.q(0))>0)};
  });
  return {hasGap:days.some(day=>day.hasGap),days};
}
module.exports={rotateReview,proteinGaps,generationReason,slotAllows,rotationSeed,check,hash,targets,total,exactTotal,compatible,validate,rotate,slotTarget,slotFits,dayTarget,slotCount};

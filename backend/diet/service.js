const {generationReason,slotAllows,check,targets,validate,rotateReview,proteinGaps,rotationSeed,compatible,total,exactTotal,dayTarget,slotCount,slotTarget} = require("./engine");
const {addDays,daysBetween} = require("../../shared/dates.js");
const {appendAudit} = require("../audit");
const {regionalFoods}=require("./prices");
const {screenKeys,whySnapshot}=require("./evidence");
const W=require("./workspace");
const E=require("./exact");
const F=require("./fastIntake");
const notice="diet.v1";
function date(s) {check(typeof s==="string" && /^20\d\d-\d\d-\d\d$/.test(s) && addDays(s,0)===s);}
function dietService(db,assets,op,x,role,today,computedSchedule,context=null) {
  const actor=context?.actor??{role,session:"test"};
  const isolatedTest=assets?.mode==="test"&&!context;
  check(assets,"DISABLED");
  check(assets.mode!=="proposed"||context?.demo===true,"DISABLED");
  if(context&&assets.foods.some(F.isSynthetic))throw Error("SYNTHETIC_BLOCKED");
  if(op==="status") return {enabled:true};
  require("./requests").validateRequest(op,x);
  check(x && JSON.stringify(x).length<=131072 && Number.isSafeInteger(x.memberId) && x.memberId>0);
  const member=db.prepare("SELECT id,name,age FROM members WHERE id=?").get(x.memberId);
  check(member,"NOT_FOUND");
  const id=member.id;
  const policy=assets.policy;
  const consent=F.latestConsent(db,id);
  const plan=db.prepare("SELECT id FROM diet_plans WHERE member_id=?").get(id);
  const active=consent?.decision==="granted" && consent.notice_version===notice;
  const now=new Date().toISOString();
  if(op==="grant" || op==="withdraw") {
    check(x.expectedConsentVersion===(consent?.version??0),"CONSENT_STALE");
    check(op==="grant"?x.notice===notice && x.confirm===true:["owner","staff"].includes(role) && active);
    if(op==="grant" && active)return {version:consent.version};
    return db.transaction(()=>{
      db.prepare(op==="withdraw"&&role==="staff"?"INSERT INTO diet_staff_withdrawals VALUES (?,?,?,?,?,?)":"INSERT INTO diet_consent_receipts VALUES (?,?,?,?,?,?)").run(id,(consent?.version??0)+1,notice,op==="grant"?"granted":"withdrawn",now,role);
      db.prepare("UPDATE diet_plan_revisions SET state='abandoned',edit_version=edit_version+1 WHERE member_id=? AND state='draft'").run(id);
      return {version:(consent?.version??0)+1};
    }).immediate();
  }
  if(op==="workspace") {
    const history=active?db.prepare("SELECT revision,state,edit_version,review_on FROM diet_plan_revisions WHERE member_id=? AND consent_version=? ORDER BY revision DESC").all(id,consent.version):[];
    const weight=active?db.prepare("SELECT takenOn,weightKg FROM measurements WHERE memberId=? AND takenOn BETWEEN ? AND ? AND weightKg IS NOT NULL ORDER BY takenOn DESC,id DESC LIMIT 1").get(id,addDays(today,-policy.weightDays),today):null;
    const saved=active?db.prepare("SELECT payload FROM diet_intake_checkpoints WHERE member_id=? AND consent_version=?").pluck().get(id,consent.version):null;
    return {checkpoint:saved?JSON.parse(saved):null,active,notice,consentVersion:consent?.version??0,history,age:active?member.age:null,weight,flags:screenKeys(policy),policyStatus:policy.status,trainingExperience:!!policy.proteinExperience,proteinStock:require("./supplementSelections").proteinStock(db),workoutLimits:{maxLoad:policy.loadUpper.at(-1),points:policy.loadPoints},progress:active?W.readProgress(db,id,consent.version):null,local:active?W.readLocal(db,id,consent.version):[]};
  }
  check(active,"CONSENT_REQUIRED");
  if(op==="checkpoint")return F.checkpoint(db,id,consent.version,x.payload,now);
  const local=W.readLocal(db,id,consent.version);
  if(op==="progress")return W.readProgress(db,id,consent.version);
  if(op==="save-progress")return W.saveProgress(db,id,consent.version,x,today);
  if(op==="add-label")return W.localLabel(db,id,consent.version,x);
  if(op==="add-recipe")return W.localRecipe(db,id,consent.version,x,assets.foods);
  if(op==="pick-supplement")return W.pickSupplement(db,id,consent.version,x,policy,today);
  let foods=[...assets.foods,...local.filter(r=>r.kind!=="supplement").map(r=>r.data),...db.prepare("SELECT food_json FROM diet_supplements WHERE member_id=? AND consent_version=?").all(id,consent.version).map(r=>JSON.parse(r.food_json))];
  if(op==="supplement") {
    check(role==="owner" && x.confirm===true && typeof x.label==="string" && x.label.trim() && x.label.length<=100);
    check(Number.isFinite(x.servingG)&&x.servingG>=1&&x.servingG<=3000 && Array.isArray(x.nutrients)&&x.nutrients.length===5&&x.nutrients.every(n=>Number.isFinite(n)&&n>=0&&n<=3000));
    check(Array.isArray(x.ingredients)&&x.ingredients.length>0&&x.ingredients.every(k=>typeof k==="string"&&/^[a-z0-9._-]{1,64}$/.test(k)));
    const f={labelServingG:x.servingG,labelNutrients:[...x.nutrients],source:"owner-entered label",provenance:{kind:"owner-entered unverified label",recordId:x.label.trim()},id:"label-"+require("node:crypto").randomUUID(),label:x.label.trim()+" (label values, unverified)",manualOnly:true,ingredients:x.ingredients,diet:"non_vegetarian",allergens:{},basis:"raw",servingG:x.servingG,per100:x.nutrients.map(v=>E.number(E.div(E.mul(E.q(v),E.q(100)),E.q(x.servingG)))),exactPer100:x.nutrients.map(v=>E.serialize(E.div(E.mul(E.q(v),E.q(100)),E.q(x.servingG)))),paisePer100:null};
    db.prepare("INSERT INTO diet_supplements VALUES (?,?,?,?)").run(f.id,id,consent.version,JSON.stringify(f));return {id:f.id};
  }
  if(op==="catalog")return foods.filter(f=>!f.manualOnly || x.includeManual===true).map(f=>({id:f.id,label:f.label,servingG:f.servingG,basis:f.basis,per100:f.per100,manualOnly:!!f.manualOnly,ingredientOnly:!!f.ingredientOnly,recipe:!!f.recipe,oil:!!f.oil,source:f.source,generationReason:generationReason(f),superseded:local.some(r=>r.data.supersedes===f.id),labelEntry:f.provenance?.kind==="label"}));
  if(op==="start"&&x.fast){x={...x,intake:F.deriveIntake(x.fast.form,x.fast.quiz,policy,foods)};}
  if(x.intake) {
    const exclusions=new Set(foods.flatMap(f=>[f.id,...f.ingredients]));
    check(Array.isArray(x.intake.exclude) && x.intake.exclude.every(k=>exclusions.has(k)), "EXCLUSION_UNKNOWN");
  }
  if(op==="calculate") return targets(x.intake,policy);
  if(op==="start") {
    foods=regionalFoods(foods,x.intake.region,x.start,policy.priceDays);
    date(x.start);check(x.start>=today && daysBetween(today,x.start)<=90 && [1,2,3,4].includes(x.weeks));
    const target=targets(x.intake,policy);
    return db.transaction(()=>{
      const pid=plan?.id??Number(db.prepare("INSERT INTO diet_plans(member_id,created_at) VALUES (?,?)").run(id,now).lastInsertRowid);
      check(!db.prepare("SELECT 1 FROM diet_plan_revisions WHERE plan_id=? AND state='draft'").get(pid),"DRAFT_EXISTS");
      let schedule=Array.from({length:x.weeks*7},()=>[]);
      if(x.sourceRevision!=null){
        const src=db.prepare("SELECT schedule_json FROM diet_plan_revisions WHERE plan_id=? AND revision=? AND consent_version=? AND state='finalized'").get(pid,x.sourceRevision,consent.version);
        check(src,"NOT_FOUND");
        const old=JSON.parse(src.schedule_json);schedule=schedule.map((_,j)=>old[j]??[]);
        validate(schedule,x.intake,policy,foods,false);
      }
      const rev=db.prepare("SELECT COALESCE(MAX(revision),0)+1 FROM diet_plan_revisions WHERE plan_id=?").pluck().get(pid);
      db.prepare("INSERT INTO diet_plan_revisions(plan_id,member_id,revision,source_revision,edit_version,state,consent_version,start_on,review_on,policy_version,catalog_version,intake_json,schedule_json,calculated_json,created_at,updated_at) VALUES (?,?,?,?,1,'draft',?,?,?,?,?,?,?,?,?,?)").run(pid,id,rev,x.sourceRevision??null,consent.version,x.start,addDays(x.start,schedule.length),policy.version,assets.catalogVersion,JSON.stringify({...x.intake,screenedOn:today}),JSON.stringify(schedule),JSON.stringify({target}),now,now);
      return {revision:rev};
    }).immediate();
  }
  check(plan && Number.isSafeInteger(x.revision),"NOT_FOUND");
  const row=db.prepare("SELECT * FROM diet_plan_revisions WHERE plan_id=? AND revision=? AND consent_version=?").get(plan.id,x.revision,consent.version);
  check(row && row.state!=="abandoned","NOT_FOUND");
  const intake=JSON.parse(row.intake_json);
  if(op==="generate"&&x.regenerate&&intake.preferences)intake.preferences.variant=(intake.preferences.variant??0)+1;
  foods=regionalFoods(foods,(op==="save"?x.intake?.region:undefined)??intake.region,row.start_on,policy.priceDays);
  let schedule=JSON.parse(row.schedule_json);
  if(op==="read"){
    if(!isolatedTest&&(row.state==="draft"||row.catalog_version===assets.catalogVersion))F.assertRealSchedule(schedule,foods);
    if(!isolatedTest)check(!/synthetic/i.test(row.catalog_version),"SYNTHETIC_BLOCKED");
    return {revision:row.revision,version:row.edit_version,state:row.state,intake,schedule,start:row.start_on,review:row.review_on,calculated:JSON.parse(row.calculated_json)};}
  check(row.policy_version===policy.version && row.catalog_version===assets.catalogVersion,"ASSETS_CHANGED");
  if(op==="review"){
    check(!context?.demo&&row.edit_version===x.version,"STALE_REVISION");
    if(!isolatedTest)F.assertRealSchedule(schedule,foods);
    check(!proteinGaps(schedule,intake,policy,foods)?.hasGap,"PROTEIN_GAP");
    validate(schedule,intake,policy,foods,true);
    F.reviewPlan(db,row,actor,now);return {reviewed:true};
  }
  if(op==="export") {
    check(!context?.demo&&(role==="owner"||context?.staffExport===true) && x.confirm===true && ["finalized","superseded"].includes(row.state),"INVALID_STATE");
    check(intake.age>=19 && screenKeys(policy).every(key=>intake.screen?.[key]==="no"),"REFERRAL_REQUIRED");
    check(x.language==null||["en","hi","kn"].includes(x.language));
    if(!isolatedTest)F.assertRealSchedule(schedule,foods);
    if(context&&require("./translations").requiresOverride(x.language??"en",JSON.parse(row.calculated_json)))check(role==="owner"&&x.translationOverride===true,"TRANSLATION_REVIEW_REQUIRED");
    const calculated=JSON.parse(row.calculated_json);
    check(!calculated.proteinGap?.hasGap,"PROTEIN_GAP");
    return {member:member.name,row,schedule,language:x.language??"en",calculated};
  }
  if(op==="finalize"){
    check(!context?.demo && ["owner","staff"].includes(role) && x.confirm===true && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.requestId));
    const replay=db.prepare("SELECT revision,finalized_at,finalize_expected_version FROM diet_plan_revisions WHERE plan_id=? AND finalize_request_id=?").get(plan.id,x.requestId);
    if(replay){check(replay.revision===row.revision&&replay.finalize_expected_version===x.version,"IDEMPOTENCY_CONFLICT");return {finalizedAt:replay.finalized_at};}
  }
  check(row.state==="draft" && x.version===row.edit_version,"STALE_REVISION");
  if(op==="finalize"&&context)check(F.reviewed(db,row,actor),"REVIEW_REQUIRED");
  if(op==="save"&&Object.hasOwn(x,"supplementSelections")){
    check(x.schedule==null&&x.intake==null&&intake.preferences,"INVALID_INPUT");
    check(daysBetween(intake.screenedOn,today)<=policy.screenDays,"SCREENING_EXPIRED");
    const selected=require("./supplementSelections").selectionsForPlan(x.supplementSelections);
    const updated={...intake,preferences:{...intake.preferences,supplement:selected.length?"yes":"no",supplements:selected}};
    if(!isolatedTest)F.assertRealSchedule(schedule,foods);
    validate(schedule,updated,policy,foods,true,{allowProteinGap:true});
    const calculated={...JSON.parse(row.calculated_json),selectedSupplements:selected};
    db.prepare("UPDATE diet_plan_revisions SET intake_json=?,calculated_json=?,updated_at=?,edit_version=edit_version+1 WHERE plan_id=? AND revision=?").run(JSON.stringify(updated),JSON.stringify(calculated),now,plan.id,row.revision);
    return {revision:row.revision,version:row.edit_version+1};
  }
  if(op==="close"){db.prepare("UPDATE diet_plan_revisions SET state='abandoned',edit_version=edit_version+1 WHERE plan_id=? AND revision=?").run(plan.id,row.revision);return {};}
  if(op==="generate") {check(x.confirm===true);schedule=computedSchedule??rotateReview(intake,policy,foods,row.start_on);}
  if(op==="save")schedule=x.schedule;
  if(op==="swaps" || op==="swap"){
    check(Number.isInteger(x.day)&&schedule[x.day] && Number.isInteger(x.entry)&&schedule[x.day][x.entry]);
    const original=schedule[x.day][x.entry];
    const options=foods.filter(f=>(!intake.preferences||f.source==="SENOVA standard recipe")&&!generationReason(f) && slotAllows(f,intake,policy,original.slot??x.entry) && f.id!==original.id && compatible(f,intake)).flatMap(f=>(f.portionsG??[f.servingG]).map(grams=>({id:f.id,label:f.label,grams,...(original.slot==null?{}:{slot:original.slot})}))).filter(f=>{
      const copy=structuredClone(schedule);const {label:_label,...entry}=f;copy[x.day][x.entry]=entry;
      try {
        validate(copy,intake,policy,foods,true,{allowProteinGap:!!JSON.parse(row.calculated_json).proteinGap?.hasGap});
        if(["v2","v3"].includes(row.algorithm_version)){
          const signature=items=>items.map(e=>e.id).sort().join("|");
          const current=signature(copy[x.day]);
          if(copy.some((items,j)=>j!==x.day&&Math.abs(j-x.day)<(row.algorithm_version==="v3"?3:7)&&signature(items)===current))return false;
          if(row.algorithm_version==="v3"&&copy.some((items,j)=>j!==x.day&&Math.abs(j-x.day)<3&&items.some((e,k)=>(intake.preferences||foods.some(food=>food.source==="SENOVA standard recipe")||(e.slot??k)===(original.slot??x.entry))&&e.id===f.id)))return false;
          if(foods.some(food=>food.source==="SENOVA standard recipe")&&copy[x.day].some((e,k)=>k!==x.entry&&e.id===f.id))return false;
        }
        return true;
      }catch{return false;}
    }).slice(0,5);
    if(op==="swaps")return options;
    const f=options.find(f=>f.id===x.id&&(x.grams==null||x.grams===f.grams));check(f,"NO_FIT");const {label:_label,...entry}=f;schedule[x.day][x.entry]=entry;
  }
  check(["save","generate","swap","finalize"].includes(op));
  const confirmed=op==="save" && x.intake ? {...x.intake,screenedOn:today}:intake;
  check(daysBetween(confirmed.screenedOn,today)<=policy.screenDays,"SCREENING_EXPIRED");
  if(!isolatedTest)F.assertRealSchedule(schedule,foods);
  const proteinGap=proteinGaps(schedule,confirmed,policy,foods);
  if(op==="finalize")check(!proteinGap?.hasGap,"PROTEIN_GAP");
  const totals=validate(schedule,confirmed,policy,foods,op!=="save",{allowProteinGap:op==="generate"||op==="swap"&&!!JSON.parse(row.calculated_json).proteinGap?.hasGap});
  if(proteinGap?.hasGap)proteinGap.suggestionCategories=require("./supplementSelections").compatibleProteinCategories(confirmed,foods);
  const used=new Set(schedule.flat().map(e=>e.id));
  const byId=new Map(foods.map(food=>[food.id,food]));
  const recipeComponents=Object.fromEntries(foods.filter(food=>used.has(food.id)&&food.recipe).map(food=>[food.id,{
    yieldG:food.yieldG,
    parts:food.recipe.map(part=>{
      const ingredient=byId.get(part.id);
      return {label:ingredient?.label??part.id,displayLabel:ingredient?.displayLabel??ingredient?.label??part.id,basis:part.basis,purchasedG:part.purchasedG,sourcePortion:ingredient?.sourcePortion,sourceNote:ingredient?.provenance?.sourceNote,sourceId:ingredient?.provenance?.recordId,marketCountry:ingredient?.provenance?.marketCountry,publicationDate:ingredient?.provenance?.publicationDate};
    })
  }]));
  const days=schedule.map(day=>{
    const priceKnown=day.length>0 && day.every(e=>foods.find(f=>f.id===e.id).paisePer100!=null);
    const estimatedPaise=priceKnown?Math.round(day.reduce((sum,e)=>sum+foods.find(f=>f.id===e.id).paisePer100*e.grams/100,0)):null;
    const fibre=day.reduce((sum,e)=>{const food=foods.find(f=>f.id===e.id);return E.add(sum,E.div(E.mul(E.q(food.exactNaturalFibrePer100??food.naturalFibrePer100??0),E.q(e.grams)),E.q(100)));},E.q(0));
    const estimatedFibre=policy.fibreReviewThresholdG==null?null:exactTotal(day,foods)[4];
    const fibreReview=estimatedFibre==null?undefined:E.cmp(estimatedFibre,E.q(policy.fibreReviewThresholdG))>0;
    const fibreBelowGuide=estimatedFibre==null?undefined:E.cmp(estimatedFibre,E.q(policy.fibreG))<0;
    const naturalFibreKnown=day.every(e=>byId.get(e.id).naturalFibrePer100!=null);
    return {estimatedPaise,fibreReview,fibreBelowGuide,fibreGuidance:policy.fibreReviewThresholdG!=null&&!naturalFibreKnown?null:E.cmp(fibre,E.q(policy.fibreG))<0,distributionGuidance:day.length<3};
  });
  const mealDetails=schedule.map((day,d)=>({target:dayTarget(confirmed,policy,addDays(row.start_on,d)),slotTarget:slotTarget(targets(confirmed,policy),slotCount(confirmed,policy)),entries:day.map(e=>total([e],foods))}));
  const shoppingMap=new Map();
  for(const entry of schedule.flat()){
    const food=foods.find(f=>f.id===entry.id);
    if(food.recipe){
      for(const part of food.recipe){const ingredient=foods.find(f=>f.id===part.id);const label=ingredient?ingredient.label+" ("+part.basis+")":part.id;
        shoppingMap.set(label,(shoppingMap.get(label)??0)+part.purchasedG*entry.grams/food.yieldG);}
    }else{const label=food.label+" ("+food.basis+")";shoppingMap.set(label,(shoppingMap.get(label)??0)+entry.grams);}
  }
  const varietyLimited=foods.some(f=>f.source==="SENOVA standard recipe")&&schedule.some((day,d)=>new Set(day.map(e=>e.id)).size!==day.length||day.some(e=>schedule.slice(Math.max(0,d-2),d).some(prev=>prev.some(old=>old.id===e.id))));
  const calculated={...(proteinGap?{proteinGap}:{}),...((proteinGap||policy.reviewMode==="owner-general-guidance")?{recipeComponents}:{}),selectedSupplements:confirmed.preferences?.supplements??[],varietyLimited,standardPortions:Object.fromEntries(foods.filter(f=>used.has(f.id)&&f.standardPortion).map(f=>[f.id,f.standardPortion])),flexibleTimes:!!confirmed.flexibleTimes,shopping:[...shoppingMap].map(([label,grams])=>({label,grams})),supplements:local.filter(r=>r.kind==="supplement"&&r.data.revision===row.revision).map(r=>r.data),mealDetails,why:whySnapshot(policy,confirmed,assets.policyApproval),days,mealTimes:confirmed.mealTimes??policy.mealTimes,target:targets(confirmed,policy),totals,labels:Object.fromEntries(foods.filter(f=>used.has(f.id)).map(f=>[f.id,f.label+" ("+f.basis+")"]))};
  return db.transaction(()=>{
    if(op==="finalize"){
      db.prepare("UPDATE diet_plan_revisions SET state='superseded' WHERE plan_id=? AND state='finalized'").run(plan.id);
      db.prepare("UPDATE diet_plan_revisions SET state='finalized',finalized_at=?,finalize_request_id=?,finalize_expected_version=? WHERE plan_id=? AND revision=?").run(now,x.requestId,x.version,plan.id,row.revision);
      F.approvalReceipt(db,row,actor,now);
      appendAudit(db,{action:"diet.finalize",entityType:"dietPlan",entityId:plan.id,actorRole:role});
    }
    db.prepare("UPDATE diet_plan_revisions SET schedule_json=?,intake_json=?,calculated_json=?,updated_at=?,review_on=?,edit_version=edit_version+1,algorithm_version=?,seed_hex=? WHERE plan_id=? AND revision=?").run(JSON.stringify(schedule),JSON.stringify(confirmed),JSON.stringify(calculated),now,addDays(row.start_on,schedule.length),op==="generate"?(foods.some(f=>f.slots)?"v3":"v2"):row.algorithm_version,op==="generate"?rotationSeed(confirmed,policy,foods,row.start_on):row.seed_hex,plan.id,row.revision);
    return op==="finalize"?{finalizedAt:now}:{revision:row.revision,version:row.edit_version+1};
  }).immediate();
}
const {dietHtml}=require("./pdf");
module.exports={dietService,dietHtml};

const {check,targets,validate,rotate,rotationSeed,compatible} = require("./engine");
const {addDays,daysBetween} = require("../../shared/dates.js");
const {appendAudit} = require("../audit");
const {regionalFoods}=require("./prices");
const {screenKeys,whySnapshot,whyHtml}=require("./evidence");
const {escapeHtml} = require("../../shared/html");
const notice="diet.v1";
function date(s) {check(typeof s==="string" && /^20\d\d-\d\d-\d\d$/.test(s) && addDays(s,0)===s);}
function dietService(db,assets,op,x,role,today,computedSchedule) {
  check(assets,"DISABLED");
  if(op==="status") return {enabled:true};
  require("./requests").validateRequest(op,x);
  check(x && JSON.stringify(x).length<=131072 && Number.isSafeInteger(x.memberId) && x.memberId>0);
  const member=db.prepare("SELECT id,name,age FROM members WHERE id=?").get(x.memberId);
  check(member,"NOT_FOUND");
  const id=member.id;
  const policy=assets.policy;
  const consent=db.prepare("SELECT * FROM diet_consent_receipts WHERE member_id=? ORDER BY version DESC LIMIT 1").get(id);
  const plan=db.prepare("SELECT id FROM diet_plans WHERE member_id=?").get(id);
  const active=consent?.decision==="granted" && consent.notice_version===notice;
  const now=new Date().toISOString();
  if(op==="grant" || op==="withdraw") {
    check(x.expectedConsentVersion===(consent?.version??0),"CONSENT_STALE");
    check(op==="grant"?x.notice===notice && x.confirm===true:role==="owner" && active);
    if(op==="grant" && active)return {version:consent.version};
    return db.transaction(()=>{
      db.prepare("INSERT INTO diet_consent_receipts VALUES (?,?,?,?,?,?)").run(id,(consent?.version??0)+1,notice,op==="grant"?"granted":"withdrawn",now,role);
      db.prepare("UPDATE diet_plan_revisions SET state='abandoned',edit_version=edit_version+1 WHERE member_id=? AND state='draft'").run(id);
      return {version:(consent?.version??0)+1};
    }).immediate();
  }
  if(op==="workspace") {
    const history=active?db.prepare("SELECT revision,state,edit_version,review_on FROM diet_plan_revisions WHERE member_id=? AND consent_version=? ORDER BY revision DESC").all(id,consent.version):[];
    const weight=active?db.prepare("SELECT takenOn,weightKg FROM measurements WHERE memberId=? AND takenOn BETWEEN ? AND ? AND weightKg IS NOT NULL ORDER BY takenOn DESC,id DESC LIMIT 1").get(id,addDays(today,-policy.weightDays),today):null;
    return {active,notice,consentVersion:consent?.version??0,history,age:active?member.age:null,weight,flags:screenKeys(policy)};
  }
  check(active,"CONSENT_REQUIRED");
  let foods=[...assets.foods,...db.prepare("SELECT food_json FROM diet_supplements WHERE member_id=? AND consent_version=?").all(id,consent.version).map(r=>JSON.parse(r.food_json))];
  if(op==="supplement") {
    check(role==="owner" && x.confirm===true && typeof x.label==="string" && x.label.trim() && x.label.length<=100);
    check(Number.isFinite(x.servingG)&&x.servingG>=1&&x.servingG<=3000 && Array.isArray(x.nutrients)&&x.nutrients.length===5&&x.nutrients.every(n=>Number.isFinite(n)&&n>=0&&n<=3000));
    check(Array.isArray(x.ingredients)&&x.ingredients.length>0&&x.ingredients.every(k=>typeof k==="string"&&/^[a-z0-9._-]{1,64}$/.test(k)));
    const f={labelServingG:x.servingG,labelNutrients:[...x.nutrients],source:"owner-entered label",id:"label-"+require("node:crypto").randomUUID(),label:x.label.trim()+" (label values, unverified)",manualOnly:true,ingredients:x.ingredients,diet:"non_vegetarian",allergens:{},basis:"raw",servingG:x.servingG,per100:x.nutrients.map(v=>v*100/x.servingG),paisePer100:null};
    db.prepare("INSERT INTO diet_supplements VALUES (?,?,?,?)").run(f.id,id,consent.version,JSON.stringify(f));return {id:f.id};
  }
  if(op==="catalog")return foods.filter(f=>!f.manualOnly || x.includeManual===true).map(({id,label,servingG,basis})=>({id,label,servingG,basis}));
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
  foods=regionalFoods(foods,(op==="save"?x.intake?.region:undefined)??intake.region,row.start_on,policy.priceDays);
  let schedule=JSON.parse(row.schedule_json);
  if(op==="read")return {revision:row.revision,version:row.edit_version,state:row.state,intake,schedule,start:row.start_on,review:row.review_on,calculated:JSON.parse(row.calculated_json)};
  check(row.policy_version===policy.version && row.catalog_version===assets.catalogVersion,"ASSETS_CHANGED");
  if(op==="export") {
    check(role==="owner" && x.confirm===true && ["finalized","superseded"].includes(row.state),"INVALID_STATE");
    check(intake.age>=19 && screenKeys(policy).every(key=>intake.screen?.[key]==="no"),"REFERRAL_REQUIRED");
    return {member:member.name,row,schedule,calculated:JSON.parse(row.calculated_json)};
  }
  if(op==="finalize"){
    check(role==="owner" && x.confirm===true && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.requestId));
    const replay=db.prepare("SELECT revision,finalized_at,finalize_expected_version FROM diet_plan_revisions WHERE plan_id=? AND finalize_request_id=?").get(plan.id,x.requestId);
    if(replay){check(replay.revision===row.revision&&replay.finalize_expected_version===x.version,"IDEMPOTENCY_CONFLICT");return {finalizedAt:replay.finalized_at};}
  }
  check(row.state==="draft" && x.version===row.edit_version,"STALE_REVISION");
  if(op==="close"){db.prepare("UPDATE diet_plan_revisions SET state='abandoned',edit_version=edit_version+1 WHERE plan_id=? AND revision=?").run(plan.id,row.revision);return {};}
  if(op==="generate") {check(x.confirm===true);schedule=computedSchedule??rotate(intake,policy,foods,row.start_on);}
  if(op==="save")schedule=x.schedule;
  if(op==="swaps" || op==="swap"){
    check(Number.isInteger(x.day)&&schedule[x.day] && Number.isInteger(x.entry)&&schedule[x.day][x.entry]);
    const options=foods.filter(f=>!f.manualOnly && f.id!==schedule[x.day][x.entry].id && compatible(f,intake)).filter(f=>{
      const copy=structuredClone(schedule);copy[x.day][x.entry]={id:f.id,grams:f.servingG};
      try {validate(copy,intake,policy,foods,true);return true;}catch{return false;}
    }).slice(0,5);
    if(op==="swaps")return options.map(f=>({id:f.id,label:f.label}));
    const f=options.find(f=>f.id===x.id);check(f,"NO_FIT");schedule[x.day][x.entry]={id:f.id,grams:f.servingG};
  }
  check(["save","generate","swap","finalize"].includes(op));
  const confirmed=op==="save" && x.intake ? {...x.intake,screenedOn:today}:intake;
  check(daysBetween(confirmed.screenedOn,today)<=policy.screenDays,"SCREENING_EXPIRED");
  const totals=validate(schedule,confirmed,policy,foods,op!=="save");
  const used=new Set(schedule.flat().map(e=>e.id));
  const days=schedule.map(day=>{
    const priceKnown=day.length>0 && day.every(e=>foods.find(f=>f.id===e.id).paisePer100!=null);
    const estimatedPaise=priceKnown?Math.round(day.reduce((sum,e)=>sum+foods.find(f=>f.id===e.id).paisePer100*e.grams/100,0)):null;
    const fibre=day.reduce((sum,e)=>sum+((foods.find(f=>f.id===e.id).naturalFibrePer100??0)*e.grams/100),0);
    return {estimatedPaise,fibreGuidance:fibre<policy.fibreG,distributionGuidance:day.length<3};
  });
  const calculated={why:whySnapshot(policy,confirmed,assets.policyApproval),days,mealTimes:confirmed.mealTimes??policy.mealTimes,target:targets(confirmed,policy),totals,labels:Object.fromEntries(foods.filter(f=>used.has(f.id)).map(f=>[f.id,f.label+" ("+f.basis+")"]))};
  return db.transaction(()=>{
    if(op==="finalize"){
      db.prepare("UPDATE diet_plan_revisions SET state='superseded' WHERE plan_id=? AND state='finalized'").run(plan.id);
      db.prepare("UPDATE diet_plan_revisions SET state='finalized',finalized_at=?,finalize_request_id=?,finalize_expected_version=? WHERE plan_id=? AND revision=?").run(now,x.requestId,x.version,plan.id,row.revision);
      appendAudit(db,{action:"diet.finalize",entityType:"dietPlan",entityId:plan.id,actorRole:role});
    }
    db.prepare("UPDATE diet_plan_revisions SET schedule_json=?,intake_json=?,calculated_json=?,updated_at=?,review_on=?,edit_version=edit_version+1,algorithm_version=?,seed_hex=? WHERE plan_id=? AND revision=?").run(JSON.stringify(schedule),JSON.stringify(confirmed),JSON.stringify(calculated),now,addDays(row.start_on,schedule.length),op==="generate"?"v1":row.algorithm_version,op==="generate"?rotationSeed(confirmed,policy,foods,row.start_on):row.seed_hex,plan.id,row.revision);
    return op==="finalize"?{finalizedAt:now}:{revision:row.revision,version:row.edit_version+1};
  }).immediate();
}
function dietHtml({member,row,schedule,calculated}) {
  const title="Diet plan · "+escapeHtml(member)+" · Revision "+row.revision;
  return '<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; style-src 'unsafe-inline'"+'"><style>body{font:11pt sans-serif}section{break-before:page}tr{break-inside:avoid}td,th{padding:4px;text-align:left}table{width:100%}</style></head><body><h1>'+title+'</h1><p>'+row.state+' · Next review '+escapeHtml(row.review_on)+'</p><p>Calories and nutrients are estimates. Actual values vary with ingredients, preparation and portion size.</p>'+whyHtml(calculated)+schedule.map((day,d)=>{
    const [kcal,protein,carbs,fat,fibre]=calculated.totals[d];
    const dayDate=addDays(row.start_on,d);
    const weekDay=(new Date(dayDate+"T12:00:00Z").getUTCDay()+6)%7+1;
    const training=JSON.parse(row.intake_json).workouts.some(w=>w.day===weekDay);
    const details=calculated.days?.[d];
    const guidance=details?.fibreGuidance?" · Review naturally occurring fibre":"";
    const cost=details?.estimatedPaise==null?"":" · Estimated cost ₹"+(details.estimatedPaise/100).toFixed(0);
    return (d%2===0?'<section><p>'+title+' · Week '+(Math.floor(d/7)+1)+' · Review '+escapeHtml(row.review_on)+'</p>':'')+'<h2>'+dayDate+' · '+(training?'Training':'Rest')+'</h2><table><thead><tr><th>Meal / food</th><th>Edible portion</th></tr></thead><tbody>'+day.map((e,j)=>'<tr><td>'+escapeHtml(calculated.mealTimes?.[j]??String(j+1))+' · '+escapeHtml(calculated.labels[e.id])+'</td><td>'+e.grams+' g</td></tr>').join('')+'</tbody></table><p>Estimated '+Math.round(kcal)+' kcal · Protein '+protein.toFixed(1)+' g · Carbohydrate '+carbs.toFixed(1)+' g · Fat '+fat.toFixed(1)+' g · Fibre '+fibre.toFixed(1)+' g'+cost+guidance+'</p>'+(d%2===1||d===schedule.length-1?'</section>':'');
  }).join('')+'</body></html>';
}
module.exports={dietService,dietHtml};

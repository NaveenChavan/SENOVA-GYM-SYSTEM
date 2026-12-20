const {check,targets,hash}=require("./engine");
const {screenKeys}=require("./evidence");
const {selectionsForPlan}=require("./supplementSelections");
const quizKeys=["diet","meals","foodSource","cuisine","activity","budget","avoid","supplement"];
const choices={diet:["vegetarian","eggetarian","vegan"],meals:[2,3,4,5],foodSource:["home","mess","hostel"],cuisine:["south","north","mixed"],activity:["seated","mixed","active"],budget:["economical","moderate","flexible"],avoid:["milk","egg","soy","peanut","tree_nut","wheat"],supplement:["yes","no","later"]};
function hardStop(form){
  return Number(form.age)>0&&Number(form.age)<19||["pregnancy_lactation","eating_disorder","kidney"].some(k=>form.screen?.[k]==="yes")?"REFERRAL_REQUIRED":null;
}
function derivedTimes(count,time,minutes,days){
  const templates={2:["08:00","19:00"],3:["08:00","13:00","19:00"],4:["08:00","12:00","16:00","19:00"],5:["08:00","11:00","13:00","16:00","19:00"]};
  const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const times=templates[count].map(mins);
  if(days.length){
    const begin=mins(time),end=begin+minutes;
    if(end<1440)for(let j=0;j<times.length;j++)if(times[j]>=begin&&times[j]<end)times[j]=Math.min(1439,Math.ceil(end/15)*15+j);
  }
  return [...new Set(times)].sort((a,b)=>a-b).map(t=>String(Math.floor(t/60)).padStart(2,"0")+":"+String(t%60).padStart(2,"0"));
}
function deriveIntake(form,quiz,policy,foods){
  check(!hardStop(form),"REFERRAL_REQUIRED");
  check(screenKeys(policy).every(k=>form.screen?.[k]==="no"),"REFERRAL_REQUIRED");
  const supplements=selectionsForPlan(quiz.supplements??[]);
  quiz={...quiz,avoid:quiz.avoid??[],supplement:supplements.length?"yes":quiz.supplement??"no"};
  for(const k of quizKeys)check(k==="avoid"?Array.isArray(quiz[k])&&quiz[k].every(v=>choices.avoid.includes(v)):choices[k].includes(quiz[k]));
  check(Array.isArray(form.days)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)&&Number.isInteger(form.minutes));
  const exclude=foods.filter(f=>f.source==="USDA FoodData Central"&&quiz.avoid.some(a=>f.allergens?.[a]==="contains"||f.allergens?.[a]==="may_contain"||(["USDA FNDDS","USDA Branded label"].includes(f.provenance?.kind)&&f.allergens?.[a]!=="absent"))).map(f=>f.id).sort();
  const intake={age:form.age,kg:form.kg,cm:form.cm,sex:form.sex,goal:form.goal,workouts:form.days.map(day=>({day,minutes:form.minutes,intensity:form.intensity})),screen:form.screen,diet:quiz.diet,activity:quiz.activity,allergies:[],exclude,mealTimes:derivedTimes(quiz.meals,form.time,form.minutes,form.days),preferences:{foodSource:quiz.foodSource,cuisine:quiz.cuisine,budget:quiz.budget,supplement:quiz.supplement,supplements}};
  if(policy.proteinExperience){
    const experience=form.days.length?form.trainingExperience:"none";
    check(["none","beginner","intermediate","experienced"].includes(experience));
    intake.trainingExperience=experience;
  }
  check(intake.mealTimes.length===quiz.meals);
  targets(intake,policy);
  return intake;
}
function actorKey(actor){return actor.trainerId?"trainer:"+actor.trainerId:actor.role+":"+actor.session;}
function reviewPlan(db,row,actor,now){
  check(row.state==="draft"&&JSON.parse(row.schedule_json).every(d=>d.length),"INVALID_STATE");
  db.prepare("INSERT OR IGNORE INTO diet_plan_reviews VALUES (?,?,?,?,?,?,?)").run(row.plan_id,row.revision,row.edit_version,row.member_id,actorKey(actor),JSON.stringify(actor),now);
}
function reviewed(db,row,actor){return !!db.prepare("SELECT 1 FROM diet_plan_reviews WHERE plan_id=? AND revision=? AND edit_version=? AND actor_key=?").get(row.plan_id,row.revision,row.edit_version,actorKey(actor));}
function isSynthetic(f){return f?.license==="synthetic"||/synthetic/i.test(f?.provenance?.kind??"")||f?.synthetic===true;}
function assertRealSchedule(schedule,foods){
  const byId=new Map(foods.map(f=>[f.id,f]));
  const real=(id,seen=new Set())=>{const f=byId.get(id);if(!f||isSynthetic(f)||seen.has(id))return false;return (f.recipe??[]).every(part=>real(part.id,new Set([...seen,id])));};
  check(schedule.every(d=>d.every(e=>real(e.id))),"SYNTHETIC_BLOCKED");
}
function approvalReceipt(db,row,actor,now){db.prepare("INSERT INTO diet_approval_receipts VALUES (?,?,?,?,?)").run(row.plan_id,row.revision,row.member_id,JSON.stringify(actor),now);}
function checkpoint(db,id,consent,payload,now){
  check(payload&&typeof payload==="object"&&JSON.stringify(payload).length<=32768&&Object.keys(payload).every(k=>["form","quiz","step","view"].includes(k)));
  db.prepare("INSERT INTO diet_intake_checkpoints VALUES (?,?,?,?) ON CONFLICT(member_id,consent_version) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at").run(id,consent,JSON.stringify(payload),now);
  return {saved:true};
}
function recordPdfExport(db,final,actor,overrideRequested,now){
  const T=require("./translations"),language=final.language??"en";
  const needs=T.requiresOverride(language,final.calculated);
  check(!needs||actor.role==="owner"&&overrideRequested===true,"TRANSLATION_REVIEW_REQUIRED");
  const override=needs?hash(T.languages[language]):null;
  db.prepare("INSERT INTO diet_pdf_exports(member_id,plan_id,revision,language,actor_json,override_hash,exported_at) VALUES (?,?,?,?,?,?,?)").run(final.row.member_id,final.row.plan_id,final.row.revision,language,JSON.stringify(actor),override,now);
  if(override)require("../audit").appendAudit(db,{action:"diet.translationOverride",entityType:"dietPlan",entityId:final.row.plan_id,actorRole:actor.role,after:{revision:final.row.revision,language,overrideHash:override}});
}
function latestConsent(db,id){
  return db.prepare("SELECT * FROM (SELECT * FROM diet_consent_receipts UNION ALL SELECT * FROM diet_staff_withdrawals) WHERE member_id=? ORDER BY version DESC LIMIT 1").get(id);
}
function batchRows(db,actor,today){
  return db.prepare(`SELECT m.id,m.name, r.revision,r.edit_version AS version,r.state,r.review_on,r.start_on,
  (SELECT MAX(taken_on) FROM diet_progress p WHERE p.member_id=m.id AND p.consent_version=c.version AND json_extract(p.payload,'$.hunger') IS NOT NULL) AS lastCheckin,
  EXISTS(SELECT 1 FROM diet_plan_reviews v WHERE v.plan_id=r.plan_id AND v.revision=r.revision AND v.edit_version=r.edit_version AND v.actor_key=?) AS reviewed
  FROM members m LEFT JOIN diet_consent_receipts c ON c.member_id=m.id AND c.version=(SELECT MAX(version) FROM diet_consent_receipts z WHERE z.member_id=m.id) AND c.decision='granted'
  AND NOT EXISTS(SELECT 1 FROM diet_staff_withdrawals w WHERE w.member_id=m.id AND w.version>c.version)
  LEFT JOIN diet_plan_revisions r ON r.member_id=m.id AND r.consent_version=c.version AND r.revision=(SELECT MAX(revision) FROM diet_plan_revisions q WHERE q.member_id=m.id AND q.consent_version=c.version AND q.state IN ('draft','finalized'))
  ORDER BY m.name,m.id`).all(actorKey(actor)).map(r=>({...r,status:r.state==="draft"?"review":r.state==="finalized"?(require("../../shared/dates").daysBetween(r.lastCheckin??r.start_on,today)>=7?"checkin":"current"):"needs"}));
}
module.exports={quizKeys,choices,hardStop,deriveIntake,derivedTimes,actorKey,reviewPlan,reviewed,assertRealSchedule,isSynthetic,approvalReceipt,checkpoint,recordPdfExport,latestConsent,batchRows,hash};

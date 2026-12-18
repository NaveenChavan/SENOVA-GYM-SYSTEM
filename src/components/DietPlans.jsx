import React, {useEffect, useRef, useState} from "react";
import useGymStore from "../store/gymStore";
import {localDateStr, addDays} from "../../shared/dates.js";
import "./diet-plans.css";

const disclaimer="General diet guidance, not medical advice. If you have a medical condition, consult your doctor.";
const errors={
  INVALID_INPUT:"Check the required fields, quantities and units before saving.",
  REFERRAL_REQUIRED:"Planning paused. Ask a qualified dietitian or doctor to review these screening answers.",
  OUTSIDE_POLICY:"The measurements or targets are outside the draft policy. Ask a qualified dietitian to review.",
  NO_FIT:"No meal combination meets the saved targets and restrictions.",
  VARIETY_UNAVAILABLE:"The approved catalog has insufficient variety for the seven-day repeat window.",
  PLAN_INVALID:"Review portions, meal targets and budget before finalizing.",
  STALE_REVISION:"This draft changed. Reopen the revision.",
  SEARCH_LIMIT:"The planner reached its search limit.",
  PRICE_UNKNOWN:"The selected food has no current regional price.",
  DISABLED:"Diet planning is unavailable until policy and catalog approval.",
};
const blank={age:"",cm:"",kg:"",sex:"",goal:"maintain",activity:"seated",diet:"vegetarian",screen:{},allergies:[],exclude:[],workouts:[],mealTimes:["08:00","13:00","19:00"]};
const invoke=(op,payload)=>window.electron.ipcRenderer.invoke("diet-"+op,payload);
const display=s=>String(s).replaceAll("_"," ");
const screenLabels={kidney:"Kidney disease",pregnancy_lactation:"Pregnancy or lactation",eating_disorder:"Suspected eating disorder",low_energy_availability:"Signs of low energy availability",undernutrition:"Undernutrition",diabetes:"Diabetes or clinical management",weight_change:"Unexplained weight change",cardiovascular:"Cardiovascular condition",clinical_diet:"Clinician-managed diet",severe_allergy:"Severe food allergy"};
const fieldLabels={label:"Product or recipe name",servingG:"Serving grams",ingredients:"Ingredient IDs",method:"Cooking method",yieldG:"Cooked yield (g)",servingLabel:"Serving / katori name",cookMinutes:"Cooking minutes",notes:"Training / recovery notes",strength:"Strength / performance notes",adherence:"Adherence (%)",weight:"Optional weight (kg)",waist:"Waist (cm)",chest:"Chest (cm)",hips:"Hips (cm)"};
const labelNumber=(v,d=0)=>Number.isFinite(v)?v.toFixed(d):"—";
function fiveValues(text){
  const values=text.split(",").map(v=>v.trim());
  if(values.length!==5||values.some(v=>v===""||!Number.isFinite(Number(v))))throw Error("Enter all five values explicitly, including zero where the label states zero.");
  return values.map(Number);
}
function Field({label,children}){return <label className="dp-field"><span>{label}</span>{children}</label>;}
function Button({children,primary=false,...props}){return <button type="button" className={primary?"dp-primary":"dp-button"} {...props}>{children}</button>;}
function Select({value,onChange,options,...props}){return <select value={value} onChange={e=>onChange(e.target.value)} {...props}>{options.map(o=>typeof o==="string"?<option key={o} value={o}>{display(o)||"Select"}</option>:<option key={o.value} value={o.value}>{o.label}</option>)}</select>;}
function Summary({target,totals}){
  return <div className="dp-metrics">{[["Energy",totals?.[0]??target?.kcal,"kcal"],["Protein",totals?.[1]??target?.protein?.[0],"g"],["Carbs",totals?.[2],"g"],["Fat",totals?.[3],"g"],["Fibre",totals?.[4],"g"]].map(([name,v,u])=><div key={name}><span>{name}</span><strong>{labelNumber(v,name==="Energy"?0:1)} <small>{u}</small></strong><small>{totals?"Estimated day total":"Estimated target"}</small></div>)}</div>;
}
function Editor({memberId,owner,onBlockChange}){
  const readOnly=useGymStore(s=>!!s.licenseState?.readOnly);
  const [ws,setWs]=useState(null),[foods,setFoods]=useState([]),[draft,setDraft]=useState(null),[message,setMessage]=useState("");
  const [screen,setScreen]=useState("intake"),[step,setStep]=useState(0),[intake,setIntake]=useState(blank),[start,setStart]=useState(localDateStr()),[weeks,setWeeks]=useState(4);
  const [day,setDay]=useState(0),[view,setView]=useState("day"),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[confirmed,setConfirmed]=useState(false),[language,setLanguage]=useState("en"),[swap,setSwap]=useState(null),[source,setSource]=useState(null);
  const [progress,setProgress]=useState({date:localDateStr(),weight:"",waist:"",chest:"",hips:"",adherence:"",notes:"",strength:""});
  const [supp,setSupp]=useState({name:"creatine",label:"",dose:"",labelValues:"",servingG:"",nutrients:"",ingredients:""});
  const [catalog,setCatalog]=useState({kind:"label",label:"",servingG:"",diet:"vegetarian",ingredients:"",nutrients:"",method:"",yieldG:"",servingLabel:"",cookMinutes:"",recipe:[]});
  const [preview,setPreview]=useState(null);
  const [withdraw,setWithdraw]=useState(false);
  useEffect(()=>{onBlockChange(dirty||busy);return()=>onBlockChange(false);},[dirty,busy,onBlockChange]);
  const active=useRef(true),pending=useRef(false),finalizeId=useRef(null);
  async function request(op,data={}){
    const r=await invoke(op,{memberId,...data});
    if(!r.success)throw Error(errors[r.error]??r.error??"Unable to complete this action.");
    return r.data;
  }
  async function refresh(prefill=false){
    const w=await request("get-workspace");
    if(!active.current)return;
    setWs(w);
    if(prefill)setIntake({...blank,age:w.age??"",kg:w.weight?.weightKg??""});
    if(w.active){const f=await request("find-catalog-items",{includeManual:true});if(active.current)setFoods(f);}
  }
  useEffect(()=>{
    let live=true; active.current=true;
    invoke("get-workspace",{memberId}).then(async r=>{
      if(!live)return;
      if(!r.success)throw Error(r.error??"Workspace unavailable");
      setWs(r.data);setIntake({...blank,age:r.data.age??"",kg:r.data.weight?.weightKg??""});
      if(r.data.active){const f=await invoke("find-catalog-items",{memberId,includeManual:true});if(live&&f.success)setFoods(f.data);}
    }).catch(e=>{if(live)setMessage(errors[e.message]??e.message);});
    return()=>{live=false;active.current=false;};
  },[memberId]);
  async function act(fn){
    if(pending.current)return;
    pending.current=true;setBusy(true);setMessage("");
    try{await fn();}catch(e){if(active.current)setMessage(e.message);}finally{pending.current=false;if(active.current)setBusy(false);}
  }
  async function open(revision){
    const r=await request("get-revision",{revision});if(!active.current)return;setDraft(r);setIntake({...blank,...r.intake});setDay(0);setSwap(null);setConfirmed(false);setDirty(false);finalizeId.current=null;setScreen("plan");
  }
  const ref=draft?{revision:draft.revision,version:draft.version}:{};
  const editable=draft?.state==="draft"&&!readOnly;
  const updateIntake=(key,val)=>{setIntake(i=>({...i,[key]:val}));setPreview(null);if(draft)setDirty(true);};
  const updateDay=entries=>{setDraft(d=>({...d,schedule:d.schedule.map((v,j)=>j===day?entries:v)}));setDirty(true);setSwap(null);setConfirmed(false);};
  async function persist(op,extra={}){
    const r=await request(op,{...ref,...extra});await refresh();await open(r.revision??draft.revision);
  }
  function newPlan(revision=null){setDraft(null);setSource(revision);setStep(0);setScreen("intake");setPreview(null);setDirty(false);}
  function navigation(next){if(dirty&&next!=="plan"&&next!=="intake"){setMessage("Save draft changes before switching sections.");return;}setScreen(next);setSwap(null);}
  const numberField=(label,key,stepValue="any")=><Field label={label}><input type="number" step={stepValue} value={intake[key]??""} onChange={e=>updateIntake(key,e.target.value===""?null:Number(e.target.value))}/></Field>;
  const selectField=(label,key,options)=><Field label={label}><Select value={intake[key]} onChange={v=>updateIntake(key,v)} options={options}/></Field>;
  const ready=intake.age>=19&&ws?.flags.every(k=>intake.screen[k]==="no");
  const savedEligible=draft&&draft.intake.age>=19&&ws?.flags.every(k=>draft.intake.screen?.[k]==="no");
  if(!ws)return <div className="dp-panel" role="status"><h2>{message?"Could not load workspace":"Loading member workspace…"}</h2>{message&&<><p>{message}</p><Button onClick={()=>act(()=>refresh(true))}>Retry</Button></>}</div>;
  if(!ws.active)return <div className="dp-panel dp-consent"><h2>Member consent</h2><p>Record permission to store nutrition screening, measurements and meal plans locally. The Owner can export or erase these records. Backups and external PDFs may retain copies.</p><Button primary disabled={readOnly||busy} onClick={()=>act(async()=>{await request("set-consent",{expectedConsentVersion:ws.consentVersion,notice:ws.notice,confirm:true});await refresh(true);})}>Record consent</Button>{message&&<p role="alert">{message}</p>}</div>;
  const target=draft?.calculated?.target,detail=draft?.calculated?.mealDetails?.[day];
  return <div className="dp-workspace">
    {ws.policyStatus!=="approved"&&<div className="dp-notice" role="status">Nutrition policy · Pending dietitian approval</div>}
    {readOnly&&<div className="dp-notice" role="status">Read-only licence · Saved plans and progress are available. Owner exports remain available.</div>}
    {message&&<div role="alert" className="dp-notice dp-error">{message}</div>}
    {busy&&<div role="status" className="dp-notice">Working…</div>}
    <nav className="dp-nav" aria-label="Diet workspace sections">{[["intake","Intake"],["plan","Plan editor"],["progress","Progress"],["supplements","Supplements"],["catalog","Food catalog"]].map(([id,text])=><Button key={id} aria-current={screen===id?"page":undefined} disabled={busy} onClick={()=>navigation(id)}>{text}</Button>)}</nav>
    <div className="dp-layout">
      <aside className="dp-panel dp-history"><h3>Plan history</h3>{!ws.history.length&&<p className="dp-muted">No revisions yet.</p>}{ws.history.map(r=><Button key={r.revision} aria-pressed={draft?.revision===r.revision} disabled={busy||dirty} onClick={()=>act(()=>open(r.revision))}>Revision {r.revision}<small>{display(r.state)} · {r.review_on}</small></Button>)}<Button disabled={readOnly||busy||dirty||ws.history.some(r=>r.state==="draft")} onClick={()=>newPlan()}>New plan</Button>{owner&&!readOnly&&<Button disabled={busy} onClick={()=>setWithdraw(true)}>Withdraw consent</Button>}{withdraw&&<div className="dp-notice"><p>Withdraw access to these plans? Retained copies may still exist in backups.</p><Button onClick={()=>setWithdraw(false)}>Cancel</Button><Button disabled={busy} onClick={()=>act(async()=>{await request("withdraw-consent",{expectedConsentVersion:ws.consentVersion});setDraft(null);setWithdraw(false);await refresh();})}>Confirm withdrawal</Button></div>}</aside>
      <div className="dp-main" role="region" aria-label="Diet work area" aria-busy={busy} inert={busy}>
      {screen==="intake"&&<section className="dp-panel"><div className="dp-heading"><div><h2>Member intake</h2><p>Confirm eligibility, preferences and meal schedule.</p></div><span className="dp-tag">Step {step+1} of 3</span></div>
        {readOnly?<p>Intake changes are unavailable in read-only mode.</p>:<fieldset disabled={busy||!!draft&&!editable}>
        <div className="dp-steps">{["Profile","Safety","Preferences"].map((s,n)=><Button key={s} aria-current={step===n?"step":undefined} onClick={()=>setStep(n)}>{n+1}. {s}</Button>)}</div>
        {step===0&&<div className="dp-form-grid">{numberField("Age (years)","age","1")}{numberField("Height (cm)","cm")}{numberField("Confirmed current weight (kg)","kg")}{selectField("Equation category","sex",["","female","male"])}{selectField("Goal","goal",["maintain","fat_loss","gain","recomposition"])}{selectField("Everyday activity","activity",["seated","mixed","active"])}<Field label="Plan starts"><input type="date" value={start} onChange={e=>setStart(e.target.value)}/></Field><Field label="Manual duration (weeks)"><Select value={weeks} onChange={v=>setWeeks(Number(v))} options={[1,2,3,4].map(n=>({value:n,label:String(n)}))}/></Field></div>}
        {step===1&&<><p className="dp-notice">All uncertain or positive safety answers require referral before automated planning. Answer each question.</p><div className="dp-form-grid">{ws.flags.map(flag=><Field key={flag} label={screenLabels[flag]??display(flag)}><Select value={intake.screen[flag]??"unknown"} options={["unknown","no","yes"]} onChange={v=>updateIntake("screen",{...intake.screen,[flag]:v})}/></Field>)}</div></>}
        {step===2&&<><div className="dp-form-grid">{selectField("Diet preference","diet",["vegan","vegetarian","eggetarian","non_vegetarian"])}{numberField("Optional protein rate (g/kg)","proteinRate",".1")}{numberField("Weekly budget cap (paise)","weeklyCap","1")}{numberField("Maximum cooking minutes","maxCookMinutes","1")}
          <Field label="Price region ID"><input value={intake.region??""} onChange={e=>updateIntake("region",e.target.value||null)}/></Field><Field label="Meal slots per day"><Select value={intake.mealTimes?.length??3} onChange={v=>updateIntake("mealTimes",Array.from({length:Number(v)},(_,j)=>String(7+j*2).padStart(2,"0")+":00"))} options={[1,2,3,4,5,6].map(n=>({value:n,label:String(n)}))}/></Field>
          {intake.mealTimes?.map((v,j)=><Field key={j} label={"Meal "+(j+1)+" time"}><input type="time" value={v} onChange={e=>updateIntake("mealTimes",intake.mealTimes.map((x,k)=>j===k?e.target.value:x))}/></Field>)}
          <label className="dp-check"><input type="checkbox" checked={!!intake.flexibleTimes} onChange={e=>updateIntake("flexibleTimes",e.target.checked)}/> Flexible meal times</label>
          {["allergies","exclude"].map(key=><Field key={key} label={key==="allergies"?"Allergen IDs":"Excluded ingredient IDs"}><input key={key+memberId} defaultValue={intake[key].join(", ")} onBlur={e=>updateIntake(key,e.target.value.split(",").map(v=>v.trim()).filter(Boolean))}/></Field>)}</div>
          <h3>Weekly training</h3><div className="dp-training">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((name,j)=>{const d=j+1,w=intake.workouts.find(x=>x.day===d),change=v=>updateIntake("workouts",[...intake.workouts.filter(x=>x.day!==d),...(v?[v]:[])]);return <div key={d}><label className="dp-check"><input type="checkbox" checked={!!w} onChange={e=>change(e.target.checked?{day:d,minutes:30,intensity:"moderate"}:null)}/>{name}</label>{w&&<><input aria-label={name+" workout minutes"} type="number" value={w.minutes} onChange={e=>change({...w,minutes:Number(e.target.value)})}/><Select aria-label={name+" intensity"} value={w.intensity} options={["light","moderate","vigorous"]} onChange={v=>change({...w,intensity:v})}/></>}</div>;})}</div></>}
        {preview&&<Summary target={preview}/>}
        <div className="dp-actions"><Button disabled={step===0} onClick={()=>setStep(n=>n-1)}>Back</Button>{step<2?<Button primary onClick={()=>setStep(n=>n+1)}>Continue</Button>:<><Button disabled={!ready} onClick={()=>act(async()=>setPreview(await request("calculate-targets",{intake})))}>Calculate targets</Button><Button primary disabled={!ready} onClick={()=>act(()=>draft?persist("save-draft",{schedule:draft.schedule,intake}):persist("start-draft",{intake,start,weeks,sourceRevision:source}))}>{draft?"Save intake":"Create draft"}</Button></>}</div>
        </fieldset>}</section>}
      {screen==="plan"&&<section className="dp-panel"><div className="dp-heading"><div><h2>Meal plan</h2><p>{draft?("Revision "+draft.revision+" · "+display(draft.state)+" · Review "+draft.review):"Select a revision or complete the intake."}</p></div>{draft&&<span className="dp-tag">{dirty?"Unsaved changes":draft.state}</span>}</div>
        {!draft?<Button primary disabled={readOnly} onClick={()=>newPlan()}>Start intake</Button>:<><Summary target={target} totals={!dirty?draft.calculated.totals?.[day]:null}/><div className="dp-actions"><div className="dp-segment">{["day","week","28-day"].map(v=><Button key={v} aria-pressed={view===v} onClick={()=>{setView(v);setSwap(null);}}>{v==="day"?"Day":v==="week"?"Week":"Full plan"}</Button>)}</div>{editable&&<Button disabled={busy||dirty} onClick={()=>act(()=>persist("generate-rotation",{confirm:true}))}>Generate 28 days</Button>}</div>
        {view!=="day"?<div className="dp-overview">{draft.schedule.map((items,d)=>(view==="28-day"||Math.floor(day/7)===Math.floor(d/7))&&<Button key={d} onClick={()=>{setDay(d);setView("day");}}><strong>{addDays(draft.start,d)}</strong><small>{items.length} entries · {labelNumber(draft.calculated.totals?.[d]?.[0])} kcal</small></Button>)}</div>:<>
          <div className="dp-daynav"><Button disabled={day===0} onClick={()=>{setDay(day-1);setSwap(null);}}>Previous</Button><Field label="Plan day"><Select value={day} onChange={v=>{setDay(Number(v));setSwap(null);}} options={draft.schedule.map((_,d)=>({value:d,label:addDays(draft.start,d)}))}/></Field><Button disabled={day===draft.schedule.length-1} onClick={()=>{setDay(day+1);setSwap(null);}}>Next</Button></div>
          {detail&&<p className="dp-muted">{detail.target.training?"Training day":"Rest day"} · Preferred {labelNumber(detail.target.preferredEnergy)} kcal · Slot {labelNumber(detail.slotTarget.kcal)} kcal · Protein {detail.slotTarget.protein.map(v=>v.toFixed(1)).join("–")} g</p>}
          {!draft.schedule[day]?.length&&<p className="dp-muted">No meals yet. Add a food to a slot or generate a 28-day rotation.</p>}
          {draft.schedule[day]?.map((entry,j)=><article className="dp-meal" key={j}><div className="dp-meal-number">{String((entry.slot??j)+1).padStart(2,"0")}</div><div className="dp-meal-body"><h3>{foods.find(f=>f.id===entry.id)?.label??draft.calculated.labels?.[entry.id]??entry.id}</h3><p>{intake.flexibleTimes?"Flexible":intake.mealTimes?.[entry.slot??j]??"Meal"} · {entry.grams} g {detail?.entries?.[j]&&!dirty?" · "+labelNumber(detail.entries[j][1],1)+" g protein":""}</p>{editable&&<div className="dp-meal-fields"><Select aria-label={"Food "+(j+1)} value={entry.id} onChange={v=>updateDay(draft.schedule[day].map((x,k)=>j===k?{...x,id:v}:x))} options={foods.map(f=>({value:f.id,label:f.label}))}/><Field label="Grams"><input type="number" value={entry.grams} onChange={e=>updateDay(draft.schedule[day].map((x,k)=>j===k?{...x,grams:Number(e.target.value)}:x))}/></Field><Field label="Slot"><Select value={entry.slot??j} onChange={v=>updateDay(draft.schedule[day].map((x,k)=>j===k?{...x,slot:Number(v)}:x))} options={intake.mealTimes.map((_,s)=>({value:s,label:String(s+1)}))}/></Field></div>}</div>{editable&&<div className="dp-meal-actions"><Button disabled={dirty||busy} onClick={()=>act(async()=>setSwap({j,options:await request("preview-swaps",{...ref,day,entry:j})}))}>Swap</Button><Button onClick={()=>updateDay(draft.schedule[day].filter((_,k)=>k!==j).map((x,k)=>({...x,slot:x.slot??(k>=j?k+1:k)})))}>Remove</Button></div>}</article>)}
          {swap&&<aside className="dp-drawer" aria-label="Swap options"><div className="dp-heading"><h3>Equivalent slot swaps</h3><Button onClick={()=>setSwap(null)}>Close</Button></div>{!swap.options.length&&<p>No matching alternatives.</p>}{swap.options.map((f,j)=><Button key={f.id+j} onClick={()=>act(()=>persist("apply-swap",{day,entry:swap.j,id:f.id,grams:f.grams}))}>{f.label} · {f.grams} g</Button>)}</aside>}
          {editable&&<div className="dp-actions"><Button disabled={!foods.length||busy} onClick={()=>updateDay([...draft.schedule[day].map((e,j)=>({...e,slot:e.slot??j})),{id:foods[0].id,grams:foods[0].servingG,slot:Math.min(draft.schedule[day].length,intake.mealTimes.length-1)}])}>Add food</Button><Button onClick={()=>{setDraft(d=>({...d,schedule:d.schedule.map(()=>structuredClone(d.schedule[day]))}));setDirty(true);}}>Copy day</Button></div>}</>}
        {editable&&<div className="dp-actions"><Button primary disabled={!dirty||busy} onClick={()=>act(()=>persist("save-draft",{schedule:draft.schedule,intake}))}>Save meals</Button>{dirty&&<Button onClick={()=>act(()=>open(draft.revision))}>Discard local edits</Button>}<Button disabled={busy} onClick={()=>act(async()=>{await request("close-draft",ref);setDraft(null);setDirty(false);await refresh();})}>Close draft</Button></div>}
        {owner&&<div className="dp-review"><label className="dp-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Reviewed saved plan and confirmed eligibility</label>{editable?<Button primary disabled={!confirmed||dirty||busy} onClick={()=>act(()=>{finalizeId.current??=crypto.randomUUID();return persist("finalize",{requestId:finalizeId.current,confirm:true});})}>Finalize plan</Button>:<><Field label="PDF language"><Select value={language} onChange={setLanguage} options={[{value:"en",label:"English"},{value:"hi",label:"हिन्दी / Hindi"}]}/></Field><Button primary disabled={!confirmed||busy||draft.state==="draft"} onClick={()=>act(()=>request("export-pdf",{...ref,confirm:true,language}))}>Export PDF</Button></>}</div>}
        {!readOnly&&draft.state==="finalized"&&<Button onClick={()=>newPlan(draft.revision)}>Start follow-up</Button>}</>}
      </section>}
      {screen==="progress"&&<section className="dp-panel"><h2>Progress & review</h2><p>Weighing is optional. Track recovery and performance alongside measurements.</p><div className="dp-trend">{ws.progress?.trend?.length?ws.progress.trend.map(r=><div key={r.date}><span>{r.date}</span><strong>{r.average.toFixed(1)} kg</strong><small>{r.count} entries / 7 days</small></div>):<p>No optional weight entries yet.</p>}</div><p className="dp-notice">{ws.progress?.reason}</p>
        <fieldset disabled={readOnly||busy}><div className="dp-form-grid">{Object.keys(progress).map(k=><Field key={k} label={fieldLabels[k]??display(k)}><input type={k==="date"?"date":["notes","strength"].includes(k)?"text":"number"} value={progress[k]} onChange={e=>setProgress({...progress,[k]:e.target.value})}/></Field>)}</div><Button primary onClick={()=>act(async()=>{const v=Object.fromEntries(Object.entries(progress).filter(([,x])=>x!=="").map(([k,x])=>[k,["weight","waist","chest","hips","adherence"].includes(k)?Number(x):x]));await request("save-progress",v);await refresh();})}>Record progress</Button></fieldset>
        <h3>History</h3>{ws.progress?.records?.length?ws.progress.records.map(r=><div className="dp-record" key={r.id}><strong>{r.date}</strong><span>{r.weight!=null?r.weight+" kg · ":""}{r.waist!=null?r.waist+" cm waist · ":""}{r.adherence!=null?r.adherence+"% adherence · ":""}{r.chest!=null?r.chest+" cm chest · ":""}{r.hips!=null?r.hips+" cm hips · ":""}{r.strength} {r.notes}</span></div>):<p>No records yet.</p>}</section>}
      {screen==="supplements"&&<section className="dp-panel"><h2>Supplements</h2><p>{disclaimer}</p>{!savedEligible?<p className="dp-notice">Supplement selection is paused until an eligible saved draft exists.</p>:<fieldset disabled={readOnly||busy||!editable}><Field label="Supplement"><Select value={supp.name} onChange={v=>setSupp({...supp,name:v})} options={["creatine","protein powder","multivitamin","fish oil","zinc","other"]}/></Field><Field label="Product label"><input value={supp.label} onChange={e=>setSupp({...supp,label:e.target.value})}/></Field><Field label="Trainer-entered dose / instructions"><input value={supp.dose} onChange={e=>setSupp({...supp,dose:e.target.value})}/></Field><Field label="Label values (optional text)"><input value={supp.labelValues} onChange={e=>setSupp({...supp,labelValues:e.target.value})}/></Field><Button primary onClick={()=>act(async()=>{await request("pick-supplement",{revision:draft.revision,name:supp.name,label:supp.label,dose:supp.dose,labelValues:supp.labelValues});await refresh();})}>Record selection</Button></fieldset>}
        {(ws.local??[]).filter(r=>r.kind==="supplement").map(r=><div className="dp-record" key={r.id}>{r.data.label} · {r.data.dose}</div>)}
        {owner&&savedEligible&&<details><summary>Owner label nutrient entry</summary><fieldset disabled={readOnly||busy}>{["servingG","ingredients","nutrients"].map(k=><Field key={k} label={k==="nutrients"?"Per serving kcal, protein, carbohydrates, fat, fibre":fieldLabels[k]??display(k)}><input value={supp[k]} onChange={e=>setSupp({...supp,[k]:e.target.value})}/></Field>)}<Button onClick={()=>act(async()=>{await request("add-supplement",{label:supp.label,servingG:Number(supp.servingG),ingredients:supp.ingredients.split(",").map(x=>x.trim()).filter(Boolean),nutrients:fiveValues(supp.nutrients),confirm:true});await refresh();})}>Record unverified label values</Button></fieldset></details>}</section>}
      {screen==="catalog"&&<section className="dp-panel"><h2>Food catalog</h2><p>Member-specific entries are manual and preserve their source.</p><fieldset disabled={readOnly||busy}><Field label="Entry type"><Select value={catalog.kind} onChange={v=>setCatalog({...catalog,kind:v})} options={[{value:"label",label:"Packaged label"},{value:"recipe",label:"Recipe"}]}/></Field><div className="dp-form-grid">{(catalog.kind==="label"?["label","servingG","ingredients","nutrients"]:["label","method","yieldG","servingG","servingLabel","cookMinutes"]).map(k=><Field key={k} label={k==="nutrients"?"Per serving kcal, protein, carbs, fat, fibre":fieldLabels[k]??display(k)}><input value={catalog[k]} onChange={e=>setCatalog({...catalog,[k]:e.target.value})}/></Field>)}{catalog.kind==="label"&&<Field label="Diet category"><Select value={catalog.diet} onChange={v=>setCatalog({...catalog,diet:v})} options={["vegan","vegetarian","eggetarian","non_vegetarian"]}/></Field>}</div>
        {catalog.kind==="recipe"&&<><h3>Weighed ingredients</h3>{catalog.recipe.map((part,j)=><div className="dp-form-grid" key={j}><Field label={"Ingredient "+(j+1)}><Select value={part.id} onChange={v=>setCatalog({...catalog,recipe:catalog.recipe.map((x,k)=>j===k?{...x,id:v,basis:foods.find(f=>f.id===v).basis}:x)})} options={foods.filter(f=>!f.manualOnly).map(f=>({value:f.id,label:f.label}))}/></Field><Field label="Purchased grams"><input type="number" value={part.purchasedG} onChange={e=>setCatalog({...catalog,recipe:catalog.recipe.map((x,k)=>j===k?{...x,purchasedG:Number(e.target.value)}:x)})}/></Field><Field label="Edible fraction"><input type="number" step=".01" value={part.edibleFraction} onChange={e=>setCatalog({...catalog,recipe:catalog.recipe.map((x,k)=>j===k?{...x,edibleFraction:Number(e.target.value)}:x)})}/></Field><Field label="Five retention factors (0–1)"><input value={part.retention} onChange={e=>setCatalog({...catalog,recipe:catalog.recipe.map((x,k)=>j===k?{...x,retention:e.target.value}:x)})}/></Field><Button onClick={()=>setCatalog({...catalog,recipe:catalog.recipe.filter((_,k)=>k!==j)})}>Remove ingredient</Button></div>)}<Button disabled={!foods.some(f=>!f.manualOnly)} onClick={()=>{const f=foods.find(f=>!f.manualOnly);setCatalog({...catalog,recipe:[...catalog.recipe,{id:f.id,basis:f.basis,purchasedG:100,edibleFraction:1,retention:""}]});}}>Add ingredient</Button></>}
        <Button primary onClick={()=>act(async()=>{if(catalog.kind==="label")await request("add-label",{label:catalog.label,servingG:Number(catalog.servingG),ingredients:catalog.ingredients.split(",").map(x=>x.trim()).filter(Boolean),diet:catalog.diet,nutrients:fiveValues(catalog.nutrients)});else await request("add-recipe",{label:catalog.label,method:catalog.method,yieldG:Number(catalog.yieldG),servingG:Number(catalog.servingG),servingLabel:catalog.servingLabel,cookMinutes:catalog.cookMinutes===""?null:Number(catalog.cookMinutes),recipe:catalog.recipe.map(x=>({...x,retention:fiveValues(x.retention)}))});await refresh();})}>Save catalog entry</Button></fieldset>
        <h3>Available foods</h3><div className="dp-food-list">{foods.map(f=><div key={f.id}><strong>{f.label}</strong><small>{f.servingG} g · {f.basis}{f.manualOnly?" · Manual":""}</small></div>)}</div></section>}
      </div>
    </div>
  </div>;
}
export default function DietPlans({owner,initialMemberId}){
  const members=useGymStore(s=>s.members),role=useGymStore(s=>s.role);
  const [id,setId]=useState(initialMemberId||"");
  const [blocked,setBlocked]=useState(false);
  if(!role)return <section className="dp-shell"><h2>Diet Plans</h2><p>Unlock the workspace to continue.</p></section>;
  return <section className="dp-shell"><header className="dp-title"><div><h1>Diet Plans</h1><p>Member nutrition · meal planning · progress</p></div><Field label="Member"><Select disabled={blocked} value={id} onChange={v=>setId(Number(v)||"")} options={[{value:"",label:"Select member"},...members.map(m=>({value:m.id,label:m.name+" (#"+m.id+")"}))]}/></Field></header>{id?<Editor key={id} memberId={Number(id)} owner={owner} onBlockChange={setBlocked}/>:<div className="dp-panel dp-empty"><h2>Start with a member</h2><p>Select a member to review their consent, intake and plans.</p></div>}</section>;
}

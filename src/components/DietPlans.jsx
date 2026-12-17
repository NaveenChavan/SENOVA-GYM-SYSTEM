import React, {useEffect,useRef,useState} from "react";
import useGymStore from "../store/gymStore";
import {localDateStr} from "../../shared/dates.js";

const errors = {
  REFERRAL_REQUIRED:"This plan requires review by a qualified dietitian or clinician.",
  OUTSIDE_POLICY:"These measurements are outside the supported range. Ask a qualified dietitian to review.",
  NO_FIT:"No meal combination fits these constraints.", PLAN_INVALID:"Complete each day and check the daily targets before finalizing.",
  STALE_REVISION:"This draft changed. Reopen the revision to continue.", SEARCH_LIMIT:"The planner reached its search limit.",
};
const blank={age:"",cm:"",kg:"",sex:"",goal:"maintain",activity:"seated",diet:"vegetarian",screen:{},allergies:[],exclude:[],workouts:[]};
const invoke=(name,payload)=>window.electron.ipcRenderer.invoke("diet-"+name,payload);
function Editor({memberId,owner}) {
  const readOnly=useGymStore(s=>!!s.licenseState?.readOnly);
  const [ws,setWs]=useState(null),[draft,setDraft]=useState(null),[foods,setFoods]=useState([]),[message,setMessage]=useState("");
  const [intake,setIntake]=useState(blank),[start,setStart]=useState(localDateStr()),[weeks,setWeeks]=useState(4);
  const [day,setDay]=useState(0),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[swaps,setSwaps]=useState(null);
  const [supp,setSupp]=useState({label:"",ingredients:"",servingG:"",nutrients:""});
  const [source,setSource]=useState(null);
  const pending=useRef(false), finalizeId=useRef(null);
  const set=(k,v)=>setIntake(i=>({...i,[k]:v}));
  async function request(name,data={}) {
    const r=await invoke(name,{memberId,...data});
    if(!r.success) throw new Error(r.error || "Unable to complete this action.");
    return r.data;
  }
  async function refresh(){
    const w=await request("get-workspace");setWs(w);
    if(w.active && !ws?.active)setIntake({...blank,age:w.ageYears??w.age??"",kg:w.weight?.weightKg??""});
    if(w.active)setFoods(await request("find-catalog-items",{includeManual:true}));
    return w;
  }
  useEffect(()=>{let live=true;invoke("get-workspace",{memberId}).then(async r=>{
    if(!live||!r.success)return;
    setWs(r.data);setIntake({...blank,age:r.data.age??"",kg:r.data.weight?.weightKg??""});
    if(r.data.active){const f=await invoke("find-catalog-items",{memberId,includeManual:true});if(live&&f.success)setFoods(f.data);}
  }).catch(()=>{if(live)setMessage("Could not open the workspace.");});return()=>{live=false;};},[memberId]);
  async function act(fn){
    if(pending.current)return;
    pending.current=true;setBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(errors[e.message]||e.message);}finally{pending.current=false;setBusy(false);}
  }
  async function open(revision){
    const r=await request("get-revision",{revision});setDraft(r);setIntake(r.intake);setDay(0);setSwaps(null);setConfirmed(false);finalizeId.current=null;
  }
  const ref=draft?{revision:draft.revision,version:draft.version}:{};
  const editable=draft?.state==="draft" && !readOnly;
  function entries(next){setDraft({...draft,schedule:draft.schedule.map((d,j)=>j===day?next:d)});setSwaps(null);}
  async function persist(name,extra={}){const r=await request(name,{...ref,...extra});await refresh();await open(r.revision??draft.revision);}
  if(!ws)return <p role="status">{message||"Loading diet workspace…"}</p>;
  return <fieldset disabled={busy} className="space-y-3 border-0"><legend>Member diet workspace</legend>
    {message&&<p role="status">{message}</p>}
    {!ws.active?<><p>With the member’s permission, store nutrition screening, measurements and meal plans on this gym PC. The Owner can export or erase this information. Backups and external PDFs can retain copies.</p>
      <button disabled={readOnly} onClick={()=>act(async()=>{await request("set-consent",{expectedConsentVersion:ws.consentVersion,notice:ws.notice,confirm:true});await refresh();})}>Record member consent</button></>:
    <>
      {owner&&!readOnly&&<button onClick={()=>act(async()=>{await request("withdraw-consent",{expectedConsentVersion:ws.consentVersion});setDraft(null);await refresh();})}>Withdraw diet consent</button>}
      <h3>Plan history</h3>{ws.history.map(r=><button key={r.revision} onClick={()=>act(()=>open(r.revision))}>Revision {r.revision} · {r.state} · Review {r.review_on}</button>)}
      {!readOnly&&(!draft||editable)&&<><h3>Intake and screening</h3>
        {["age","cm","kg"].map((k,j)=><label key={k}>{["Age (years)","Height (cm)","Confirmed weight (kg)"][j]} <input type="number" value={intake[k]} onChange={e=>set(k,Number(e.target.value))}/></label>)}
        {[["sex",["","female","male"]],["activity",["seated","mixed","active"]],["goal",["maintain","fat_loss","gain","recomposition"]],["diet",["vegetarian","eggetarian","non_vegetarian"]]].map(([k,opts])=><label key={k}>{k} <select value={intake[k]} onChange={e=>set(k,e.target.value)}>{opts.map(o=><option key={o} value={o}>{o||"Select equation category"}</option>)}</select></label>)}
        <label>Protein g/kg (optional) <input type="number" step=".1" value={intake.proteinRate??""} onChange={e=>set("proteinRate",e.target.value===""?null:Number(e.target.value))}/></label>
        <label>Price region ID <input value={intake.region??""} onChange={e=>set("region",e.target.value||null)}/></label>
        <label>Meal times (24-hour, comma separated) <input defaultValue={(intake.mealTimes??["08:00","13:00","19:00"]).join(",")} onBlur={e=>set("mealTimes",e.target.value.split(",").map(v=>v.trim()))}/></label>
        <label>Weekly budget cap (paise) <input type="number" value={intake.weeklyCap??""} onChange={e=>set("weeklyCap",e.target.value===""?null:Number(e.target.value))}/></label>
        {["allergies","exclude"].map(k=><label key={k}>{k} (comma-separated IDs) <input defaultValue={intake[k].join(",")} onBlur={e=>set(k,e.target.value.split(",").map(v=>v.trim()).filter(Boolean))}/></label>)}
        <fieldset><legend>Weekly workouts</legend>{[1,2,3,4,5,6,7].map(d=>{
          const workout=intake.workouts.find(w=>w.day===d);
          const update=w=>set("workouts",[...intake.workouts.filter(v=>v.day!==d),...(w?[w]:[])]);
          return <div key={d}><label><input type="checkbox" checked={!!workout} onChange={e=>update(e.target.checked?{day:d,minutes:30,intensity:"moderate"}:null)}/> {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][d-1]}</label>
            {workout&&<><input aria-label="Workout minutes" type="number" value={workout.minutes} onChange={e=>update({...workout,minutes:Number(e.target.value)})}/><select aria-label="Intensity" value={workout.intensity} onChange={e=>update({...workout,intensity:e.target.value})}>{["light","moderate","vigorous"].map(s=><option key={s}>{s}</option>)}</select></>}</div>;})}</fieldset>
        {ws.flags.map(flag=><label key={flag} style={{display:"block"}}>{flag.replaceAll("_"," ")} <select value={intake.screen[flag]??"unknown"} onChange={e=>set("screen",{...intake.screen,[flag]:e.target.value})}>{["unknown","no","yes"].map(v=><option key={v}>{v}</option>)}</select></label>)}
        {!draft&&<><label>Start <input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Weeks <select value={weeks} onChange={e=>setWeeks(Number(e.target.value))}>{[1,2,3,4].map(v=><option key={v}>{v}</option>)}</select></label>
        <button onClick={()=>act(()=>persist("start-draft",{intake,weeks,start,sourceRevision:source}))}>Create draft</button></>}
      </>}
      {draft&&<><h3>Revision {draft.revision} · {draft.state}</h3>
        <p>Estimated daily target {Math.round(draft.calculated.target.kcal)} kcal. Review {draft.review}.</p>
        <label>Day <select value={day} onChange={e=>{setDay(Number(e.target.value));setSwaps(null);}}>{draft.schedule.map((_,d)=><option key={d} value={d}>{d+1}</option>)}</select></label>
        {draft.calculated.totals?.[day]&&<p>Saved day estimates · {["kcal","g protein","g carbohydrate","g fat","g fibre"].map((label,k)=>draft.calculated.totals[day][k].toFixed(k?1:0)+" "+label).join(" · ")}</p>}
        {draft.schedule[day]?.map((e,j)=><div key={j}>{editable?<><select aria-label="Food" value={e.id} onChange={v=>entries(draft.schedule[day].map((a,k)=>j===k?{...a,id:v.target.value}:a))}>{foods.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>
          <input aria-label="Portion grams" type="number" value={e.grams} onChange={v=>entries(draft.schedule[day].map((a,k)=>j===k?{...a,grams:Number(v.target.value)}:a))}/>
          <button onClick={()=>entries(draft.schedule[day].filter((_,k)=>j!==k))}>Remove</button>
          <button onClick={()=>act(async()=>setSwaps({j,options:await request("preview-swaps",{...ref,day,entry:j})}))}>Find swaps for saved meal</button></>:<span>{draft.calculated.labels[e.id]} · {e.grams} g</span>}</div>)}
        {swaps?.options.map(f=><button key={f.id} onClick={()=>act(()=>persist("apply-swap",{day,entry:swaps.j,id:f.id}))}>{f.label}</button>)}
        {editable&&<><button onClick={()=>entries([...draft.schedule[day],{id:foods[0].id,grams:foods[0].servingG}])}>Add food</button>
          <button onClick={()=>setDraft({...draft,schedule:draft.schedule.map(()=>structuredClone(draft.schedule[day]))})}>Copy selected day to all days</button>
          <button onClick={()=>act(()=>persist("save-draft",{schedule:draft.schedule,intake}))}>Save intake and meals</button>
          <button onClick={()=>act(()=>persist("generate-rotation",{confirm:true}))}>Replace saved meals with 28-day rotation</button>
          <button onClick={()=>act(async()=>{await request("close-draft",ref);setDraft(null);await refresh();})}>Close draft</button></>}
        {owner&&<><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed the saved revision and confirmed current eligibility.</label>
        {editable?<button disabled={!confirmed} onClick={()=>act(()=>{finalizeId.current??=crypto.randomUUID();return persist("finalize",{requestId:finalizeId.current,confirm:true});})}>Finalize saved revision</button>:
        <button disabled={!confirmed||draft.state==="draft"} onClick={()=>act(()=>request("export-pdf",{...ref,confirm:true}))}>Save client PDF</button>}</>}
        {!readOnly&&draft.state==="finalized"&&<button onClick={()=>{setSource(draft.revision);setDraft(null);}}>Start follow-up</button>}
      </>}
      {owner&&!readOnly&&<details><summary>Record member-reported supplement</summary>
        {["label","ingredients","servingG","nutrients"].map((k,j)=><label key={k}>{["Label name","Ingredient IDs, comma separated","Label serving (g)","Per serving: kcal, protein g, carbohydrate g, fat g, fibre g"][j]} <input value={supp[k]} onChange={e=>setSupp({...supp,[k]:e.target.value})}/></label>)}
        <button onClick={()=>act(async()=>{await request("add-supplement",{...supp,confirm:true,servingG:Number(supp.servingG),ingredients:supp.ingredients.split(",").map(v=>v.trim()),nutrients:supp.nutrients.split(",").map(Number)});await refresh();})}>Save unverified label values</button></details>}
    </>}
  </fieldset>;
}
export default function DietPlans({owner,initialMemberId}){
  const members=useGymStore(s=>s.members);
  const [id,setId]=useState(initialMemberId||"");
  return <section className="space-y-4 p-6"><h2>Diet Plans</h2><label>Member <select value={id} onChange={e=>setId(Number(e.target.value))}><option value="">Select member</option>{members.map(m=><option key={m.id} value={m.id}>{m.name} (#{m.id})</option>)}</select></label>{id?<Editor key={id} memberId={Number(id)} owner={owner}/>:null}</section>;
}

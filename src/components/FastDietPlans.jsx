import React,{useEffect,useRef,useState} from "react";
import useGymStore from "../store/gymStore";
import {IconActivity,IconCheck,IconChevronLeft,IconChevronRight,IconDumbbell,IconHeart,IconHome,IconWallet,IconGrid} from "../design/icons";
import en from "../../shared/diet-locales/en.json";
import hi from "../../shared/diet-locales/hi.json";
import kn from "../../shared/diet-locales/kn.json";
import pdfKeys from "../../shared/diet-locales/pdf-keys.json";
import {localDateStr} from "../../shared/dates.js";
import "./diet-plans.css";
import "./fast-diet.css";

const resources={en,hi,kn};
const questions=[
  ["diet",["vegetarian","eggetarian","vegan"],IconHeart],
  ["meals",[2,3,4,5],IconGrid],
  ["foodSource",["home","mess","hostel"],IconHome],
  ["cuisine",["south","north","mixed"],IconHome],
  ["activity",["seated","mixed","active"],IconActivity],
  ["budget",["economical","moderate","flexible"],IconWallet],
  ["avoid",["milk","egg","soy","peanut","tree_nut","wheat"],IconHeart],
  ["supplement",["yes","no","later"],IconDumbbell]
];
const defaults={age:"",kg:"",cm:"",sex:"male",goal:"maintain",days:[],time:"07:00",minutes:30,intensity:"moderate",screen:{}};
const baseQuiz={avoid:[]};
const errors={REFERRAL_REQUIRED:"referral",OUTSIDE_POLICY:"referral",CATALOG_TOO_SMALL:"noFit",NO_FIT:"noFit",SEARCH_LIMIT:"noFit",DRAFT_EXISTS:"draftExists",TRANSLATION_REVIEW_REQUIRED:"translationOverride",DISABLED:"preview"};
const ipc=(op,data)=>window.electron.ipcRenderer.invoke("diet-"+op,data);
const Button=({children,primary=false,...props})=><button className={"dp-button"+(primary?" primary":"")} type="button" {...props}>{children}</button>;
const Field=({label,children})=><label className="dp-field"><span>{label}</span>{children}</label>;
const num=(v,d=0)=>Number.isFinite(v)?v.toFixed(d):"—";
export default function FastDietPlans({owner,initialMemberId,enabled=true,staffExport=false,demo=false}){
  const role=useGymStore(s=>s.role),members=useGymStore(s=>s.members),readOnly=useGymStore(s=>!!s.licenseState?.readOnly);
  const [lang,setLang]=useState("en"),[id,setId]=useState(initialMemberId||""),[ws,setWs]=useState(null),[form,setForm]=useState(defaults),[quiz,setQuiz]=useState(baseQuiz);
  const [view,setView]=useState("intake"),[step,setStep]=useState(0),[draft,setDraft]=useState(null),[day,setDay]=useState(0),[swap,setSwap]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[batch,setBatch]=useState([]),[override,setOverride]=useState(false),[confirmWithdraw,setConfirmWithdraw]=useState(false);
  const [checkin,setCheckin]=useState({weightMode:"",weight:"",hunger:"",energy:""}),[checkStep,setCheckStep]=useState(0);
  const running=useRef(false),selected=useRef(id);
  selected.current=id;
  const t=k=>resources[lang][String(k)]?.text??en[String(k)]?.text??String(k);
  const invoke=async(op,data={},memberId=id)=>{const r=await ipc(op,{memberId:Number(memberId),...data});if(!r.success)throw Error(r.code??r.error??"INVALID_INPUT");return r.data;};
  async function act(fn){if(running.current)return;running.current=true;setBusy(true);setError("");try{await fn();}catch(e){setError(e.message);}finally{running.current=false;setBusy(false);}}
  async function openRevision(revision,member=id,recordReview=true){
    const r=await invoke("get-revision",{revision},member);
    if(r.state==="draft"&&r.schedule.every(d=>d.length)&&recordReview&&!readOnly&&!demo)await invoke("mark-review",{revision:r.revision,version:r.version},member);
    if(selected.current!==member)return;
    setDraft(r);setDay(0);setSwap(null);setOverride(false);setView("plan");
  }
  async function load(member,restore=true){
    const w=await invoke("get-workspace",{},member);
    if(selected.current!==member)return;
    setWs(w);
    if(restore){
      const c=w.checkpoint;
      setForm(c?.form??{...defaults,age:w.age??"",kg:w.weight?.weightKg??"",screen:{}});setQuiz(c?.quiz??baseQuiz);setStep(c?.step??0);
      setView(c?.view==="quiz"?"quiz":"intake");setDraft(null);
      const latest=w.history?.find(r=>r.state==="draft"||r.state==="finalized");
      if(latest&&(!c||c.view==="plan"))await openRevision(latest.revision,member);
    }
  }
  useEffect(()=>{if(!id||!enabled)return;setWs(null);setError("");setDraft(null);load(id).catch(e=>{if(selected.current===id)setError(e.message);});},[id,enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopped=Number(form.age)>0&&Number(form.age)<19||["pregnancy_lactation","eating_disorder","kidney"].some(k=>form.screen?.[k]==="yes");
  const referral=stopped||Object.values(form.screen??{}).some(v=>["yes","unknown"].includes(v));
  const ready=!!ws?.active&&!referral&&Number(form.age)>=19&&Number(form.kg)>0&&Number(form.cm)>0&&ws.flags.every(k=>form.screen[k]==="no");
  const save=async(q,s,v)=>invoke("save-checkpoint",{payload:{form,quiz:q,step:s,view:v}});
  async function begin(){await save(quiz,0,"quiz");setStep(0);setView("quiz");}
  async function generate(q){
    const checkpoint={form:{...form,age:Number(form.age),kg:Number(form.kg),cm:Number(form.cm),minutes:Number(form.minutes)},quiz:q,step:7,view:"plan"};
    // The main process validates and normalizes the form/quiz and starts the draft.
    await invoke("save-checkpoint",{payload:checkpoint});
    const current=await invoke("get-workspace");
    const pending=current.history.find(r=>r.state==="draft");
    if(pending){
      const saved=await invoke("get-revision",{revision:pending.revision});
      if(saved.schedule.some(d=>d.length))throw Error("DRAFT_EXISTS");
      await invoke("close-draft",{revision:saved.revision,version:saved.version});
    }
    const started=await invoke("start-draft",{start:localDateStr(),weeks:4,fast:{form:checkpoint.form,quiz:q}});
    try{await invoke("generate-rotation",{revision:started.revision,version:1,confirm:true});}
    catch(e){await openRevision(started.revision);throw e;}
    await openRevision(started.revision);
  }
  async function answer(q){setQuiz(q);if(step===questions.length-1)await generate(q);else {await save(q,step+1,"quiz");setStep(step+1);}}
  async function showBatch(){const r=await ipc("batch");if(!r.success)throw Error(r.error);setBatch(r.data);setView("batch");}
  async function approve(share=false){
    const revision=draft.revision;
    await invoke("finalize",{revision,version:draft.version,requestId:crypto.randomUUID(),confirm:true});
    await openRevision(revision);
    if(share){await invoke("export-pdf",{revision,confirm:true,language:lang,translationOverride:override});setOverride(false);}
  }
  async function checkAnswer(value){
    const key=["weightMode","hunger","energy"][checkStep],next={...checkin,[key]:value};setCheckin(next);
    if(checkStep===0&&value==="new")return;
    if(checkStep<2){setCheckStep(checkStep+1);return;}
    const weight=next.weightMode==="same"?(ws.weight?.weightKg??form.kg):next.weightMode==="new"?Number(next.weight):null;
    await invoke("save-progress",{date:localDateStr(),...(Number(weight)>0?{weight:Number(weight)}:{}),hunger:next.hunger,energy:next.energy});
    await load(id,false);setCheckStep(3);
  }
  const chooseMember=memberId=>{setId(Number(memberId)||"");setView("intake");setWs(null);setDraft(null);};
  const change=(key,value)=>setForm(s=>({...s,[key]:value}));
  const select=(label,key,opts)=><Field label={t(label)}><select value={form[key]} onChange={e=>change(key,e.target.value)}>{opts.map(o=><option key={o} value={o}>{t(o)}</option>)}</select></Field>;
  const number=(label,key)=><Field label={t(label)}><input type="number" value={form[key]} onChange={e=>change(key,e.target.value)} required/></Field>;
  const [question,options,QuestionIcon]=questions[step]??questions[0];
  const errorText=error?errors[error]?t(errors[error]):error:"";
  const labelFor=e=>resources[lang]["dish."+e.id]?.text??draft.calculated.labels?.[e.id]??e.id;
  const needsOverride=lang!=="en"&&[...pdfKeys,...Object.keys(draft?.calculated?.standardPortions??{}).map(id=>"dish."+id)].some(k=>resources[lang]?.[k]?.review_status!=="reviewed");
  return <section className="dp-shell fast-diet" lang={lang}>
    <header className="dp-title"><div><h1>{t("title")}</h1><p>{t("subtitle")}</p></div><Field label="Language"><select aria-label="Language" value={lang} onChange={e=>{setLang(e.target.value);setOverride(false);}}><option value="en">English</option><option value="hi">हिन्दी</option><option value="kn">ಕನ್ನಡ</option></select></Field></header>
    {demo&&<div className="fast-demo" role="status">{t("demo")} · DEMO DATA</div>}
    {ws?.policyStatus!=="approved"&&<div className="dp-notice">{t("preview")}</div>}
    {readOnly&&<p className="dp-notice">{t("readonly")}</p>}
    {errorText&&<div className="dp-notice fast-error" role="alert">{errorText}</div>}
    {!role?<div className="dp-panel">Unlock the workspace.</div>:!enabled?<div className="dp-panel"><h2>{t("preview")}</h2><p>260 sourced catalog records · 60 standard dishes. {t("pending")}</p><p>{t("household")}</p></div>:<>
      <nav className="dp-nav"><Button aria-current={view==="batch"?"page":undefined} disabled={busy} onClick={()=>act(showBatch)}>{t("batch")}</Button><Button disabled={busy||!id} onClick={()=>setView("intake")}>{t("intake")}</Button><Button disabled={busy||!draft} onClick={()=>setView("plan")}>{t("plan")}</Button><Button disabled={busy||!ws?.active} onClick={()=>{setView("checkin");setCheckStep(0);setCheckin({weightMode:"",weight:"",hunger:"",energy:""});}}>{t("checkin")}</Button></nav>
      <Field label={t("member")}><select disabled={busy} value={id} onChange={e=>chooseMember(e.target.value)}><option value="">{t("selectMember")}</option>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
      {view==="batch"?<section className="dp-panel"><h2>{t("batch")}</h2><Button primary disabled={busy||readOnly||demo||!batch.some(r=>r.status==="review"&&r.reviewed)} onClick={()=>act(async()=>{const r=await ipc("bulk-approve",{confirm:true,items:batch.filter(r=>r.status==="review"&&r.reviewed).map(r=>({memberId:r.id,revision:r.revision,version:r.version,requestId:crypto.randomUUID()}))});if(!r.success)throw Error(r.error);await showBatch();})}>{t("approveAll")}</Button><div className="fast-queue">{batch.map(r=><button key={r.id} className="fast-row" disabled={busy} onClick={()=>{if(id===r.id&&r.revision)act(()=>openRevision(r.revision));else {setId(r.id);setView("intake");}}}><strong>{r.name}</strong><span>{t(r.status)} {r.reviewed&&"✓"}</span><IconChevronRight/></button>)}</div></section>:!id?<section className="dp-panel dp-empty fast-member-picker"><h2>{t("selectMember")}</h2>{members.length?<div className="fast-queue">{members.map(m=><button className="fast-row" key={m.id} onClick={()=>chooseMember(m.id)}><strong>{m.name}</strong><IconChevronRight/></button>)}</div>:<p>{t("noMembers")}</p>}</section>:!ws?<p>{t("loading")}</p>:!ws.active?<section className="dp-panel"><h2>{t("consent")}</h2><p>{t("consentText")}</p><Button primary disabled={busy||readOnly} onClick={()=>act(async()=>{await invoke("set-consent",{expectedConsentVersion:ws.consentVersion,notice:ws.notice,confirm:true});await load(id);})}>{t("consent")}</Button></section>:<>
        <div className="fast-toolbar"><Button disabled={readOnly||busy} onClick={()=>setConfirmWithdraw(v=>!v)}>{t("withdraw")}</Button>{confirmWithdraw&&<Button primary disabled={readOnly||busy} onClick={()=>act(async()=>{await invoke("withdraw-consent",{expectedConsentVersion:ws.consentVersion});setConfirmWithdraw(false);setDraft(null);setView("intake");await load(id);})}>{t("withdraw")} · {t("yes")}</Button>}</div>
        {view==="intake"&&<section className="dp-panel"><h2>{t("intake")}</h2><fieldset disabled={busy||readOnly}><div className="dp-form-grid">{number("age","age")}{select("sex","sex",["male","female"])}{number("height","cm")}{number("weight","kg")}{select("goal","goal",["maintain","fat_loss","gain","recomposition"])}<Field label={t("workoutTime")}><input type="time" value={form.time} onChange={e=>change("time",e.target.value)}/></Field>{number("duration","minutes")}{select("intensity","intensity",["light","moderate","vigorous"])}</div><h3>{t("workoutDays")}</h3><div className="fast-week">{[1,2,3,4,5,6,7].map(d=><Button key={d} aria-pressed={form.days.includes(d)} onClick={()=>change("days",form.days.includes(d)?form.days.filter(x=>x!==d):[...form.days,d].sort())}>{new Intl.DateTimeFormat(lang,{weekday:"short",timeZone:"UTC"}).format(new Date(Date.UTC(2026,11,13+d)))}</Button>)}</div><h3>{t("screening")}</h3><Button onClick={()=>change("screen",Object.fromEntries(ws.flags.map(k=>[k,"no"])))}>{t("allNo")}</Button><div className="dp-form-grid">{ws.flags.map(k=><Field key={k} label={t(k)}><select value={form.screen[k]??""} onChange={e=>change("screen",{...form.screen,[k]:e.target.value})}><option value="">—</option>{["no","yes","unknown"].map(v=><option key={v} value={v}>{t(v)}</option>)}</select></Field>)}</div>{referral&&<p className="fast-error" role="alert">{t("referral")}</p>}<Button primary disabled={!ready||busy} onClick={()=>act(begin)}>{t("continue")} <IconChevronRight size={18}/></Button></fieldset></section>}
        {view==="quiz"&&<section className="dp-panel fast-quiz"><div className="fast-quiz-top"><Button disabled={busy} onClick={()=>act(async()=>{if(step===0){await save(quiz,0,"intake");setView("intake");}else{await save(quiz,step-1,"quiz");setStep(step-1);}})}><IconChevronLeft size={18}/>{t("back")}</Button><span>{t("question")} {step+1} / {questions.length}</span></div><progress value={step+1} max={questions.length}/><h2>{t(question)}</h2><div className="fast-tiles">{options.map(v=><button key={v} type="button" disabled={busy||readOnly} aria-pressed={question==="avoid"?quiz.avoid.includes(v):quiz[question]===v} onClick={()=>question==="avoid"?act(async()=>{const q={...quiz,avoid:quiz.avoid.includes(v)?quiz.avoid.filter(x=>x!==v):[...quiz.avoid,v]};setQuiz(q);await save(q,step,"quiz");}):act(()=>answer({...quiz,[question]:v}))}><QuestionIcon size={34}/><strong>{t(v)}</strong></button>)}</div>{question==="avoid"&&<div className="fast-actions"><Button disabled={busy} onClick={()=>act(()=>answer({...quiz,avoid:[]}))}>{t("none")}</Button><Button primary disabled={busy} onClick={()=>act(()=>answer(quiz))}>{t("done")}</Button></div>}{busy&&<p role="status">{t("generating")}</p>}</section>}
        {view==="plan"&&draft&&<section className="dp-panel"><h2>{t("plan")}</h2><div className="dp-metrics"><div><span>{t("calories")}</span><strong>{num(draft.calculated.totals?.[day]?.[0])} kcal</strong></div><div><span>{t("protein")}</span><strong>{num(draft.calculated.totals?.[day]?.[1],1)} g</strong></div><div><span>{t("meals")}</span><strong>{draft.schedule[day]?.length}</strong></div></div><p>{t("household")} · {draft.calculated.days?.[day]?.estimatedPaise==null?t("priceUnknown"):"₹"+(draft.calculated.days[day].estimatedPaise/100).toFixed(0)}</p>{draft.calculated.varietyLimited&&<p role="status" className="dp-notice">{t("varietyLimited")}</p>}<div className="fast-day"><Button disabled={day===0} onClick={()=>{setDay(d=>d-1);setSwap(null);}}><IconChevronLeft/></Button><span>{t("day")} {day+1} / {draft.schedule.length}</span><Button disabled={day===draft.schedule.length-1} onClick={()=>{setDay(d=>d+1);setSwap(null);}}><IconChevronRight/></Button></div>{draft.schedule[day]?.map((e,j)=><article key={j} className="fast-meal"><div className="fast-meal-icon"><IconGrid size={22}/></div><div><small>{draft.calculated.mealTimes?.[e.slot??j]}</small><h3>{labelFor(e)}</h3><p>{draft.calculated.standardPortions?.[e.id]?(e.grams/draft.calculated.standardPortions[e.id].grams).toFixed(2)+" "+t("katori")+" · "+t("standard"):e.grams+" g"}</p><details><summary>{t("details")}</summary>{e.grams} g · {num(draft.calculated.mealDetails?.[day]?.entries?.[j]?.[1],1)} g {t("protein")}</details></div>{draft.state==="draft"&&<Button disabled={busy||readOnly} onClick={()=>act(async()=>setSwap({j,options:await invoke("preview-swaps",{revision:draft.revision,version:draft.version,day,entry:j})}))}>{t("swap")}</Button>}</article>)}{swap&&<div className="dp-drawer"><h3>{t("swap")}</h3><Button onClick={()=>setSwap(null)}>{t("back")}</Button>{swap.options.length===0&&<p>{t("noFit")}</p>}{swap.options.map(o=><Button key={o.id+o.grams} onClick={()=>act(async()=>{await invoke("apply-swap",{revision:draft.revision,version:draft.version,day,entry:swap.j,id:o.id,grams:o.grams});await openRevision(draft.revision);})}>{resources[lang]["dish."+o.id]?.text??o.label}</Button>)}</div>}
          {needsOverride&&owner&&<label className="dp-check"><input type="checkbox" checked={override} onChange={e=>setOverride(e.target.checked)}/>{t("translationOverride")}</label>}
          <div className="fast-actions">{draft.state==="draft"?<><Button disabled={busy||readOnly} onClick={()=>act(async()=>{await invoke("generate-rotation",{revision:draft.revision,version:draft.version,confirm:true,regenerate:true});await openRevision(draft.revision);})}>{t("regenerate")}</Button><Button primary disabled={busy||readOnly||demo||!draft.schedule.every(d=>d.length)} onClick={()=>act(()=>approve())}>{t("approve")}</Button>{owner&&<Button disabled={busy||readOnly||demo||!draft.schedule.every(d=>d.length)||needsOverride&&!override} onClick={()=>act(()=>approve(true))}>{t("approveShare")}</Button>}</>:<Button primary disabled={busy||demo||(!owner&&(!staffExport||readOnly))||(needsOverride&&!override)} onClick={()=>act(()=>invoke("export-pdf",{revision:draft.revision,confirm:true,language:lang,translationOverride:override}))}>{t("export")}</Button>}</div>
        </section>}
        {view==="checkin"&&<section className="dp-panel fast-quiz"><h2>{t("checkin")}</h2>{checkStep===0?<><h3>{t("weight")}</h3><div className="fast-tiles">{["skip","same","new"].filter(x=>x!=="same"||ws.weight?.weightKg||form.kg).map(v=><Button key={v} disabled={busy||readOnly} onClick={()=>act(()=>checkAnswer(v))}>{t(v==="new"?"newWeight":v)}</Button>)}</div>{checkin.weightMode==="new"&&<><Field label={t("weight")}><input type="number" value={checkin.weight} onChange={e=>setCheckin(c=>({...c,weight:e.target.value}))}/></Field><Button disabled={!Number(checkin.weight)} onClick={()=>setCheckStep(1)}>{t("continue")}</Button></>}</>:checkStep<3?<><h3>{t(checkStep===1?"hunger":"energy")}</h3><div className="fast-tiles">{(checkStep===1?["low","comfortable","high"]:["low","normal","good"]).map(v=><Button key={v} disabled={busy||readOnly} onClick={()=>act(()=>checkAnswer(v))}>{t(v)}</Button>)}</div></>:<><IconCheck size={32}/><h3>{t("reviewSuggestion")}</h3><p>{lang==="en"?ws.progress?.reason:t(checkin.hunger==="high"||checkin.energy==="low"?"reviewConcern":"reviewGeneric")}</p></>}</section>}
      </>}
    </>}
  </section>;
}

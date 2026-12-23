import React,{useEffect,useRef,useState} from "react";
import useGymStore from "../store/gymStore";
import {IconCheck,IconChevronLeft,IconChevronRight,IconGrid} from "../design/icons";
import en from "../../shared/diet-locales/en.json";
import hi from "../../shared/diet-locales/hi.json";
import kn from "../../shared/diet-locales/kn.json";
import pdfKeys from "../../shared/diet-locales/pdf-keys.json";
import regionalPdfKeys from "../../shared/diet-locales/regional-pdf-keys.json";
import {localDateStr} from "../../shared/dates.js";
import "./diet-plans.css";
import "./fast-diet.css";
import GeneralDietForm,{SupplementPicker} from "./GeneralDietForm";

const resources={en,hi,kn};
const defaults={age:"",kg:"",cm:"",sex:"",goal:"maintain",days:[],time:"07:00",minutes:30,intensity:"moderate",trainingExperience:"",screen:{}};
const baseQuiz={diet:"vegetarian",meals:3,foodSource:"home",cuisine:"mixed",activity:"seated",budget:"flexible",avoid:[],supplements:[]};
const errors={REFERRAL_REQUIRED:"referral",OUTSIDE_POLICY:"outsidePolicy",PORTION_LIMIT:"portionLimit",PROTEIN_GAP:"proteinGapBlock",CATALOG_TOO_SMALL:"noFit",NO_FIT:"noFit",SEARCH_LIMIT:"noFit",DRAFT_EXISTS:"draftExists",TRANSLATION_REVIEW_REQUIRED:"translationOverride",DISABLED:"preview"};
const ipc=(op,data)=>window.electron.ipcRenderer.invoke("diet-"+op,data);
const Button=({children,primary=false,...props})=><button className={"dp-button"+(primary?" primary":"")} type="button" {...props}>{children}</button>;
const Field=({label,children})=><label className="dp-field"><span>{label}</span>{children}</label>;
const num=(v,d=0)=>Number.isFinite(v)?v.toFixed(d):"—";
export default function FastDietPlans({owner,initialMemberId,enabled=true,staffExport=false,demo=false}){
  const role=useGymStore(s=>s.role),members=useGymStore(s=>s.members),readOnly=useGymStore(s=>!!s.licenseState?.readOnly);
  const [lang,setLang]=useState("en"),[id,setId]=useState(initialMemberId||""),[ws,setWs]=useState(null),[form,setForm]=useState(defaults),[quiz,setQuiz]=useState(baseQuiz);
  const [view,setView]=useState("intake"),[draft,setDraft]=useState(null),[day,setDay]=useState(0),[swap,setSwap]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[batch,setBatch]=useState([]),[override,setOverride]=useState(false),[confirmWithdraw,setConfirmWithdraw]=useState(false);
  const [planSupplements,setPlanSupplements]=useState([]);
  const [checkin,setCheckin]=useState({weightMode:"",weight:"",hunger:"",energy:""}),[checkStep,setCheckStep]=useState(0);
  const running=useRef(false),selected=useRef(id),planHeading=useRef(null),errorNotice=useRef(null);
  selected.current=id;
  const t=k=>resources[lang][String(k)]?.text??en[String(k)]?.text??String(k);
  const invoke=async(op,data={},memberId=id)=>{const r=await ipc(op,{memberId:Number(memberId),...data});if(!r.success)throw Error(r.code??r.error??"INVALID_INPUT");return r.data;};
  async function act(fn){if(running.current)return;running.current=true;setBusy(true);setError("");try{await fn();}catch(e){setError(e.message);}finally{running.current=false;setBusy(false);}}
  async function openRevision(revision,member=id,recordReview=true){
    const r=await invoke("get-revision",{revision},member);
    if(selected.current!==member)return;
    if(!r.schedule.length||!r.schedule.every(d=>d.length)){
      setDraft(null);setView("intake");setError("NO_FIT");return;
    }
    if(r.state==="draft"&&!r.calculated.proteinGap?.hasGap&&recordReview&&!readOnly&&!demo)await invoke("mark-review",{revision:r.revision,version:r.version},member);
    if(selected.current!==member)return;
    setDraft(r);setPlanSupplements(r.calculated.selectedSupplements??[]);setDay(0);setSwap(null);setOverride(false);setView("plan");
  }
  async function load(member,restore=true){
    const w=await invoke("get-workspace",{},member);
    if(selected.current!==member)return;
    setWs(w);
    if(restore){
      const c=w.checkpoint;
      setForm({...defaults,age:w.age??"",kg:w.weight?.weightKg??"",...c?.form});setQuiz({...baseQuiz,...c?.quiz,avoid:c?.quiz?.avoid??[],supplements:c?.quiz?.supplements??[]});
      setView("intake");setDraft(null);
      const latest=w.history?.find(r=>r.state==="draft"||r.state==="finalized");
      if(latest&&(!c||c.view==="plan"))await openRevision(latest.revision,member);
    }
  }
  useEffect(()=>{if(!id||!enabled)return;setWs(null);setError("");setDraft(null);load(id).catch(e=>{if(selected.current===id)setError(e.message);});},[id,enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopped=Number(form.age)>0&&Number(form.age)<19||["pregnancy_lactation","eating_disorder","kidney"].some(k=>form.screen?.[k]==="yes");
  const referral=stopped||Object.values(form.screen??{}).some(v=>["yes","unknown"].includes(v));
  const workoutLimits=ws?.workoutLimits;
  const workoutLoad=form.days.length*Number(form.minutes)*workoutLimits?.points[form.intensity];
  const workoutOutOfRange=!!workoutLimits&&workoutLoad>workoutLimits.maxLoad;
  const experienceReady=!ws?.trainingExperience||!form.days.length||["none","beginner","intermediate","experienced"].includes(form.trainingExperience);
  const ready=!!ws?.active&&experienceReady&&!workoutOutOfRange&&!referral&&Number.isInteger(Number(form.age))&&Number(form.age)>=19&&Number(form.kg)>0&&Number(form.cm)>0&&["male","female"].includes(form.sex)&&ws.flags.every(k=>form.screen[k]==="no");
  useEffect(()=>{
    if(!enabled||!id||!ws?.active||readOnly||busy||view!=="intake")return;
    const timer=setTimeout(()=>invoke("save-checkpoint",{payload:{form,quiz,step:0,view:"intake"}}).catch(()=>{}),500);
    return ()=>clearTimeout(timer);
  },[enabled,id,ws?.active,readOnly,busy,view,form,quiz]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(view==="plan"&&draft){
      planHeading.current?.scrollIntoView({block:"start"});
      planHeading.current?.focus({preventScroll:true});
    }
  },[view,draft?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(error&&!busy){
      errorNotice.current?.scrollIntoView({block:"center"});
      errorNotice.current?.focus({preventScroll:true});
    }
  },[error,busy]);
  async function generate(q){
    const checkpoint={form:{...form,age:Number(form.age),kg:Number(form.kg),cm:Number(form.cm),minutes:Number(form.minutes)},quiz:q,step:0,view:"plan"};
    // The main process validates and normalizes the form/quiz and starts the draft.
    await invoke("save-checkpoint",{payload:checkpoint});
    const current=await invoke("get-workspace");
    const pending=current.history.find(r=>r.state==="draft");
    if(pending){
      const saved=await invoke("get-revision",{revision:pending.revision});
      if(saved.schedule.every(d=>d.length)&&saved.schedule.length){await openRevision(saved.revision);return;}
      if(saved.schedule.some(d=>d.length))throw Error("DRAFT_EXISTS");
      await invoke("close-draft",{revision:saved.revision,version:saved.version});
    }
    const started=await invoke("start-draft",{start:localDateStr(),weeks:4,fast:{form:checkpoint.form,quiz:q}});
    await invoke("generate-rotation",{revision:started.revision,version:1,confirm:true});
    await openRevision(started.revision);
  }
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
  const errorText=error?errors[error]?t(errors[error]):error:"";
  const labelFor=e=>resources[lang]["dish."+e.id]?.text??draft.calculated.labels?.[e.id]??e.id;
  const proteinInfo=draft?.calculated?.target?.proteinInfo;
  const gap=draft?.calculated?.proteinGap;
  const dayGap=gap?.days?.[day];
  const suggestedStock=(gap?.suggestionCategories??[]).filter(id=>ws?.proteinStock?.includes(id));
  const gapGrams=grams=>grams>0&&grams<0.1?"<0.1":num(grams,1);
  const supplementsDirty=!!draft&&JSON.stringify(planSupplements)!==JSON.stringify(draft.calculated.selectedSupplements??[]);
  const needsOverride=lang!=="en"&&[...pdfKeys,...(draft?.calculated?.why?.generalCandidate?regionalPdfKeys:[]),...Object.keys(draft?.calculated?.standardPortions??{}).map(id=>"dish."+id),...(draft?.calculated?.selectedSupplements??[]).map(item=>"supp."+item.id)].some(k=>resources[lang]?.[k]?.review_status!=="reviewed");
  return <section className="dp-shell fast-diet" lang={lang}>
    <header className="dp-title"><div><h1>{t("title")}</h1><p>{t("subtitle")}</p></div><Field label="Language"><select aria-label="Language" value={lang} onChange={e=>{setLang(e.target.value);setOverride(false);}}><option value="en">English</option><option value="hi">हिन्दी</option><option value="kn">ಕನ್ನಡ</option></select></Field></header>
    {demo&&<div className="fast-demo" role="status">{lang==="en"?"DEMO DATA":t("demo")+" · DEMO DATA"}</div>}
    {enabled&&(demo||ws)&&ws?.policyStatus!=="approved"&&<div className="dp-notice">{t(ws?.policyStatus==="owner-reviewed general guidance"?"ownerReviewedGuidance":ws?.policyStatus==="pending owner review"?"regionalPreview":"preview")}</div>}
    {readOnly&&<p className="dp-notice">{t("readonly")}</p>}
    {errorText&&!(view==="intake"&&ws?.active)&&<div ref={errorNotice} tabIndex={-1} className="dp-notice fast-error" role="alert">{errorText}</div>}
    {!role?<div className="dp-panel">Unlock the workspace.</div>:!enabled?<div className="dp-panel"><h2>{t("releasePending")}</h2><p>{t("household")}</p></div>:<>
      <div className="simple-utility">
        {draft&&view!=="plan"&&<Button disabled={busy} onClick={()=>setView("plan")}>{t("plan")}</Button>}
        {view!=="intake"&&id&&!(draft?.state==="draft"&&draft.schedule.every(d=>d.length))&&<Button disabled={busy} onClick={()=>setView("intake")}>{t("intake")}</Button>}
        <details><summary>{t("moreActions")}</summary><div className="fast-actions">
          <Button disabled={busy} onClick={()=>act(showBatch)}>{t("batch")}</Button>
          <Button disabled={busy||!ws?.active} onClick={()=>{setView("checkin");setCheckStep(0);setCheckin({weightMode:"",weight:"",hunger:"",energy:""});}}>{t("checkin")}</Button>
          {ws?.active&&<Button disabled={readOnly||busy} onClick={()=>setConfirmWithdraw(v=>!v)}>{t("withdraw")}</Button>}
        </div></details>
      </div>
      <Field label={t("member")}><select disabled={busy} value={id} onChange={e=>chooseMember(e.target.value)}><option value="">{t("selectMember")}</option>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
      {view==="batch"?<section className="dp-panel"><h2>{t("batch")}</h2><Button primary disabled={busy||readOnly||demo||!batch.some(r=>r.status==="review"&&r.reviewed)} onClick={()=>act(async()=>{const r=await ipc("bulk-approve",{confirm:true,items:batch.filter(r=>r.status==="review"&&r.reviewed).map(r=>({memberId:r.id,revision:r.revision,version:r.version,requestId:crypto.randomUUID()}))});if(!r.success)throw Error(r.error);await showBatch();})}>{t("approveAll")}</Button><div className="fast-queue">{batch.map(r=><button key={r.id} className="fast-row" disabled={busy} onClick={()=>{if(id===r.id&&r.revision)act(()=>openRevision(r.revision));else {setId(r.id);setView("intake");}}}><strong>{r.name}</strong><span>{t(r.status)} {r.reviewed&&"✓"}</span><IconChevronRight/></button>)}</div></section>:!id?<section className="dp-panel dp-empty fast-member-picker"><h2>{t("selectMember")}</h2>{members.length?<div className="fast-queue">{members.map(m=><button className="fast-row" key={m.id} onClick={()=>chooseMember(m.id)}><strong>{m.name}</strong><IconChevronRight/></button>)}</div>:<p>{t("noMembers")}</p>}</section>:!ws?<p>{t("loading")}</p>:!ws.active?<section className="dp-panel"><h2>{t("consent")}</h2><p>{t("consentText")}</p><Button primary disabled={busy||readOnly} onClick={()=>act(async()=>{await invoke("set-consent",{expectedConsentVersion:ws.consentVersion,notice:ws.notice,confirm:true});await load(id);})}>{t("consent")}</Button></section>:<>
        {confirmWithdraw&&<div className="fast-toolbar"><Button onClick={()=>setConfirmWithdraw(false)}>{t("back")}</Button><Button primary disabled={readOnly||busy} onClick={()=>act(async()=>{await invoke("withdraw-consent",{expectedConsentVersion:ws.consentVersion});setConfirmWithdraw(false);setDraft(null);setView("intake");await load(id);})}>{t("withdraw")} · {t("yes")}</Button></div>}
        {view==="intake"&&<GeneralDietForm key={id} form={form} setForm={setForm} preferences={quiz} setPreferences={setQuiz} flags={ws.flags} ready={ready} referral={referral} experienceEnabled={ws.trainingExperience} workoutOutOfRange={workoutOutOfRange} errorText={errorText} errorNotice={errorNotice} busy={busy} readOnly={readOnly} lang={lang} t={t} onGenerate={()=>act(()=>generate(quiz))}/>}
        {view==="plan"&&draft&&<section className="dp-panel generated-plan"><h2 ref={planHeading} tabIndex={-1}>{t("generatedPlan")}</h2><div className="simple-plan-summary"><strong>{num(draft.calculated.totals?.[day]?.[0])} kcal</strong><span>{t("protein")} {num(draft.calculated.totals?.[day]?.[1],1)} g</span><span>{draft.schedule[day]?.length} {t("meals")}</span><span>{t("fibre")} {num(draft.calculated.totals?.[day]?.[4],1)} g</span></div>
          {draft.calculated.why?.generalCandidate&&<p>{t("sourceEstimate")}</p>}{draft.calculated.days?.[day]?.fibreBelowGuide&&<p role="status" className="dp-notice">{t("fibreBelowGuide")}</p>}{draft.calculated.days?.[day]?.fibreReview&&<p role="status" className="dp-notice">{t("fibreReview")}</p>}
          {proteinInfo&&<p className="simple-protein-target"><strong>{t("proteinTarget")} {num(proteinInfo.targetG,1)} g</strong> · {t("acceptedProteinRange")} {draft.calculated.target.protein.map(value=>num(value,1)).join("–")} g · {t("experience."+proteinInfo.tier)} · {proteinInfo.rate} g/kg{proteinInfo.adjusted?" · "+t("adjustedWeight"):""}</p>}
          {gap?.hasGap&&<div className="dp-notice protein-gap" role="status">
            <strong>{dayGap?.grams>0?t("proteinGap")+" "+gapGrams(dayGap.grams)+" g":dayGap?.hasGap?t("mealProteinGap"):t("otherDayGap")}</strong>
            <p>{t("proteinGapBlock")}</p>
            {dayGap?.slotGrams?.some(value=>value>0)&&<p>{t("mealProteinGap")}</p>}
            <p>{t("supplementReview")}</p>
            {suggestedStock.length?<div className="fast-actions">{suggestedStock.map(item=><Button key={item} disabled={busy||readOnly||planSupplements.some(s=>s.id===item)} onClick={()=>act(async()=>{
              const next=[...planSupplements,{id:item}];
              await invoke("save-draft",{revision:draft.revision,version:draft.version,supplementSelections:next});
              await openRevision(draft.revision);
            })}>{t("addSuggestion")} {t("supp."+item)}</Button>)}</div>:<p>{t("noProteinStock")}</p>}
          </div>}<p>{t("household")} · {draft.calculated.days?.[day]?.estimatedPaise==null?t("priceUnknown"):"₹"+(draft.calculated.days[day].estimatedPaise/100).toFixed(0)}</p>{draft.calculated.varietyLimited&&<p role="status" className="dp-notice">{t("varietyLimited")}</p>}<div className="fast-day"><Button aria-label={t("previousDay")} disabled={day===0} onClick={()=>{setDay(d=>d-1);setSwap(null);}}><IconChevronLeft/></Button><Field label={t("day")}><select value={day+1} onChange={e=>{setDay(Number(e.target.value)-1);setSwap(null);}}>{draft.schedule.map((_,index)=><option key={index} value={index+1}>{t("day")} {index+1} / {draft.schedule.length}</option>)}</select></Field><Button aria-label={t("nextDay")} disabled={day===draft.schedule.length-1} onClick={()=>{setDay(d=>d+1);setSwap(null);}}><IconChevronRight/></Button></div>{draft.schedule[day]?.map((e,j)=><article key={j} className="fast-meal"><div className="fast-meal-icon"><IconGrid size={22}/></div><div><small>{draft.calculated.mealTimes?.[e.slot??j]}</small><h3>{labelFor(e)}</h3><p>{draft.calculated.standardPortions?.[e.id]?(e.grams/draft.calculated.standardPortions[e.id].grams).toFixed(2)+" "+t(draft.calculated.standardPortions[e.id].unit==="plate"?"plate":"katori")+" · "+t("standard"):e.grams+" g"}</p><p className="meal-protein">{t("protein")} {num(draft.calculated.mealDetails?.[day]?.entries?.[j]?.[1],1)} g{dayGap?.slotGrams?.[e.slot??j]>0?" · "+t("proteinGap")+" "+gapGrams(dayGap.slotGrams[e.slot??j])+" g":""}</p><details><summary>{t("details")}</summary>{e.grams} g{draft.calculated.recipeComponents?.[e.id]&&<ul className="simple-ingredient-list">{draft.calculated.recipeComponents[e.id].parts.map((part,index)=><li key={index}>{part.label} · {num(part.purchasedG*e.grams/draft.calculated.recipeComponents[e.id].yieldG,1)} g ({t(part.basis)}){part.sourcePortion&&<span> · {num(part.purchasedG*e.grams/draft.calculated.recipeComponents[e.id].yieldG/part.sourcePortion.grams,2)} × {part.sourcePortion.description} ({part.sourcePortion.grams} g)</span>}{part.sourceNote&&<small style={{display:"block"}}>{part.sourceNote} · FDC {part.sourceId}{part.marketCountry?" · "+part.marketCountry:""}{part.publicationDate?" · "+part.publicationDate:""}</small>}</li>)}</ul>}</details></div>{draft.state==="draft"&&<Button disabled={busy||readOnly} onClick={()=>act(async()=>setSwap({j,options:await invoke("preview-swaps",{revision:draft.revision,version:draft.version,day,entry:j})}))}>{t("swap")}</Button>}</article>)}{swap&&<div className="dp-drawer"><h3>{t("swap")}</h3><Button onClick={()=>setSwap(null)}>{t("back")}</Button>{swap.options.length===0&&<p>{t("noFit")}</p>}{swap.options.map(o=><Button key={o.id+o.grams} onClick={()=>act(async()=>{await invoke("apply-swap",{revision:draft.revision,version:draft.version,day,entry:swap.j,id:o.id,grams:o.grams});await openRevision(draft.revision);})}>{resources[lang]["dish."+o.id]?.text??o.label}</Button>)}</div>}
          {!!draft.calculated.selectedSupplements?.length&&<div className="simple-section"><h3>{t("supplements")}</h3><ul className="simple-supplement-list">{draft.calculated.selectedSupplements.map(item=><li key={item.id}>{t("supp."+item.id)}{item.name?" · "+item.name:""}{item.instructions?" · "+item.instructions:""}</li>)}</ul></div>}
          {draft.state==="draft"&&draft.intake.preferences&&draft.schedule.every(d=>d.length)&&<SupplementPicker selections={planSupplements} onChange={setPlanSupplements} t={t} disabled={busy||readOnly} dirty={supplementsDirty} onSave={()=>act(async()=>{
            await invoke("save-draft",{revision:draft.revision,version:draft.version,supplementSelections:planSupplements});
            await openRevision(draft.revision);
          })}/>}
          {needsOverride&&owner&&<label className="dp-check"><input type="checkbox" checked={override} onChange={e=>setOverride(e.target.checked)}/>{t("translationOverride")}</label>}
          <div className="fast-actions">{draft.state==="draft"?<>{gap?.hasGap&&<Button disabled={busy||readOnly} onClick={()=>act(async()=>{await invoke("close-draft",{revision:draft.revision,version:draft.version});setDraft(null);setView("intake");})}>{t("editIntake")}</Button>}<Button disabled={busy||readOnly} onClick={()=>act(async()=>{await invoke("generate-rotation",{revision:draft.revision,version:draft.version,confirm:true,regenerate:true});await openRevision(draft.revision);})}>{t("regenerate")}</Button><Button primary disabled={busy||readOnly||demo||gap?.hasGap||supplementsDirty||!draft.schedule.every(d=>d.length)} onClick={()=>act(()=>approve())}>{t("approve")}</Button>{owner&&<Button disabled={busy||readOnly||demo||gap?.hasGap||supplementsDirty||!draft.schedule.every(d=>d.length)||needsOverride&&!override} onClick={()=>act(()=>approve(true))}>{t("approveShare")}</Button>}</>:<Button primary disabled={busy||demo||(!owner&&(!staffExport||readOnly))||(needsOverride&&!override)} onClick={()=>act(()=>invoke("export-pdf",{revision:draft.revision,confirm:true,language:lang,translationOverride:override}))}>{t("export")}</Button>}</div>
        </section>}
        {view==="checkin"&&<section className="dp-panel fast-quiz"><h2>{t("checkin")}</h2>{checkStep===0?<><h3>{t("weight")}</h3><div className="fast-tiles">{["skip","same","new"].filter(x=>x!=="same"||ws.weight?.weightKg||form.kg).map(v=><Button key={v} disabled={busy||readOnly} onClick={()=>act(()=>checkAnswer(v))}>{t(v==="new"?"newWeight":v)}</Button>)}</div>{checkin.weightMode==="new"&&<><Field label={t("weight")}><input type="number" value={checkin.weight} onChange={e=>setCheckin(c=>({...c,weight:e.target.value}))}/></Field><Button disabled={!Number(checkin.weight)} onClick={()=>setCheckStep(1)}>{t("continue")}</Button></>}</>:checkStep<3?<><h3>{t(checkStep===1?"hunger":"energy")}</h3><div className="fast-tiles">{(checkStep===1?["low","comfortable","high"]:["low","normal","good"]).map(v=><Button key={v} disabled={busy||readOnly} onClick={()=>act(()=>checkAnswer(v))}>{t(v)}</Button>)}</div></>:<><IconCheck size={32}/><h3>{t("reviewSuggestion")}</h3><p>{lang==="en"?ws.progress?.reason:t(checkin.hunger==="high"||checkin.energy==="low"?"reviewConcern":"reviewGeneric")}</p></>}</section>}
      </>}
    </>}
  </section>;
}

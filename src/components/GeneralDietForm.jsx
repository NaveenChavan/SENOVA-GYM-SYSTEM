import React, {useState} from "react";
import supplementOptions from "../../shared/diet-supplements.json";

const foodOptions=["milk","egg","soy","peanut","tree_nut","wheat"];
const days=[1,2,3,4,5,6,7];

function Field({label,children}){
  return <label className="dp-field"><span>{label}</span>{children}</label>;
}
function Choice({label,values,value,onChange,t,placeholder}){
  return <Field label={label}><select value={value??""} onChange={e=>onChange(e.target.value)}>
    {placeholder&&<option value="">{placeholder}</option>}
    {values.map(option=><option key={option} value={option}>{t(option)}</option>)}
  </select></Field>;
}
function NumberField({label,value,onChange,step="any"}){
  return <Field label={label}><input type="number" step={step} value={value??""} onChange={e=>onChange(e.target.value)} required/></Field>;
}

export function SupplementPicker({selections,onChange,t,disabled=false,onSave,dirty=false}){
  function toggle(id){
    onChange(selections.some(item=>item.id===id)?selections.filter(item=>item.id!==id):[...selections,{id}]);
  }
  function update(id,key,value){
    onChange(selections.map(item=>item.id===id?{...item,[key]:value}:item));
  }
  return <details className="simple-section optional-section supplement-section">
    <summary>{t("addSupplements")} ({t("optional")}) <span>{selections.length||t("none")}</span></summary>
    <div className="simple-checks" aria-label={t("addSupplements")}>
      {supplementOptions.map(id=><label key={id}><input type="checkbox" disabled={disabled} checked={selections.some(item=>item.id===id)} onChange={()=>toggle(id)}/>{t("supp."+id)}</label>)}
    </div>
    {selections.map(item=><div key={item.id} className="simple-supplement">
      <strong>{t("supp."+item.id)}</strong>
      <div className="dp-form-grid">
        <Field label={t("productName")}><input value={item.name??""} disabled={disabled} maxLength={100} onChange={event=>update(item.id,"name",event.target.value)}/></Field>
        <Field label={t("supplementInstructions")}><input value={item.instructions??""} disabled={disabled} maxLength={120} onChange={event=>update(item.id,"instructions",event.target.value)}/></Field>
      </div>
    </div>)}
    {onSave&&<button type="button" className="dp-button primary" disabled={disabled||!dirty} onClick={onSave}>{t("saveSupplements")}</button>}
  </details>;
}

export default function GeneralDietForm({form,setForm,preferences,setPreferences,flags,ready,referral,experienceEnabled,workoutOutOfRange,errorText,errorNotice,busy,readOnly,lang,t,onGenerate}){
  const [showMedical,setShowMedical]=useState(Object.values(form.screen??{}).some(answer=>answer==="yes"||answer==="unknown"));
  const change=(key,value)=>setForm(previous=>({...previous,[key]:value}));
  const choose=(key,value)=>setPreferences(previous=>({...previous,[key]:value}));
  const allNo=flags.every(key=>form.screen?.[key]==="no");
  const supplements=preferences.supplements??[];
  const avoid=preferences.avoid??[];

  function toggleAvoid(id){
    choose("avoid",avoid.includes(id)?avoid.filter(value=>value!==id):[...avoid,id]);
  }
  return <section className="dp-panel general-diet-form">
    <form noValidate onSubmit={event=>{event.preventDefault();if(ready&&!busy&&!readOnly)onGenerate();}}>
      <fieldset disabled={busy||readOnly}>
        <h2>{t("memberDetails")}</h2>
        {referral&&<p className="fast-error" role="alert">{t("referral")}</p>}
        <div className="dp-form-grid">
          <NumberField label={t("age")} step="1" value={form.age} onChange={value=>change("age",value)}/>
          <Choice label={t("sex")} values={["male","female"]} value={form.sex} onChange={value=>change("sex",value)} placeholder={t("selectOption")} t={t}/>
          <NumberField label={t("height")} value={form.cm} onChange={value=>change("cm",value)}/>
          <NumberField label={t("weight")} value={form.kg} onChange={value=>change("kg",value)}/>
          <Choice label={t("goal")} values={["maintain","fat_loss","gain","recomposition"]} value={form.goal} onChange={value=>change("goal",value)} t={t}/>
          <Choice label={t("activity")} values={["seated","mixed","active"]} value={preferences.activity} onChange={value=>choose("activity",value)} t={t}/>
        </div>
        <div className="simple-section">
          <h3>{t("workoutDays")} ({t("optional")})</h3>
          <div className="fast-week">
            {days.map(day=><button className="dp-button" type="button" key={day} aria-pressed={form.days.includes(day)} onClick={()=>change("days",form.days.includes(day)?form.days.filter(value=>value!==day):[...form.days,day].sort())}>
              {new Intl.DateTimeFormat(lang,{weekday:"short",timeZone:"UTC"}).format(new Date(Date.UTC(2026,11,13+day)))}
            </button>)}
          </div>
          {experienceEnabled&&form.days.length>0&&<div className="simple-experience" role="group" aria-label={t("trainingExperience")}>
            <h3>{t("trainingExperience")}</h3>
            <div className="fast-week">{["none","beginner","intermediate","experienced"].map(level=><button key={level} type="button" className="dp-button" aria-pressed={form.trainingExperience===level} onClick={()=>change("trainingExperience",level)}>{t("experience."+level)}</button>)}</div>
          </div>}
          {form.days.length>0&&<div className="dp-form-grid">
            <Field label={t("workoutTime")}><input type="time" value={form.time} onChange={event=>change("time",event.target.value)}/></Field>
            <NumberField label={t("duration")} step="1" value={form.minutes} onChange={value=>change("minutes",value)}/>
            <Choice label={t("intensity")} values={["light","moderate","vigorous"]} value={form.intensity} onChange={value=>change("intensity",value)} t={t}/>
          </div>}
          {workoutOutOfRange&&<p className="fast-error" role="alert">{t("workoutRange")}</p>}
        </div>
        <div className="simple-section">
          <h3>{t("foodPreferences")}</h3>
          <div className="dp-form-grid">
            <Choice label={t("diet")} values={["vegetarian","eggetarian","vegan"]} value={preferences.diet} onChange={value=>choose("diet",value)} t={t}/>
            <Choice label={t("meals")} values={[2,3,4,5]} value={preferences.meals} onChange={value=>choose("meals",Number(value))} t={t}/>
            <Choice label={t("foodSource")} values={["home","mess","hostel"]} value={preferences.foodSource} onChange={value=>choose("foodSource",value)} t={t}/>
            <Choice label={t("cuisine")} values={["south","north","mixed"]} value={preferences.cuisine} onChange={value=>choose("cuisine",value)} t={t}/>
            <Choice label={t("budget")} values={["economical","moderate","flexible"]} value={preferences.budget} onChange={value=>choose("budget",value)} t={t}/>
          </div>
        </div>
        <details className="simple-section optional-section avoid-section">
          <summary>{t("avoid")} ({t("optional")}) <span>{avoid.length?avoid.length:t("none")}</span></summary>
          <p className="dp-muted">{t("avoidHelp")}</p>
          <div className="simple-checks">
            {foodOptions.map(id=><label key={id}><input type="checkbox" checked={avoid.includes(id)} onChange={()=>toggleAvoid(id)}/>{t(id)}</label>)}
          </div>
        </details>
        <SupplementPicker selections={supplements} onChange={value=>choose("supplements",value)} disabled={referral} t={t}/>
        <div className="simple-section">
          <h3>{t("healthQuestion")}</h3>
          <p className="dp-muted">{t("healthHelp")}</p>
          <div className="fast-week">
            <button className="dp-button" type="button" aria-pressed={allNo} onClick={()=>{change("screen",Object.fromEntries(flags.map(key=>[key,"no"])));setShowMedical(false);}}>{t("noHealthConcerns")}</button>
            <button className="dp-button" type="button" aria-pressed={showMedical&&!allNo} onClick={()=>{if(allNo)change("screen",{});setShowMedical(true);}}>{t("healthYesUnsure")}</button>
          </div>
          <details open={showMedical} onToggle={event=>setShowMedical(event.currentTarget.open)} className="health-details">
            <summary>{t("screening")}</summary>
            <div className="dp-form-grid">{flags.map(key=><Choice key={key} label={t(key)} values={["no","yes","unknown"]} value={form.screen[key]} placeholder="—" onChange={value=>change("screen",{...form.screen,[key]:value})} t={t}/>)}</div>
          </details>
        </div>
        {!ready&&!referral&&!readOnly&&!busy&&<p className="dp-muted" role="status">{t(workoutOutOfRange?"checkWorkout":"completeDetails")}</p>}
        {errorText&&<div ref={errorNotice} tabIndex={-1} className="dp-notice fast-error" role="alert">{errorText}</div>}
        <button className="dp-button primary simple-generate" type="submit" disabled={!ready||busy||readOnly}>{busy?t("generating"):t("generatePlan")}</button>
      </fieldset>
    </form>
  </section>;
}

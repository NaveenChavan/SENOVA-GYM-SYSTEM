import React,{useEffect,useState} from "react";
import useGymStore from "../store/gymStore";
const proteinOptions=[["whey_protein","Whey protein"],["plant_protein","Plant protein"],["casein","Casein"]];
export default function DietPermissionSettings({onOpenAdvanced}){
  const trainers=useGymStore(s=>s.trainers),readOnly=useGymStore(s=>!!s.licenseState?.readOnly);
  const configuredStock=useGymStore(s=>s.settings.dietProteinStock),refreshSettings=useGymStore(s=>s.refreshSettings);
  const [stock,setStock]=useState(Array.isArray(configuredStock)?configuredStock:[]),[stockBusy,setStockBusy]=useState(false);
  useEffect(()=>{setStock(Array.isArray(configuredStock)?configuredStock:[]);},[configuredStock]);
  const [accounts,setAccounts]=useState([]),[enabled,setEnabled]=useState(false),[id,setId]=useState(""),[pin,setPin]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const ipc=window.electron.ipcRenderer;
  async function refresh(){const a=await ipc.invoke("get-role-status");const b=await ipc.invoke("diet-get-export-permission");setAccounts(a?.trainers??[]);setEnabled(!!b.data?.enabled);}
  useEffect(()=>{refresh().catch(()=>setMessage("Unable to load diet permissions."));},[]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(action){setBusy(true);setMessage("");try{const r=await action();if(!r.success)throw Error(r.error);setPin("");setMessage("Saved");await refresh();}catch(e){setMessage(e.message);}finally{setBusy(false);}}
  function saveStock(){
    setStockBusy(true);setMessage("");
    ipc.once("save-settings-response",(_event,result)=>{
      setStockBusy(false);setMessage(result.success?"Protein stock saved.":result.error??"Unable to save protein stock.");
      if(result.success)refreshSettings();
    });
    ipc.send("save-settings",{dietProteinStock:stock});
  }
  return <section className="bg-white border border-slate-200 p-6 rounded-2xl space-y-3" aria-label="Diet plan permissions">
    <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest">Diet Plans / Advanced</h4>
    {accounts.length===0&&<p role="status" className="text-sm text-amber-800">Only the shared PIN is configured. Individual trainer approval identity is unavailable until a trainer PIN is set.</p>}
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={enabled} disabled={readOnly||busy} onChange={e=>run(()=>ipc.invoke("diet-set-export-permission",{enabled:e.target.checked}))}/> Allow Staff to export client PDFs (writable licence only)</label>
    <form onSubmit={e=>{e.preventDefault();run(()=>ipc.invoke("set-trainer-pin",{trainerId:Number(id),pin}));}} className="flex flex-wrap items-end gap-3">
      <label className="block text-xs font-bold">Trainer<select required value={id} onChange={e=>setId(e.target.value)} className="block border rounded-lg p-2"><option value="">Select trainer</option>{trainers.map(t=><option key={t.id} value={t.id}>{t.name}{accounts.some(a=>a.id===t.id)?" · PIN enabled":""}</option>)}</select></label>
      <label className="block text-xs font-bold">Individual PIN<input type="password" value={pin} onChange={e=>setPin(e.target.value)} pattern="[0-9]{6,8}" maxLength={8} required className="block border rounded-lg p-2"/></label>
      <button disabled={readOnly||busy||!id} className="desk-button desk-primary" type="submit">Save trainer PIN</button>
      <button disabled={readOnly||busy||!accounts.some(a=>a.id===Number(id))} type="button" className="desk-button" onClick={()=>run(()=>ipc.invoke("set-trainer-pin",{trainerId:Number(id),pin:null}))}>Disable trainer PIN</button>
    </form>
    <fieldset disabled={readOnly||stockBusy} className="border-t border-slate-200 pt-3 space-y-2">
      <legend className="text-sm font-semibold">Gym protein stock</legend>
      <p className="text-xs text-slate-600">Select the categories available for trainer review when a plan has a protein gap. Product names and doses are entered separately on the plan.</p>
      <div className="flex flex-wrap gap-4">{proteinOptions.map(([id,label])=><label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stock.includes(id)} onChange={()=>setStock(old=>old.includes(id)?old.filter(value=>value!==id):[...old,id])}/>{label}</label>)}</div>
      <button type="button" className="desk-button" onClick={saveStock} disabled={readOnly||stockBusy}>{stockBusy?"Saving…":"Save protein stock"}</button>
    </fieldset>
    {onOpenAdvanced&&<button type="button" className="desk-button" onClick={onOpenAdvanced}>Food catalog / recipe and label editors</button>}
    {message&&<p role="status">{message}</p>}
  </section>;
}

const {app,BrowserWindow,ipcMain}=require("electron");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const assert=require("node:assert/strict");
const {assets}=require("../backend/diet/catalog");
const {dietService}=require("../backend/diet/service");
const {makeTempDb,insertMember}=require("../tests/helpers");
const {runMigrations}=require("../backend/migrations");
const {localDateStr}=require("../shared/dates");
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"diet-ui-smoke-"));
app.setPath("userData",profile);app.disableHardwareAcceleration();
const out=process.argv[2];
const operations={"get-workspace":"workspace","set-consent":"grant","withdraw-consent":"withdraw","find-catalog-items":"catalog","get-revision":"read","calculate-targets":"calculate","start-draft":"start","save-draft":"save","generate-rotation":"generate","preview-swaps":"swaps","apply-swap":"swap","finalize":"finalize","close-draft":"close","get-progress":"progress","save-progress":"save-progress","pick-supplement":"pick-supplement","add-label":"add-label","add-recipe":"add-recipe","add-supplement":"supplement"};
let server,fixture,win;
async function run(){
  assert.ok(out);
  fs.mkdirSync(out,{recursive:true});
  fixture=makeTempDb();fixture.db.pragma("foreign_keys=ON");runMigrations(fixture.db);
  const member=insertMember(fixture.db,{name:"Synthetic review member"});
  assert.equal(member.id,1);
  const a=assets(false,{SENOVA_DIET_SYNTHETIC:"1"});
  let mode="owner",readOnly=false;
  ipcMain.handle("diet-ui-smoke",(_event,ch,payload)=>{
    const operation=operations[ch.replace(/^diet-/,"")];
    if(!mode||!operation||readOnly&&!["workspace","catalog","read","progress"].includes(operation))return {success:false,error:"READ_ONLY"};
    try{return {success:true,data:dietService(fixture.db,a,operation,payload,mode,localDateStr())};}
    catch(e){return {success:false,error:e.message};}
  });
  const {createServer}=await import("vite");server=await createServer({server:{host:"127.0.0.1",port:0,strictPort:false},logLevel:"error"});await server.listen();
  const port=server.httpServer.address().port;
  win=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{offscreen:true,preload:path.join(__dirname,"diet-ui-smoke-preload.js"),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  await win.loadURL("http://127.0.0.1:"+port+"/scripts/diet-ui-smoke.html");
  const js=code=>win.webContents.executeJavaScript(code);
  const wait=async text=>{for(let j=0;j<100;j++){if(await js("document.body.innerText.includes("+JSON.stringify(text)+")"))return;await new Promise(r=>setTimeout(r,80));}throw Error("UI text missing: "+text+" | "+await js("document.body.innerText.slice(0,500)"));};
  const click=async text=>{const ok=await js("(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim() === "+JSON.stringify(text)+");if(!b||b.disabled)return false;b.click();return true})()");assert.ok(ok,"Clickable: "+text);};
  const field=async (label,value)=>{
    const code=`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.querySelector('span')?.textContent===${JSON.stringify(label)});const e=l?.querySelector('input,select');if(!e)return false;const setter=Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set;setter.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
    assert.ok(await js(code),"Field: "+label);
    await new Promise(r=>setTimeout(r,25));
  };
  const snapshot=async (name,focus)=>{console.log("Capture "+name);if(focus)await js("document.querySelector("+JSON.stringify(focus)+")?.scrollIntoView({block:'center'})");else await js("window.scrollTo(0,0)");await new Promise(r=>setTimeout(r,120));await js("document.fonts.ready.then(()=>true)");fs.writeFileSync(path.join(out,name+".png"),(await win.webContents.capturePage()).toPNG());};
  await wait("Start with a member");await snapshot("01-empty");
  await field("Member",1);await wait("Member consent");await snapshot("02-consent");
  await click("Record consent");await wait("Member intake");await snapshot("03-intake");
  await field("Age (years)",30);await field("Height (cm)",175);await field("Confirmed current weight (kg)",70);await field("Equation category","male");
  await click("Continue");await wait("Step 2 of 3");await snapshot("04-screening");
  const labels=await js("[...document.querySelectorAll('.dp-form-grid label span')].map(e=>e.textContent)");
  for(const label of labels)await field(label,"no");
  await click("Continue");await wait("Step 3 of 3");await snapshot("05-preferences");
  await click("Create draft");await wait("Revision 1 · draft");await snapshot("06-empty-plan");
  await click("Generate 28 days");await wait("Synthetic test meal");await snapshot("07-day");
  await click("Week");await snapshot("08-week");await click("Full plan");await snapshot("09-rotation");
  await click("Day");await click("Swap");await wait("Equivalent slot swaps");await snapshot("10-swap",".dp-drawer");await click("Close");
  await click("Progress");await wait("Progress & review");await field("Waist (cm)",82);await field("Adherence (%)",80);await click("Record progress");await wait("82 cm waist");await snapshot("11-progress");
  await click("Supplements");await wait("Trainer-entered dose / instructions");await field("Product label","Synthetic label");await field("Trainer-entered dose / instructions","Fixture text");await click("Record selection");await wait("Synthetic label · Fixture text");await snapshot("12-supplements");
  await click("Food catalog");await wait("Available foods");await snapshot("13-catalog");
  await field("Entry type","recipe");await snapshot("17-recipe-builder");
  await field("Entry type","label");await click("Save catalog entry");await wait("Enter all five values explicitly");await snapshot("18-validation-error");
  await click("Plan editor");await wait("Reviewed saved plan");
  await js("document.querySelector('.dp-review input').click()");await click("Finalize plan");await wait("Revision 1 · finalized");await snapshot("19-finalized",".dp-review");
  await click("Food catalog");await js("document.documentElement.classList.add('dark')");await snapshot("14-dark");
  readOnly=true;await js("window.setDietSmokeState({licenseState:{readOnly:true}})");await wait("Read-only licence");await snapshot("15-read-only");
  mode=null;await js("window.setDietSmokeState({role:null})");await wait("Unlock the workspace");await snapshot("16-locked");
  console.log("Electron UI smoke: 19 screenshots, consent, intake, generation, swaps, progress, supplement, catalog, read-only and lock.");
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e.message);app.exit(1);}).finally(()=>{win?.destroy();fixture?.cleanup();server?.close();fs.rmSync(profile,{recursive:true,force:true});});

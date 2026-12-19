// Isolated UI test with real USDA standard recipes and disposable member records.
const {app,BrowserWindow,ipcMain}=require("electron");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {previewAssets}=require("../backend/diet/catalog");
const {dietService}=require("../backend/diet/service");
const F=require("../backend/diet/fastIntake");
const {makeTempDb,insertMember}=require("../tests/helpers");
const {runMigrations}=require("../backend/migrations");
const {localDateStr}=require("../shared/dates");
const {languages}=require("../backend/diet/translations");
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"diet-fast-smoke-"));
app.setPath("userData",profile);app.disableHardwareAcceleration();
const out=process.argv[2],demo=process.argv.includes("--demo"),interactive=process.argv.includes("--interactive");
const ops={"get-workspace":"workspace","set-consent":"grant","withdraw-consent":"withdraw","save-checkpoint":"checkpoint","get-revision":"read","start-draft":"start","close-draft":"close","save-draft":"save","generate-rotation":"generate","mark-review":"review","preview-swaps":"swaps","apply-swap":"swap","finalize":"finalize","save-progress":"save-progress","export-pdf":"export"};
let server,fixture,win;
async function run(){
  assert.ok(out);assert.ok(!interactive||demo,"Interactive preview requires --demo");fs.mkdirSync(out,{recursive:true});fixture=makeTempDb();fixture.db.pragma("foreign_keys=ON");runMigrations(fixture.db);
  for(const c of ["A","B","C"])insertMember(fixture.db,{name:"Review member "+c});
  const a=previewAssets(),actor={role:"owner",session:"smoke"};
  const context={actor,demo};
  ipcMain.handle("diet-ui-smoke",(_event,ch,payload)=>{
    try{
      if(ch==="diet-batch")return {success:true,data:F.batchRows(fixture.db,actor,localDateStr())};
      if(ch==="diet-bulk-approve"){const data=fixture.db.transaction(()=>payload.items.map(item=>dietService(fixture.db,a,"finalize",{...item,confirm:true},"owner",localDateStr(),undefined,context)))();return {success:true,data};}
      return {success:true,data:dietService(fixture.db,a,ops[ch.slice(5)],payload,"owner",localDateStr(),undefined,context)};
    }catch(e){return {success:false,error:e.message};}
  });
  const {createServer}=await import("vite");
  server=await createServer({server:{host:"127.0.0.1",port:0,strictPort:false},logLevel:"error"});await server.listen();
  win=new BrowserWindow({width:1440,height:1050,show:interactive,webPreferences:{offscreen:!interactive,preload:path.join(__dirname,"diet-ui-smoke-preload.js"),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  await win.loadURL("http://127.0.0.1:"+server.httpServer.address().port+"/scripts/diet-ui-smoke.html"+(demo?"?demo":""));
  if(interactive){win.show();win.focus();await new Promise(resolve=>win.once("closed",resolve));return;}
  const js=code=>win.webContents.executeJavaScript(code);
  const wait=async text=>{for(let j=0;j<150;j++){if(await js("document.body.innerText.includes("+JSON.stringify(text)+")"))return;await new Promise(r=>setTimeout(r,80));}throw Error("UI text missing: "+text+" | "+await js("document.body.innerText.slice(0,650)"));};
  let taps=0;
  const click=async text=>{const ok=await js("(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim() === "+JSON.stringify(text)+");if(!b||b.disabled)return false;b.click();return true})()");assert.ok(ok,"Clickable: "+text);taps++;await new Promise(r=>setTimeout(r,75));};
  const field=async(label,value)=>{
    const code=`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.querySelector('span')?.textContent===${JSON.stringify(label)});const e=l?.querySelector('input,select');if(!e)return false;const setter=Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set;setter.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
    assert.ok(await js(code),"Field: "+label);await new Promise(r=>setTimeout(r,45));
  };
  let count=0;
  const snapshot=async(name,anchor)=>{if(demo)assert.ok(await js("document.body.innerText.includes(\"DEMO DATA\")"));if(anchor)await js("document.querySelector("+JSON.stringify(anchor)+")?.scrollIntoView({block:\"start\"})");else await js("window.scrollTo(0,0)");await js("document.fonts.ready.then(()=>true)");fs.writeFileSync(path.join(out,name+".png"),(await win.webContents.capturePage()).toPNG());count++;};
  if(demo){
    await click("Members");
    await wait("Select member");
    await click("Generate Diet Plan");
    assert.ok(await js("document.querySelector('.workspace-sidebar button[aria-current=page]')?.textContent.includes('Generate Diet Plan')"));
    await snapshot("demo-sidebar");
  }
  for(const [i,lang] of ["en","hi","kn"].entries()){
    const t=k=>languages[lang][k]?.text??String(k);
    await field("Language",lang);await wait(t("title"));await snapshot(lang+"-01-empty");
    if(i===0)await click("Review member A");else await field(t("member"),i+1);await wait(t("consent"));await snapshot(lang+"-02-consent");
    await click(t("consent"));await wait(t("memberDetails"));const started=Date.now();taps=0;
    await field(t("age"),18);await wait(t("referral"));await snapshot(lang+"-03a-hard-stop");
    await field(t("age"),30);await field(t("sex"),"male");await field(t("height"),175);await field(t("weight"),70.5);await click(t("noHealthConcerns"));
    await field(t("diet"),"vegan");
    if(i!==0){
      const expanded=await js("(()=>{const e=[...document.querySelectorAll('summary')].find(x=>x.textContent.includes("+JSON.stringify(t("addSupplements"))+"));if(!e)return false;e.click();return true})()");
      assert.ok(expanded,"Expand optional supplement choices");
      for(const id of ["whey_protein","creatine"]){
        assert.ok(await js("(()=>{const e=[...document.querySelectorAll('.simple-checks label')].find(x=>x.textContent.trim()==="+JSON.stringify(t("supp."+id))+" );if(!e)return false;e.querySelector('input').click();return true})()"));
      }
      await snapshot(lang+"-04-supplements",".supplement-section");
    }
    await snapshot(lang+"-03-intake");await snapshot(lang+"-05-generate",".simple-generate");
    const formActions=taps;taps=0;await click(t("generatePlan"));
    await wait(t("household"));await wait(t("regenerate"));if(i!==0){await wait(t("supp.whey_protein"));await wait(t("supp.creatine"));}await snapshot(lang+"-12-review");
    const standardTaps=taps;
    if(i===0){
      assert.ok(await js("(()=>{const d=document.querySelector('.supplement-section');if(!d)return false;d.open=true;return true})()"));
      assert.ok(await js("(()=>{const e=[...document.querySelectorAll('.simple-checks label')].find(x=>x.textContent.trim()==='Creatine monohydrate');if(!e)return false;e.querySelector('input').click();return true})()"));
      await click(t("saveSupplements"));
      await wait(t("supp.creatine"));await snapshot(lang+"-12b-edit-supplements",".supplement-section");
      assert.ok(await js("document.querySelector('.simple-supplement-list')?.textContent.includes('Creatine monohydrate')"));
      taps=standardTaps;
    }
    await click(t("swap"));await wait(t("swap"));await new Promise(r=>setTimeout(r,120));await snapshot(lang+"-12a-swap-drawer");
    const close=await js("(()=>{const b=document.querySelector('.dp-drawer button');if(!b)return false;b.click();return true})()");assert.ok(close,"Close swap drawer");taps=standardTaps;
    if(!demo){await click(t("approve"));await wait(t("export"));await snapshot(lang+"-13-approved");assert.ok(taps<=12,"Standard navigation taps");assert.ok(Date.now()-started<180000,"Intake time");console.log(lang+": "+taps+" navigation taps, "+formActions+" form action, "+((Date.now()-started)/1000).toFixed(2)+" seconds");}
    await js("document.querySelector(\".simple-utility details\").open=true");await click(t("checkin"));await wait(t("skip"));await snapshot(lang+"-14-checkin-weight");await click(t("skip"));await wait(t("hunger"));await snapshot(lang+"-15-checkin-hunger");await click(t("comfortable"));await wait(t("energy"));await snapshot(lang+"-16-checkin-energy");await click(t("good"));await wait(t("reviewSuggestion"));await snapshot(lang+"-17-checkin-result");
    await js("document.querySelector(\".simple-utility details\").open=true");await click(t("batch"));await wait(t("approveAll"));await snapshot(lang+"-18-batch");
    await js("window.setDietSmokeState({licenseState:{readOnly:true}})");await wait(t("readonly"));await snapshot(lang+"-19-read-only");await js("window.setDietSmokeState({licenseState:{readOnly:false}})");
    await field(t("member"),"");await new Promise(r=>setTimeout(r,120));
  }
  console.log("Electron UI smoke: "+count+" screenshots across English, Hindi and Kannada.");
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e.message);app.exit(1);}).finally(()=>{if(win&&!win.isDestroyed())win.destroy();fixture?.cleanup();server?.close();fs.rmSync(profile,{recursive:true,force:true});});

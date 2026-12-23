// Isolated UI test with real USDA standard recipes and disposable member records.
const {app,BrowserWindow,ipcMain}=require("electron");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {previewAssets,assets}=require("../backend/diet/catalog");
const {dietService}=require("../backend/diet/service");
const F=require("../backend/diet/fastIntake");
const {makeTempDb,insertMember}=require("../tests/helpers");
const {runMigrations}=require("../backend/migrations");
const {localDateStr}=require("../shared/dates");
const {languages}=require("../backend/diet/translations");
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"diet-fast-smoke-"));
app.setPath("userData",profile);app.disableHardwareAcceleration();
const out=process.argv[2],demo=process.argv.includes("--demo"),interactive=process.argv.includes("--interactive"),showPlan=process.argv.includes("--show-plan"),regional=process.argv.includes("--regional"),proposed=regional||process.argv.includes("--proposed"),live=process.argv.includes("--live");
const ops={"get-workspace":"workspace","set-consent":"grant","withdraw-consent":"withdraw","save-checkpoint":"checkpoint","get-revision":"read","start-draft":"start","close-draft":"close","save-draft":"save","generate-rotation":"generate","mark-review":"review","preview-swaps":"swaps","apply-swap":"swap","finalize":"finalize","save-progress":"save-progress","export-pdf":"export"};
let server,fixture,win;
async function run(){
  assert.ok(out);assert.ok(!interactive||demo,"Interactive preview requires --demo");assert.ok(!showPlan||interactive,"Example plan requires interactive demo");assert.ok(!proposed||demo,"Proposed policy is demo-only");fs.mkdirSync(out,{recursive:true});fixture=makeTempDb();fixture.db.pragma("foreign_keys=ON");runMigrations(fixture.db);
  for(const c of ["A","B","C"])insertMember(fixture.db,{name:"Review member "+c});
  assert.ok(!live||!demo&&!proposed,"Live smoke uses released assets and disposable members");
  const a=live?assets(true,{}):previewAssets({proposed,regional}),actor={role:"owner",session:"smoke"};
  assert.ok(a,"Diet assets must load");
  const context={actor,demo};
  if(proposed)fixture.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('dietProteinStock',?)").run(JSON.stringify(["plant_protein","whey_protein","casein"]));
  if(showPlan){
    const memberId=1,today=localDateStr();
    const sampleForm={age:30,kg:70.5,cm:175,sex:"male",goal:"maintain",days:[],time:"07:00",minutes:30,intensity:"moderate",screen:Object.fromEntries(require("../backend/diet/evidence").screenKeys(a.policy).map(key=>[key,"no"]))};
    const sampleQuiz={diet:"vegan",meals:3,foodSource:"home",cuisine:"mixed",activity:"seated",budget:"flexible",avoid:[],supplements:[]};
    const sample=(op,payload)=>dietService(fixture.db,a,op,{memberId,...payload},"owner",today,undefined,context);
    sample("grant",{expectedConsentVersion:0,notice:"diet.v1",confirm:true});
    sample("checkpoint",{payload:{form:sampleForm,quiz:sampleQuiz,step:0,view:"plan"}});
    const started=sample("start",{start:today,weeks:4,fast:{form:sampleForm,quiz:sampleQuiz}});
    sample("generate",{revision:started.revision,version:1,confirm:true});
  }
  let failNextGeneration=!interactive&&!proposed&&!live;
  ipcMain.handle("diet-ui-smoke",async (_event,ch,payload)=>{
    try{
      if(ch==="diet-generate-rotation"&&failNextGeneration){failNextGeneration=false;return {success:false,error:"NO_FIT"};}
      if(ch==="diet-batch")return {success:true,data:F.batchRows(fixture.db,actor,localDateStr())};
      if(ch==="diet-bulk-approve"){const data=fixture.db.transaction(()=>payload.items.map(item=>dietService(fixture.db,a,"finalize",{...item,confirm:true},"owner",localDateStr(),undefined,context)))();return {success:true,data};}
      let computedSchedule;
      if(live&&ch==="diet-generate-rotation"){
        const draft=dietService(fixture.db,a,"read",{memberId:payload.memberId,revision:payload.revision},"owner",localDateStr(),undefined,context);
        computedSchedule=await require("../backend/diet/rotationWorker").runRotation({intake:draft.intake,policy:a.policy,foods:require("../backend/diet/prices").regionalFoods(a.foods,draft.intake.region,draft.start,a.policy.priceDays),start:draft.start});
      }
      return {success:true,data:dietService(fixture.db,a,ops[ch.slice(5)],payload,"owner",localDateStr(),computedSchedule,context)};
    }catch(e){return {success:false,error:e.message};}
  });
  const {createServer}=await import("vite");
  server=await createServer({server:{host:"127.0.0.1",port:0,strictPort:false},logLevel:"error"});await server.listen();
  win=new BrowserWindow({width:1440,height:1050,show:interactive,webPreferences:{offscreen:!interactive,preload:path.join(__dirname,"diet-ui-smoke-preload.js"),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  await win.loadURL("http://127.0.0.1:"+server.httpServer.address().port+"/scripts/diet-ui-smoke.html"+(demo?"?demo"+(showPlan?"&plan":""):""));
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
  if(proposed||live){
    const t=k=>languages.en[k]?.text??k;
    if(live){
      await wait(t("selectMember"));
      assert.equal(await js("document.body.innerText.includes("+JSON.stringify(t("preview"))+")"),false,"Active release must not display a preview notice before member selection");
    }
    async function intake(member,experience,diet){
      await field("Language","en");
      await field(t("member"),member);await wait(t("consent"));await click(t("consent"));await wait(t("memberDetails"));
      await field(t("age"),30);await field(t("sex"),"male");await field(t("height"),175);await field(t("weight"),70);
      await click(t("noHealthConcerns"));
      for(const j of [0,2,4]){
        await js("document.querySelectorAll('.fast-week')[0].querySelectorAll('button')["+j+"].click()");
        await new Promise(r=>setTimeout(r,80));
      }
      await field(t("duration"),45);await click(t("experience."+experience));await field(t("diet"),diet);
      assert.ok(await js("document.querySelector('.simple-experience button[aria-pressed=true]')!==null"));
      await snapshot("en-"+experience+"-intake",".simple-experience");
      await click(t("generatePlan"));await wait(t("generatedPlan"));await wait(t("proteinTarget"));
      assert.ok(await js("document.querySelectorAll('.fast-meal').length===3"));
    }
    await intake(1,"beginner","vegetarian");
    await wait("98.0 g");
    await js("document.querySelector('.fast-meal details summary').click()");
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.ok(await js("document.querySelector('.fast-meal details').open && document.querySelector('.simple-ingredient-list li').getBoundingClientRect().height>0"));
    await snapshot("en-ingredient-detail",".fast-meal");
    await js("document.querySelector('.fast-meal details summary').click()");
    for(const lang of ["en","hi","kn"]){
      await field("Language",lang);await wait(languages[lang].proteinTarget.text);
      await snapshot(lang+"-beginner-review",".generated-plan");
    }
    if(regional||live){
      const state=JSON.parse(fixture.db.prepare("SELECT calculated_json FROM diet_plan_revisions WHERE member_id=1 AND state='draft'").pluck().get());
      assert.ok(Object.keys(state.recipeComponents).some(id=>id.startsWith("regional-")));
      assert.equal(state.why.generalCandidate,true);
      assert.equal(state.why.approved,false);
      assert.ok(Object.values(state.recipeComponents).flatMap(recipe=>recipe.parts).some(part=>part.sourcePortion&&part.sourceNote));
      if(live){
        assert.equal(state.why.generalGuidance,true);
        await field("Language","en");
        await wait(t("ownerReviewedGuidance"));
        await click(t("approve"));
        await wait(t("export"));
        assert.equal(fixture.db.prepare("SELECT state FROM diet_plan_revisions WHERE member_id=1").pluck().get(),"finalized");
        await click(t("export"));
        await snapshot("en-approved-plan",".generated-plan");
        console.log("Released catalog UI smoke: "+count+" screenshots; production generation worker, approval and export request verified.");
      }else console.log("Regional catalog UI smoke: "+count+" screenshots; sourced portions, plan and language switching verified.");
      return;
    }
    await intake(2,"experienced","vegan");
    await wait(t("proteinGapBlock"));
    await wait("112.0 g");
    const review=JSON.parse(fixture.db.prepare("SELECT calculated_json FROM diet_plan_revisions WHERE member_id=2 AND state='draft'").pluck().get());
    const gapDay=review.proteinGap.days.findIndex(day=>day.grams>0);
    assert.ok(gapDay>=0,"Real catalog has a daily shortfall");
    await field(t("day"),gapDay+1);
    await wait(t("proteinGap")+" "+review.proteinGap.days[gapDay].grams.toFixed(1));
    assert.ok(await js("document.querySelector('.protein-gap')!==null"));
    assert.ok(await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Approve').disabled"));
    for(const lang of ["en","hi","kn"]){
      await field("Language",lang);await wait(languages[lang].proteinGapBlock.text);
      await snapshot(lang+"-protein-gap",".protein-gap");
    }
    await field("Language","en");
    await click(t("addSuggestion")+" "+t("supp.plant_protein"));
    await wait(t("supp.plant_protein"));
    assert.ok(await js("document.querySelector('.simple-supplement-list')?.textContent.includes("+JSON.stringify(t("supp.plant_protein"))+")"));
    assert.ok(await js("document.querySelector('.protein-gap')!==null"));
    await field(t("day"),gapDay+1);
    await snapshot("en-gap-supplement",".protein-gap");
    console.log("Proposed policy UI smoke: "+count+" screenshots; experience tiers, protein gap and stock suggestion verified.");
    return;
  }
  for(const [i,lang] of ["en","hi","kn"].entries()){
    const t=k=>languages[lang][k]?.text??String(k);
    await field("Language",lang);await wait(t("title"));await snapshot(lang+"-01-empty");
    if(i===0)await click("Review member A");else await field(t("member"),i+1);await wait(t("consent"));await snapshot(lang+"-02-consent");
    await click(t("consent"));await wait(t("memberDetails"));const started=Date.now();taps=0;
    await field(t("age"),18);await wait(t("referral"));await snapshot(lang+"-03a-hard-stop");
    await field(t("age"),30);await field(t("sex"),"male");await field(t("height"),175);await field(t("weight"),70.5);await click(t("noHealthConcerns"));
    await field(t("diet"),"vegan");
    if(i===0){
      // Exercise the actual excessive weekly-load profile, without changing the policy.
      await js("document.querySelectorAll('.fast-week')[0].querySelectorAll('button')[0].click()");
      await js("document.querySelectorAll('.fast-week')[0].querySelectorAll('button')[1].click()");
      await field(t("duration"),240);await field(t("intensity"),"vigorous");
      await wait(t("workoutRange"));await snapshot(lang+"-workout-limit",".fast-error");
      assert.ok(await js("document.querySelector('.simple-generate').disabled"));
      await field(t("duration"),30);await field(t("intensity"),"moderate");
      await js("document.querySelectorAll('.fast-week')[0].querySelectorAll('button')[0].click()");
      await js("document.querySelectorAll('.fast-week')[0].querySelectorAll('button')[1].click()");
    }
    if(i!==0){
      const expanded=await js("(()=>{const e=[...document.querySelectorAll('summary')].find(x=>x.textContent.includes("+JSON.stringify(t("addSupplements"))+"));if(!e)return false;e.click();return true})()");
      assert.ok(expanded,"Expand optional supplement choices");
      for(const id of ["whey_protein","creatine"]){
        assert.ok(await js("(()=>{const e=[...document.querySelectorAll('.simple-checks label')].find(x=>x.textContent.trim()==="+JSON.stringify(t("supp."+id))+" );if(!e)return false;e.querySelector('input').click();return true})()"));
      }
      await snapshot(lang+"-04-supplements",".supplement-section");
    }
    await snapshot(lang+"-03-intake");await snapshot(lang+"-05-generate",".simple-generate");
    const formActions=taps;taps=0;
    if(i===0){
      await click(t("generatePlan"));await wait(t("noFit"));
      assert.ok(await js("document.querySelector('.general-diet-form') && !document.querySelector('.generated-plan')"),"Failed generation stays on intake");
      assert.ok(await js("(()=>{const r=document.querySelector('.general-diet-form [role=alert]').getBoundingClientRect();return r.top>=0&&r.top<innerHeight})()"),"Generation error visible");
      await snapshot(lang+"-failed-generation",".general-diet-form [role=alert]");
      // The next click retries from the same saved intake; the one-shot error is gone.
      taps=0;
    }
    await click(t("generatePlan"));
    await wait(t("household"));await wait(t("regenerate"));
    assert.ok(await js("document.querySelectorAll('.fast-meal').length === 3"),"Generated meals visible");
    assert.ok(await js("(()=>{const r=document.querySelector('.fast-meal').getBoundingClientRect();return r.top>=0&&r.top<innerHeight&&r.bottom>0})()"),"First meal is in the viewport after generation");
    assert.ok(await js("document.querySelector('.fast-meal h3').textContent.trim().length > 0"),"Actual dish name");
    await field(t("day"),28);assert.ok(await js("document.querySelectorAll('.fast-meal').length === 3 && document.querySelector('.fast-day select').value==='28'"));await field(t("day"),1);if(i!==0){await wait(t("supp.whey_protein"));await wait(t("supp.creatine"));}await snapshot(lang+"-12-review",".generated-plan");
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

// Launch with Electron. Only synthetic records inside a disposable profile are used.
const {app,BrowserWindow}=require("electron");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {previewAssets,assets}=require("../backend/diet/catalog");
const {dietService,dietHtml}=require("../backend/diet/service");
const {makeTempDb,insertMember}=require("../tests/helpers");
const {runMigrations}=require("../backend/migrations");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"diet-pdf-profile-"));
app.setPath("userData",dir);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  const out=process.argv[2];
  if(!out || !out.endsWith(".pdf")) throw new Error("Choose a new PDF file path.");
  const regional=process.argv.includes("--regional"),proposed=regional||process.argv.includes("--proposed");
  const live=process.argv.includes("--live");
  if(live&&proposed)throw Error("Choose live or preview");
  const a=live?assets(true,{}):previewAssets({proposed,regional});
  if(!a)throw Error("Production diet assets are disabled");
  const {db,cleanup}=makeTempDb();
  try{
    runMigrations(db);
    const member=insertMember(db,{name:live?"TEST MEMBER · PDF release fixture":proposed?"DEMO DATA · PDF review fixture":"PDF review fixture"});
    const intake={age:30,cm:175,kg:70,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",mealTimes:["08:00","13:00","19:00"],allergies:[],exclude:[],screen:Object.fromEntries(require("../backend/diet/evidence").screenKeys(a.policy).map(k=>[k,"no"]))};
    if(proposed)Object.assign(intake,{trainingExperience:"beginner",workouts:[{day:1,minutes:30,intensity:"moderate"}]});
    const context=live?{actor:{role:"owner",session:"pdf-release-test"}}:proposed?{actor:{role:"owner",session:"pdf-demo"},demo:true}:undefined;
    const go=(op,x)=>dietService(db,a,op,{memberId:member.id,...x},"owner","2026-12-17",undefined,context);
    go("grant",{confirm:true,expectedConsentVersion:0,notice:"diet.v1"});
    const fast=(regional||live)?{form:{age:30,kg:70,cm:175,sex:"male",goal:"maintain",days:[1,3,5],minutes:45,intensity:"moderate",time:"07:00",trainingExperience:"beginner",screen:intake.screen},quiz:{diet:"vegetarian",meals:3,activity:"seated",foodSource:"home",cuisine:"mixed",budget:"flexible",avoid:[],supplements:[]}}:null;
    go("start",{start:"2026-12-17",weeks:4,...(fast?{fast}:{intake})});
    go("generate",{revision:1,version:1,confirm:true});
    let data;
    const language=process.argv[3]??"en";
    if(proposed){
      // Render a disposable, clearly labeled pending review sample. This is
      // not a client export, which the proposed demo policy prohibits.
      const r=go("read",{revision:1});
      const row=db.prepare("SELECT * FROM diet_plan_revisions WHERE revision=1").get();
      data={member:"DEMO DATA · PDF review fixture",row,schedule:r.schedule,calculated:r.calculated,language};
    }else{
      if(live)go("review",{revision:1,version:2});
      go("finalize",{revision:1,version:2,requestId:randomUUID(),confirm:true});
      data=go("export",{revision:1,confirm:true,language});
    }
    const html=dietHtml(data);
    const window=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,javascript:false}});
    try{
      await window.loadURL("data:text/html;charset=utf-8,"+encodeURIComponent(html));
      fs.writeFileSync(out,await window.webContents.printToPDF({pageSize:"A4",printBackground:true}),{flag:"wx"});
    }finally{window.destroy();}
  }finally{cleanup();}
}).then(()=>app.exit(0)).catch(e=>{process.stderr.write(e.message+"\n");app.exit(1);});
app.on("quit",()=>fs.rmSync(dir,{recursive:true,force:true}));

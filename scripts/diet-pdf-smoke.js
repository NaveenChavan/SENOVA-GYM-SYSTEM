// Launch with Electron. Only synthetic records inside a disposable profile are used.
const {app,BrowserWindow}=require("electron");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {previewAssets}=require("../backend/diet/catalog");
const {dietService,dietHtml}=require("../backend/diet/service");
const {makeTempDb,insertMember}=require("../tests/helpers");
const {runMigrations}=require("../backend/migrations");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"diet-pdf-profile-"));
app.setPath("userData",dir);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  const out=process.argv[2];
  if(!out || !out.endsWith(".pdf")) throw new Error("Choose a new PDF file path.");
  const a=previewAssets();
  const {db,cleanup}=makeTempDb();
  try{
    runMigrations(db);
    const member=insertMember(db,{name:"PDF review fixture"});
    const intake={age:30,cm:175,kg:70,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",mealTimes:["08:00","13:00","19:00"],allergies:[],exclude:[],screen:Object.fromEntries(require("../backend/diet/evidence").screenKeys(a.policy).map(k=>[k,"no"]))};
    const go=(op,x)=>dietService(db,a,op,{memberId:member.id,...x},"owner","2026-12-17");
    go("grant",{confirm:true,expectedConsentVersion:0,notice:"diet.v1"});
    go("start",{start:"2026-12-17",weeks:4,intake});
    go("generate",{revision:1,version:1,confirm:true});
    go("finalize",{revision:1,version:2,requestId:randomUUID(),confirm:true});
    const html=dietHtml(go("export",{revision:1,confirm:true,language:process.argv[3]??"en"}));
    const window=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,javascript:false}});
    try{
      await window.loadURL("data:text/html;charset=utf-8,"+encodeURIComponent(html));
      fs.writeFileSync(out,await window.webContents.printToPDF({pageSize:"A4",printBackground:true}),{flag:"wx"});
    }finally{window.destroy();}
  }finally{cleanup();}
}).then(()=>app.exit(0)).catch(e=>{process.stderr.write(e.message+"\n");app.exit(1);});
app.on("quit",()=>fs.rmSync(dir,{recursive:true,force:true}));

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {splitHandlers}=require("../scripts/check-ipc-guards");
const {createWriteGuard}=require("../backend/guard");
const {isWindowMainFrame}=require("../backend/attendance");
const src=fs.readFileSync(require.resolve("../main.js"),"utf8");
const blocks=splitHandlers(src).filter(b=>b.channel.startsWith("diet-"));
const requestCode=src.slice(src.indexOf("async function dietRequest("),src.indexOf('ipcMain.handle("diet-status"'));
const readOnlyOK=new Set(["diet-get-progress","diet-get-workspace","diet-get-revision","diet-find-catalog-items","diet-status","diet-export-pdf","diet-batch","diet-get-export-permission"]);
const ownerOnly=new Set(["diet-export-pdf","diet-add-supplement","diet-set-export-permission"]);
function harness(role,readOnly,extra={}){
  const frame={},webContents={mainFrame:frame},mainWindow={webContents,isDestroyed:()=>false};
  let calls=0,writes=0;
  const handlers={};
  const ctx=vm.createContext({mainWindow,roleRevision:1,dietProcessSession:"fixture",db:{open:true,prepare:()=>({run:()=>{},pluck:()=>({get:()=>"false"})}),transaction:fn=>Object.assign(fn,{immediate:fn})},restoringDatabase:false,erasingMember:false,LOCKED_MESSAGE:"Unlock",roleSession:{getRole:()=>role,getActor:()=>({role})},isWindowMainFrame,
    isReadOnly:()=>readOnly,staffDietExportEnabled:()=>false,guardWrite:createWriteGuard({getRole:()=>role,isReadOnly:()=>readOnly}),dietAssets:{policy:{}},localDateStr:()=>"2026-12-17",
    require:()=>({runRotation:async()=>[],regionalFoods:()=>[],batchRows:()=>[],recordPdfExport:()=>{},appendAudit:()=>{},requiresOverride:()=>false}),dietService:()=>{calls++;return {state:"draft",version:1,intake:{},language:"en",row:{plan_id:1,revision:1}};},dietHtml:()=>"",renderPdf:async()=>Buffer.from("pdf"),dialog:{showSaveDialog:async()=>({filePath:"fixture.pdf"})},app:{getPath:()=>"fixture"},
    writeDocumentExport:()=>{writes++;},ipcMain:{handle:(key,fn)=>handlers[key]=fn},...extra});
  vm.runInContext(requestCode,ctx);
  for(const {code} of blocks) vm.runInContext(code.slice(0,code.indexOf("\n});")+4),ctx);
  return {handlers,ctx,event:{sender:webContents,senderFrame:frame},calls:()=>calls,writes:()=>writes};
}
test("each diet IPC enforces role, effective license, and originating frame",async()=>{
  for(const role of [null,"staff","owner"])for(const ro of [false,true])for(const sender of ["main","child","kiosk"]){
    const h=harness(role,ro);
    const event=sender==="main"?h.event:sender==="child"?{...h.event,senderFrame:{}}:{sender:{},senderFrame:{}};
    for(const {channel} of blocks){
      const result=await h.handlers[channel](event,{revision:1,version:1,confirm:true,enabled:true,items:[{memberId:1,revision:1,version:1,requestId:"fixture"}]});
      const allowed=!!role && sender==="main" && (role==="owner"||!ownerOnly.has(channel)) && (!ro||readOnlyOK.has(channel));
      assert.equal(result.success,allowed,[channel,role,ro,sender].join("/"));
    }
  }
});
test("PDF publication rechecks after dialog and render",async()=>{
  for(const mode of ["cancel","erase","restore","relock","renderError","success"]){
    const h=harness("owner",false);
    h.ctx.dialog.showSaveDialog=async()=>mode==="cancel"?{canceled:true}:{filePath:"fixture.pdf"};
    h.ctx.renderPdf=async()=>{
      if(mode==="erase")h.ctx.dietService=()=>{throw Error("NOT_FOUND");};
      if(mode==="restore")h.ctx.db={open:true};
      if(mode==="relock")h.ctx.roleRevision++;
      if(mode==="renderError")throw Error("private details");
      return Buffer.from("pdf");
    };
    const reply=await h.handlers["diet-export-pdf"](h.event,{revision:1});
    assert.equal(reply.success,mode==="success",mode);
    assert.equal(h.writes(),mode==="success"?1:0,mode);
    assert.doesNotMatch(JSON.stringify(reply),/private details/);
  }
});

const {Worker,isMainThread,parentPort,workerData}=require("node:worker_threads");
const {rotateReview}=require("./engine");
if(!isMainThread){
  const {intake,policy,foods,start}=workerData;
  try{parentPort.postMessage({schedule:rotateReview(intake,policy,foods,start)});}
  catch(err){parentPort.postMessage({error:err.message});}
}
let pending=false;
async function runRotation(input){
  if(pending)throw new Error("BUSY");
  pending=true;
  let worker;
  try{
    worker=new Worker(__filename,{workerData:input,resourceLimits:{maxOldGenerationSizeMb:96}});
    return await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error("SEARCH_LIMIT")),12000);
      worker.once("message",reply=>{clearTimeout(timer);if(reply.error)reject(new Error(reply.error));else resolve(reply.schedule);});
      worker.once("error",()=>{clearTimeout(timer);reject(new Error("SEARCH_LIMIT"));});
      worker.once("exit",()=>{clearTimeout(timer);reject(new Error("SEARCH_LIMIT"));});
    });
  }finally{if(worker)await worker.terminate();pending=false;}
}
module.exports={runRotation};

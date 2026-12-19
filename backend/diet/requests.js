const {check} = require("./engine");
const fields={
  workspace:[], checkpoint:["payload"], review:["revision","version"], progress:[], "save-progress":["date","weight","waist","chest","hips","adherence","notes","strength","hunger","energy"], "add-label":["label","servingG","nutrients","diet","ingredients"], "add-recipe":["label","recipe","method","yieldG","servingG","servingLabel","cookMinutes","cookedBy","date","editId","slots"], "pick-supplement":["revision","name","label","dose","labelValues"], read:["revision"], catalog:["includeManual"], calculate:["intake"],
  grant:["expectedConsentVersion","notice","confirm"], withdraw:["expectedConsentVersion"],
  start:["start","weeks","intake","sourceRevision","fast"], save:["revision","version","schedule","intake","supplementSelections"],
  finalize:["revision","version","requestId","confirm"], generate:["revision","version","confirm","regenerate"],
  swaps:["revision","version","day","entry"], swap:["revision","version","day","entry","id","grams"],
  close:["revision","version"], export:["revision","version","confirm","language","translationOverride"],
  supplement:["label","ingredients","servingG","nutrients","confirm"],
};
function validateRequest(op,x){
  check(x && typeof x==="object" && !Array.isArray(x) && Object.hasOwn(fields,op));
  check(Object.keys(x).every(k=>k==="memberId" || fields[op].includes(k)));
  for(const key of ["revision","version","sourceRevision"]) if(x[key]!=null)check(Number.isSafeInteger(x[key]) && x[key]>0);
  for(const key of ["includeManual","confirm","regenerate"]) if(key in x)check(typeof x[key]==="boolean");
}
module.exports={validateRequest};

const {daysBetween,addDays}=require("../../shared/dates.js");
function regionalFoods(foods,region,on,validDays){
  return foods.map(f=>{
    const quotes=(f.prices||[]).filter(q=>q.region===region && q.on<=on && daysBetween(q.on,on)<=validDays)
      .sort((a,b)=>a.on<b.on?1:-1);
    return {...f,paisePer100:quotes[0]?.paisePer100??null};
  });
}
function validPrices(rows){
  return Array.isArray(rows)&&rows.every(q=>typeof q.region==="string" && /^[a-z0-9._-]{1,64}$/.test(q.region)
    && typeof q.on==="string" && /^20\d\d-\d\d-\d\d$/.test(q.on) && addDays(q.on,0)===q.on
    && q.currency==="INR" && typeof q.source==="string" && q.source.trim()
    && Number.isSafeInteger(q.paisePer100)&&q.paisePer100>=0);
}
module.exports={regionalFoods,validPrices};

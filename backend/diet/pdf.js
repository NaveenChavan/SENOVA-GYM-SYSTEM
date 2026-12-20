const {addDays}=require("../../shared/dates");
const {escapeHtml:h}=require("../../shared/html");
const {text}=require("./translations");
const fs=require("node:fs");
const path=require("node:path");
const {whyHtml}=require("./evidence");
const disclaimer="General diet guidance, not medical advice. If you have a medical condition, consult your doctor.";
function dietHtml({member,row,schedule,calculated,language="en"}) {
  if(calculated.proteinGap?.hasGap)throw Error("PROTEIN_GAP");
  const hindi=language==="hi";
  const keys={"Diet plan":"title","Next review":"nextReview","Meal":"meals","protein":"protein","Training":"training","Rest":"rest","Fibre":"fibre","Week":"week","Estimated portions and nutrients":"household","Day":"day","Meal / weighed portion":"household","Day totals":"totals","Shopping list":"shopping","Total planned edible portions. Prepared and raw weights are distinct.":"household","trainer-entered":"trainerEntered","Your nutrition plan":"title","Supplements":"supplements"};
  const t=(en,hi)=>h(keys[en]?text(language,keys[en]):hindi?hi:en);
  const localDisclaimer=h(text(language,"disclaimer"));
  const title=t("Diet plan","आहार योजना")+" · "+h(member)+" · "+h(row.revision);
  const subtitle=t("Next review","अगली समीक्षा")+" "+h(row.review_on);
  const weeks=[];
  for(let start=0;start<schedule.length;start+=7){
    const rows=schedule.slice(start,start+7).map((day,index)=>{
      const d=start+index, sums=calculated.totals?.[d]??[0,0,0,0,0];
      const entries=day.map((entry,j)=>{
        const slot=entry.slot??j, time=calculated.flexibleTimes?t("Meal","भोजन")+" "+(slot+1):calculated.mealTimes?.[slot]??String(slot+1);
        const protein=calculated.mealDetails?.[d]?.entries?.[j]?.[1];
        const portion=calculated.standardPortions?.[entry.id];
        const recipe=calculated.recipeComponents?.[entry.id];
        if(portion?.unit==="plate"&&recipe){
          // The named components are the regional meal, with edible gram
          // amounts. Avoid printing the same long plate title twice.
          const components=recipe.parts.map(part=>h(part.displayLabel??part.label)+" "+Math.round(part.purchasedG*entry.grams/recipe.yieldG)+" g").join(" · ");
          return '<div class="regional-meal"><b>'+h(time)+'</b> '+components+(protein==null?"":" · P "+protein.toFixed(1)+" g")+'</div>';
        }
        return '<div><b>'+h(time)+'</b> '+h(calculated.standardPortions?.[entry.id]?text(language,"dish."+entry.id):calculated.labels?.[entry.id]??entry.id)+' · '+(calculated.standardPortions?.[entry.id]?h((entry.grams/calculated.standardPortions[entry.id].grams).toFixed(2))+" "+h(text(language,portion?.unit==="plate"?"plate":"katori"))+" · "+h(text(language,"standard")):h(entry.grams)+" g")+(protein==null?'':' · '+protein.toFixed(1)+' g '+t("protein","प्रोटीन"))+'</div>';
      }).join("");
      return '<tr><td class="date">'+h(addDays(row.start_on,d))+'<br><small>'+t(calculated.mealDetails?.[d]?.target?.training?"Training":"Rest",calculated.mealDetails?.[d]?.target?.training?"प्रशिक्षण":"आराम")+'</small></td><td>'+entries+'</td><td><strong>'+Math.round(sums[0])+' kcal</strong><br>P '+sums[1].toFixed(1)+' g<br>C '+sums[2].toFixed(1)+' g<br>F '+sums[3].toFixed(1)+' g<br>'+t("Fibre","फाइबर")+' '+sums[4].toFixed(1)+' g'+((calculated.days?.[d]?.fibreReview||calculated.days?.[d]?.fibreBelowGuide)?'<br><small>'+h(text(language,"fibreReviewShort"))+'</small>':'')+'</td></tr>';
    }).join("");
    weeks.push('<section class="week-table"><header>'+title+' · '+subtitle+'</header><h1>'+t("Week","सप्ताह")+' '+(start/7+1)+'</h1><p>'+t("Estimated portions and nutrients","अनुमानित मात्रा और पोषक तत्व")+'</p><table><thead><tr><th>'+t("Day","दिन")+'</th><th>'+t("Meal / weighed portion","भोजन / तौली गई मात्रा")+'</th><th>'+t("Day totals","दैनिक कुल")+'</th></tr></thead><tbody>'+rows+'</tbody></table></section>');
  }
  const shopping=calculated.shopping??Object.entries(schedule.flat().reduce((acc,e)=>{acc[e.id]=(acc[e.id]??0)+e.grams;return acc;},{})).map(([id,grams])=>({label:calculated.labels?.[id]??id,grams}));
  const list='<section><header>'+title+'</header><h1>'+t("Shopping list","खरीदारी सूची")+'</h1><p>'+t("Total planned edible portions. Prepared and raw weights are distinct.","योजना की कुल खाद्य मात्रा। कच्चे और पके वजन अलग हैं।")+'</p><table><tbody>'+shopping.map(item=>'<tr><td>'+h(item.label)+'</td><td>'+h(Math.round(item.grams*100)/100)+' g</td></tr>').join("")+'</tbody></table>';
  const selected=(calculated.selectedSupplements??[]).map(s=>"<li>"+h(text(language,"supp."+s.id))+(s.name?" · "+h(s.name):"")+(s.instructions?" · "+h(s.instructions):"")+"</li>").join("");
  const supplements=selected+(calculated.supplements??[]).map(s=>'<li>'+h(s.name)+' · '+h(s.label)+' · '+h(s.dose)+(s.labelValues?' · '+h(s.labelValues):'')+' ('+t("trainer-entered","ट्रेनर द्वारा दर्ज")+')</li>').join("");
  const why=whyHtml(calculated,language).replace("<section>","<section><header>"+title+"</header>");
  const fontPath=path.join(__dirname,"../../public/fonts/diet",language==="kn"?"NotoSansKannada-Regular.ttf":"NotoSansDevanagari-Regular.ttf");
  const embedded=language==="en"?"":"@font-face{font-family:DietScript;src:url(data:font/ttf;base64,"+fs.readFileSync(fontPath).toString("base64")+") format('truetype')}";
  return '<!doctype html><html lang="'+language+'"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src data:"><style>'+embedded+'@page{size:A4;margin:12mm}body{font:10pt/1.35 DietScript,"Nirmala UI",Arial,sans-serif;color:#233d36}section+section{break-before:page}header{font-size:9pt;color:#53675d;border-bottom:1px solid #afc1b5;padding-bottom:6px}h1{font-size:24pt;margin:8px 0}h2{font-size:15pt}p{margin:5px 0}table{border-collapse:collapse;width:100%}th{text-align:left;background:#eaf0e9}td,th{padding:4px 6px;border-bottom:1px solid #d9e5dc;vertical-align:top}td.date{width:18%;white-space:nowrap}td:last-child{width:22%;white-space:nowrap}tr{break-inside:avoid}footer{font-size:9pt;margin-top:12px}small{color:#53675d}.regional-meal{font-size:9pt;line-height:1.25;margin:0 0 3px}.week-table td.date{width:16%}.week-table td:last-child{width:20%}</style></head><body><section><header>'+title+'</header><h1>'+t("Your nutrition plan","आपकी आहार योजना")+'</h1><p>'+h(row.state)+' · '+subtitle+'</p><p>'+ (calculated.why?.generalGuidance?h(text(language,"ownerReviewedGuidance")):calculated.why?.generalCandidate?h(text(language,"regionalPreview")):calculated.why?.approved?(language==="en"?"research-informed, dietitian-approved":h(text(language,"approved"))):h(text(language,"pending")))+'</p><p>'+h(disclaimer)+'</p>'+(language!=="en"?'<p>'+localDisclaimer+'</p>':'')+'<p>'+h(text(language,"household"))+'</p>'+(calculated.why?.generalCandidate?'<p>'+h(text(language,"sourceEstimate"))+'</p>':'')+(supplements?'<h2>'+t("Supplements","पूरक")+'</h2><ul>'+supplements+'</ul>':'')+'</section>'+why+weeks.join("")+list+'</section></body></html>';
}
module.exports={dietHtml};

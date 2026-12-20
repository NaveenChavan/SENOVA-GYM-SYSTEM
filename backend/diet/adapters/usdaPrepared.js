const {check}=require("../engine");
const metrics=[1008,1003,1005,1004,1079];
const keys=["milk","egg","soy","peanut","tree_nut","wheat"];

function base(f,spec,portion,kind,version){
  check(f.description===spec.expectedDescription,"SOURCE_MISMATCH");
  check(Number.isSafeInteger(portion.grams)&&portion.grams>0&&portion.grams===spec.portionGrams,"SOURCE_MISMATCH");
  const per100=metrics.map(id=>{
    const row=f.foodNutrients?.find(n=>n.nutrient?.id===id);
    check(row&&Number.isFinite(row.amount)&&row.amount>=0&&row.nutrient.unitName?.toUpperCase()===(id===1008?"KCAL":"G"),"CATALOG_UNAVAILABLE");
    return row.amount;
  });
  // Reject obviously incoherent labels. Rounded label energy is still retained.
  check(per100[0]>0&&per100[1]+per100[2]+per100[3]<=103&&per100[4]<=per100[2]+1,"SOURCE_MISMATCH");
  check(typeof spec.sourceNote==="string"&&spec.sourceNote.trim()&&["raw","cooked"].includes(spec.basis??"cooked"),"SOURCE_MISMATCH");
  return {
    id:"fdc-"+f.fdcId,label:f.description,source:"USDA FoodData Central",sourceVersion:version,license:"CC0-1.0",basis:spec.basis??"cooked",diet:spec.diet,
    ingredients:["fdc-"+f.fdcId],allergens:Object.fromEntries(keys.map(k=>[k,spec.allergens?.[k]??"unknown"])),
    servingG:portion.grams,servingLabel:portion.description,sourcePortion:portion,portionsG:[portion.grams],slots:spec.slots,
    manualOnly:spec.manualOnly===true,referenceOnly:spec.manualOnly===true,ingredientOnly:spec.ingredientOnly===true,per100,
    provenance:{kind,recordId:String(f.fdcId),description:f.description,nutrientIds:metrics,sourcePortion:portion,sourceUrl:"https://fdc.nal.usda.gov/food-details/"+f.fdcId+"/nutrients",releaseUrl:"https://fdc.nal.usda.gov/download-datasets/",sourceNote:spec.sourceNote}
  };
}
function fnddsAdapter(document,selection){
  check(Array.isArray(document.SurveyFoods)&&Array.isArray(selection),"CATALOG_UNAVAILABLE");
  return selection.map(spec=>{
    const f=document.SurveyFoods.find(record=>record.fdcId===spec.fdcId);
    check(f&&f.dataType==="Survey (FNDDS)"&&String(f.foodCode)===String(spec.foodCode)&&Array.isArray(f.inputFoods)&&f.inputFoods.length,"SOURCE_MISMATCH");
    const portion=f.foodPortions?.find(row=>row.portionDescription===spec.portionDescription&&row.gramWeight===spec.portionGrams);
    check(portion,"SOURCE_MISMATCH");
    const row=base(f,spec,{description:portion.portionDescription,grams:portion.gramWeight,id:portion.id},"USDA FNDDS","fndds-2021-2023");
    row.provenance.foodCode=String(f.foodCode);
    row.provenance.inputFoods=f.inputFoods.map(input=>({code:String(input.ingredientCode),description:input.ingredientDescription,grams:input.ingredientWeight}));
    return row;
  });
}
function brandedAdapter(document,selection){
  check(Array.isArray(document.BrandedFoods)&&Array.isArray(selection),"CATALOG_UNAVAILABLE");
  return selection.map(spec=>{
    const f=document.BrandedFoods.find(record=>record.fdcId===spec.fdcId);
    check(f&&f.dataType==="Branded"&&f.brandOwner===spec.brandOwner&&f.servingSizeUnit?.toUpperCase()==="G"&&Number.isFinite(f.servingSize)&&typeof f.ingredients==="string"&&f.ingredients.trim(),"SOURCE_MISMATCH");
    check(String(f.gtinUpc??"")===String(spec.gtinUpc??""),"SOURCE_MISMATCH");
    const portion={description:f.householdServingFullText?.trim()||"Label serving",grams:f.servingSize};
    const row=base(f,spec,portion,"USDA Branded label","branded-2026-10");
    Object.assign(row.provenance,{brandOwner:f.brandOwner,brandName:f.brandName??null,gtinUpc:String(f.gtinUpc??""),marketCountry:f.marketCountry??null,publicationDate:f.publicationDate??null,ingredientsText:f.ingredients});
    return row;
  });
}
module.exports={fnddsAdapter,brandedAdapter};

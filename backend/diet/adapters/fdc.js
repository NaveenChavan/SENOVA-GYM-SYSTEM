const {check}=require("../engine");
const metrics=[1008,1003,1005,1004,1079];
function fdcAdapter(document,selection) {
  const foods=document.SRLegacyFoods;
  check(Array.isArray(foods)&&Array.isArray(selection),"CATALOG_UNAVAILABLE");
  return selection.map(spec=>{
    const f=foods.find(row=>row.fdcId===spec.fdcId);
    check(f&&Array.isArray(f.foodNutrients),"CATALOG_UNAVAILABLE");
    check(spec.expectedDescription===f.description,"SOURCE_MISMATCH");
    const per100=metrics.map(id=>{
      const nutrient=f.foodNutrients.find(n=>n.nutrient?.id===id);
      check(nutrient&&Number.isFinite(nutrient.amount)&&nutrient.amount>=0&&nutrient.nutrient.unitName.toUpperCase()===(id===1008?"KCAL":"G"),"CATALOG_UNAVAILABLE");
      return nutrient.amount;
    });
    return {id:"fdc-"+f.fdcId,label:f.description,basis:spec.basis,diet:spec.diet,ingredients:["fdc-"+f.fdcId],allergens:spec.allergens??{},servingG:spec.servingG,portionsG:spec.portionsG,slots:spec.slots,ingredientOnly:spec.ingredientOnly,oil:spec.oil,source:"USDA FoodData Central",sourceVersion:"sr-legacy-2018-04",license:"CC0-1.0",per100,provenance:{kind:"USDA SR Legacy",recordId:String(f.fdcId),description:f.description,nutrientIds:metrics,sourceUrl:"https://fdc.nal.usda.gov/food-details/"+f.fdcId+"/nutrients",releaseUrl:"https://fdc.nal.usda.gov/download-datasets/"}};
  });
}
module.exports={fdcAdapter};

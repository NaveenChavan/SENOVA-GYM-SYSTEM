const test=require("node:test");
const assert=require("node:assert/strict");
const {fdcAdapter}=require("../backend/diet/adapters/fdc");
const {compileCatalog}=require("../backend/diet/catalog");
const {rotate,validate}=require("../backend/diet/engine");
const {screenKeys}=require("../backend/diet/evidence");
const policy=require("../backend/diet/policy.json");
const {buildMeasuredRecipe}=require("../backend/diet/measuredRecipes");
const source=require("../backend/diet/seeds/fdc-indian-seed.json");
test("USDA selection verifies the exact source description and source family before import",()=>{
  const nutrients=[1008,1003,1005,1004,1079].map(id=>({nutrient:{id,unitName:id===1008?"KCAL":"G"},amount:1}));
  const row={fdcId:1,description:"Wheat flour, whole-grain",foodNutrients:nutrients};
  const selection={fdcId:1,expectedDescription:row.description,basis:"raw",diet:"vegan",servingG:100};
  assert.equal(fdcAdapter({SRLegacyFoods:[row]},[selection])[0].label,row.description);
  assert.throws(()=>fdcAdapter({SRLegacyFoods:[row]},[{...selection,expectedDescription:"Atta"}]),/SOURCE_MISMATCH/);
  assert.throws(()=>fdcAdapter({FoundationFoods:[row]},[selection]));
});
test("measured recipe requires actual cooked yield, portion, source IDs and retention",()=>{
  const foods=compileCatalog(source);
  const input={label:"Measured fixture",method:"Measured cooking",cookedBy:"Fixture Owner",date:"2026-12-17",yieldG:100,servingLabel:"katori",servingG:75,recipe:[{id:"fdc-172420",basis:"raw",purchasedG:100,oilG:0,edibleFraction:1,retention:[1,1,1,1,1]}]};
  const result=buildMeasuredRecipe(input,foods);
  assert.equal(result.provenance.kind,"Owner measured");
  assert.equal(result.yieldG,100);
  assert.throws(()=>buildMeasuredRecipe({...input,yieldG:null},foods),/yield/i);
  assert.throws(()=>buildMeasuredRecipe({...input,yieldG:150},foods),/yield/i);
  assert.throws(()=>buildMeasuredRecipe({...input,recipe:[{...input.recipe[0],id:"paneer"}]},foods),/source/i);
});
test("per-slot pools enforce a three-day repeat window when there are enough entries",()=>{
  const i={age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegan",allergies:[],exclude:[],screen:Object.fromEntries(screenKeys(policy).map(k=>[k,"no"])),mealTimes:["08:00","13:00","19:00"]};
  const rows=Array.from({length:9},(_,j)=>({id:"meal-"+j,slots:[j<3?"breakfast":j<6?"lunch":"dinner"],diet:"vegan",ingredients:[],allergens:{},servingG:250,per100:[260,13,34,8,4]}));
  rows.push({...rows[0],id:"unknown",recipe:[{}],yieldG:null});
  const plan=rotate(i,policy,rows,"2026-12-17");
  validate(plan,i,policy,rows,true);
  for(let d=0;d<28;d++)for(let slot=0;slot<3;slot++){
    assert.equal(Math.floor(Number(plan[d][slot].id.split("-")[1])/3),slot);
    for(let k=Math.max(0,d-2);k<d;k++) assert.notEqual(plan[d][slot].id,plan[k][slot].id);
  }
  assert.deepEqual(plan,rotate(i,policy,[...rows].reverse(),"2026-12-17"));
});
test("catalog warnings distinguish missing recipe yield and insufficient slot variety",()=>{
  const {generationReason,targets}=require("../backend/diet/engine");
  assert.match(generationReason({recipe:[{}],yieldG:null}),/yield/);
  const i={age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegan",allergies:[],exclude:[],screen:Object.fromEntries(screenKeys(policy).map(k=>[k,"no"])),mealTimes:["08:00"]};
  const t=targets(i,policy),f={id:"meal",slots:["breakfast"],diet:"vegan",ingredients:[],allergens:{},servingG:100,per100:[t.kcal,(t.protein[0]+t.protein[1])/2,50,t.kcal*.3/9,10]};
  assert.throws(()=>rotate(i,policy,[f],"2026-12-17"),/CATALOG_TOO_SMALL/);
});
test("measurement CSV requires complete batch data and retains exact computed values",()=>{
  const {importMeasured}=require("../scripts/import-measured-recipes");
  const {columns,csvRow,dishes}=require("../scripts/export-measurement-sheet");
  assert.equal(dishes.length,60);
  const row=["Fixture dal","fdc-172420",100,"",100,"katori",75,"Fixture Owner","2026-12-17","raw","",1,1,1,1,1,1,"Measured cooking","lunch;dinner"];
  const csv=r=>[csvRow(columns),csvRow(r)].join("\n");
  const result=importMeasured(csv(row),source);
  const compiled=compileCatalog(result).at(-1);
  assert.deepEqual(compiled.exactPer100,result.rows.at(-1).exactPer100);
  assert.equal(compiled.provenance.kind,"Owner measured");
  assert.throws(()=>importMeasured(csv(["Incomplete",...Array(columns.length-1).fill("")]),source),/MEASUREMENT/);
  const invalid=[...row];invalid[3]=200;invalid[2]="";assert.throws(()=>importMeasured(csv(invalid),source),/OIL/);
});

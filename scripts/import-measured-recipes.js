const fs=require("node:fs");
const {columns}=require("./export-measurement-sheet");
const {compileCatalog}=require("../backend/diet/catalog");
const {buildMeasuredRecipe}=require("../backend/diet/measuredRecipes");
function parseCsv(text){
  const rows=[];let row=[],field="",quoted=false,closed=false;
  for(let j=0;j<text.length;j++){
    const c=text[j];
    if(quoted){
      if(c==='"'&&text[j+1]==='"'){field+='"';j++;}
      else if(c==='"'){quoted=false;closed=true;}
      else field+=c;
    }else if(c==='"'&&!field&&!closed)quoted=true;
    else if(c===","||c==="\n"){
      row.push(field);field="";closed=false;
      if(c==="\n"){rows.push(row);row=[];}
    }else if(c==="\r"&&text[j+1]==="\n")continue;
    else if(c==='"'||closed)throw Error("Invalid CSV quoting");
    else field+=c;
  }
  if(quoted)throw Error("Unclosed CSV field");
  if(row.length||field||closed){row.push(field);rows.push(row);}
  return rows;
}
const number=v=>v.trim()===""?null:Number(v);
function importMeasured(text,catalog){
  const [header,...rows]=parseCsv(text.replace(/^\uFEFF/,""));
  if(JSON.stringify(header)!==JSON.stringify(columns))throw Error("Measurement CSV headers do not match template");
  const foods=compileCatalog(catalog),groups=new Map();
  for(const [j,row] of rows.entries()){
    if(row.every(v=>!v.trim()))continue;
    if(row.length!==columns.length||!row[0].trim())throw Error("CSV row "+(j+2)+": missing dish or columns");
    const [label,id,raw,oil,yieldG,servingLabel,servingG,cookedBy,date,basis,prepared,edible,...rest]=row.map(v=>v.trim());
    const metadata={label,yieldG:number(yieldG),servingLabel,servingG:number(servingG),cookedBy,date,method:rest[5],slots:rest[6]?rest[6].split(";").map(v=>v.trim()):null};
    const group=groups.get(label)??{...metadata,recipe:[]};
    if(Object.entries(metadata).some(([k,v])=>JSON.stringify(group[k])!==JSON.stringify(v)))throw Error(label+": inconsistent batch measurements across rows");
    if(raw&&prepared||basis==="raw"&&prepared||basis==="cooked"&&raw)throw Error(label+": wrong weight column for preparation basis");
    group.recipe.push({id,basis,purchasedG:number(raw||prepared),oilG:number(oil),edibleFraction:number(edible),retention:rest.slice(0,5).map(number)});
    groups.set(label,group);
  }
  if(!groups.size)throw Error("No measured recipes supplied");
  const measured=[...groups.values()].map(group=>{
    try{return buildMeasuredRecipe(group,foods);}catch(err){throw Error(group.label+": "+err.message);}
  });
  const result={version:"fdc-measured-candidate-v1",rows:[...catalog.rows,...measured]};
  compileCatalog(result);
  return result;
}
if(require.main===module){
  const [input,output,catalogPath]=process.argv.slice(2);
  if(!input||!output)throw Error("Expected filled CSV, output JSON, optional catalog JSON");
  const catalog=catalogPath?JSON.parse(fs.readFileSync(catalogPath,"utf8")):require("../backend/diet/seeds/fdc-indian-seed.json");
  fs.writeFileSync(output,JSON.stringify(importMeasured(fs.readFileSync(input,"utf8"),catalog),null,2)+"\n",{flag:"wx"});
}
module.exports={importMeasured,parseCsv};

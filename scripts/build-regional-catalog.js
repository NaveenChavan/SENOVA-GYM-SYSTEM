// Canonical offline build over the exact, selected CC0 USDA records.
const fs=require("node:fs");
const {importRows}=require("../backend/diet/adapters");
const {compileCatalog}=require("../backend/diet/catalog");
const {check,hash}=require("../backend/diet/engine");
const {buildStandardRecipes}=require("./build-standard-recipes");
const base=require("../backend/diet/seeds/standard-catalog.json");
const sources=require("../backend/diet/seeds/regional-source-records.json");
const selection=require("../backend/diet/seeds/regional-selection.json");
const spec=require("../backend/diet/seeds/regional-plates.json");

function buildRegionalCatalog(){
  check(hash(base.rows)===base.manifest.contentHash&&hash(sources.sourceReleases)===hash(selection.sourceReleases),"SOURCE_MISMATCH");
  const srPortions=new Map(sources.SRLegacyPortions.map(row=>[row.fdcId,row]));
  const importedSr=importRows("fdc-sr-legacy",sources,selection.srLegacyFoods).map(row=>({...row,provenance:{...row.provenance,sourceNote:selection.srLegacyFoods.find(spec=>spec.fdcId===Number(row.provenance.recordId)).sourceNote}}));
  const oldRows=[...base.rows,...importedSr].map(row=>{
    const record=row.provenance?.kind==="USDA SR Legacy"?srPortions.get(Number(row.provenance.recordId)):null;
    if(!record)return row;
    check(record.description===row.label&&record.portion.amount>0&&record.portion.gramWeight>0,"SOURCE_MISMATCH");
    const portion={description:record.portion.amount+" "+record.portion.modifier,grams:record.portion.gramWeight,id:record.portion.id};
    return {...row,sourcePortion:portion,provenance:{...row.provenance,sourcePortion:portion}};
  });
  const rows=[...oldRows,...importRows("fdc-fndds-2021-2023",sources,selection.survey),...importRows("fdc-branded-2026-10",sources,selection.branded)];
  const namedRows=rows.map(row=>({...row,...(selection.displayNames[row.provenance?.recordId]?{displayLabel:selection.displayNames[row.provenance.recordId]}:{})}));
  const result=buildStandardRecipes({version:base.version,release:base.release,rows:namedRows},spec);
  result.sourceReleases=selection.sourceReleases;
  result.manifest.sourceRecordsHash=hash(sources);
  result.manifest.selectionHash=hash(selection);
  compileCatalog(result);
  return result;
}
if(require.main===module){
  const output=process.argv[2];
  if(!output)throw Error("Expected new output path");
  fs.writeFileSync(output,JSON.stringify(buildRegionalCatalog(),null,2)+"\n",{flag:"wx"});
}
module.exports={buildRegionalCatalog};

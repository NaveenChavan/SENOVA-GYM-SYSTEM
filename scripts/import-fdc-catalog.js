// Offline importer. Download the official SR Legacy JSON separately.
const fs=require("node:fs");
const {importRows}=require("../backend/diet/adapters");
const {compileCatalog}=require("../backend/diet/catalog");
const [input,selectionPath,output]=process.argv.slice(2);
if(!input||!selectionPath||!output)throw Error("Expected official FDC JSON, selection manifest, output path");
const selection=JSON.parse(fs.readFileSync(selectionPath,"utf8"));
const rows=importRows("fdc-sr-legacy",JSON.parse(fs.readFileSync(input,"utf8")),selection.foods);
const catalog={version:selection.version,release:selection.release,rows:[...rows,...(selection.recipes??[])]};
compileCatalog(catalog);
fs.writeFileSync(output,JSON.stringify(catalog,null,2)+"\n",{flag:"wx"});

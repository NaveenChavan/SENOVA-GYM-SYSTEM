// Offline release preparation. Input is a normalized, rights-reviewed source adapter output.
const fs=require("node:fs");
const {compileCatalog}=require("../backend/diet/catalog");
const {hash}=require("../backend/diet/engine");
const [input,output,approver,date]=process.argv.slice(2);
if(!input || !output || !approver?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Expected input output approver YYYY-MM-DD");
const content=JSON.parse(fs.readFileSync(input,"utf8"));
compileCatalog(content);
const bundle={content,approval:{approver,date,hash:hash(content)}};
fs.writeFileSync(output,JSON.stringify(bundle,null,2),{flag:"wx"});
process.stdout.write(hash(bundle)+"\n");

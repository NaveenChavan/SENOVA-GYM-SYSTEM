const languages={en:require("../../shared/diet-locales/en.json"),hi:require("../../shared/diet-locales/hi.json"),kn:require("../../shared/diet-locales/kn.json")};
const pdfKeys=require("../../shared/diet-locales/pdf-keys.json");
const regionalPdfKeys=require("../../shared/diet-locales/regional-pdf-keys.json");
function text(lang,key){return languages[lang]?.[key]?.text??languages.en[key]?.text??key;}
function requiresOverride(lang,calculated){
  if(lang==="en")return false;
  const dynamic=[...Object.keys(calculated?.standardPortions??{}).map(id=>"dish."+id),...(calculated?.selectedSupplements??[]).map(item=>"supp."+item.id)];
  return [...pdfKeys,...(calculated?.why?.generalCandidate?regionalPdfKeys:[]),...dynamic].some(key=>languages[lang]?.[key]?.review_status!=="reviewed");
}
module.exports={text,requiresOverride,languages};

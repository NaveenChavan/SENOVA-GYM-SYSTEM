const {check}=require("../engine");
const adapters={"fdc-sr-legacy":require("./fdc").fdcAdapter,"normalized":document=>document.rows};
function importRows(format,document,selection){
  check(Object.hasOwn(adapters,format),"CATALOG_UNAVAILABLE");
  return adapters[format](document,selection);
}
module.exports={importRows};

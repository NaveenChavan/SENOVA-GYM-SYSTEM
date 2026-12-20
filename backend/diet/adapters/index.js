const {check}=require("../engine");
const adapters={"fdc-sr-legacy":require("./fdc").fdcAdapter,"fdc-fndds-2021-2023":require("./usdaPrepared").fnddsAdapter,"fdc-branded-2026-10":require("./usdaPrepared").brandedAdapter,"normalized":document=>document.rows};
function importRows(format,document,selection){
  check(Object.hasOwn(adapters,format),"CATALOG_UNAVAILABLE");
  return adapters[format](document,selection);
}
module.exports={importRows};

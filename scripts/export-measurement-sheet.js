const fs=require("node:fs");
const dishes=[
  "Roti","Plain paratha","Aloo paratha","Methi paratha","Besan chilla","Moong chilla","Cooked rice","Jeera rice","Dal tadka","Dal fry","Moong dal","Masoor dal","Toor dal","Sambar","Rasam","Rajma","Chole","Kala chana curry","Lobia curry","Moong khichdi","Vegetable khichdi","Poha","Upma","Idli","Dosa","Uttapam","Pesarattu","Paneer sabzi","Palak paneer","Paneer bhurji","Mixed vegetable sabzi","Aloo gobi","Bhindi sabzi","Lauki sabzi","Karela sabzi","Baingan bharta","Cabbage sabzi","Green beans sabzi","Matar curry","Soy chunks curry","Tofu stir fry","Egg bhurji","Omelette","Egg curry","Boiled egg","Curd","Buttermilk","Sprouts salad","Cooked sprouts","Oats porridge","Vegetable oats","Dalia","Ragi porridge","Bajra roti","Jowar roti","Lemon rice","Curd rice","Vegetable pulao","Peanut chutney","Coconut chutney"
];
const columns=["dish","ingredient","raw grams","oil/ghee grams","total cooked grams","serving name","serving grams","cooked by","date","basis","prepared grams","edible fraction","retention kcal","retention protein","retention carbohydrate","retention fat","retention fibre","method","meal slots"];
const csvRow=values=>values.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(",");
if(require.main===module){
  const [output]=process.argv.slice(2);
  if(!output)throw Error("Expected output CSV path");
  fs.writeFileSync(output,[csvRow(columns),...dishes.map(d=>csvRow([d,...Array(columns.length-1).fill("")]))].join("\n")+"\n",{flag:"wx"});
}
module.exports={columns,dishes,csvRow};

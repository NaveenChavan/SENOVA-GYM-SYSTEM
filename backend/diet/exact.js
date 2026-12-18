// Exact rational arithmetic over decimal inputs; serialization is for display only.
function gcd(a,b){a=a<0n?-a:a;while(b){[a,b]=[b,a%b];}return a||1n;}
function fraction(n,d=1n){if(d===0n)throw Error("INVALID_INPUT");if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return [n/g,d/g];}
function q(value){
  if(Array.isArray(value))return fraction(BigInt(value[0]),BigInt(value[1]));
  if(!Number.isFinite(value))throw Error("INVALID_INPUT");
  const [mantissa,exponent="0"]=String(value).toLowerCase().split("e");
  const [whole,decimal=""]=mantissa.split(".");
  const n=BigInt(whole+decimal),scale=decimal.length-Number(exponent);
  return scale>=0?fraction(n,10n**BigInt(scale)):fraction(n*10n**BigInt(-scale));
}
const add=(a,b)=>fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
const sub=(a,b)=>add(a,[-b[0],b[1]]);
const mul=(a,b)=>fraction(a[0]*b[0],a[1]*b[1]);
const div=(a,b)=>fraction(a[0]*b[1],a[1]*b[0]);
const cmp=(a,b)=>{const v=a[0]*b[1]-b[0]*a[1];return v<0n?-1:v>0n?1:0;};
const min=(...xs)=>xs.reduce((a,b)=>cmp(a,b)<=0?a:b);
const max=(...xs)=>xs.reduce((a,b)=>cmp(a,b)>=0?a:b);
const number=a=>Number(a[0])/Number(a[1]);
const serialize=a=>a.map(String);
const within=(v,[lo,hi])=>cmp(v,lo)>=0&&cmp(v,hi)<=0;
module.exports={q,add,sub,mul,div,cmp,min,max,number,serialize,within};

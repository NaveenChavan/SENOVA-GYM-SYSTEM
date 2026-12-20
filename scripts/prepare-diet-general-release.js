// Offline release preparation. This command does not enable the product.
const fs=require("node:fs");
const path=require("node:path");
const policy=require("../backend/diet/policy-general-candidate.json");
const catalog=require("../backend/diet/seeds/regional-catalog.json");
const {hash,check}=require("../backend/diet/engine");
const {compileCatalog,releasePolicyAccepted,approved}=require("../backend/diet/catalog");

function reviewRelease(){
  return {policyDigest:hash(policy),catalogDigest:hash(catalog),reviewMode:policy.reviewMode,records:catalog.rows.length,policyStatus:policy.status};
}
function prepareRelease({owner,date,policyDigest,catalogDigest,confirm}){
  const review=reviewRelease();
  check(confirm===true&&typeof owner==="string"&&owner.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(date),"OWNER_REVIEW_REQUIRED");
  check(policyDigest===review.policyDigest&&catalogDigest===review.catalogDigest,"SOURCE_MISMATCH");
  const wrap=content=>({content,approval:{kind:"owner-general-guidance",approver:owner.trim(),date,hash:hash(content)}});
  const policyBundle=wrap({...policy,status:"owner-reviewed general guidance"});
  const catalogBundle=wrap({...catalog,reviewStatus:"owner-reviewed",manifest:{...catalog.manifest,items:catalog.manifest.items.map(item=>({...item,reviewStatus:"owner-reviewed"}))}});
  compileCatalog(catalogBundle.content);
  const release={enabled:false,policyDigest:hash(policyBundle),catalogDigest:hash(catalogBundle)};
  check(releasePolicyAccepted(policyBundle,release.policyDigest)&&approved(catalogBundle,release.catalogDigest),"SOURCE_MISMATCH");
  return {policyBundle,catalogBundle,release};
}
if(require.main===module){
  const [command,owner,date,policyDigest,catalogDigest,output,confirm]=process.argv.slice(2);
  if(command==="--review")console.log(JSON.stringify(reviewRelease(),null,2));
  else if(command==="--record"&&output&&confirm==="--confirm-general-guidance"){
    const result=prepareRelease({owner,date,policyDigest,catalogDigest,confirm:true});
    fs.mkdirSync(output);
    for(const [name,data] of [["approved-policy.json",result.policyBundle],["approved-catalog.json",result.catalogBundle],["release.json",result.release]])
      fs.writeFileSync(path.join(output,name),JSON.stringify(data,null,2)+"\n",{flag:"wx"});
    console.log("Recorded Owner-reviewed bundles; output release remains disabled.");
  }else throw Error("Use --review or --record NAME YYYY-MM-DD POLICY_HASH CATALOG_HASH NEW_DIRECTORY --confirm-general-guidance");
}
module.exports={reviewRelease,prepareRelease};

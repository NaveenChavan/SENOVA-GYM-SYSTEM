const { escapeHtml } = require("../../shared/html");
const citations = {
  "E-002": "Morton et al. (2018)",
  "E-005": "Murphy & Koehler (2022)",
  "E-007": "Garthe et al. (2011)",
  "E-008": "Purcell et al. (2014)",
  "E-001": "Aragon et al. (2017)",
  "E-012": "Hall et al. (2011)",
  "E-013": "Jäger et al. (2017)",
  "E-014": "Helms et al. (2014)",
  "E-022": "Frankenfield et al. (2005)",
  "E-024": "Mifflin et al. (1990)",
  "E-029": "National Academies (2023)",
  "E-030": "FAO/WHO/UNU (2004)",
  "E-058": "ICMR–NIN (2024)",
  "E-078": "Mountjoy et al. (2023)",
  "E-048": "WHO (2023)",
  "E-051": "Reynolds et al. (2019)",
  "E-062": "Mariotti & Gardner (2019)",
};
function screenKeys(policy) {
  return [...new Set([...policy.flags, "undernutrition", "low_energy_availability"])];
}
function whySnapshot(policy, intake, approval) {
  const entry = (key) => {
    const record = policy.evidence?.[key];
    return { basis: record?.basis ?? "unavailable", sources: (record?.source_ids ?? [])
      .filter(id=>Object.hasOwn(citations,id)).map(id=>({id,citation:citations[id]})) };
  };
  return {
    generalCandidate: policy.reviewMode==="owner-general-guidance",
    generalGuidance: policy.status==="owner-reviewed general guidance"&&policy.reviewMode==="owner-general-guidance"&&approval?.kind==="owner-general-guidance"&&Boolean(approval.approver&&approval.date&&approval.hash),
    fibre: policy.fibreReviewThresholdG==null?null:{guideG:policy.fibreG,reviewG:policy.fibreReviewThresholdG,sources:[{id:"E-048",citation:citations["E-048"]},{id:"E-051",citation:citations["E-051"]}]},
    approved: Boolean(policy.evidence?.equation && policy.evidence?.activity && policy.evidence?.floor && policy.evidence?.protein && (!policy.proteinExperience||policy.evidence?.proteinExperience&&policy.evidence?.proteinCapGKg) && policy.evidence?.goals && policy.evidence?.deficitCap) && policy.status === "approved" && Boolean(approval?.approver && approval?.date && approval?.hash),
    calories: [entry("equation"), entry("activity"), entry("floor")],
    protein: policy.proteinExperience?[entry("proteinExperience"),entry("proteinCapGKg")]:[entry(intake.workouts.length ? "protein.training" : "protein.rest")],
    deficit: [entry("goals"), entry("deficitCap")],
    deficitPercent: Math.max(0, -(policy.goals[intake.goal] ?? 0) * 100),
    deficitCapPercent: policy.deficitCap * 100,
  };
}
function whyHtml(calculated,language="en") {
  const {text}=require("./translations");
  const t=k=>escapeHtml(text(language,k));
  const why = calculated.why;
  const target = calculated.target;
  const line = (name, value, records) => {
    const bases = [...new Set((records ?? []).map(r=>text(language,r.basis)))].join(" / ") || text(language,"unavailable");
    const sources = [...new Map((records ?? []).flatMap(r=>r.sources).map(r=>[r.id,r.citation]))];
    const refs = sources.map(([id,citation])=>escapeHtml(id+" "+citation)).join("; ") || t("unavailable");
    return "<h2>"+name+"</h2><p>"+escapeHtml(value)+"</p><p>"+t("basis")+": "+escapeHtml(bases)+"</p><p>"+refs+"</p>";
  };
  const kcal = target ? Math.round(target.kcal)+" kcal "+text(language,"perDay") : text(language,"unavailable");
  const protein = target ? target.protein.map(v=>v.toFixed(1)).join("–")+" g "+text(language,"perDay")+(target.proteinInfo?" · "+text(language,"proteinTarget")+" "+target.proteinInfo.targetG.toFixed(1)+" g · "+text(language,"experience."+target.proteinInfo.tier)+" · "+target.proteinInfo.rate+" g/kg"+(target.proteinInfo.adjusted?" · "+text(language,"adjustedWeight"):""):"") : text(language,"unavailable");
  const deficit = why ? why.deficitPercent+"% "+text(language,"nominalDeficit")+"; "+why.deficitCapPercent+"% "+text(language,"policyCap") : text(language,"unavailable");
  return '<section><h1>'+t("why")+'</h1><p>'+ (why?.generalGuidance ? t("ownerReviewedGuidance") : why?.generalCandidate ? t("regionalPreview") : why?.approved ? (language==="en"?"research-informed, dietitian-approved":t("approved")) : t("whyDraft"))+"</p>"+
    line(t("calories"),kcal,why?.calories)+line(t("protein"),protein,why?.protein)+line(t("deficit"),deficit,why?.deficit)+
    (why?.fibre?"<h2>"+t("fibre")+"</h2><p>"+t("fibreGuide")+"</p><p>"+why.fibre.sources.map(s=>escapeHtml(s.id+" "+s.citation)).join("; ")+"</p>":"")+
    "<p>"+t(why?.generalCandidate?"generalWhyNote":"whyNote")+"</p></section>";
}
module.exports = { screenKeys, whySnapshot, whyHtml };

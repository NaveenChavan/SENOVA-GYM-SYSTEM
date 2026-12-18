const { escapeHtml } = require("../../shared/html");
const citations = {
  "E-002": "Morton et al. (2018)",
  "E-005": "Murphy & Koehler (2022)",
  "E-007": "Garthe et al. (2011)",
  "E-008": "Purcell et al. (2014)",
  "E-001": "Aragon et al. (2017)",
  "E-012": "Hall et al. (2011)",
  "E-013": "Jäger et al. (2017)",
  "E-022": "Frankenfield et al. (2005)",
  "E-024": "Mifflin et al. (1990)",
  "E-029": "National Academies (2023)",
  "E-030": "FAO/WHO/UNU (2004)",
  "E-058": "ICMR–NIN (2024)",
  "E-078": "Mountjoy et al. (2023)",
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
    approved: Boolean(policy.evidence?.equation && policy.evidence?.activity && policy.evidence?.floor && policy.evidence?.protein && policy.evidence?.goals && policy.evidence?.deficitCap) && policy.status === "approved" && Boolean(approval?.approver && approval?.date && approval?.hash),
    calories: [entry("equation"), entry("activity"), entry("floor")],
    protein: [entry(intake.workouts.length ? "protein.training" : "protein.rest")],
    deficit: [entry("goals"), entry("deficitCap")],
    deficitPercent: Math.max(0, -(policy.goals[intake.goal] ?? 0) * 100),
    deficitCapPercent: policy.deficitCap * 100,
  };
}
function whyHtml(calculated,language="en") {
  const hindi=language==="hi";
  const why = calculated.why;
  const target = calculated.target;
  const line = (name, value, records) => {
    const bases = [...new Set((records ?? []).map(r=>r.basis))].join(" / ") || "unavailable";
    const sources = [...new Map((records ?? []).flatMap(r=>r.sources).map(r=>[r.id,r.citation]))];
    const refs = sources.map(([id,citation])=>escapeHtml(id+" "+citation)).join("; ") || "Evidence metadata unavailable";
    return "<h2>"+name+"</h2><p>"+escapeHtml(value)+"</p><p>Basis: "+escapeHtml(bases)+"</p><p>"+refs+"</p>";
  };
  const kcal = target ? Math.round(target.kcal)+" estimated kcal/day" : "Target unavailable";
  const protein = target ? target.protein.map(v=>v.toFixed(1)).join("–")+" g/day" : "Target unavailable";
  const deficit = why ? why.deficitPercent+"% nominal deficit; "+why.deficitCapPercent+"% policy cap" : "Target provenance unavailable";
  return '<section><h1>'+(hindi?'यह योजना क्यों · Why this plan':'Why this plan')+'</h1><p>'+ (why?.approved ? "research-informed, dietitian-approved" : "Research-informed draft; pending dietitian approval")+"</p>"+
    line(hindi?"कैलोरी · Calories":"Calories",kcal,why?.calories)+line(hindi?"प्रोटीन · Protein":"Protein",protein,why?.protein)+line(hindi?"ऊर्जा घाटा · Deficit":"Deficit",deficit,why?.deficit)+
    "<p>Targets are deterministic estimates. Practice-based settings need professional review and do not guarantee outcomes.</p></section>";
}
module.exports = { screenKeys, whySnapshot, whyHtml };

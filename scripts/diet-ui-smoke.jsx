import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import FastDietPlans from "../src/components/FastDietPlans";
import Sidebar from "../src/components/Sidebar";
import useGymStore from "../src/store/gymStore";
import "../src/design/tokens.css";
import "../src/design/workspace.css";

const demoMembers=[{id:1,name:"Review member A"},{id:2,name:"Review member B"},{id:3,name:"Review member C"}];
useGymStore.setState({role:"owner",members:demoMembers,licenseState:{readOnly:false}});
window.setDietSmokeState=state=>useGymStore.setState(state);
const demo=new URLSearchParams(location.search).has("demo");

export function DemoWorkspace(){
  const [tab,setTab]=useState("dietPlans");
  const [memberId,setMemberId]=useState(new URLSearchParams(location.search).has("plan")?1:null);
  return <div className="workspace-shell">
    <Sidebar demoOnly activeTab={tab} setActiveTab={setTab} role="owner" gymName="SENOVA Gym" ownerIdentity="Demo workspace"/>
    <main className="workspace-main">
      {tab==="dietPlans"?<FastDietPlans owner demo initialMemberId={memberId}/>:
        <section className="dp-shell fast-diet"><h1>Members</h1><div className="fast-demo" role="status">DEMO DATA</div>
          <div className="dp-panel"><h2>Select member</h2>{demoMembers.map(member=><button key={member.id} className="fast-row" onClick={()=>{setMemberId(member.id);setTab("dietPlans");}}><strong>{member.name}</strong><span>Generate Diet Plan →</span></button>)}</div>
        </section>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")).render(demo?<DemoWorkspace/>:<FastDietPlans owner/>);

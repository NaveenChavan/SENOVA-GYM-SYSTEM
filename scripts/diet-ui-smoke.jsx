import React from "react";
import {createRoot} from "react-dom/client";
import FastDietPlans from "../src/components/FastDietPlans";
import useGymStore from "../src/store/gymStore";
useGymStore.setState({role:"owner",members:[{id:1,name:"Review member A"},{id:2,name:"Review member B"},{id:3,name:"Review member C"}],licenseState:{readOnly:false}});
window.setDietSmokeState=state=>useGymStore.setState(state);
const demo=new URLSearchParams(location.search).has("demo");
createRoot(document.getElementById("root")).render(<FastDietPlans owner demo={demo}/>);

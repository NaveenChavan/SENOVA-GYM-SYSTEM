import React from "react";
import {createRoot} from "react-dom/client";
import DietPlans from "../src/components/DietPlans";
import useGymStore from "../src/store/gymStore";
useGymStore.setState({role:"owner",members:[{id:1,name:"Synthetic review member"}],licenseState:{readOnly:false}});
window.setDietSmokeState=state=>useGymStore.setState(state);
createRoot(document.getElementById("root")).render(<DietPlans owner/>);

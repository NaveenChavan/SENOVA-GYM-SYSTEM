// Test-only bridge. The disposable smoke app owns this channel.
const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("electron",{ipcRenderer:{invoke:(channel,payload)=>ipcRenderer.invoke("diet-ui-smoke",channel,payload)}});

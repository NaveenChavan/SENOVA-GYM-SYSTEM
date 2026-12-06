const { contextBridge, ipcRenderer } = require("electron");

// Capability-specific bridge for the public window.
contextBridge.exposeInMainWorld("attendanceKiosk", {
  getFaceData: () => ipcRenderer.invoke("get-kiosk-face-data"),
  checkIn: (memberId) => ipcRenderer.invoke("mark-kiosk-attendance", memberId),
  close: () => ipcRenderer.invoke("close-attendance-kiosk"),
});

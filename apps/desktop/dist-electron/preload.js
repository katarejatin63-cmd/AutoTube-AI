"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('autotubeDesktop', {
    getConfig: () => electron_1.ipcRenderer.invoke('desktop:get-config'),
    saveApiUrl: (apiBaseUrl) => electron_1.ipcRenderer.invoke('desktop:save-api-url', apiBaseUrl),
    getToken: () => electron_1.ipcRenderer.invoke('desktop:get-token'),
    setToken: (token) => electron_1.ipcRenderer.invoke('desktop:set-token', token),
    getRuntimeInfo: () => electron_1.ipcRenderer.invoke('desktop:get-runtime-info'),
    apiRequest: (args) => electron_1.ipcRenderer.invoke('desktop:api-request', args)
});

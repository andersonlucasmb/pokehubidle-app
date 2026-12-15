// Ponte da janela do relatório flutuante: só recebe as linhas (não pede nada ao processo principal).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('flutuante', { aoDados: (fn) => ipcRenderer.on('flutuante:dados', (_e, linhas) => fn(linhas)) });

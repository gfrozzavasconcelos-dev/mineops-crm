// content.js — relay de mensagens da aba para o background/popup
// Necessário para que mensagens enviadas de dentro do executeScript cheguem ao popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  return false;
});
window.__EC_STOP = window.__EC_STOP || false;
window.__EC_RUNNING = window.__EC_RUNNING || false;

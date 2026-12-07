document.getElementById("go").onclick = async () => {
  const val = n => document.querySelector(`input[name="${n}"]:checked`).value;
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  await new Promise(res => api.runtime.sendMessage({ wg: "start", tabId: tab && tab.id, settings: { source: val("source"), question: val("question") } }, () => { void api.runtime.lastError; res(); }));
  window.close();
};

'use strict';
const statusMessage = document.getElementById('status');
function reportError() {
  statusMessage.textContent = 'Não foi possível carregar a verificação. Volte e tente novamente.';
  window.FoxChallenge?.postMessage('error');
}
window.startFoxChallenge = function () {
  if (!window.foxTurnstileKey) return reportError();
  statusMessage.textContent = '';
  window.turnstile.render('#challenge', {
    sitekey: window.foxTurnstileKey, language: 'pt-br',
    callback: token => window.FoxChallenge?.postMessage(token),
    'error-callback': reportError,
  });
};
const script = document.createElement('script');
script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=startFoxChallenge&render=explicit';
script.onerror = reportError;
document.head.appendChild(script);

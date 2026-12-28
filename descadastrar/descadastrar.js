// Sair da lista de e-mails. O link traz a conta (u) e a assinatura (t) depois do "#"; o servidor confere as duas.
// Só o botão tira da lista: robôs de segurança abrem links de e-mail e não podem fazer isso sem a pessoa pedir.
'use strict';
(() => {
  const SERVIDOR = 'https://pqiustlomkfjwhdruaqz.supabase.co/functions/v1/emails';
  const $ = (id) => document.getElementById(id);
  const mostrar = (id) => {
    for (const parte of ['pedir', 'pronto', 'erro']) $(parte).hidden = parte !== id;
    $(id).querySelector('h1').focus();
  };

  // Outro link aberto na mesma aba só muda o que vem depois do "#".
  addEventListener('hashchange', () => location.reload());

  const q = new URLSearchParams(location.hash.slice(1));
  const u = q.get('u'), t = q.get('t');
  if (!u || !t) return mostrar('erro');

  const botao = $('sair'), texto = botao.textContent;
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    botao.textContent = 'Um momento…';
    $('falha').hidden = true;
    const limite = new AbortController();
    const relogio = setTimeout(() => limite.abort(), 15000);
    let status = 0;
    try {
      // Mesmo pedido do "cancelar inscrição" do Gmail.
      const r = await fetch(`${SERVIDOR}?${new URLSearchParams({ u, t })}`, {
        method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }), credentials: 'omit', signal: limite.signal,
      });
      status = r.status;
    } catch (_) { /* sem internet ou servidor fora: fica 0 */ }
    clearTimeout(relogio);
    if (status === 200) return mostrar('pronto');
    if (status === 400) return mostrar('erro');
    botao.disabled = false;
    botao.textContent = texto;
    $('falha').hidden = false;
    botao.focus();
  });
})();

// Descadastro dos e-mails: o link traz a conta (u) e a assinatura (t); o servidor confere antes de registrar.
// O botão evita que robôs de antivírus, que abrem links de e-mail, descadastrem a pessoa sem ela pedir.
'use strict';
(() => {
  const q = new URLSearchParams(location.search);
  const u = q.get('u') || '', t = q.get('t') || '';
  const $ = (id) => document.getElementById(id);
  const show = (id) => { $('pedir').hidden = true; $(id).hidden = false; };
  if (!u || !t) return show('erro');
  $('sair').addEventListener('click', async () => {
    $('sair').disabled = true;
    try {
      const res = await fetch('https://pqiustlomkfjwhdruaqz.supabase.co/functions/v1/email-unsubscribe', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ u, t }), credentials: 'omit',
      });
      show(res.ok ? 'ok' : 'erro');
    } catch (_) { show('erro'); }
  });
})();

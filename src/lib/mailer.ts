/**
 * Envio de e-mail pelo mesmo processo dos outros projetos da Pampa (Clara
 * Gastos, Portal, etc.): a "ponte de e-mail" do Controle de Reuniões, que já
 * tem o app Microsoft Graph configurado e envia como administrativo@pampa.net.
 *
 * Variáveis de ambiente (as mesmas do projeto clara-gastos-pampa):
 *   CLARA_MAIL_URL  endereço da ponte (…/api/cron/clara-email)
 *   CLARA_MAIL_KEY  chave da ponte (enviada no cabeçalho x-clara-key)
 *   MS_SENDER       remetente (padrão: administrativo@pampa.net)
 */
const SENDER_PADRAO = "administrativo@pampa.net";

export function emailConfigurado(): boolean {
  return Boolean(process.env.CLARA_MAIL_URL && process.env.CLARA_MAIL_KEY);
}

export function remetente(): string {
  return process.env.MS_SENDER || SENDER_PADRAO;
}

export async function enviarEmail(params: {
  para: string[];
  cc?: string[];
  assunto: string;
  html: string;
}): Promise<void> {
  const url = process.env.CLARA_MAIL_URL;
  const key = process.env.CLARA_MAIL_KEY;
  if (!url || !key) {
    throw new Error("Envio de e-mail não configurado (CLARA_MAIL_URL / CLARA_MAIL_KEY).");
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-clara-key": key },
    body: JSON.stringify({
      de: remetente(),
      para: params.para,
      cc: params.cc ?? [],
      assunto: params.assunto,
      html: params.html,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    erro?: string;
  };
  if (!res.ok || !json.ok) {
    throw new Error(
      `Microsoft 365 recusou o envio (${res.status}): ${String(json.erro ?? "").slice(0, 200)}`
    );
  }
}

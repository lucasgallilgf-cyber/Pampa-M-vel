"use server";

import { requireUser } from "@/lib/auth";
import { executarLembretes, ResultadoEnvio } from "@/lib/lembretes";

export type LembreteState = {
  error: string | null;
  modo?: "real" | "teste";
  resultados?: ResultadoEnvio[];
};

/**
 * Dispara o lembrete na hora. "teste" manda todos os e-mails só para o
 * próprio administrador (marcados [TESTE]); "real" manda para os
 * destinatários de verdade.
 */
export async function enviarLembretesAction(
  _prev: LembreteState,
  formData: FormData
): Promise<LembreteState> {
  const session = await requireUser(["ADMIN"]);
  const modo = formData.get("modo") === "real" ? "real" : "teste";
  try {
    const { configurado, resultados } = await executarLembretes({
      redirecionarPara: modo === "teste" ? session.email : undefined,
    });
    if (!configurado) {
      return {
        error: "O envio de e-mail ainda não está configurado (CLARA_MAIL_URL / CLARA_MAIL_KEY).",
      };
    }
    return { error: null, modo, resultados };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao enviar." };
  }
}

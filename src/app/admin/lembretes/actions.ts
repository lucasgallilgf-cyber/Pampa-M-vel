"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { executarLembretes, ResultadoEnvio } from "@/lib/lembretes";
import {
  adicionarMembro,
  ehBloco,
  removerMembro,
  salvarBloco,
} from "@/lib/lembreteConfig";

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

export type BlocoState = { error: string | null; ok?: boolean };

/** Liga/desliga um bloco e escolhe quais painéis ele recebe. */
export async function salvarBlocoAction(
  _prev: BlocoState,
  formData: FormData
): Promise<BlocoState> {
  await requireUser(["ADMIN"]);
  const bloco = String(formData.get("bloco") ?? "");
  if (!ehBloco(bloco)) return { error: "Bloco inválido." };
  const checklist = formData.get("checklist") === "on";
  const avarias = formData.get("avarias") === "on";
  const ativo = formData.get("ativo") === "on";
  if (ativo && !checklist && !avarias) {
    return { error: "Marque ao menos um painel (checklist ou avarias) ou desligue o bloco." };
  }
  try {
    await salvarBloco({ bloco, ativo, checklist, avarias });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Não foi possível salvar." };
  }
  revalidatePath("/admin/lembretes");
  return { error: null, ok: true };
}

/** Inclui um usuário cadastrado em um bloco (Analistas, Corporativo, Diretoria). */
export async function adicionarPessoaAction(
  _prev: BlocoState,
  formData: FormData
): Promise<BlocoState> {
  await requireUser(["ADMIN"]);
  const bloco = String(formData.get("bloco") ?? "");
  if (!ehBloco(bloco)) return { error: "Bloco inválido." };
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Escolha uma pessoa na lista." };
  try {
    await adicionarMembro(bloco, userId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Não foi possível adicionar." };
  }
  revalidatePath("/admin/lembretes");
  return { error: null, ok: true };
}

export async function removerPessoaAction(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const bloco = String(formData.get("bloco") ?? "");
  const userId = String(formData.get("userId") ?? "");
  if (!ehBloco(bloco) || !userId) return;
  await removerMembro(bloco, userId);
  revalidatePath("/admin/lembretes");
}

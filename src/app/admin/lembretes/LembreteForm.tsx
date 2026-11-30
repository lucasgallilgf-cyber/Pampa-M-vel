"use client";

import { useActionState } from "react";
import { enviarLembretesAction, LembreteState } from "./actions";

const initial: LembreteState = { error: null };

const STATUS_LABEL = {
  enviado: "Enviado",
  simulado: "—",
  sem_pendencia: "Sem pendência",
  erro: "Erro",
} as const;

export default function LembreteForm({ podeEnviar }: { podeEnviar: boolean }) {
  const [state, formAction, pending] = useActionState(enviarLembretesAction, initial);

  return (
    <div className="space-y-4">
      <form action={formAction} className="flex flex-wrap gap-3">
        <button
          type="submit"
          name="modo"
          value="teste"
          disabled={pending || !podeEnviar}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {pending ? "Enviando…" : "Enviar teste só para mim"}
        </button>
        <button
          type="submit"
          name="modo"
          value="real"
          disabled={pending || !podeEnviar}
          onClick={(e) => {
            if (
              !window.confirm(
                "Enviar agora o e-mail de pendências para todos os supervisores, gerentes e analistas listados?"
              )
            ) {
              e.preventDefault();
            }
          }}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          Enviar agora para todos
        </button>
      </form>

      {state.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      )}

      {state.resultados && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-2 text-sm font-medium text-slate-900">
            {state.modo === "teste"
              ? "Teste enviado — confira sua caixa de entrada."
              : "Envio concluído."}
          </p>
          <ul className="space-y-1 text-sm text-slate-700">
            {state.resultados.map((r) => (
              <li key={r.email}>
                {STATUS_LABEL[r.status]} · {r.nome} ({r.email})
                {r.erro ? ` — ${r.erro}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

"use client";

import { useActionState } from "react";
import {
  adicionarPessoaAction,
  BlocoState,
  salvarBlocoAction,
} from "./actions";

const initial: BlocoState = { error: null };

export function BlocoConfigForm({
  bloco,
  ativo,
  checklist,
  avarias,
}: {
  bloco: string;
  ativo: boolean;
  checklist: boolean;
  avarias: boolean;
}) {
  const [state, formAction, pending] = useActionState(salvarBlocoAction, initial);
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="bloco" value={bloco} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-800">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" name="ativo" defaultChecked={ativo} />
          Bloco ligado
        </label>
        <span className="text-xs uppercase tracking-wide text-slate-400">Recebe:</span>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="checklist" defaultChecked={checklist} />
          Checklists pendentes
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="avarias" defaultChecked={avarias} />
          Avarias em aberto
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {pending ? "Salvando…" : "Salvar"}
        </button>
        {state.ok && !pending && <span className="text-xs text-emerald-700">Salvo.</span>}
      </div>
      {state.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      )}
    </form>
  );
}

export function AdicionarPessoaForm({
  bloco,
  pessoas,
}: {
  bloco: string;
  pessoas: { id: string; nome: string; email: string }[];
}) {
  const [state, formAction, pending] = useActionState(adicionarPessoaAction, initial);
  if (pessoas.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Todos os usuários ativos já estão neste bloco.
      </p>
    );
  }
  return (
    <form action={formAction} className="space-y-2 rounded-lg bg-slate-50 p-3">
      <input type="hidden" name="bloco" value={bloco} />
      <div className="flex flex-wrap gap-2">
        <select
          name="userId"
          required
          defaultValue=""
          className="w-80 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-slate-500"
        >
          <option value="" disabled>
            Escolha uma pessoa do cadastro de Usuários…
          </option>
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome} ({p.email})
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Adicionando…" : "Adicionar"}
        </button>
      </div>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

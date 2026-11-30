"use client";

import { useActionState } from "react";
import {
  adicionarEmailAction,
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

export function AdicionarEmailForm({
  bloco,
  escopoFiliais,
  filiais,
}: {
  bloco: string;
  escopoFiliais: boolean;
  filiais: { id: string; nome: string }[];
}) {
  const [state, formAction, pending] = useActionState(adicionarEmailAction, initial);
  return (
    <form action={formAction} className="space-y-2 rounded-lg bg-slate-50 p-3">
      <input type="hidden" name="bloco" value={bloco} />
      <div className="flex flex-wrap gap-2">
        <input
          name="nome"
          placeholder="Nome (opcional)"
          className="w-48 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        <input
          name="email"
          type="email"
          required
          placeholder="e-mail@pampa.net"
          className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Adicionando…" : "Adicionar"}
        </button>
      </div>
      {escopoFiliais && (
        <div>
          <p className="mb-1 text-xs text-slate-500">Filiais que este e-mail recebe:</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-slate-700 sm:grid-cols-3">
            {filiais.map((f) => (
              <label key={f.id} className="flex items-center gap-2">
                <input type="checkbox" name="filialId" value={f.id} />
                {f.nome}
              </label>
            ))}
          </div>
        </div>
      )}
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.ok && !pending && !state.error && (
        <p className="text-xs text-emerald-700">Adicionado.</p>
      )}
    </form>
  );
}

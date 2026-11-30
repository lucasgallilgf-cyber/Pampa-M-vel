"use client";

import { useActionState } from "react";
import { updateChecklistItemRulesAction, ItemRulesState } from "./actions";

const initialState: ItemRulesState = { error: null };

export default function ItemRulesForm({
  id,
  photoRequired,
  excludedModelos,
}: {
  id: string;
  photoRequired: boolean;
  excludedModelos: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    updateChecklistItemRulesAction,
    initialState
  );

  return (
    <form
      action={formAction}
      className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-2 text-xs text-slate-600"
    >
      <input type="hidden" name="id" value={id} />
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          name="photoRequired"
          defaultChecked={photoRequired}
          className="h-3.5 w-3.5"
        />
        Foto obrigatória
      </label>
      <label className="flex items-center gap-1.5">
        Não se aplica aos modelos:
        <input
          type="text"
          name="excludedModelos"
          defaultValue={excludedModelos ?? ""}
          placeholder="ex.: Strada, Saveiro"
          className="w-44 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-slate-500"
        />
      </label>
      <button
        type="submit"
        disabled={isPending}
        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {isPending ? "Salvando…" : "Salvar regras"}
      </button>
      {state.saved && !state.error && (
        <span className="text-emerald-600">Salvo</span>
      )}
      {state.error && <span className="text-red-600">{state.error}</span>}
    </form>
  );
}

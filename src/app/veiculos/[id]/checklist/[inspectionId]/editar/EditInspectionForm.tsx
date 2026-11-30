"use client";

import { useActionState, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { compressImage } from "@/lib/imageCompress";
import { PhotoPicker } from "../../ChecklistForm";
import { editInspectionAction, EditInspectionState } from "./actions";

type Item = {
  id: string;
  label: string;
  category: string;
  status: string;
  notes: string;
  photos: { id: string; url: string }[];
};

type ItemUi = {
  status: string;
  notes: string;
  removed: string[];
  newFiles: File[];
};

const initialState: EditInspectionState = { error: null };
const TARGET_BYTES_OK = 160 * 1024;
const TARGET_BYTES_AVARIA = 350 * 1024;
const UPLOAD_CONCURRENCY = 3;

export default function EditInspectionForm({
  vehicleId,
  inspectionId,
  km: kmInicial,
  relato: relatoInicial,
  hasOccurrence,
  items,
}: {
  vehicleId: string;
  inspectionId: string;
  km: number;
  relato: string;
  hasOccurrence: boolean;
  items: Item[];
}) {
  const [state, formAction, isPending] = useActionState(
    editInspectionAction,
    initialState
  );
  const [km, setKm] = useState(String(kmInicial));
  const [relato, setRelato] = useState(relatoInicial);
  const [ui, setUi] = useState<Record<string, ItemUi>>(() =>
    Object.fromEntries(
      items.map((i) => [
        i.id,
        { status: i.status, notes: i.notes, removed: [], newFiles: [] },
      ])
    )
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [clientError, setClientError] = useState<string | null>(null);
  const uploadedUrls = useRef(new WeakMap<File, string>());

  const categories = Array.from(new Set(items.map((i) => i.category)));
  const editable = (i: Item) => i.status === "OK" || i.status === "AVARIA";
  const avariaCount = items.filter((i) => ui[i.id].status === "AVARIA").length;

  function patch(id: string, change: Partial<ItemUi>) {
    setUi((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }));
  }
  function toggleRemoved(id: string, photoId: string) {
    const atual = ui[id].removed;
    patch(id, {
      removed: atual.includes(photoId)
        ? atual.filter((p) => p !== photoId)
        : [...atual, photoId],
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setClientError(null);

    const kmNum = parseInt(km, 10);
    if (Number.isNaN(kmNum) || kmNum < 0) {
      setClientError("Informe uma quilometragem válida.");
      return;
    }
    const semFoto = items.find((i) => {
      const u = ui[i.id];
      if (!editable(i) || u.status !== "AVARIA") return false;
      const mantidas = i.photos.filter((p) => !u.removed.includes(p.id)).length;
      return mantidas + u.newFiles.length === 0;
    });
    if (semFoto) {
      setClientError(
        `Adicione pelo menos uma foto do item "${semFoto.label}" (marcado como avaria).`
      );
      return;
    }
    if (avariaCount > 0 && relato.trim().length === 0) {
      setClientError('Descreva o que aconteceu no campo "Relato do ocorrido".');
      return;
    }

    setBusy(true);
    try {
      const jobs: { file: File; avaria: boolean; itemId: string }[] = [];
      for (const i of items) {
        if (!editable(i)) continue;
        for (const file of ui[i.id].newFiles) {
          jobs.push({ file, avaria: ui[i.id].status === "AVARIA", itemId: i.id });
        }
      }
      const pending = jobs.filter((j) => !uploadedUrls.current.has(j.file));
      let done = jobs.length - pending.length;
      setProgress(jobs.length > 0 ? { done, total: jobs.length } : null);

      let failed: string | null = null;
      let next = 0;
      async function worker() {
        while (failed === null && next < pending.length) {
          const job = pending[next++];
          try {
            const small = await compressImage(
              job.file,
              job.avaria ? TARGET_BYTES_AVARIA : TARGET_BYTES_OK
            );
            const path = `inspecoes/${vehicleId}/${crypto.randomUUID()}.jpg`;
            let lastErr: unknown = null;
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                const blob = await upload(path, small, {
                  access: "public",
                  handleUploadUrl: "/api/blob-upload",
                  contentType: small.type || "image/jpeg",
                });
                uploadedUrls.current.set(job.file, blob.url);
                lastErr = null;
                break;
              } catch (err) {
                lastErr = err;
              }
            }
            if (lastErr) throw lastErr;
            done += 1;
            setProgress({ done, total: jobs.length });
          } catch (err) {
            failed =
              err instanceof Error && err.message ? err.message : "falha de conexão";
          }
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(UPLOAD_CONCURRENCY, pending.length) }, worker)
      );
      if (failed !== null) {
        setClientError(
          `Não foi possível enviar todas as fotos (${failed}). Verifique a conexão e toque em "Salvar alterações" de novo; as que já subiram não são reenviadas.`
        );
        return;
      }

      const payload = new FormData();
      payload.append("inspectionId", inspectionId);
      payload.append("vehicleId", vehicleId);
      payload.append("km", String(kmNum));
      payload.append("relato", relato);
      for (const i of items) {
        if (!editable(i)) continue;
        const u = ui[i.id];
        payload.append("itemId", i.id);
        payload.append(`status_${i.id}`, u.status);
        payload.append(`notes_${i.id}`, u.notes);
        for (const photoId of u.removed) payload.append(`removePhoto_${i.id}`, photoId);
        for (const file of u.newFiles) {
          const url = uploadedUrls.current.get(file);
          if (url) payload.append(`photoUrls_${i.id}`, url);
        }
      }
      formAction(payload);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const working = busy || isPending;
  const error = clientError ?? state.error;

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <label className="mb-1 block text-sm font-medium text-slate-700">
          Quilometragem
        </label>
        <input
          type="number"
          min={0}
          value={km}
          onChange={(e) => setKm(e.target.value)}
          className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
        />
      </div>

      {categories.map((category) => (
        <div key={category} className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-slate-700">{category}</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {items
              .filter((i) => i.category === category)
              .map((item) => {
                const u = ui[item.id];
                if (!editable(item)) {
                  return (
                    <div key={item.id} className="px-4 py-3 text-sm text-slate-500">
                      {item.label} — não se aplica (não editável)
                    </div>
                  );
                }
                const isAvaria = u.status === "AVARIA";
                return (
                  <div key={item.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-sm text-slate-800">{item.label}</p>
                      <div className="flex shrink-0 overflow-hidden rounded-lg border border-slate-300">
                        {(["OK", "AVARIA"] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => patch(item.id, { status: s })}
                            className={`px-3 py-1 text-xs font-medium transition ${
                              u.status === s
                                ? s === "OK"
                                  ? "bg-emerald-600 text-white"
                                  : "bg-red-600 text-white"
                                : "bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            {s === "OK" ? "OK" : "Avaria"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isAvaria && (
                      <textarea
                        value={u.notes}
                        onChange={(e) => patch(item.id, { notes: e.target.value })}
                        placeholder="Descreva a avaria…"
                        rows={2}
                        className="mt-3 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-400"
                      />
                    )}

                    <div className="mt-3">
                      <p
                        className={`mb-1 text-xs font-medium ${
                          isAvaria ? "text-red-700" : "text-slate-500"
                        }`}
                      >
                        Fotos{isAvaria ? " (obrigatório ao menos uma)" : ""}
                      </p>
                      {item.photos.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {item.photos.map((p) => {
                            const removida = u.removed.includes(p.id);
                            return (
                              <div
                                key={p.id}
                                className="relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={p.url}
                                  alt={`Foto — ${item.label}`}
                                  className={`h-full w-full object-cover ${
                                    removida ? "opacity-30" : ""
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleRemoved(item.id, p.id)}
                                  aria-label={removida ? "Manter foto" : "Remover foto"}
                                  className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-bl-lg bg-black/60 text-xs font-bold text-white hover:bg-black/80"
                                >
                                  {removida ? "↺" : "×"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <PhotoPicker
                        files={u.newFiles}
                        onChange={(files) => patch(item.id, { newFiles: files })}
                        accent={isAvaria ? "red" : "slate"}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ))}

      {avariaCount > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50/60 p-4">
          <label className="mb-1 block text-sm font-medium text-red-800">
            Relato do ocorrido (obrigatório)
          </label>
          <textarea
            value={relato}
            onChange={(e) => setRelato(e.target.value)}
            rows={4}
            className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-400"
          />
          {!hasOccurrence && (
            <p className="mt-2 text-xs text-red-700">
              Esta conferência ainda não tinha avaria. Ao salvar, será criada a
              ocorrência e o fluxo de assinaturas dela.
            </p>
          )}
        </div>
      )}

      {avariaCount === 0 && hasOccurrence && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Todos os itens estão como OK: ao salvar, a ocorrência desta conferência
          será removida (só é permitido se ela ainda não tiver assinatura nem
          andamento).
        </p>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <button
        type="submit"
        disabled={working}
        className="w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {progress
          ? `Enviando fotos… ${progress.done}/${progress.total}`
          : working
            ? "Salvando…"
            : "Salvar alterações"}
      </button>
    </form>
  );
}

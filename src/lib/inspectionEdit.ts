import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  checklistItemDefs,
  inspectionItems,
  inspections,
  maintenanceRecords,
  occurrences,
  photos,
  signatures,
  vehicles,
} from "@/db/schema";

export type EditInspectionInput = {
  inspectionId: string;
  km: number;
  relato: string | null;
  items: {
    id: string;
    status: "OK" | "AVARIA";
    notes: string | null;
    removePhotoIds: string[];
    newPhotoUrls: string[];
  }[];
};

/**
 * Correção de uma conferência já registrada, feita pelo ADMIN: km, relato,
 * status/observação de cada item e fotos (remover/acrescentar). Tudo numa
 * transação — ou salva por inteiro, ou nada muda.
 *
 * Mantém a ocorrência (avaria) coerente com os itens:
 *  - passou a ter avaria e não havia ocorrência → cria a ocorrência e o
 *    registro de manutenção (como o checklist normal faz) e descarta a
 *    ciência de supervisor da conferência "sem avaria", que já não vale;
 *  - segue com avaria → atualiza descrição e relato;
 *  - deixou de ter avaria → remove a ocorrência, MAS só se ela ainda estiver
 *    pendente e sem nenhuma assinatura (senão perderia histórico de
 *    assinaturas/andamento: nesse caso o ADMIN precisa tratar a ocorrência
 *    antes, e a função avisa).
 * Antes de apagar uma ocorrência, solta as fotos dela (photos.occurrence_id
 * tem ON DELETE CASCADE e as fotos do item não podem ir junto).
 */
export async function editInspection(input: EditInspectionInput) {
  return db.transaction(async (tx) => {
    const [inspection] = await tx
      .select({
        id: inspections.id,
        vehicleId: inspections.vehicleId,
        km: inspections.km,
      })
      .from(inspections)
      .where(eq(inspections.id, input.inspectionId))
      .limit(1);
    if (!inspection) throw new Error("Conferência não encontrada.");

    const currentItems = await tx
      .select({
        id: inspectionItems.id,
        status: inspectionItems.status,
        label: checklistItemDefs.label,
      })
      .from(inspectionItems)
      .leftJoin(
        checklistItemDefs,
        eq(inspectionItems.itemDefId, checklistItemDefs.id)
      )
      .where(eq(inspectionItems.inspectionId, inspection.id));
    const currentById = new Map(currentItems.map((i) => [i.id, i]));
    const itemIds = currentItems.map((i) => i.id);

    const existingPhotos =
      itemIds.length > 0
        ? await tx
            .select({ id: photos.id, inspectionItemId: photos.inspectionItemId })
            .from(photos)
            .where(inArray(photos.inspectionItemId, itemIds))
        : [];

    // Estado final de cada item (só os itens enviados pelo formulário mudam;
    // os demais, por exemplo "não se aplica", ficam como estão).
    const editedById = new Map(input.items.map((i) => [i.id, i]));
    for (const edited of input.items) {
      if (!currentById.has(edited.id)) {
        throw new Error("Item não pertence a esta conferência.");
      }
    }
    const finalStatus = (id: string): string =>
      editedById.get(id)?.status ?? currentById.get(id)!.status;

    // Cada item com avaria precisa de pelo menos uma foto no final.
    for (const item of input.items) {
      if (item.status !== "AVARIA") continue;
      const mantidas = existingPhotos.filter(
        (p) =>
          p.inspectionItemId === item.id && !item.removePhotoIds.includes(p.id)
      ).length;
      if (mantidas + item.newPhotoUrls.length === 0) {
        throw new Error(
          `Adicione pelo menos uma foto do item "${currentById.get(item.id)!.label}" (marcado como avaria).`
        );
      }
    }

    const avariaIds = itemIds.filter((id) => finalStatus(id) === "AVARIA");
    const hasAvaria = avariaIds.length > 0;
    if (hasAvaria && !input.relato) {
      throw new Error(
        'Descreva o que aconteceu no campo "Relato do ocorrido" antes de salvar.'
      );
    }

    const [occurrence] = await tx
      .select({ id: occurrences.id, status: occurrences.status })
      .from(occurrences)
      .where(eq(occurrences.inspectionId, inspection.id))
      .limit(1);

    if (occurrence && !hasAvaria) {
      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(signatures)
        .where(eq(signatures.occurrenceId, occurrence.id));
      if (occurrence.status !== "PENDENTE" || total > 0) {
        throw new Error(
          "Esta avaria já tem assinatura ou andamento registrado, então não dá para voltar todos os itens para OK por aqui. Mantenha ao menos um item como avaria ou exclua a conferência."
        );
      }
    }

    // --- itens e fotos ---
    for (const item of input.items) {
      await tx
        .update(inspectionItems)
        .set({ status: item.status, notes: item.notes })
        .where(eq(inspectionItems.id, item.id));

      if (item.removePhotoIds.length > 0) {
        await tx
          .delete(photos)
          .where(
            and(
              inArray(photos.id, item.removePhotoIds),
              eq(photos.inspectionItemId, item.id)
            )
          );
      }
      for (const url of item.newPhotoUrls) {
        await tx.insert(photos).values({ url, inspectionItemId: item.id });
      }
    }

    // --- ocorrência (avaria) ---
    const avariaDescricao = () =>
      `Avaria identificada durante conferência mensal: ${avariaIds
        .map((id) => {
          const label = currentById.get(id)!.label;
          const notes = editedById.get(id)?.notes ?? null;
          return notes ? `${label} (${notes})` : label;
        })
        .join("; ")}.`;

    if (hasAvaria) {
      let occurrenceId: string;
      if (occurrence) {
        occurrenceId = occurrence.id;
        const description = avariaDescricao();
        await tx
          .update(occurrences)
          .set({ description, relato: input.relato })
          .where(eq(occurrences.id, occurrence.id));
        await tx
          .update(maintenanceRecords)
          .set({ description })
          .where(eq(maintenanceRecords.occurrenceId, occurrence.id));
      } else {
        const description = avariaDescricao();
        const [created] = await tx
          .insert(occurrences)
          .values({
            inspectionId: inspection.id,
            vehicleId: inspection.vehicleId,
            description,
            relato: input.relato,
          })
          .returning({ id: occurrences.id });
        occurrenceId = created.id;
        await tx.insert(maintenanceRecords).values({
          occurrenceId,
          vehicleId: inspection.vehicleId,
          description,
        });
        // A ciência de supervisor da conferência "sem avaria" já não vale.
        await tx
          .delete(signatures)
          .where(eq(signatures.inspectionId, inspection.id));
      }
      // Fotos de itens com avaria ficam ligadas à ocorrência; as demais não.
      await tx
        .update(photos)
        .set({ occurrenceId })
        .where(inArray(photos.inspectionItemId, avariaIds));
      const okIds = itemIds.filter((id) => !avariaIds.includes(id));
      if (okIds.length > 0) {
        await tx
          .update(photos)
          .set({ occurrenceId: null })
          .where(inArray(photos.inspectionItemId, okIds));
      }
    } else if (occurrence) {
      if (itemIds.length > 0) {
        await tx
          .update(photos)
          .set({ occurrenceId: null })
          .where(inArray(photos.inspectionItemId, itemIds));
      }
      await tx
        .delete(maintenanceRecords)
        .where(eq(maintenanceRecords.occurrenceId, occurrence.id));
      await tx.delete(occurrences).where(eq(occurrences.id, occurrence.id));
    }

    // --- conferência e km do veículo ---
    await tx
      .update(inspections)
      .set({ km: input.km, status: hasAvaria ? "COM_AVARIA" : "OK" })
      .where(eq(inspections.id, inspection.id));

    if (input.km !== inspection.km) {
      const [{ maxKm }] = await tx
        .select({ maxKm: sql<number | null>`max(${inspections.km})` })
        .from(inspections)
        .where(eq(inspections.vehicleId, inspection.vehicleId));
      if (maxKm != null) {
        await tx
          .update(vehicles)
          .set({ kmAtual: maxKm })
          .where(eq(vehicles.id, inspection.vehicleId));
      }
    }

    return { vehicleId: inspection.vehicleId, hasAvaria };
  });
}

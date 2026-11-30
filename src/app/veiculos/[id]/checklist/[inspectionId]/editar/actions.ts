"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { editInspection } from "@/lib/inspectionEdit";

export type EditInspectionState = { error: string | null };

// Mesmo critério do checklist: as fotos novas já foram enviadas direto do
// navegador ao nosso Blob público, dentro da pasta deste veículo — só essas
// URLs são aceitas.
function isValidPhotoUrl(raw: string, vehicleId: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(".public.blob.vercel-storage.com") &&
      url.pathname.startsWith(`/inspecoes/${vehicleId}/`)
    );
  } catch {
    return false;
  }
}

export async function editInspectionAction(
  _prev: EditInspectionState,
  formData: FormData
): Promise<EditInspectionState> {
  let vehicleId: string;
  let inspectionId: string;
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return { error: "Só o administrador pode editar uma conferência." };
    }

    inspectionId = formData.get("inspectionId")?.toString() ?? "";
    vehicleId = formData.get("vehicleId")?.toString() ?? "";
    if (!inspectionId || !vehicleId) return { error: "Dados incompletos." };

    const km = parseInt(formData.get("km")?.toString() ?? "", 10);
    if (Number.isNaN(km) || km < 0) return { error: "Quilometragem inválida." };
    const relato = formData.get("relato")?.toString().trim() || null;

    const items = formData.getAll("itemId").map((raw) => {
      const id = raw.toString();
      const status =
        formData.get(`status_${id}`)?.toString() === "AVARIA" ? "AVARIA" : "OK";
      return {
        id,
        status: status as "OK" | "AVARIA",
        notes: formData.get(`notes_${id}`)?.toString().trim() || null,
        removePhotoIds: formData.getAll(`removePhoto_${id}`).map((v) => v.toString()),
        newPhotoUrls: formData
          .getAll(`photoUrls_${id}`)
          .map((v) => v.toString())
          .filter((u) => isValidPhotoUrl(u, vehicleId)),
      };
    });

    const result = await editInspection({ inspectionId, km, relato, items });
    vehicleId = result.vehicleId;
  } catch (err) {
    unstable_rethrow(err);
    return {
      error: err instanceof Error ? err.message : "Erro ao salvar a conferência.",
    };
  }

  revalidatePath("/");
  revalidatePath("/ocorrencias");
  revalidatePath("/veiculos");
  revalidatePath(`/veiculos/${vehicleId}`);
  redirect(`/veiculos/${vehicleId}/checklist/${inspectionId}`);
}

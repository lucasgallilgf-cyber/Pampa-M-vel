import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import { getInspectionDetail } from "@/lib/queries";
import EditInspectionForm from "./EditInspectionForm";

export default async function EditInspectionPage(
  props: PageProps<"/veiculos/[id]/checklist/[inspectionId]/editar">
) {
  const session = await requireUser(["ADMIN"]);
  const { id, inspectionId } = await props.params;
  const data = await getInspectionDetail(inspectionId);
  if (!data || data.inspection.vehicleId !== id) notFound();
  const { inspection, items } = data;

  return (
    <AppShell session={session}>
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/veiculos/${id}/checklist/${inspection.id}`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← Voltar para a conferência
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">
          Editar conferência de{" "}
          {new Date(inspection.createdAt).toLocaleDateString("pt-BR")}
        </h1>
        <p className="mb-6 text-sm text-slate-500">
          {inspection.placa} · {inspection.modelo} · Conferido por{" "}
          {inspection.performedByNome}. Corrija o que estiver errado e salve.
        </p>

        <EditInspectionForm
          vehicleId={id}
          inspectionId={inspection.id}
          km={inspection.km}
          relato={inspection.relato ?? ""}
          hasOccurrence={!!inspection.occurrenceId}
          items={items.map((i) => ({
            id: i.id,
            label: i.label ?? "Item",
            category: i.category ?? "Outros",
            status: i.status,
            notes: i.notes ?? "",
            photos: i.photos,
          }))}
        />
      </div>
    </AppShell>
  );
}

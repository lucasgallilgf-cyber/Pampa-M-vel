import Link from "next/link";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { filiais as filiaisTable } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import { executarLembretes } from "@/lib/lembretes";
import {
  BLOCOS,
  BLOCO_INFO,
  listarBlocos,
  listarEmailsManuais,
} from "@/lib/lembreteConfig";
import { remetente } from "@/lib/mailer";
import LembreteForm from "./LembreteForm";
import { AdicionarEmailForm, BlocoConfigForm } from "./BlocoForms";
import { removerEmailAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function LembretesPage() {
  const session = await requireUser(["ADMIN"]);
  const [{ configurado, resultados }, blocos, manuais, listaFiliais] = await Promise.all([
    executarLembretes({ simular: true }),
    listarBlocos(),
    listarEmailsManuais(),
    db.select({ id: filiaisTable.id, nome: filiaisTable.nome }).from(filiaisTable).orderBy(asc(filiaisTable.nome)),
  ]);
  const nomeFilial = new Map(listaFiliais.map((f) => [f.id, f.nome]));
  const comPendencia = resultados.filter((r) => r.status !== "sem_pendencia");

  return (
    <AppShell session={session}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <Link href="/" className="text-sm text-slate-500 hover:underline">
            ← Dashboard
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">Lembretes por e-mail</h1>
          <p className="text-sm text-slate-500">
            De segunda a sexta, às 8h (Cuiabá), o sistema envia de {remetente()} os
            veículos sem checklist no mês e as avarias ainda não resolvidas. Cada
            bloco abaixo tem os seus e-mails e define quais painéis recebe. Só recebe
            quem tem pendência; quem está em mais de um bloco recebe um e-mail só.
          </p>
        </div>

        {!configurado && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            O envio ainda não está configurado. Falta cadastrar CLARA_MAIL_URL e
            CLARA_MAIL_KEY nas variáveis de ambiente deste projeto na Vercel
            (as mesmas do projeto Clara Gastos).
          </p>
        )}

        {BLOCOS.map((bloco, idx) => {
          const info = BLOCO_INFO[bloco];
          const cfg = blocos.find((b) => b.bloco === bloco)!;
          const lista = manuais.filter((m) => m.bloco === bloco);
          const escopoFiliais = info.escopo === "filiais";
          return (
            <section
              key={bloco}
              className={`rounded-xl border bg-white p-5 ${
                cfg.ativo ? "border-slate-200" : "border-slate-200 opacity-70"
              }`}
            >
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                {idx + 1}. {info.titulo}
              </h2>
              <p className="mb-3 mt-1 text-sm text-slate-600">{info.descricao}</p>

              <BlocoConfigForm
                bloco={bloco}
                ativo={cfg.ativo}
                checklist={cfg.checklist}
                avarias={cfg.avarias}
              />

              <div className="mt-4">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
                  E-mails cadastrados aqui ({lista.length})
                </p>
                {lista.length === 0 ? (
                  <p className="text-sm text-slate-500">Nenhum e-mail cadastrado neste bloco.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {lista.map((m) => (
                      <li key={m.id} className="flex items-start justify-between gap-3 py-1.5">
                        <div>
                          <span className="text-slate-900">{m.nome}</span>{" "}
                          <span className="text-slate-500">({m.email})</span>
                          <div className="text-xs text-slate-400">
                            {escopoFiliais
                              ? m.filialIds.map((id) => nomeFilial.get(id) ?? id).join(", ")
                              : "Todas as filiais"}
                          </div>
                        </div>
                        <form action={removerEmailAction}>
                          <input type="hidden" name="id" value={m.id} />
                          <button
                            type="submit"
                            className="text-xs text-red-600 hover:underline"
                          >
                            Remover
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3">
                <AdicionarEmailForm
                  bloco={bloco}
                  escopoFiliais={escopoFiliais}
                  filiais={listaFiliais}
                />
              </div>
            </section>
          );
        })}

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Quem receberia se enviasse agora ({comPendencia.length})
          </h2>
          {comPendencia.length === 0 ? (
            <p className="text-sm text-slate-600">
              Ninguém: não há pendências, ou não há e-mails nos blocos ligados.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">Nome</th>
                    <th className="py-1 pr-3">Bloco</th>
                    <th className="py-1 pr-3">Filiais</th>
                    <th className="py-1 pr-3 text-right">Sem checklist</th>
                    <th className="py-1 text-right">Avarias</th>
                  </tr>
                </thead>
                <tbody>
                  {comPendencia.map((r) => (
                    <tr key={r.email} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 pr-3">
                        {r.nome}
                        <div className="text-xs text-slate-400">{r.email}</div>
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.blocos.map((b) => BLOCO_INFO[b].titulo).join(", ")}
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.filiais.length > 3
                          ? `${r.filiais.length} filiais`
                          : r.filiais.join(", ")}
                      </td>
                      <td className="py-1.5 pr-3 text-right">{r.semChecklist}</td>
                      <td className="py-1.5 text-right">{r.avarias}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <LembreteForm podeEnviar={configurado && comPendencia.length > 0} />
      </div>
    </AppShell>
  );
}

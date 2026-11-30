import Link from "next/link";
import { requireUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import { executarLembretes, emailsAnalistas } from "@/lib/lembretes";
import { remetente } from "@/lib/mailer";
import LembreteForm from "./LembreteForm";

export const dynamic = "force-dynamic";

const PAPEL = { SUPERVISOR: "Supervisor", GERENTE: "Gerente", ANALISTA: "Analista" } as const;

export default async function LembretesPage() {
  const session = await requireUser(["ADMIN"]);
  const { configurado, resultados } = await executarLembretes({ simular: true });
  const analistas = emailsAnalistas();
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
            Toda segunda-feira o sistema envia, de {remetente()}, um e-mail aos
            supervisores (da filial de cada um), gerentes e analistas (todas as
            filiais) com os veículos sem checklist no mês e as avarias ainda não
            resolvidas. Só recebe quem tem pendência.
          </p>
        </div>

        {!configurado && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            O envio ainda não está configurado. Falta cadastrar CLARA_MAIL_URL e
            CLARA_MAIL_KEY nas variáveis de ambiente deste projeto na Vercel
            (as mesmas do projeto Clara Gastos).
          </p>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Analistas que recebem o resumo de todas as filiais
          </h2>
          <p className="text-sm text-slate-700">
            {analistas.length > 0
              ? analistas.join(", ")
              : "Nenhum cadastrado. Adicione os e-mails (separados por vírgula) na variável LEMBRETE_ANALISTAS."}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Quem receberia se enviasse agora ({comPendencia.length})
          </h2>
          {comPendencia.length === 0 ? (
            <p className="text-sm text-slate-600">
              Ninguém: não há pendências, ou não há supervisores/gerentes/analistas com e-mail cadastrado.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">Nome</th>
                    <th className="py-1 pr-3">Papel</th>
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
                      <td className="py-1.5 pr-3">{PAPEL[r.papel]}</td>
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

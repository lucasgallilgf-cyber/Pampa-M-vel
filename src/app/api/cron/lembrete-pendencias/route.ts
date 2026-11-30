import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { executarLembretes } from "@/lib/lembretes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function autorizado(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const recebido = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Lembrete diário em dias úteis (Vercel Cron, ver vercel.json): e-mail aos blocos
 * configurados na tela Lembretes, com os veículos sem checklist no mês e as avarias
 * ainda abertas. A Vercel chama esta rota com "Authorization: Bearer
 * CRON_SECRET".
 *
 * Parâmetros opcionais (para conferir antes de mandar de verdade):
 *   ?simular=1        só lista quem receberia, sem enviar nada
 *   ?teste=a@b.com    manda tudo só para esse endereço, marcado [TESTE]
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 500 });
  }
  if (!autorizado(req)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const simular = req.nextUrl.searchParams.get("simular") === "1";
  const teste = req.nextUrl.searchParams.get("teste") || undefined;

  const { configurado, resultados } = await executarLembretes({
    simular,
    redirecionarPara: teste,
  });
  if (!configurado && !simular) {
    return NextResponse.json(
      { error: "E-mail não configurado (CLARA_MAIL_URL / CLARA_MAIL_KEY).", resultados },
      { status: 503 }
    );
  }
  const enviados = resultados.filter((r) => r.status === "enviado").length;
  const erros = resultados.filter((r) => r.status === "erro").length;
  return NextResponse.json({ ok: erros === 0, enviados, erros, resultados });
}

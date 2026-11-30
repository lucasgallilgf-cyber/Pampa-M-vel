import { and, eq, gte, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  filiais,
  inspections,
  occurrences,
  userFiliais,
  users,
  vehicles,
} from "@/db/schema";
import { currentMonthRange } from "./domain";
import {
  BLOCO_INFO,
  Bloco,
  emailValido,
  listarBlocos,
  listarMembros,
} from "./lembreteConfig";
import { emailConfigurado, enviarEmail } from "./mailer";

const SITE_URL = process.env.APP_URL || "https://frota-checklist.vercel.app";

export type PendenciaFilial = {
  filialId: string;
  filialNome: string;
  totalVeiculos: number;
  semChecklist: { placa: string; modelo: string }[];
  avarias: {
    placa: string;
    modelo: string;
    descricao: string;
    status: "PENDENTE" | "EM_ANDAMENTO";
    desde: Date;
  }[];
};

/**
 * Pendências de todas as filiais: veículos sem checklist no mês e avarias
 * ainda não resolvidas. Mesma regra do dashboard e da aba Veículos (mês
 * corrente; avaria aberta = status diferente de RESOLVIDA). Só devolve
 * filiais que têm algo a cobrar.
 */
export async function carregarPendencias(): Promise<PendenciaFilial[]> {
  const { start, end } = currentMonthRange();

  const [veiculos, conferidosRows, avariasRows] = await Promise.all([
    db
      .select({
        id: vehicles.id,
        placa: vehicles.placa,
        modelo: vehicles.modelo,
        filialId: filiais.id,
        filialNome: filiais.nome,
      })
      .from(vehicles)
      .innerJoin(filiais, eq(vehicles.filialId, filiais.id))
      .orderBy(filiais.nome, vehicles.placa),
    db
      .selectDistinct({ vehicleId: inspections.vehicleId })
      .from(inspections)
      .where(and(gte(inspections.createdAt, start), lt(inspections.createdAt, end))),
    db
      .select({
        vehicleId: occurrences.vehicleId,
        descricao: occurrences.description,
        status: occurrences.status,
        createdAt: occurrences.createdAt,
      })
      .from(occurrences)
      .where(ne(occurrences.status, "RESOLVIDA"))
      .orderBy(occurrences.createdAt),
  ]);

  const conferidos = new Set(conferidosRows.map((r) => r.vehicleId));
  const porVeiculo = new Map(veiculos.map((v) => [v.id, v]));
  const porFilial = new Map<string, PendenciaFilial>();

  const garantir = (filialId: string, filialNome: string) => {
    let f = porFilial.get(filialId);
    if (!f) {
      f = { filialId, filialNome, totalVeiculos: 0, semChecklist: [], avarias: [] };
      porFilial.set(filialId, f);
    }
    return f;
  };

  for (const v of veiculos) {
    const f = garantir(v.filialId, v.filialNome);
    f.totalVeiculos += 1;
    if (!conferidos.has(v.id)) f.semChecklist.push({ placa: v.placa, modelo: v.modelo });
  }
  for (const a of avariasRows) {
    const v = porVeiculo.get(a.vehicleId);
    if (!v) continue;
    garantir(v.filialId, v.filialNome).avarias.push({
      placa: v.placa,
      modelo: v.modelo,
      descricao: a.descricao,
      status: a.status as "PENDENTE" | "EM_ANDAMENTO",
      desde: a.createdAt,
    });
  }

  return Array.from(porFilial.values())
    .filter((f) => f.semChecklist.length > 0 || f.avarias.length > 0)
    .sort((a, b) => a.filialNome.localeCompare(b.filialNome, "pt-BR"));
}

/** Uma regra de recebimento: vem de um bloco (ou de um cadastro dentro dele). */
export type Regra = {
  bloco: Bloco;
  /** null = todas as filiais */
  filialIds: string[] | null;
  checklist: boolean;
  avarias: boolean;
};

export type Destinatario = {
  nome: string;
  email: string;
  /** Uma pessoa pode estar em mais de um bloco: recebe um único e-mail. */
  regras: Regra[];
};

/**
 * Quem recebe, conforme os blocos configurados na tela Lembretes, sempre a
 * partir do cadastro de Usuários. Bloco desligado não envia nada. Usuários
 * inativos ficam de fora. Se a mesma
 * pessoa está em mais de um bloco, ela recebe um único e-mail com a soma do
 * que cada bloco lhe dá (filiais e painéis de cada regra, sem misturar).
 */
export async function carregarDestinatarios(): Promise<Destinatario[]> {
  const [blocos, membros, lista, extras] = await Promise.all([
    listarBlocos(),
    listarMembros(),
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        filialId: users.filialId,
      })
      .from(users)
      .where(eq(users.active, true)),
    db.select({ userId: userFiliais.userId, filialId: userFiliais.filialId }).from(userFiliais),
  ]);

  const extrasPorUsuario = new Map<string, string[]>();
  for (const e of extras) {
    const l = extrasPorUsuario.get(e.userId) ?? [];
    l.push(e.filialId);
    extrasPorUsuario.set(e.userId, l);
  }

  const porEmail = new Map<string, Destinatario>();
  const adicionar = (nome: string, email: string, regra: Regra) => {
    const atual = porEmail.get(email);
    if (!atual) {
      porEmail.set(email, { nome, email, regras: [regra] });
      return;
    }
    atual.regras.push(regra);
    if (atual.nome === atual.email && nome !== email) atual.nome = nome;
  };

  for (const cfg of blocos) {
    if (!cfg.ativo || (!cfg.checklist && !cfg.avarias)) continue;
    const info = BLOCO_INFO[cfg.bloco];
    const base = { bloco: cfg.bloco, checklist: cfg.checklist, avarias: cfg.avarias };

    if (info.cargoAuto) {
      for (const u of lista) {
        if (u.role !== info.cargoAuto) continue;
        const email = u.email.trim().toLowerCase();
        if (!emailValido(email)) continue;
        const ids = new Set(extrasPorUsuario.get(u.id) ?? []);
        if (u.filialId) ids.add(u.filialId);
        if (ids.size === 0) {
          // Supervisor sem filial não tem o que receber; gerente sem filial
          // segue como antes: recebe todas.
          if (info.cargoAuto === "SUPERVISOR") continue;
          adicionar(u.name, email, { ...base, filialIds: null });
        } else {
          adicionar(u.name, email, { ...base, filialIds: Array.from(ids) });
        }
      }
    }

    if (info.porSelecao) {
      for (const m of membros) {
        if (m.bloco !== cfg.bloco || !m.ativo || !emailValido(m.email)) continue;
        if (info.escopo === "todas") {
          adicionar(m.nome, m.email, { ...base, filialIds: null });
        } else if (m.filialIds.length > 0) {
          adicionar(m.nome, m.email, { ...base, filialIds: m.filialIds });
        }
      }
    }
  }

  return Array.from(porEmail.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Blocos (sem repetir) de onde a pessoa recebe. */
export function blocosDoDestinatario(d: Destinatario): Bloco[] {
  return Array.from(new Set(d.regras.map((r) => r.bloco)));
}

/**
 * Pendências que o destinatário deve ver: para cada filial, só entram os
 * painéis (sem checklist / avarias) que alguma regra dele libera naquela
 * filial. Filial que fica sem nada some.
 */
export function pendenciasDoDestinatario(
  todas: PendenciaFilial[],
  d: Destinatario
): PendenciaFilial[] {
  const saida: PendenciaFilial[] = [];
  for (const f of todas) {
    const aplicaveis = d.regras.filter(
      (r) => r.filialIds === null || r.filialIds.includes(f.filialId)
    );
    const verChecklist = aplicaveis.some((r) => r.checklist);
    const verAvarias = aplicaveis.some((r) => r.avarias);
    const copia: PendenciaFilial = {
      ...f,
      semChecklist: verChecklist ? f.semChecklist : [],
      avarias: verAvarias ? f.avarias : [],
    };
    if (copia.semChecklist.length > 0 || copia.avarias.length > 0) saida.push(copia);
  }
  return saida;
}

/** Quais painéis aparecem para esta pessoa (para montar o texto do e-mail). */
export function painelDoDestinatario(d: Destinatario): { checklist: boolean; avarias: boolean } {
  return {
    checklist: d.regras.some((r) => r.checklist),
    avarias: d.regras.some((r) => r.avarias),
  };
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resumir(texto: string, max = 160): string {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

function diasDesde(d: Date): number {
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}

function mesReferencia(): string {
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Cuiaba",
  }).format(new Date());
}

export function montarEmail(
  nome: string,
  pendencias: PendenciaFilial[],
  painel: { checklist: boolean; avarias: boolean } = { checklist: true, avarias: true }
): { assunto: string; html: string } {
  const totalSem = pendencias.reduce((s, f) => s + f.semChecklist.length, 0);
  const totalAv = pendencias.reduce((s, f) => s + f.avarias.length, 0);
  const mes = mesReferencia();

  const partes: string[] = [];
  if (totalSem > 0) partes.push(`${totalSem} veículo(s) sem checklist`);
  if (totalAv > 0) partes.push(`${totalAv} avaria(s) em aberto`);
  const assunto = `Frota Pampa — ${partes.join(" e ")} (${mes})`;

  const th = "padding:6px 10px;text-align:left;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;";
  const td = "padding:6px 10px;font-size:13px;color:#0f172a;border-bottom:1px solid #f1f5f9;vertical-align:top;";

  const resumo =
    pendencias.length > 1
      ? `<table style="border-collapse:collapse;width:100%;margin:12px 0 4px;">
  <tr><th style="${th}">Filial</th>${painel.checklist ? `<th style="${th}text-align:right;">Veículos</th><th style="${th}text-align:right;">Sem checklist</th>` : ""}${painel.avarias ? `<th style="${th}text-align:right;">Avarias abertas</th>` : ""}</tr>
  ${pendencias
    .map(
      (f) =>
        `<tr><td style="${td}">${esc(f.filialNome)}</td>${painel.checklist ? `<td style="${td}text-align:right;">${f.totalVeiculos}</td><td style="${td}text-align:right;">${f.semChecklist.length}</td>` : ""}${painel.avarias ? `<td style="${td}text-align:right;">${f.avarias.length}</td>` : ""}</tr>`
    )
    .join("")}
</table>`
      : "";

  const blocos = pendencias
    .map((f) => {
      const sem =
        f.semChecklist.length > 0
          ? `<p style="margin:12px 0 4px;font-size:13px;font-weight:600;color:#c2410c;">Checklist do mês ainda não feito (${f.semChecklist.length} de ${f.totalVeiculos})</p>
<table style="border-collapse:collapse;width:100%;">
  <tr><th style="${th}">Placa</th><th style="${th}">Modelo</th></tr>
  ${f.semChecklist
    .map((v) => `<tr><td style="${td}"><b>${esc(v.placa)}</b></td><td style="${td}">${esc(v.modelo)}</td></tr>`)
    .join("")}
</table>`
          : "";
      const av =
        f.avarias.length > 0
          ? `<p style="margin:16px 0 4px;font-size:13px;font-weight:600;color:#b91c1c;">Avarias ainda não resolvidas (${f.avarias.length})</p>
<table style="border-collapse:collapse;width:100%;">
  <tr><th style="${th}">Placa</th><th style="${th}">Modelo</th><th style="${th}">Avaria</th><th style="${th}">Situação</th><th style="${th}">Aberta há</th></tr>
  ${f.avarias
    .map(
      (a) =>
        `<tr><td style="${td}"><b>${esc(a.placa)}</b></td><td style="${td}">${esc(a.modelo)}</td><td style="${td}">${esc(resumir(a.descricao))}</td><td style="${td}">${a.status === "EM_ANDAMENTO" ? "Em andamento" : "Pendente"}</td><td style="${td}">${diasDesde(a.desde)} dia(s)</td></tr>`
    )
    .join("")}
</table>`
          : "";
      return `<div style="margin-top:24px;padding-top:12px;border-top:2px solid #0f172a;">
<h2 style="margin:0;font-size:16px;color:#0f172a;">${esc(f.filialNome)}</h2>${sem}${av}</div>`;
    })
    .join("");

  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:720px;margin:0 auto;color:#0f172a;">
<h1 style="font-size:18px;margin:0 0 8px;">Pendências da frota — ${esc(mes)}</h1>
<p style="font-size:14px;line-height:1.5;margin:0 0 4px;">Olá, ${esc(nome)}. Abaixo ${
    painel.checklist && painel.avarias
      ? "estão os veículos que ainda não tiveram o checklist deste mês e as avarias que continuam em aberto"
      : painel.checklist
        ? "estão os veículos que ainda não tiveram o checklist deste mês"
        : "estão as avarias que continuam em aberto"
  }${pendencias.length > 1 ? " nas filiais sob sua responsabilidade" : " na sua filial"}. Por favor, acompanhe a regularização.</p>
${resumo}${blocos}
<p style="margin-top:24px;"><a href="${esc(SITE_URL)}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px;">Abrir o Controle de Frota</a></p>
<p style="margin-top:20px;font-size:12px;color:#94a3b8;">E-mail automático do Controle de Frota Pampa. Quando a pendência for regularizada, o veículo sai desta lista.</p>
</div>`;

  return { assunto, html };
}

export type ResultadoEnvio = {
  nome: string;
  email: string;
  blocos: Bloco[];
  filiais: string[];
  semChecklist: number;
  avarias: number;
  status: "enviado" | "simulado" | "sem_pendencia" | "erro";
  erro?: string;
};

/**
 * Monta e (a menos que `simular`) envia os e-mails. `redirecionarPara`
 * manda tudo para um único endereço (modo teste), com "[TESTE]" no assunto,
 * sem tocar nos destinatários reais.
 */
export async function executarLembretes(opts: {
  simular?: boolean;
  redirecionarPara?: string;
} = {}): Promise<{ configurado: boolean; resultados: ResultadoEnvio[] }> {
  const configurado = emailConfigurado();
  const [todas, destinatarios] = await Promise.all([
    carregarPendencias(),
    carregarDestinatarios(),
  ]);

  const resultados: ResultadoEnvio[] = [];
  for (const d of destinatarios) {
    const doDest = pendenciasDoDestinatario(todas, d);
    const base: ResultadoEnvio = {
      nome: d.nome,
      email: d.email,
      blocos: blocosDoDestinatario(d),
      filiais: doDest.map((f) => f.filialNome),
      semChecklist: doDest.reduce((s, f) => s + f.semChecklist.length, 0),
      avarias: doDest.reduce((s, f) => s + f.avarias.length, 0),
      status: "simulado",
    };
    if (doDest.length === 0) {
      resultados.push({ ...base, status: "sem_pendencia" });
      continue;
    }
    if (opts.simular || !configurado) {
      resultados.push(base);
      continue;
    }
    try {
      const { assunto, html } = montarEmail(d.nome, doDest, painelDoDestinatario(d));
      await enviarEmail({
        para: [opts.redirecionarPara ?? d.email],
        assunto: opts.redirecionarPara ? `[TESTE para ${d.email}] ${assunto}` : assunto,
        html,
      });
      resultados.push({ ...base, status: "enviado" });
    } catch (err) {
      resultados.push({
        ...base,
        status: "erro",
        erro: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { configurado, resultados };
}

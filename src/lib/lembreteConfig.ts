import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Blocos de destinatários do lembrete por e-mail. Quem recebe sempre vem do
 * cadastro de Usuários (nome, e-mail, filial principal e "outras filiais que
 * também gerencia"): nada de lista de e-mails paralela. Cada bloco tem as
 * suas próprias opções (ligado/desligado e quais painéis recebe).
 *
 *  - escopo "filiais": a pessoa só vê as filiais do cadastro dela;
 *  - escopo "todas": vê todas as filiais;
 *  - cargoAuto: usuários com aquele cargo entram sozinhos no bloco;
 *  - porSelecao: o ADMIN escolhe, na tela Lembretes, quais usuários
 *    cadastrados fazem parte do bloco.
 */
export const BLOCOS = [
  "ANALISTAS",
  "SUPERVISORES",
  "GERENTES",
  "CORPORATIVO",
  "DIRETORIA",
] as const;
export type Bloco = (typeof BLOCOS)[number];

export const BLOCO_INFO: Record<
  Bloco,
  {
    titulo: string;
    escopo: "filiais" | "todas";
    /** Usuários do cadastro com este cargo entram sozinhos no bloco. */
    cargoAuto: "SUPERVISOR" | "GERENTE" | null;
    /** O ADMIN escolhe os usuários do bloco na tela Lembretes. */
    porSelecao: boolean;
    descricao: string;
  }
> = {
  ANALISTAS: {
    titulo: "Analistas",
    escopo: "filiais",
    cargoAuto: null,
    porSelecao: true,
    descricao:
      "Escolha entre os usuários cadastrados. Cada analista recebe as filiais que estão no cadastro dele (principal + adicionais).",
  },
  SUPERVISORES: {
    titulo: "Supervisores",
    escopo: "filiais",
    cargoAuto: "SUPERVISOR",
    porSelecao: false,
    descricao:
      "Todos os usuários com cargo Supervisor entram sozinhos, com as filiais do cadastro (principal + adicionais).",
  },
  GERENTES: {
    titulo: "Gerentes",
    escopo: "filiais",
    cargoAuto: "GERENTE",
    porSelecao: false,
    descricao:
      "Todos os usuários com cargo Gerente entram sozinhos, com as filiais do cadastro (principal + adicionais). Gerente sem filial cadastrada recebe todas.",
  },
  CORPORATIVO: {
    titulo: "Corporativo",
    escopo: "todas",
    cargoAuto: null,
    porSelecao: true,
    descricao: "Escolha entre os usuários cadastrados. Recebem todas as filiais.",
  },
  DIRETORIA: {
    titulo: "Diretoria",
    escopo: "todas",
    cargoAuto: null,
    porSelecao: true,
    descricao: "Escolha entre os usuários cadastrados. Recebem todas as filiais.",
  },
};

export type BlocoConfig = {
  bloco: Bloco;
  ativo: boolean;
  /** Recebe a lista de veículos sem checklist no mês. */
  checklist: boolean;
  /** Recebe a lista de avarias ainda não resolvidas. */
  avarias: boolean;
};

export type Membro = {
  bloco: Bloco;
  userId: string;
  nome: string;
  email: string;
  ativo: boolean;
  /** Filial principal + adicionais do cadastro de Usuários. */
  filialIds: string[];
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function emailValido(email: string): boolean {
  return EMAIL_RE.test(email);
}

export function ehBloco(valor: string): valor is Bloco {
  return (BLOCOS as readonly string[]).includes(valor);
}

let tabelasProntas: Promise<void> | null = null;

/** Cria as tabelas na primeira vez (idempotente), sem exigir /api/migrate. */
export function ensureLembreteTables(): Promise<void> {
  tabelasProntas ??= (async () => {
    await db.execute(
      sql.raw(`CREATE TABLE IF NOT EXISTS "lembrete_blocos" (
        "bloco" text PRIMARY KEY,
        "ativo" boolean NOT NULL DEFAULT true,
        "checklist" boolean NOT NULL DEFAULT true,
        "avarias" boolean NOT NULL DEFAULT true
      )`)
    );
    await db.execute(
      sql.raw(`CREATE TABLE IF NOT EXISTS "lembrete_membros" (
        "bloco" text NOT NULL,
        "user_id" text NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        PRIMARY KEY ("bloco", "user_id")
      )`)
    );
  })().catch((err) => {
    tabelasProntas = null;
    throw err;
  });
  return tabelasProntas;
}

export async function listarBlocos(): Promise<BlocoConfig[]> {
  await ensureLembreteTables();
  const rows = (await db.execute(
    sql`select bloco, ativo, checklist, avarias from lembrete_blocos`
  )) as unknown as {
    bloco: string;
    ativo: boolean;
    checklist: boolean;
    avarias: boolean;
  }[];
  const porBloco = new Map(rows.map((r) => [r.bloco, r]));
  return BLOCOS.map((bloco) => {
    const r = porBloco.get(bloco);
    return {
      bloco,
      ativo: r?.ativo ?? true,
      checklist: r?.checklist ?? true,
      avarias: r?.avarias ?? true,
    };
  });
}

export async function salvarBloco(config: BlocoConfig): Promise<void> {
  await ensureLembreteTables();
  await db.execute(sql`
    insert into lembrete_blocos (bloco, ativo, checklist, avarias)
    values (${config.bloco}, ${config.ativo}, ${config.checklist}, ${config.avarias})
    on conflict (bloco) do update
      set ativo = excluded.ativo,
          checklist = excluded.checklist,
          avarias = excluded.avarias
  `);
}

/** Usuários escolhidos para os blocos "por seleção" (com dados do cadastro). */
export async function listarMembros(): Promise<Membro[]> {
  await ensureLembreteTables();
  const rows = (await db.execute(sql`
    select m.bloco, u.id as user_id, u.name, u.email, u.active, u.filial_id,
           coalesce(
             (select string_agg(uf.filial_id, ',') from user_filiais uf where uf.user_id = u.id),
             ''
           ) as extras
    from lembrete_membros m
    join users u on u.id = m.user_id
    order by m.bloco, lower(u.name)
  `)) as unknown as {
    bloco: string;
    user_id: string;
    name: string;
    email: string;
    active: boolean;
    filial_id: string | null;
    extras: string;
  }[];
  return rows
    .filter((r) => ehBloco(r.bloco))
    .map((r) => {
      const ids = new Set(r.extras.split(",").filter(Boolean));
      if (r.filial_id) ids.add(r.filial_id);
      return {
        bloco: r.bloco as Bloco,
        userId: r.user_id,
        nome: r.name,
        email: r.email.trim().toLowerCase(),
        ativo: r.active,
        filialIds: Array.from(ids),
      };
    });
}

export async function adicionarMembro(bloco: Bloco, userId: string): Promise<void> {
  await ensureLembreteTables();
  if (!BLOCO_INFO[bloco].porSelecao) {
    throw new Error("Este bloco é preenchido automaticamente pelo cargo.");
  }
  const existe = (await db.execute(
    sql`select 1 as ok from users where id = ${userId}`
  )) as unknown as unknown[];
  if (existe.length === 0) throw new Error("Usuário não encontrado.");
  await db.execute(sql`
    insert into lembrete_membros (bloco, user_id) values (${bloco}, ${userId})
    on conflict (bloco, user_id) do nothing
  `);
}

export async function removerMembro(bloco: Bloco, userId: string): Promise<void> {
  await ensureLembreteTables();
  await db.execute(
    sql`delete from lembrete_membros where bloco = ${bloco} and user_id = ${userId}`
  );
}

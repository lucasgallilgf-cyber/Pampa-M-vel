import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Blocos de destinatários do lembrete por e-mail. Cada bloco tem as suas
 * próprias opções (ligado/desligado e quais painéis recebe) e, quando é o
 * caso, uma lista de e-mails cadastrada na tela Lembretes.
 *
 *  - escopo "filiais": cada e-mail só vê as filiais dele;
 *  - escopo "todas": vê todas as filiais;
 *  - auto: além da lista, entram os usuários cadastrados com aquele cargo
 *    (a filial principal + "outras filiais que também gerencia").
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
    descricao: string;
  }
> = {
  ANALISTAS: {
    titulo: "Analistas",
    escopo: "filiais",
    cargoAuto: null,
    descricao: "Recebem só as filiais escolhidas para cada e-mail.",
  },
  SUPERVISORES: {
    titulo: "Supervisores",
    escopo: "filiais",
    cargoAuto: "SUPERVISOR",
    descricao:
      "Os supervisores cadastrados entram sozinhos, com a filial deles (principal + adicionais). Dá para acrescentar outros e-mails.",
  },
  GERENTES: {
    titulo: "Gerentes",
    escopo: "filiais",
    cargoAuto: "GERENTE",
    descricao:
      "Os gerentes cadastrados entram sozinhos, com as filiais deles (principal + adicionais). Gerente sem filial cadastrada recebe todas. Dá para acrescentar outros e-mails.",
  },
  CORPORATIVO: {
    titulo: "Corporativo",
    escopo: "todas",
    cargoAuto: null,
    descricao: "Recebem todas as filiais.",
  },
  DIRETORIA: {
    titulo: "Diretoria",
    escopo: "todas",
    cargoAuto: null,
    descricao: "Recebem todas as filiais.",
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

export type EmailManual = {
  id: string;
  bloco: Bloco;
  nome: string;
  email: string;
  /** Vazio nos blocos que recebem todas as filiais. */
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
      sql.raw(`CREATE TABLE IF NOT EXISTS "lembrete_emails" (
        "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
        "bloco" text NOT NULL,
        "nome" text NOT NULL,
        "email" text NOT NULL,
        "filial_ids" text NOT NULL DEFAULT '',
        "created_at" timestamp NOT NULL DEFAULT now(),
        UNIQUE ("bloco", "email")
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

export async function listarEmailsManuais(): Promise<EmailManual[]> {
  await ensureLembreteTables();
  const rows = (await db.execute(
    sql`select id, bloco, nome, email, filial_ids from lembrete_emails order by bloco, lower(nome), email`
  )) as unknown as {
    id: string;
    bloco: string;
    nome: string;
    email: string;
    filial_ids: string;
  }[];
  return rows
    .filter((r) => ehBloco(r.bloco))
    .map((r) => ({
      id: r.id,
      bloco: r.bloco as Bloco,
      nome: r.nome,
      email: r.email,
      filialIds: r.filial_ids.split(",").filter(Boolean),
    }));
}

export async function adicionarEmailManual(input: {
  bloco: Bloco;
  nome: string;
  email: string;
  filialIds: string[];
}): Promise<void> {
  await ensureLembreteTables();
  const email = input.email.trim().toLowerCase();
  if (!emailValido(email)) throw new Error("E-mail inválido.");
  const escopoFiliais = BLOCO_INFO[input.bloco].escopo === "filiais";
  const filialIds = escopoFiliais
    ? Array.from(new Set(input.filialIds.filter(Boolean)))
    : [];
  if (escopoFiliais && filialIds.length === 0) {
    throw new Error("Escolha ao menos uma filial para este e-mail.");
  }
  const nome = input.nome.trim() || email;
  await db.execute(sql`
    insert into lembrete_emails (bloco, nome, email, filial_ids)
    values (${input.bloco}, ${nome}, ${email}, ${filialIds.join(",")})
    on conflict (bloco, email) do update
      set nome = excluded.nome, filial_ids = excluded.filial_ids
  `);
}

export async function removerEmailManual(id: string): Promise<void> {
  await ensureLembreteTables();
  await db.execute(sql`delete from lembrete_emails where id = ${id}`);
}

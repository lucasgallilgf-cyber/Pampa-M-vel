import {
  pgTable,
  text,
  varchar,
  integer,
  timestamp,
  boolean,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createId } from "@/lib/id";

export const roleEnum = pgEnum("role", [
  "ADMIN",
  "GERENTE",
  "SUPERVISOR",
  "CONDUTOR",
]);

export const itemStatusEnum = pgEnum("item_status", [
  "OK",
  "AVARIA",
  "NAO_APLICAVEL",
]);

export const inspectionStatusEnum = pgEnum("inspection_status", [
  "OK",
  "COM_AVARIA",
]);

export const occurrenceStatusEnum = pgEnum("occurrence_status", [
  "PENDENTE",
  "EM_ANDAMENTO",
  "RESOLVIDA",
]);

export const signatureRoleEnum = pgEnum("signature_role", [
  "CONDUTOR",
  "SUPERVISOR",
  "GERENTE",
]);

export const revisionStatusEnum = pgEnum("revision_status", [
  "PENDENTE",
  "FEITO",
]);

export const filiais = pgTable("filiais", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  nome: text("nome").notNull(),
  codigo: text("codigo").notNull().unique(),
  empresa: text("empresa"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  filialId: text("filial_id").references(() => filiais.id),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Filiais adicionais que um usuário (tipicamente Gerente/Supervisor)
 * também atende, além da filial principal em users.filialId. Hoje é só
 * informativo — não restringe o que o usuário vê ou consegue gerenciar no
 * sistema (isso continua igual para todo mundo), serve apenas para deixar
 * registrado quais filiais ele acumula.
 */
export const userFiliais = pgTable(
  "user_filiais",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    filialId: text("filial_id")
      .notNull()
      .references(() => filiais.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("user_filiais_user_filial_idx").on(t.userId, t.filialId),
  ]
);

export const checklistItemDefs = pgTable("checklist_item_defs", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  label: text("label").notNull(),
  category: text("category").notNull(),
  order: integer("order").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
  /** Exige ao menos uma foto neste item mesmo com status OK. */
  photoRequired: boolean("photo_required").default(false).notNull(),
  /** Palavras (separadas por vírgula) que, se aparecerem no modelo do
   * veículo, fazem o item não se aplicar a ele (ex.: "Strada" no item
   * "Bancos traseiro"). Vazio = vale para todos. */
  excludedModelos: text("excluded_modelos"),
});

export const vehicles = pgTable(
  "vehicles",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    placa: text("placa").notNull().unique(),
    modelo: text("modelo").notNull(),
    marca: text("marca").notNull(),
    anoFabricacao: integer("ano_fabricacao"),
    filialId: text("filial_id")
      .notNull()
      .references(() => filiais.id),
    kmAtual: integer("km_atual").default(0).notNull(),
    assignedCondutorId: text("assigned_condutor_id").references(() => users.id),
    centroCusto: text("centro_custo"),
    condutorNome: text("condutor_nome"),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("vehicles_filial_idx").on(t.filialId)]
);

export const inspections = pgTable(
  "inspections",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => vehicles.id),
    performedById: text("performed_by_id")
      .notNull()
      .references(() => users.id),
    km: integer("km").notNull(),
    status: inspectionStatusEnum("status").default("OK").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("inspections_vehicle_idx").on(t.vehicleId),
    index("inspections_created_idx").on(t.createdAt),
  ]
);

export const inspectionItems = pgTable(
  "inspection_items",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    inspectionId: text("inspection_id")
      .notNull()
      .references(() => inspections.id, { onDelete: "cascade" }),
    itemDefId: text("item_def_id")
      .notNull()
      .references(() => checklistItemDefs.id),
    status: itemStatusEnum("status").default("OK").notNull(),
    notes: text("notes"),
  },
  (t) => [index("inspection_items_inspection_idx").on(t.inspectionId)]
);

export const occurrences = pgTable(
  "occurrences",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    inspectionId: text("inspection_id")
      .notNull()
      .unique()
      .references(() => inspections.id),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => vehicles.id),
    description: text("description").notNull(),
    relato: text("relato"),
    status: occurrenceStatusEnum("status").default("PENDENTE").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at"),
    resolutionNotes: text("resolution_notes"),
  },
  (t) => [
    index("occurrences_vehicle_idx").on(t.vehicleId),
    index("occurrences_status_idx").on(t.status),
  ]
);

export const signatures = pgTable(
  "signatures",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Uma assinatura pertence OU a uma ocorrência (fluxo de avaria — condutor
    // + supervisor + gerente, em ordem) OU direto a uma conferência sem
    // avaria (só o supervisor, ver inspectionId abaixo) — nunca as duas.
    occurrenceId: text("occurrence_id").references(() => occurrences.id, {
      onDelete: "cascade",
    }),
    inspectionId: text("inspection_id").references(() => inspections.id, {
      onDelete: "cascade",
    }),
    role: signatureRoleEnum("role").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    userNameSnap: text("user_name_snap").notNull(),
    signatureImageUrl: text("signature_image_url"),
    signedAt: timestamp("signed_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("signatures_occurrence_role_idx").on(t.occurrenceId, t.role),
    uniqueIndex("signatures_inspection_role_idx").on(t.inspectionId, t.role),
  ]
);

/**
 * Registro de cada transferência de veículo entre filiais/centros de custo
 * (mudança feita em Editar veículo). Só um histórico — a contagem de frota
 * por filial já reflete a filial atual do veículo normalmente (é o mesmo
 * veículo, então o total geral não muda, só sai de uma filial e entra em
 * outra).
 */
export const vehicleTransfers = pgTable(
  "vehicle_transfers",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    fromFilialId: text("from_filial_id").references(() => filiais.id),
    toFilialId: text("to_filial_id").references(() => filiais.id),
    fromCentroCusto: text("from_centro_custo"),
    toCentroCusto: text("to_centro_custo"),
    transferredById: text("transferred_by_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("vehicle_transfers_vehicle_idx").on(t.vehicleId)]
);

/**
 * Link de assinatura sem login — gerado pelo Admin/Supervisor pra mandar por
 * WhatsApp pra quem precisa assinar (condutor/supervisor/gerente) mas não
 * necessariamente usa o sistema no dia a dia. Um link vale pra uma etapa
 * (occurrenceId + role) e um usuário específico (userId) — quem abre o link
 * não escolhe quem está assinando, isso já foi decidido por quem gerou o
 * link. Regenerar o link pra mesma etapa substitui o token anterior (ver
 * índice único abaixo), então links antigos enviados por engano deixam de
 * funcionar sozinhos.
 */
export const signatureLinks = pgTable(
  "signature_links",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    token: text("token").notNull().unique(),
    occurrenceId: text("occurrence_id")
      .notNull()
      .references(() => occurrences.id, { onDelete: "cascade" }),
    role: signatureRoleEnum("role").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    createdById: text("created_by_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at"),
    usedAt: timestamp("used_at"),
  },
  (t) => [
    uniqueIndex("signature_links_occurrence_role_idx").on(
      t.occurrenceId,
      t.role
    ),
  ]
);

/**
 * Controle de revisões preventivas por quilometragem — uma linha por marco
 * de 10.000 km atingido/a atingir por veículo (10k, 20k, 30k...). A "próxima
 * revisão" de cada veículo é sempre calculada em código a partir do
 * vehicles.kmAtual (não fica guardada aqui); esta tabela só existe pra
 * registrar o status (feito/pendente) e os detalhes de cada marco
 * específico — se não houver linha aqui pra um marco, ele é tratado como
 * pendente e sem observação.
 */
export const vehicleRevisions = pgTable(
  "vehicle_revisions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    kmAlvo: integer("km_alvo").notNull(),
    status: revisionStatusEnum("status").default("PENDENTE").notNull(),
    dataRevisao: timestamp("data_revisao"),
    kmRevisao: integer("km_revisao"),
    observacao: text("observacao"),
    updatedById: text("updated_by_id").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("vehicle_revisions_vehicle_km_idx").on(t.vehicleId, t.kmAlvo),
    index("vehicle_revisions_vehicle_idx").on(t.vehicleId),
  ]
);

export const maintenanceRecords = pgTable("maintenance_records", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  occurrenceId: text("occurrence_id")
    .notNull()
    .unique()
    .references(() => occurrences.id),
  vehicleId: text("vehicle_id")
    .notNull()
    .references(() => vehicles.id),
  description: text("description").notNull(),
  status: occurrenceStatusEnum("status").default("PENDENTE").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
  notes: text("notes"),
});

export const photos = pgTable("photos", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  url: text("url").notNull(),
  inspectionItemId: text("inspection_item_id").references(
    () => inspectionItems.id,
    { onDelete: "cascade" }
  ),
  occurrenceId: text("occurrence_id").references(() => occurrences.id, {
    onDelete: "cascade",
  }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---- relations ----

export const filiaisRelations = relations(filiais, ({ many }) => ({
  vehicles: many(vehicles),
  users: many(users),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  filial: one(filiais, { fields: [users.filialId], references: [filiais.id] }),
  inspections: many(inspections),
  signatures: many(signatures),
  assignedVehicles: many(vehicles),
  outrasFiliais: many(userFiliais),
}));

export const userFiliaisRelations = relations(userFiliais, ({ one }) => ({
  user: one(users, { fields: [userFiliais.userId], references: [users.id] }),
  filial: one(filiais, {
    fields: [userFiliais.filialId],
    references: [filiais.id],
  }),
}));

export const vehiclesRelations = relations(vehicles, ({ one, many }) => ({
  filial: one(filiais, {
    fields: [vehicles.filialId],
    references: [filiais.id],
  }),
  assignedCondutor: one(users, {
    fields: [vehicles.assignedCondutorId],
    references: [users.id],
  }),
  inspections: many(inspections),
  occurrences: many(occurrences),
}));

export const inspectionsRelations = relations(inspections, ({ one, many }) => ({
  vehicle: one(vehicles, {
    fields: [inspections.vehicleId],
    references: [vehicles.id],
  }),
  performedBy: one(users, {
    fields: [inspections.performedById],
    references: [users.id],
  }),
  items: many(inspectionItems),
  occurrence: one(occurrences, {
    fields: [inspections.id],
    references: [occurrences.inspectionId],
  }),
  signatures: many(signatures),
}));

export const inspectionItemsRelations = relations(
  inspectionItems,
  ({ one, many }) => ({
    inspection: one(inspections, {
      fields: [inspectionItems.inspectionId],
      references: [inspections.id],
    }),
    itemDef: one(checklistItemDefs, {
      fields: [inspectionItems.itemDefId],
      references: [checklistItemDefs.id],
    }),
    photos: many(photos),
  })
);

export const occurrencesRelations = relations(occurrences, ({ one, many }) => ({
  inspection: one(inspections, {
    fields: [occurrences.inspectionId],
    references: [inspections.id],
  }),
  vehicle: one(vehicles, {
    fields: [occurrences.vehicleId],
    references: [vehicles.id],
  }),
  signatures: many(signatures),
  maintenanceRecord: one(maintenanceRecords, {
    fields: [occurrences.id],
    references: [maintenanceRecords.occurrenceId],
  }),
  photos: many(photos),
}));

export const signaturesRelations = relations(signatures, ({ one }) => ({
  occurrence: one(occurrences, {
    fields: [signatures.occurrenceId],
    references: [occurrences.id],
  }),
  inspection: one(inspections, {
    fields: [signatures.inspectionId],
    references: [inspections.id],
  }),
  user: one(users, { fields: [signatures.userId], references: [users.id] }),
}));

export const vehicleTransfersRelations = relations(
  vehicleTransfers,
  ({ one }) => ({
    vehicle: one(vehicles, {
      fields: [vehicleTransfers.vehicleId],
      references: [vehicles.id],
    }),
    fromFilial: one(filiais, {
      fields: [vehicleTransfers.fromFilialId],
      references: [filiais.id],
    }),
    toFilial: one(filiais, {
      fields: [vehicleTransfers.toFilialId],
      references: [filiais.id],
    }),
    transferredBy: one(users, {
      fields: [vehicleTransfers.transferredById],
      references: [users.id],
    }),
  })
);

export const checklistItemDefsRelations = relations(
  checklistItemDefs,
  ({ many }) => ({
    items: many(inspectionItems),
  })
);

export const photosRelations = relations(photos, ({ one }) => ({
  inspectionItem: one(inspectionItems, {
    fields: [photos.inspectionItemId],
    references: [inspectionItems.id],
  }),
  occurrence: one(occurrences, {
    fields: [photos.occurrenceId],
    references: [occurrences.id],
  }),
}));

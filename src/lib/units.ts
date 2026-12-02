/**
 * Unidades (setores) que usam o sistema — fase 1 do projeto de múltiplas unidades.
 *
 * Nesta fase existe só a unidade principal: tudo o que já existe e tudo o que for criado
 * fica marcado com DEFAULT_UNIT_ID. Nada muda na tela; os filtros e as regras por unidade
 * vêm na fase 2. O mesmo ID é usado pelo script de migração (scripts/unidades-migrar.ts).
 */
export const DEFAULT_UNIT_ID = 'principal';
export const DEFAULT_UNIT_NAME = 'Unidade Principal';

/** Garante a unidade no registro, sem trocar a de quem já tem uma. */
export const withUnit = <T extends object>(data: T): T & { unitId: string } => ({
  unitId: DEFAULT_UNIT_ID,
  ...data,
}) as T & { unitId: string };

/** Garante a lista de unidades de um dentista/atendente, sem trocar a de quem já tem. */
export const withUnitIds = <T extends object>(data: T): T & { unitIds: string[] } => ({
  unitIds: [DEFAULT_UNIT_ID],
  ...data,
}) as T & { unitIds: string[] };

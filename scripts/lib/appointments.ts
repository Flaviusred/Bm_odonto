/**
 * Regras comuns aos scripts que analisam agendamentos.
 */

/** Situações em que o agendamento está encerrado (não está mais "em aberto"). */
export const FINALIZED_STATUSES = new Set<string>([
  'completed', 'Concluído',
  'cancelled', 'Cancelado',
  'blocked', 'Bloqueado',
  'no_show', // falta registrada
]);

/**
 * Converte data ("AAAA-MM-DD" ou "DD/MM/AAAA") e hora ("HH:MM") do agendamento, que estão no horário
 * da Paraíba (UTC-3, sem horário de verão), para um instante absoluto. Não depende do fuso do servidor
 * (que roda em UTC): antes, "14:00" era lido como 14:00 UTC = 11:00 na Paraíba.
 */
export function parseAppointmentDateTime(date: string, time: string): Date {
  let day: number;
  let month: number;
  let year: number;
  if (date.includes('/')) {
    const [dayPart, monthPart, yearPart] = date.split('/');
    day = Number(dayPart); month = Number(monthPart) - 1; year = Number(yearPart);
  } else {
    const [yearPart, monthPart, dayPart] = date.split('-');
    year = Number(yearPart); month = Number(monthPart) - 1; day = Number(dayPart);
  }
  const [hours, minutes] = String(time || '00:00').split(':').map(Number);
  const result = new Date(Date.UTC(year, month, day, hours + 3, minutes || 0, 0, 0));
  if (Number.isNaN(result.getTime())) throw new Error(`Data/hora inválida: ${date} ${time}`);
  return result;
}

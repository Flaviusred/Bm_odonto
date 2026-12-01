/**
 * Relatório (somente leitura) de agendamentos VENCIDOS EM ABERTO: a data/hora já passou e a
 * situação ainda não é Concluído, Cancelado, Falta ou Bloqueado. Serve para a equipe dar baixa
 * (concluir, cancelar ou registrar falta) em cada um.
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run agendamentos:vencidos
 *   ... npm run agendamentos:vencidos -- --csv=/root/agendamentos-vencidos.csv   (gera planilha)
 *
 * O CSV contém nomes de pacientes: apague o arquivo depois de usar.
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { FINALIZED_STATUSES, parseAppointmentDateTime } from './lib/appointments';

dotenv.config();

const IS_EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const csvArg = process.argv.find((a) => a.startsWith('--csv'));
const csvPath = csvArg ? (csvArg.includes('=') ? csvArg.split('=')[1] : 'agendamentos-vencidos.csv') : '';

const clientConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));
const databaseId = String(clientConfig.firestoreDatabaseId || '').trim();
const app = (() => {
  if (IS_EMULATOR) return initializeApp({ projectId: 'demo-bm-odonto' });
  const projectId = process.env.FIREBASE_PROJECT_ID || clientConfig.projectId;
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (keyPath && fs.existsSync(keyPath)) return initializeApp({ credential: cert(JSON.parse(fs.readFileSync(path.resolve(keyPath), 'utf-8'))), projectId });
  if (process.env.FIREBASE_SERVICE_ACCOUNT) return initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)), projectId });
  return initializeApp({ credential: applicationDefault(), projectId });
})();
const db = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);

const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Agendado', Agendado: 'Agendado', confirmed: 'Confirmado', Confirmado: 'Confirmado',
};

const fmtDate = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

const main = async () => {
  const now = new Date();
  const [aptSnap, patSnap, denSnap] = await Promise.all([
    db.collection('appointments').get(),
    db.collection('patients').get(),
    db.collection('dentists').get(),
  ]);
  const patientName = new Map(patSnap.docs.map((d) => [d.id, String(d.data()?.name || '')]));
  const dentistName = new Map(denSnap.docs.map((d) => [d.id, String(d.data()?.name || '')]));

  type Row = { when: Date; date: string; time: string; patient: string; dentist: string; status: string; id: string; days: number };
  const rows: Row[] = [];
  let invalid = 0;
  for (const doc of aptSnap.docs) {
    const a = doc.data() || {};
    if (!a.date || !a.time || !a.status || FINALIZED_STATUSES.has(a.status)) continue;
    let when: Date;
    try { when = parseAppointmentDateTime(String(a.date), String(a.time)); } catch { invalid++; continue; }
    if (when >= now) continue;
    rows.push({
      when, date: fmtDate(when), time: String(a.time), id: doc.id,
      patient: patientName.get(a.patientId) || `(paciente ${a.patientId || '?'} não encontrado)`,
      dentist: dentistName.get(a.dentistId) || `(dentista ${a.dentistId || '?'} não encontrado)`,
      status: STATUS_LABELS[a.status] || String(a.status),
      days: Math.floor((now.getTime() - when.getTime()) / 86400000),
    });
  }
  rows.sort((x, y) => x.dentist.localeCompare(y.dentist, 'pt-BR') || x.when.getTime() - y.when.getTime());

  console.log(`\nAgendamentos vencidos em aberto: ${rows.length} (de ${aptSnap.size} agendamentos)${invalid ? ` | ${invalid} com data/hora inválida` : ''}`);
  const buckets = [
    ['até 7 dias', rows.filter((r) => r.days <= 7).length],
    ['8 a 30 dias', rows.filter((r) => r.days > 7 && r.days <= 30).length],
    ['mais de 30 dias', rows.filter((r) => r.days > 30).length],
  ];
  console.log('Por tempo vencido: ' + buckets.map(([l, n]) => `${l}: ${n}`).join(' | '));

  let current = '';
  for (const r of rows) {
    if (r.dentist !== current) { current = r.dentist; console.log(`\n${current}`); }
    console.log(`   ${r.date} ${r.time.padEnd(5)}  ${r.status.padEnd(10)}  ${r.patient}  (há ${r.days} dia(s))`);
  }

  if (csvPath) {
    const header = ['Dentista', 'Data', 'Hora', 'Paciente', 'Situação', 'Dias vencido', 'ID do agendamento'];
    const lines = [header, ...rows.map((r) => [r.dentist, r.date, r.time, r.patient, r.status, r.days, r.id])]
      .map((cols) => cols.map(csvCell).join(';'));
    // BOM + ";" para o Excel em português abrir com acentos e colunas corretas.
    fs.writeFileSync(csvPath, '﻿' + lines.join('\r\n'), 'utf-8');
    console.log(`\nPlanilha gerada: ${path.resolve(csvPath)} (contém nomes de pacientes; apague depois de usar)`);
  }
  console.log('\nPara dar baixa: no sistema, abra cada agendamento e marque Concluído, Cancelado ou Falta.\n');
};

main().then(() => process.exit(0)).catch((err) => { console.error('Falha:', err instanceof Error ? err.message : err); process.exit(1); });

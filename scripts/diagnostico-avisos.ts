/**
 * Diagnóstico (somente leitura) dos avisos de "agendamento pendente" para dentistas.
 *
 * Verifica:
 *  1. se o índice do Firestore usado pela tela do dentista (notifications: userId + createdAt) existe;
 *  2. quantos avisos cada dentista tem (não lidos / total) e o mais recente;
 *  3. quantos agendamentos vencidos não geram aviso por falta de dentista com login vinculado.
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run avisos:diagnostico
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { FINALIZED_STATUSES, parseAppointmentDateTime } from './lib/appointments';

dotenv.config();
const IS_EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const clientConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));
const databaseId = String(clientConfig.firestoreDatabaseId || '').trim();
const app = (() => {
  if (IS_EMULATOR) return initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-bm-odonto' });
  const projectId = process.env.FIREBASE_PROJECT_ID || clientConfig.projectId;
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (keyPath && fs.existsSync(keyPath)) return initializeApp({ credential: cert(JSON.parse(fs.readFileSync(path.resolve(keyPath), 'utf-8'))), projectId });
  return initializeApp({ credential: applicationDefault(), projectId });
})();
const db = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
const fmt = (ms: number) => (ms ? new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : '—');

const main = async () => {
  const [dentSnap, notifSnap, aptSnap] = await Promise.all([
    db.collection('dentists').get(), db.collection('notifications').get(), db.collection('appointments').get(),
  ]);
  const dentists = dentSnap.docs.map((d) => ({ id: d.id, name: String(d.data()?.name || d.id), authUid: String(d.data()?.authUid || '') }));

  // 1) Índice: mesma consulta que a tela do dentista faz.
  console.log('\n1) Índice da tela do dentista (notifications: userId + createdAt)');
  const probeUid = dentists.find((d) => d.authUid)?.authUid || 'teste';
  try {
    await db.collection('notifications').where('userId', '==', probeUid).orderBy('createdAt', 'desc').limit(1).get();
    console.log('   OK: o índice existe; a tela do dentista consegue carregar os avisos.');
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/index/i.test(msg)) {
      console.log('   PROBLEMA: o índice NÃO existe. A tela do dentista não consegue carregar os avisos.');
      const link = msg.match(/https:\/\/console\.firebase\.google\.com\S+/);
      if (link) console.log(`   Para criar, abra este link (logado como dono do projeto):\n   ${link[0]}`);
    } else {
      console.log('   Falha ao testar a consulta:', msg);
    }
  }

  // 2) Avisos por dentista.
  console.log('\n2) Avisos por dentista (não lidos / total / mais recente)');
  const byUser = new Map<string, { total: number; unread: number; last: number }>();
  notifSnap.forEach((d) => {
    const n = d.data() || {}; const k = String(n.userId || '');
    const e = byUser.get(k) || { total: 0, unread: 0, last: 0 };
    e.total++; if (!n.read) e.unread++; e.last = Math.max(e.last, Number(n.createdAt) || 0);
    byUser.set(k, e);
  });
  for (const d of dentists) {
    if (!d.authUid) { console.log(`   ${d.name}: SEM login vinculado (authUid) — não recebe avisos`); continue; }
    const e = byUser.get(d.authUid) || { total: 0, unread: 0, last: 0 };
    console.log(`   ${d.name}: ${e.unread} não lido(s) / ${e.total} | mais recente: ${fmt(e.last)}`);
  }

  // 3) Agendamentos vencidos sem dentista com login.
  const now = new Date();
  let overdue = 0; let noDentistLogin = 0;
  aptSnap.forEach((doc) => {
    const a = doc.data() || {};
    if (!a.date || !a.time || !a.status || FINALIZED_STATUSES.has(a.status)) return;
    try { if (parseAppointmentDateTime(String(a.date), String(a.time)) >= now) return; } catch { return; }
    overdue++; if (!a.dentistAuthUid) noDentistLogin++;
  });
  console.log(`\n3) Agendamentos vencidos em aberto: ${overdue} | sem dentista com login vinculado (nunca geram aviso): ${noDentistLogin}\n`);
};

main().then(() => process.exit(0)).catch((err) => { console.error('Falha:', err instanceof Error ? err.message : err); process.exit(1); });

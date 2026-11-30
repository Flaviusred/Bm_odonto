/**
 * Apaga os eventos antigos da coleção `monitoring` (diagnóstico de e-mails e consultas ao CBMPB).
 * Eventos gravados antes da correção de LGPD têm e-mails e CPF/matrícula completos.
 *
 * Por padrão só SIMULA. Para apagar: --apply. Por padrão considera eventos anteriores a hoje;
 * use --antes=AAAA-MM-DD para outra data.
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run monitoramento:simular
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run monitoramento:limpar
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';

dotenv.config();

const APPLY = process.argv.includes('--apply');
const beforeArg = process.argv.find((a) => a.startsWith('--antes='));
const before = beforeArg ? new Date(`${beforeArg.split('=')[1]}T00:00:00`) : new Date(new Date().toDateString());
const IS_EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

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

const main = async () => {
  if (Number.isNaN(before.getTime())) throw new Error('Data inválida em --antes=AAAA-MM-DD');
  const snap = await db.collection('monitoring').get();
  const old = snap.docs.filter((d) => {
    const ts = new Date(String(d.data()?.ts || ''));
    return Number.isNaN(ts.getTime()) || ts < before;
  });
  const byType = new Map<string, number>();
  old.forEach((d) => byType.set(String(d.data()?.type || '?'), (byType.get(String(d.data()?.type || '?')) || 0) + 1));
  console.log(`\n${APPLY ? 'APAGANDO' : 'SIMULAÇÃO (nada será apagado)'} — eventos de monitoramento anteriores a ${before.toLocaleDateString('pt-BR')}`);
  console.log(`Total na coleção: ${snap.size} | a apagar: ${old.length}`);
  byType.forEach((n, t) => console.log(`   ${t}: ${n}`));
  if (APPLY) {
    for (let i = 0; i < old.length; i += 400) {
      const batch = db.batch();
      old.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    console.log(`Apagados: ${old.length}`);
  } else if (old.length) {
    console.log('Para apagar: npm run monitoramento:limpar');
  }
  console.log('');
};

main().then(() => process.exit(0)).catch((err) => { console.error('Falha:', err instanceof Error ? err.message : err); process.exit(1); });

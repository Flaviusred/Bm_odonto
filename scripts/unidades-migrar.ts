/**
 * Múltiplas unidades — FASE 1: cria a unidade principal e marca nela tudo o que já existe.
 *
 * - cria units/principal (se ainda não existir);
 * - preenche `unitId` em agendamentos, tratamentos, horários, estoque, movimentações e avisos
 *   que ainda não têm unidade;
 * - preenche `unitIds` em dentistas, atendentes e nos perfis (users) de dentista/atendente.
 *
 * Pacientes e prontuários NÃO recebem unidade (cadastro único, compartilhado entre unidades).
 * Administradores também não (o admin geral vê todas as unidades).
 *
 * Nada muda na tela. Não sobrescreve quem já tem unidade, então pode rodar mais de uma vez.
 * Por padrão só SIMULA. Para gravar: --aplicar. Nome da unidade: --nome="Nome da Unidade".
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run unidades:simular
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run unidades:aplicar -- --nome="Odontologia - João Pessoa"
 *
 * No modo de teste (emulador ligado com npm run dev:emulador, em outro terminal):
 *   npm run unidades:emulador
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { DEFAULT_UNIT_ID, DEFAULT_UNIT_NAME } from '../src/lib/units';

dotenv.config();

const APPLY = process.argv.includes('--aplicar') || process.argv.includes('--apply');
const nameArg = process.argv.find((a) => a.startsWith('--nome='));
const UNIT_NAME = (nameArg ? nameArg.slice('--nome='.length) : '').trim() || DEFAULT_UNIT_NAME;

const IS_EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (IS_EMULATOR) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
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

// Coleções em que cada registro pertence a UMA unidade.
const SINGLE_UNIT = [
  ['appointments', 'Agendamentos'],
  ['treatments', 'Tratamentos'],
  ['schedules', 'Horários dos dentistas'],
  ['inventory', 'Itens de estoque'],
  ['movements', 'Movimentações de estoque'],
  ['announcements', 'Avisos'],
] as const;

// Pessoas que atuam em uma ou mais unidades.
const MULTI_UNIT = [
  ['dentists', 'Dentistas'],
  ['attendants', 'Atendentes'],
] as const;

const hasUnitIds = (data: any) => Array.isArray(data?.unitIds) && data.unitIds.length > 0;

type Update = { ref: DocumentReference; data: Record<string, unknown> };

const main = async () => {
  console.log(`\n=== Múltiplas unidades — fase 1 (${APPLY ? 'APLICANDO' : 'SIMULAÇÃO — nada será gravado'}) ===`);
  console.log(`Banco: ${IS_EMULATOR ? 'EMULADOR (modo de teste)' : `PRODUÇÃO (${databaseId || '(default)'})`}\n`);

  const updates: Update[] = [];
  const unitRef = db.collection('units').doc(DEFAULT_UNIT_ID);
  const unitSnap = await unitRef.get();
  if (unitSnap.exists) {
    console.log(`Unidade "${DEFAULT_UNIT_ID}" já existe: ${unitSnap.get('name')}`);
  } else {
    console.log(`Unidade a criar: "${DEFAULT_UNIT_ID}" — nome: ${UNIT_NAME}`);
  }

  console.log('\nRegistros sem unidade (serão marcados como unidade principal):');
  for (const [name, label] of SINGLE_UNIT) {
    const snap = await db.collection(name).get();
    const missing = snap.docs.filter((d) => !d.get('unitId'));
    missing.forEach((d) => updates.push({ ref: d.ref, data: { unitId: DEFAULT_UNIT_ID } }));
    console.log(`  ${label.padEnd(28)} ${String(missing.length).padStart(5)} de ${snap.size}`);
  }

  for (const [name, label] of MULTI_UNIT) {
    const snap = await db.collection(name).get();
    const missing = snap.docs.filter((d) => !hasUnitIds(d.data()));
    missing.forEach((d) => updates.push({ ref: d.ref, data: { unitIds: [DEFAULT_UNIT_ID] } }));
    console.log(`  ${label.padEnd(28)} ${String(missing.length).padStart(5)} de ${snap.size}`);
  }

  const usersSnap = await db.collection('users').get();
  const staffUsers = usersSnap.docs.filter((d) => ['dentist', 'attendant'].includes(String(d.get('role'))));
  const usersMissing = staffUsers.filter((d) => !hasUnitIds(d.data()));
  usersMissing.forEach((d) => updates.push({ ref: d.ref, data: { unitIds: [DEFAULT_UNIT_ID] } }));
  console.log(`  ${'Perfis de dentista/atendente'.padEnd(28)} ${String(usersMissing.length).padStart(5)} de ${staffUsers.length}`);

  console.log(`\nTotal de documentos a atualizar: ${updates.length}${unitSnap.exists ? '' : ' (+ a unidade)'}`);
  console.log('Pacientes, prontuários e administradores não recebem unidade (são compartilhados).');

  if (!APPLY) {
    console.log('\nSIMULAÇÃO: nada foi gravado. Para aplicar, rode com --aplicar (e --nome="..." para o nome da unidade).\n');
    return;
  }

  if (!unitSnap.exists) {
    await unitRef.set({ id: DEFAULT_UNIT_ID, name: UNIT_NAME, isActive: true, createdAt: new Date().toISOString() });
    console.log(`\nUnidade criada: ${UNIT_NAME}`);
  }

  // Lotes de até 400 gravações (limite do Firestore é 500). Só acrescenta o campo (merge).
  let done = 0;
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    updates.slice(i, i + 400).forEach((u) => batch.set(u.ref, u.data, { merge: true }));
    await batch.commit();
    done += Math.min(400, updates.length - i);
    console.log(`  gravados ${done}/${updates.length}`);
  }
  console.log('\nConcluído. Rode de novo a simulação: todos os contadores devem estar em 0.\n');
};

main().then(() => process.exit(0)).catch((err) => {
  console.error('Erro:', err?.message || err);
  process.exit(1);
});

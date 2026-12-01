/**
 * Vincula dentistas às suas contas de login (Firebase Auth) e preenche esse vínculo
 * (dentistAuthUid) nos agendamentos. Sem o vínculo, o dentista não recebe os avisos de
 * "agendamento pendente".
 *
 * Por padrão só SIMULA (não altera nada). Para aplicar: --apply.
 *
 * Para cada dentista sem vínculo, procura o login:
 *   1) users/{id do dentista}.authUid
 *   2) perfil migrado em users com legacyId = id do dentista
 *   3) conta do Firebase Auth com o mesmo e-mail do cadastro
 * Só vincula se a conta existir no Auth e não pertencer a outro perfil (ex.: paciente).
 * Também lista cadastros de dentista possivelmente DUPLICADOS (mesmo nome).
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run dentistas:simular
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run dentistas:vincular
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';

dotenv.config();

const APPLY = process.argv.includes('--apply');
// Cadastros de dentista que podem ser vinculados a uma conta de ADMINISTRADOR (pessoa que é admin e
// também atende como dentista). Ex.: --permitir-admin=ID_DO_DENTISTA (vários separados por vírgula).
const ALLOW_ADMIN = new Set(((process.argv.find((a) => a.startsWith('--permitir-admin=')) || '').split('=')[1] || '')
  .split(',').map((x) => x.trim()).filter(Boolean));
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
const auth = getAuth(app);
const db = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);

const normalize = (v: unknown) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const maskEmail = (v: unknown) => String(v || '').replace(/([^@]{1,2})[^@]*@/, '$1***@');

const authUserExists = async (uid: string) => {
  try { await auth.getUser(uid); return true; } catch { return false; }
};

const main = async () => {
  const [dentSnap, usersSnap, aptSnap] = await Promise.all([
    db.collection('dentists').get(), db.collection('users').get(), db.collection('appointments').get(),
  ]);
  const users = usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const usersById = new Map(users.map((u) => [u.id, u]));
  const appointments = aptSnap.docs.map((d) => ({ ref: d.ref, ...(d.data() as any) }));

  console.log(`\n${APPLY ? 'APLICANDO' : 'SIMULAÇÃO (nada será alterado)'} — ${dentSnap.size} dentista(s)\n`);

  let linked = 0; let backfilled = 0;
  for (const doc of dentSnap.docs) {
    const d = doc.data() || {};
    const name = String(d.name || doc.id);
    const myApts = appointments.filter((a) => a.dentistId === doc.id);
    const missingApts = myApts.filter((a) => !a.dentistAuthUid);
    let uid = String(d.authUid || '');
    let how = 'já vinculado';

    if (!uid) {
      const candidates: Array<[string, string]> = [];
      const direct = usersById.get(doc.id);
      if (direct?.authUid) candidates.push([direct.authUid, 'perfil de usuário']);
      const migrated = users.find((u) => u.legacyId === doc.id && u.authUid);
      if (migrated) candidates.push([migrated.authUid, 'perfil migrado']);
      if (d.email) {
        try { candidates.push([(await auth.getUserByEmail(String(d.email).trim().toLowerCase())).uid, `e-mail ${maskEmail(d.email)}`]); } catch { /* sem conta com esse e-mail */ }
      }
      for (const [candidate, source] of candidates) {
        if (!(await authUserExists(candidate))) continue;
        const role = usersById.get(candidate)?.role;
        const adminAllowed = role === 'admin' && ALLOW_ADMIN.has(doc.id);
        if (role && role !== 'dentist' && !adminAllowed) {
          console.log(`   ! ${name}: a conta encontrada por ${source} pertence a um perfil "${role}" — NÃO vinculado`
            + (role === 'admin' ? ` (se for a mesma pessoa, use --permitir-admin=${doc.id})` : ''));
          continue;
        }
        uid = candidate; how = `encontrado por ${source}${adminAllowed ? ' (conta de administrador, permitida)' : ''}`;
        break;
      }
    }

    if (!uid) {
      console.log(`   ✗ ${name}: SEM conta de login (${myApts.length} agendamento(s)). Crie o acesso em Dentistas > editar > senha e rode este script de novo.`);
      continue;
    }
    const isNew = !d.authUid;
    console.log(`   ${isNew ? '→' : '✓'} ${name} [id ${doc.id}]: ${how}${isNew ? ' — será vinculado' : ''} | agendamentos sem vínculo: ${missingApts.length} de ${myApts.length}`);
    if (APPLY) {
      if (isNew) await doc.ref.set({ authUid: uid }, { merge: true });
      for (let i = 0; i < missingApts.length; i += 400) {
        const batch = db.batch();
        missingApts.slice(i, i + 400).forEach((a) => batch.update(a.ref, { dentistAuthUid: uid }));
        await batch.commit();
      }
    }
    if (isNew) linked++;
    backfilled += missingApts.length;
  }

  // Possíveis duplicados (mesmo nome, ignorando maiúsculas e acentos).
  const byName = new Map<string, Array<{ id: string; name: string; email: string; apts: number }>>();
  dentSnap.docs.forEach((doc) => {
    const d = doc.data() || {};
    const key = normalize(d.name);
    if (!key) return;
    const list = byName.get(key) || [];
    list.push({ id: doc.id, name: String(d.name), email: maskEmail(d.email), apts: appointments.filter((a) => a.dentistId === doc.id).length });
    byName.set(key, list);
  });
  const duplicates = [...byName.values()].filter((l) => l.length > 1);
  if (duplicates.length) {
    console.log('\nPossíveis cadastros DUPLICADOS de dentista (mesmo nome):');
    duplicates.forEach((list) => list.forEach((x) => console.log(`   ${x.name} | id ${x.id} | e-mail ${x.email || '—'} | ${x.apts} agendamento(s)`)));
    console.log('   Decidam qual manter; os agendamentos do outro precisam ser transferidos antes de excluí-lo.');
  }

  console.log(`\n${APPLY ? 'Vinculados' : 'A vincular'}: ${linked} dentista(s) | agendamentos ${APPLY ? 'atualizados' : 'a atualizar'}: ${backfilled}`);
  if (!APPLY && (linked || backfilled)) console.log('Para aplicar: npm run dentistas:vincular');
  console.log('');
};

main().then(() => process.exit(0)).catch((err) => { console.error('Falha:', err instanceof Error ? err.message : err); process.exit(1); });

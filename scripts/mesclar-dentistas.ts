/**
 * Mescla dois cadastros de dentista duplicados SEM perder dados.
 *
 * Transfere do cadastro que SAI (--de) para o que FICA (--para):
 *   - agendamentos e tratamentos (dentistId e o vínculo de login dentistAuthUid);
 *   - horários de atendimento (Gestão de Agenda), se o cadastro que fica ainda não tiver horários;
 *     se já tiver, os horários do cadastro que sai são apagados (aparecem na simulação);
 *   - o vínculo de login, se só o cadastro que sai o tiver.
 * Depois apaga o cadastro que sai (dentists e users) e registra a operação no Histórico.
 *
 * NÃO use o botão "Excluir" da tela de Dentistas para isso: ele apaga também os agendamentos e
 * tratamentos do dentista.
 *
 * Por padrão só SIMULA. Para aplicar: --apply. Os IDs aparecem em `npm run dentistas:simular`.
 *
 * Uso (no servidor):
 *   GOOGLE_APPLICATION_CREDENTIALS=/etc/bm_odonto/service-account.json npm run dentistas:mesclar -- --de=ID_QUE_SAI --para=ID_QUE_FICA
 *   (repita com --apply no final para aplicar)
 */
import dotenv from 'dotenv';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';

dotenv.config();

const arg = (name: string) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || '';
const FROM = arg('de').trim();
const TO = arg('para').trim();
const APPLY = process.argv.includes('--apply');
// Quando os dois cadastros têm contas de login diferentes: qual fica (a que a pessoa usa).
const LOGIN_CHOICE = arg('login').trim().toLowerCase(); // 'sai' | 'fica'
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

const commitInBatches = async (ops: Array<(b: FirebaseFirestore.WriteBatch) => void>) => {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db.batch();
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
};

const main = async () => {
  if (!FROM || !TO) throw new Error('Informe --de=ID_QUE_SAI e --para=ID_QUE_FICA (IDs em npm run dentistas:simular).');
  if (FROM === TO) throw new Error('--de e --para são o mesmo cadastro.');

  const [fromSnap, toSnap, fromUserSnap, toUserSnap] = await Promise.all([
    db.collection('dentists').doc(FROM).get(), db.collection('dentists').doc(TO).get(),
    db.collection('users').doc(FROM).get(), db.collection('users').doc(TO).get(),
  ]);
  if (!fromSnap.exists) throw new Error(`Cadastro de dentista "${FROM}" (--de) não encontrado.`);
  if (!toSnap.exists) throw new Error(`Cadastro de dentista "${TO}" (--para) não encontrado.`);
  const from = fromSnap.data() || {};
  const to = toSnap.data() || {};
  const fromAuth = String(from.authUid || fromUserSnap.data()?.authUid || '');
  const toAuth = String(to.authUid || toUserSnap.data()?.authUid || '');
  const loginsDiffer = !!fromAuth && !!toAuth && fromAuth !== toAuth;
  if (LOGIN_CHOICE && !['sai', 'fica'].includes(LOGIN_CHOICE)) throw new Error('Use --login=sai ou --login=fica.');
  const finalAuth = loginsDiffer ? (LOGIN_CHOICE === 'sai' ? fromAuth : LOGIN_CHOICE === 'fica' ? toAuth : '') : (toAuth || fromAuth);

  const describeLogin = async (uid: string) => {
    if (!uid) return 'sem login';
    try {
      const u = await getAuth(app).getUser(uid);
      // E-mail completo: a saída só aparece no terminal de quem administra (não vai para log) e é
      // necessária para identificar qual conta a pessoa usa.
      const email = String(u.email || '');
      const last = u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : 'nunca';
      return `conta ${email || '(sem e-mail)'} | último acesso: ${last}${u.disabled ? ' | DESATIVADA' : ''}`;
    } catch {
      return 'conta de login não existe mais';
    }
  };

  const [apts, trts, fromScheds, toScheds] = await Promise.all([
    db.collection('appointments').where('dentistId', '==', FROM).get(),
    db.collection('treatments').where('dentistId', '==', FROM).get(),
    db.collection('schedules').where('dentistId', '==', FROM).get(),
    db.collection('schedules').where('dentistId', '==', TO).get(),
  ]);
  const moveSchedules = toScheds.empty;
  // Se o ID do cadastro que sai é o próprio ID da conta de login (users/{authUid}), esse perfil de
  // usuário é o que permite a pessoa entrar no sistema: ele é MANTIDO (só o cadastro de dentista sai).
  const fromUserIsLoginProfile = fromUserSnap.exists && [fromAuth, toAuth, finalAuth].includes(FROM);
  const deleteFromUser = fromUserSnap.exists && !fromUserIsLoginProfile;

  console.log(`\n${APPLY ? 'APLICANDO' : 'SIMULAÇÃO (nada será alterado)'}`);
  console.log(`   SAI : ${from.name || FROM} (id ${FROM}) | ${await describeLogin(fromAuth)}`);
  console.log(`   FICA: ${to.name || TO} (id ${TO}) | ${await describeLogin(toAuth)}`);
  console.log(`\n   Agendamentos a transferir: ${apts.size}`);
  console.log(`   Tratamentos a transferir:  ${trts.size}`);
  console.log(moveSchedules
    ? `   Horários de atendimento a transferir: ${fromScheds.size}`
    : `   Horários de atendimento do cadastro que SAI a APAGAR (o que fica já tem ${toScheds.size}): ${fromScheds.size}`);
  if (!toAuth && fromAuth) console.log('   O vínculo de login do cadastro que sai passa para o que fica.');
  if (loginsDiffer) {
    console.log('\n   ATENÇÃO: os dois cadastros têm contas de login DIFERENTES. Escolha a que a pessoa USA');
    console.log('   (veja o último acesso acima) com --login=sai ou --login=fica.');
    if (finalAuth) console.log(`   Escolhida: login do cadastro que ${LOGIN_CHOICE.toUpperCase()}. Ele passa a valer no cadastro que fica e em todos os agendamentos desse dentista.`);
  }
  console.log(`   Depois: apagar o cadastro de dentista dentists/${FROM}${deleteFromUser ? ` e o perfil users/${FROM}` : ''}.`);
  if (fromUserIsLoginProfile) console.log(`   O perfil de login users/${FROM} é MANTIDO (é a conta com que a pessoa entra no sistema).`);

  if (!APPLY) {
    console.log(loginsDiffer && !finalAuth
      ? '\nEscolha o login (--login=sai ou --login=fica), simule de novo e depois aplique com --apply.\n'
      : '\nPara aplicar, rode o mesmo comando com --apply no final.\n');
    return;
  }
  if (loginsDiffer && !finalAuth) throw new Error('Os cadastros têm logins diferentes: informe --login=sai ou --login=fica.');

  await commitInBatches([
    ...apts.docs.map((d) => (b: FirebaseFirestore.WriteBatch) => b.update(d.ref, { dentistId: TO, ...(finalAuth ? { dentistAuthUid: finalAuth } : {}) })),
    ...trts.docs.map((d) => (b: FirebaseFirestore.WriteBatch) => b.update(d.ref, { dentistId: TO })),
    ...fromScheds.docs.map((d) => (b: FirebaseFirestore.WriteBatch) => (moveSchedules ? b.update(d.ref, { dentistId: TO }) : b.delete(d.ref as DocumentReference))),
  ]);
  // O cadastro que fica passa a ter o vínculo de login (necessário para o Portal do Dentista e os avisos).
  if (finalAuth && to.authUid !== finalAuth) await toSnap.ref.set({ authUid: finalAuth }, { merge: true });
  if (finalAuth && toUserSnap.exists && toUserSnap.data()?.authUid !== finalAuth && TO !== toUserSnap.data()?.authUid) {
    await toUserSnap.ref.set({ authUid: finalAuth }, { merge: true });
  }
  // Todos os agendamentos do cadastro que fica passam a apontar para o login escolhido (avisos).
  if (finalAuth) {
    const toApts = await db.collection('appointments').where('dentistId', '==', TO).get();
    await commitInBatches(toApts.docs.filter((d) => d.data()?.dentistAuthUid !== finalAuth)
      .map((d) => (b: FirebaseFirestore.WriteBatch) => b.update(d.ref, { dentistAuthUid: finalAuth })));
  }
  await fromSnap.ref.delete();
  if (deleteFromUser) await fromUserSnap.ref.delete();
  // Perfil de login mantido: aponta para o cadastro de dentista que fica.
  if (fromUserIsLoginProfile) await fromUserSnap.ref.set({ legacyId: TO }, { merge: true });
  const logId = randomUUID().replace(/-/g, '').substring(0, 9);
  await db.collection('audit_logs').doc(logId).set({
    id: logId, userId: 'script', userName: 'Script de manutenção', action: 'Exclusão', entityType: 'dentist', entityId: FROM,
    details: `Cadastro duplicado "${from.name || FROM}" mesclado em "${to.name || TO}" (${apts.size} agendamento(s), ${trts.size} tratamento(s) transferidos).`,
    timestamp: new Date().toISOString(),
  });
  console.log('\nConcluído. Cadastro duplicado removido sem perda de agendamentos ou tratamentos.\n');
};

main().then(() => process.exit(0)).catch((err) => { console.error('Falha:', err instanceof Error ? err.message : err); process.exit(1); });

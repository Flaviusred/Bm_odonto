import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { FINALIZED_STATUSES, parseAppointmentDateTime } from './lib/appointments';

type AppointmentStatus = 'Agendado' | 'Confirmado' | 'Cancelado' | 'Concluído' | 'Bloqueado' | 'scheduled' | 'confirmed' | 'cancelled' | 'completed' | 'blocked';

type NotificationType = 'success' | 'info' | 'error' | 'warning';

interface AppointmentRecord {
  dentistId?: string;
  dentistAuthUid?: string | null;
  patientId?: string;
  date?: string;
  time?: string;
  status?: AppointmentStatus | string;
}

interface PatientRecord {
  name?: string;
}

interface NotificationRecord {
  appointmentId?: string | null;
}


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const firebaseConfigPath = path.resolve(__dirname, '../firebase-applet-config.json');
const firebaseConfig = JSON.parse(readFileSync(firebaseConfigPath, 'utf8')) as { projectId: string; firestoreDatabaseId?: string };

let serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
// Fallback: allow using GOOGLE_APPLICATION_CREDENTIALS file on the server.
if (!serviceAccountJson) {
  const gac = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (gac && existsSync(gac)) {
    console.log('Using GOOGLE_APPLICATION_CREDENTIALS file for Firebase Admin credentials.');
    serviceAccountJson = readFileSync(gac, 'utf8');
  }
}

let serviceAccount: any = null;
if (serviceAccountJson) {
  try {
    serviceAccount = JSON.parse(serviceAccountJson);
  } catch (e) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT/GOOGLE_APPLICATION_CREDENTIALS contains invalid JSON');
  }
}

if (!getApps().length) {
  if (serviceAccount) {
    initializeApp({
      credential: cert(serviceAccount),
      projectId: firebaseConfig.projectId,
    });
  } else {
    // Attempt ADC (e.g., GOOGLE_APPLICATION_CREDENTIALS pointing to file)
    console.log('No explicit service account provided — attempting Application Default Credentials (ADC).');
    // No emulador (modo teste), usa o projeto do emulador em vez do projeto real.
    const emulatorProject = process.env.FIRESTORE_EMULATOR_HOST ? process.env.GCLOUD_PROJECT : '';
    initializeApp({ projectId: emulatorProject || firebaseConfig.projectId });
  }
}

const db = getFirestore(undefined, firebaseConfig.firestoreDatabaseId || '(default)');


function buildNotificationPayload(userId: string, appointmentId: string, patientName: string, time: string): { userId: string; message: string; type: NotificationType; appointmentId: string; createdAt: number; read: boolean } {
  return {
    userId,
    message: `Agendamento pendente: ${patientName} às ${time}`,
    type: 'info',
    appointmentId,
    createdAt: Date.now(),
    read: false,
  };
}

// --simular: só mostra quantos avisos seriam criados, sem gravar nada.
const DRY_RUN = process.argv.includes('--simular') || process.argv.includes('--dry-run');

// Marca como lidos os avisos "Agendamento pendente" cujo atendimento já foi resolvido (concluído,
// cancelado, falta, bloqueado), remarcado para o futuro ou excluído — o sino mostra só o que está pendente.
async function markResolvedNotificationsRead(now: Date, appointmentsSnap: FirebaseFirestore.QuerySnapshot): Promise<void> {
  const byId = new Map(appointmentsSnap.docs.map((d) => [d.id, d.data() as AppointmentRecord]));
  const unreadSnap = await db.collection('notifications').where('read', '==', false).get();
  const stale = unreadSnap.docs.filter((doc) => {
    const n = doc.data() as NotificationRecord & { message?: string };
    if (!n.appointmentId || !String(n.message || '').startsWith('Agendamento pendente:')) return false;
    const apt = byId.get(n.appointmentId);
    if (!apt) return true;
    if (apt.status && FINALIZED_STATUSES.has(apt.status)) return true;
    try {
      return !!apt.date && !!apt.time && parseAppointmentDateTime(apt.date, apt.time) >= now;
    } catch {
      return false;
    }
  });
  if (stale.length === 0) return;
  if (DRY_RUN) {
    console.log(`[SIMULAÇÃO] ${stale.length} aviso(s) de atendimentos já resolvidos seriam marcados como lidos.`);
    return;
  }
  for (let i = 0; i < stale.length; i += 400) {
    const batch = db.batch();
    stale.slice(i, i + 400).forEach((doc) => batch.update(doc.ref, { read: true }));
    await batch.commit();
  }
  console.log(`${stale.length} aviso(s) de atendimentos já resolvidos marcados como lidos.`);
}

async function run(): Promise<void> {
  const now = new Date();
  const appointmentsSnap = await db.collection('appointments').get();
  await markResolvedNotificationsRead(now, appointmentsSnap);

  const overdueAppointments = appointmentsSnap.docs.filter((appointmentDoc) => {
    const appointment = appointmentDoc.data() as AppointmentRecord;
    if (!appointment.date || !appointment.time || !appointment.status) return false;
    if (FINALIZED_STATUSES.has(appointment.status)) return false;

    try {
      return parseAppointmentDateTime(appointment.date, appointment.time) < now;
    } catch {
      return false;
    }
  });

  if (overdueAppointments.length === 0) {
    console.log('Nenhum agendamento pendente encontrado.');
    return;
  }

  const overdueIds = overdueAppointments.map((appointmentDoc) => appointmentDoc.id);
  const notifiedAppointmentIds = new Set<string>();
  const queryChunkSize = 30;

  for (let index = 0; index < overdueIds.length; index += queryChunkSize) {
    const chunk = overdueIds.slice(index, index + queryChunkSize);
    const notificationsSnap = await db
      .collection('notifications')
      .where('appointmentId', 'in', chunk)
      .where('read', '==', false)
      .get();

    notificationsSnap.forEach((notificationDoc) => {
      const notification = notificationDoc.data() as NotificationRecord;
      if (notification.appointmentId) {
        notifiedAppointmentIds.add(notification.appointmentId);
      }
    });
  }

  const pendingNotifications = overdueAppointments.filter((appointmentDoc) => !notifiedAppointmentIds.has(appointmentDoc.id));
  if (pendingNotifications.length === 0) {
    console.log('Todos os agendamentos pendentes já possuem notificação aberta.');
    return;
  }

  const patientIds = [...new Set(pendingNotifications.map((appointmentDoc) => (appointmentDoc.data() as AppointmentRecord).patientId).filter(Boolean) as string[])];
  const patientMap = new Map<string, string>();

  if (patientIds.length > 0) {
    const patientRefs = patientIds.map((patientId) => db.collection('patients').doc(patientId));
    const patientSnapshots = await db.getAll(...patientRefs);
    patientSnapshots.forEach((patientSnap) => {
      if (patientSnap.exists) {
        patientMap.set(patientSnap.id, ((patientSnap.data() as PatientRecord).name || 'Paciente'));
      }
    });
  }

  let batch = db.batch();
  let batchCount = 0;
  let createdCount = 0;
  let skippedCount = 0;
  const batchLimit = 500;

  for (const appointmentDoc of pendingNotifications) {
    const appointment = appointmentDoc.data() as AppointmentRecord;
    const dentistAuthUid = appointment.dentistAuthUid;
    if (!dentistAuthUid || !appointment.time) {
      skippedCount += 1;
      continue;
    }

    const patientName = appointment.patientId ? (patientMap.get(appointment.patientId) || 'Paciente') : 'Paciente';
    createdCount += 1;
    if (DRY_RUN) {
      continue;
    }
    const notificationRef = db.collection('notifications').doc();
    batch.set(notificationRef, buildNotificationPayload(dentistAuthUid, appointmentDoc.id, patientName, appointment.time));
    batchCount += 1;

    if (batchCount === batchLimit) {
      await batch.commit();
      batch = db.batch();
      batchCount = 0;
    }
  }

  if (DRY_RUN) {
    console.log(`[SIMULAÇÃO] ${createdCount} notificação(ões) seriam criadas (de ${overdueAppointments.length} agendamento(s) vencido(s) sem conclusão; ${skippedCount} sem dentista com login vinculado). Nada foi gravado.`);
    return;
  }

  if (batchCount > 0) {
    await batch.commit();
  }

  console.log(`${createdCount} notificação(ões) de agendamento pendente criada(s)${skippedCount ? `; ${skippedCount} agendamento(s) vencido(s) sem dentista com login vinculado (sem aviso)` : ''}.`);
}

run().catch((error) => {
  console.error('Falha ao processar notificações pendentes:', error);
  process.exitCode = 1;
});

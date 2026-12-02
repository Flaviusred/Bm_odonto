export type UserRole = 'admin' | 'dentist' | 'patient' | 'attendant';

export interface User {
  id: string;
  name: string;
  email: string;
  password?: string;
  role: UserRole;
  permissions: string[];
  photoURL?: string;
  cpf?: string;
  phone?: string;
  isActive?: boolean;
  unitIds?: string[]; // Unidades em que atua (dentista/atendente)
}

export type PatientType = 'cbmpb' | 'security' | 'civil';
export type SecurityType = 'pm' | 'pc' | 'pp';

export interface Patient {
  id: string;
  name: string;
  email: string;
  phone: string;
  cpf: string;
  birthDate: string;
  address: string;
  cep?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  anamnesis?: string;
  authUid?: string;
  createdAt: string;
  isActive: boolean;
  password?: string;
  patientType: PatientType;
  securityType?: SecurityType; // Para quando for 'security'
  registrationNumber?: string; // Para CBMPB ou Segurança Pública
  functionalCategory?: string; // Categoria funcional (ex: Soldado, Cabo, etc)
  dependentOf?: string; // ID do titular se for dependente
  parentesco?: string; // Grau de parentesco se for dependente
}

export interface Dentist {
  id: string;
  name: string;
  email: string;
  phone: string;
  specialty: string;
  cro: string;
  cpf?: string;
  createdAt: string;
  isActive: boolean;
  password?: string;
  authUid?: string;
  unitIds?: string[]; // Unidades em que atende
}

export interface Attendant {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  isActive: boolean;
  password?: string;
  authUid?: string;
  unitIds?: string[]; // Unidades em que trabalha
}

export interface Appointment {
  id: string;
  patientId: string;
  dentistId: string;
  date: string;
  time: string;
  // Aceita formas em Português e Inglês para compatibilidade com diferentes partes da UI
  status:
    | 'Agendado'
    | 'Confirmado'
    | 'Cancelado'
    | 'Concluído'
    | 'Bloqueado'
    | 'no_show'
    | 'scheduled'
    | 'confirmed'
    | 'cancelled'
    | 'completed'
    | 'blocked';
  notes?: string;
  createdAt: string;
  googleEventId?: string;
  patientAuthUid?: string | null;
  dentistAuthUid?: string | null;
  unitId?: string; // Unidade do atendimento
}

import type { ProcedureType } from './constants';

export interface TreatmentProcedure {
  type: ProcedureType;
  quantity: number;
  description?: string;
}

export interface Treatment {
  id: string;
  patientId: string;
  dentistId: string;
  appointmentId: string;
  description: string;
  procedures: TreatmentProcedure[];
  date: string;
  createdAt: string;
  patientAuthUid?: string | null;
  unitId?: string;
}

export interface PatientDocument {
  id: string;
  patientId: string;
  name: string;
  type: 'Exame' | 'Documento' | 'Raio-X';
  url: string;
  storagePath?: string;
  uploadedAt: string;
  patientAuthUid?: string | null;
}

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  minQuantity: number;
  unit: string;
  category: string;
  lastUpdated: string;
  unitId?: string;
}

export interface InventoryMovement {
  id: string;
  itemId: string;
  itemName: string;
  // Aceita 'entrada'/'saida' (português) e 'in'/'out' (inglês)
  type: 'entrada' | 'saida' | 'in' | 'out';
  quantity: number;
  reason: string;
  date: string;
  userId: string;
  userName: string;
  unitId?: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  link?: string;
  mediaUrl?: string;
  targetRoles: UserRole[];
  createdAt: string;
  active: boolean;
  unitId?: string;
}

export interface DentistSchedule {
  id: string;
  dentistId: string;
  dayOfWeek: number; // 0-6 (Sunday-Saturday)
  startTime: string;
  endTime: string;
  slotDuration: number; // in minutes
  unitId?: string;
}

export interface Unit {
  id: string;
  name: string;
  city?: string;
  isActive: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entityType: 'patient' | 'dentist' | 'attendant' | 'appointment' | 'treatment' | 'inventory' | 'announcement' | 'system';
  entityId?: string;
  details: string;
  timestamp: string;
}

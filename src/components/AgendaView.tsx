import React, { useState, useEffect, useMemo } from 'react';
import { Appointment, Patient, Dentist, DentistSchedule, TreatmentProcedure } from '../types';
import { Button } from './Button';
import { Card, CardContent } from './Card';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Plus, Search, UserRound, MessageCircle, CheckCircle2, XCircle, AlertCircle, Stethoscope, Clock, Calendar, ChevronDown, ChevronUp, CheckCircle, AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { Input } from './Input';
import { cn } from '../lib/utils';
import { getTitularName, indexPatients, matchesPatientSearch } from '../lib/patientSearch';
import { parseDate, formatDateLocal } from '../lib/dateUtils';
import { PROCEDURE_TYPES } from '../constants';
import { NoShowButton } from './NoShowButton';
import { isOpenAppointment } from '../lib/appointmentStatus';

interface AgendaViewProps {
  appointments: Appointment[];
  patients: Patient[];
  dentists: Dentist[];
  schedules: DentistSchedule[];
  onAddAppointment: (appointment: Omit<Appointment, 'id' | 'createdAt'>) => void;
  onUpdateStatus: (id: string, status: Appointment['status']) => Promise<void>;
  onMarkNoShow: (id: string) => Promise<void>;
  onUpdateAppointment: (appointment: Appointment) => void;
  onDeleteAppointment: (id: string) => void;
  onAddTreatment: (treatment: {
    patientId: string;
    dentistId: string;
    appointmentId: string;
    description: string;
    procedures: TreatmentProcedure[];
    date: string;
  }) => Promise<void>;
  initialDentistId?: string;
  /** Agendamento a destacar (ex.: clique num aviso do sino). */
  focusAppointmentId?: string | null;
  onFocusHandled?: () => void;
}

export function AgendaView({
  appointments,
  patients,
  dentists,
  schedules,
  onAddAppointment,
  onUpdateStatus,
  onMarkNoShow,
  onUpdateAppointment,
  onDeleteAppointment,
  onAddTreatment,
  initialDentistId = 'all',
  focusAppointmentId = null,
  onFocusHandled,
}: AgendaViewProps) {
  const [view, setView] = useState<'day' | 'week' | 'month'>('month');
  const [displayMode, setDisplayMode] = useState<'list' | 'calendar'>('list');
  const [selectedDentistId, setSelectedDentistId] = useState<string>(initialDentistId);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [expandedMobileDay, setExpandedMobileDay] = useState<number | null>(null);
  const [hidePast, setHidePast] = useState(true);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // Clique num aviso: mostra a lista do dia do agendamento, do dentista dele, com o item destacado.
  useEffect(() => {
    if (!focusAppointmentId) return;
    const apt = appointments.find(a => a.id === focusAppointmentId);
    if (!apt) return; // ainda carregando; tenta de novo quando a lista chegar
    setDisplayMode('list');
    setView('day');
    setCurrentDate(parseDate(apt.date));
    setSelectedDentistId(apt.dentistId || 'all');
    setHidePast(false);
    setHighlightedId(apt.id);
    onFocusHandled?.();
    setTimeout(() => document.getElementById(`apt-${apt.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    setTimeout(() => setHighlightedId(null), 6000);
  }, [focusAppointmentId, appointments]);

  /** Retorna true se a data+hora do agendamento já passou */
  const isPastApt = (apt: Appointment): boolean => {
    const d = parseDate(apt.date);
    const [h, m] = apt.time.split(':').map(Number);
    d.setHours(h, m, 0, 0);
    return d < new Date();
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [completeConfirm, setCompleteConfirm] = useState<Appointment | null>(null);
  const [treatmentAppointment, setTreatmentAppointment] = useState<Appointment | null>(null);
  const [treatmentErrors, setTreatmentErrors] = useState<Record<string, string>>({});
  const [treatmentForm, setTreatmentForm] = useState<{
    description: string;
    procedures: TreatmentProcedure[];
    date: string;
  }>({
    description: '',
    procedures: [{ type: 'PROFILAXIA', quantity: 1 }],
    date: formatDateLocal(new Date()),
  });
  const [aptActionSuccess, setAptActionSuccess] = useState<{ type: 'completed' | 'rescheduled'; patientName: string } | null>(null);
  const [formData, setFormData] = useState({
    patientId: '',
    dentistId: '',
    date: '',
    time: '',
    notes: '',
  });
  const [patientSearch, setPatientSearch] = useState('');
  const [dentistSearch, setDentistSearch] = useState('');

  /** Limpa os filtros de pesquisa sempre que o modal de agendamento é aberto */
  useEffect(() => {
    if (isModalOpen) {
      setPatientSearch('');
      setDentistSearch('');
    }
  }, [isModalOpen]);

  const patientsById = useMemo(() => indexPatients(patients), [patients]);
  const sortedPatients = useMemo(
    () => [...patients].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR')),
    [patients]
  );
  // Nome (sem acentos) ou CPF; dependentes também aparecem ao buscar pelo titular.
  const filteredPatients = useMemo(() => {
    if (!patientSearch.trim()) return sortedPatients;
    return sortedPatients.filter(p => matchesPatientSearch(p, patientSearch, patientsById) || p.id === formData.patientId);
  }, [sortedPatients, patientSearch, formData.patientId, patientsById]);

  const sortedDentists = useMemo(
    () => [...dentists].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [dentists]
  );
  const filteredDentists = useMemo(() => {
    const term = dentistSearch.trim().toLowerCase();
    if (!term) return sortedDentists;
    return sortedDentists.filter(d => d.name.toLowerCase().includes(term) || d.id === formData.dentistId);
  }, [sortedDentists, dentistSearch, formData.dentistId]);

  const getPatient = (id: string) => patients.find(p => p.id === id);
  const getPatientName = (id: string) => getPatient(id)?.name || 'Paciente não encontrado';
  const getDentistName = (id: string) => dentists.find(d => d.id === id)?.name || 'Dentista não encontrado';

  const openTreatmentForm = (appointment: Appointment) => {
    setTreatmentAppointment(appointment);
    setTreatmentErrors({});
    setTreatmentForm({
      description: '',
      procedures: [{ type: 'PROFILAXIA', quantity: 1 }],
      date: appointment.date,
    });
  };

  const handleRegisterTreatment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!treatmentAppointment) return;

    const errors: Record<string, string> = {};
    if (treatmentForm.description.trim().length < 5) {
      errors.description = 'Descrição deve ter pelo menos 5 caracteres';
    }
    if (treatmentForm.procedures.length === 0) {
      errors.procedures = 'Selecione pelo menos um procedimento';
    }
    if (treatmentForm.procedures.some((procedure) => procedure.type === 'OUTRO' && !procedure.description?.trim())) {
      errors.procedures = 'Descreva o procedimento Outro';
    }
    if (Object.keys(errors).length > 0) {
      setTreatmentErrors(errors);
      return;
    }

    try {
      await onAddTreatment({
        patientId: treatmentAppointment.patientId,
        dentistId: treatmentAppointment.dentistId,
        appointmentId: treatmentAppointment.id,
        description: treatmentForm.description.trim(),
        procedures: treatmentForm.procedures,
        date: treatmentForm.date,
      });
      await onUpdateStatus(treatmentAppointment.id, 'completed');
      setTreatmentAppointment(null);
      setTreatmentErrors({});
      setAptActionSuccess({ type: 'completed', patientName: getPatientName(treatmentAppointment.patientId) });
    } catch {
      setTreatmentErrors({ form: 'Não foi possível registrar o atendimento. Tente novamente.' });
    }
  };

  const handleWhatsAppReminder = (apt: Appointment) => {
    const patient = getPatient(apt.patientId);
    if (!patient) return;

    const date = parseDate(apt.date).toLocaleDateString('pt-BR');
    const message = `Olá aqui é uma mensagem da Diretoria de Saúde - CBMPB ${patient.name}, este é um lembrete da sua consulta no Gabinete Odontológico com ${getDentistName(apt.dentistId)} no dia ${date} às ${apt.time}.`;
    const phone = patient.phone.replace(/\D/g, '');
    const url = `https://wa.me/55${phone}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank');
  };

  const openEditModal = (apt: Appointment) => {
    setEditingAppointment(apt);
    setFormData({
      patientId: apt.patientId,
      dentistId: apt.dentistId,
      date: apt.date,
      time: apt.time,
      notes: apt.notes || '',
    });
    setIsModalOpen(true);
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.patientId) newErrors.patientId = 'Selecione um paciente';
    if (!formData.dentistId) newErrors.dentistId = 'Selecione um dentista';
    if (!formData.date) newErrors.date = 'Data é obrigatória';
    if (!formData.time) newErrors.time = 'Horário é obrigatório';
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    if (editingAppointment) {
      onUpdateAppointment({
        ...editingAppointment,
        ...formData,
      });
      const patientName = getPatientName(formData.patientId);
      setIsModalOpen(false);
      setEditingAppointment(null);
      setFormData({ patientId: '', dentistId: '', date: '', time: '', notes: '' });
      setErrors({});
      setAptActionSuccess({ type: 'rescheduled', patientName });
    } else {
      onAddAppointment({
        ...formData,
        status: 'scheduled',
      });
      setIsModalOpen(false);
      setEditingAppointment(null);
      setFormData({ patientId: '', dentistId: '', date: '', time: '', notes: '' });
      setErrors({});
    }
  };

  const statusColors = {
    scheduled: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    confirmed: 'bg-blue-100 text-blue-600 border-blue-200',
    cancelled: 'bg-red-100 text-red-600 border-red-200',
    completed: 'bg-emerald-100 text-emerald-600 border-emerald-200',
    blocked: 'bg-zinc-200 text-zinc-700 border-zinc-300',
    no_show: 'bg-amber-100 text-amber-700 border-amber-200',
  };

  const statusBorderColors = {
    scheduled: 'border-l-zinc-300',
    confirmed: 'border-l-blue-400',
    cancelled: 'border-l-red-400',
    completed: 'border-l-emerald-400',
    blocked: 'border-l-zinc-600',
    no_show: 'border-l-amber-500',
  };

  const statusLabels = {
    scheduled: 'Agendado',
    confirmed: 'Confirmado',
    cancelled: 'Cancelado',
    completed: 'Concluído',
    blocked: 'Bloqueado',
    no_show: 'Não compareceu',
  };

  const navigate = (direction: 'prev' | 'next') => {
    const newDate = new Date(currentDate);
    if (view === 'day') newDate.setDate(newDate.getDate() + (direction === 'next' ? 1 : -1));
    else if (view === 'week') newDate.setDate(newDate.getDate() + (direction === 'next' ? 7 : -7));
    else if (view === 'month') newDate.setMonth(newDate.getMonth() + (direction === 'next' ? 1 : -1));
    setCurrentDate(newDate);
    setExpandedMobileDay(null);
  };

  const getFilteredAppointments = () => {
    return appointments.filter(apt => {
      const aptDate = parseDate(apt.date);
      const matchesDentist = selectedDentistId === 'all' || apt.dentistId === selectedDentistId;

      if (!matchesDentist) return false;
      if (hidePast && isPastApt(apt)) return false;

      if (view === 'day') {
        return aptDate.toDateString() === currentDate.toDateString();
      } else if (view === 'week') {
        const startOfWeek = new Date(currentDate);
        startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
        const endOfWeek = new Date(startOfWeek);
        endOfWeek.setDate(startOfWeek.getDate() + 6);
        return aptDate >= startOfWeek && aptDate <= endOfWeek;
      } else if (view === 'month') {
        return aptDate.getMonth() === currentDate.getMonth() && aptDate.getFullYear() === currentDate.getFullYear();
      }
      return true;
    });
  };

  const filteredAppointments = getFilteredAppointments();

  const CalendarGrid = () => {
    if (view === 'month') {
      const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
      const firstDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();
      const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
      const blanks = Array.from({ length: firstDay }, (_, i) => i);

      return (
        <>
          {/* Desktop Grid View */}
          <div className="hidden md:block overflow-x-auto">
            <div className="grid grid-cols-7 gap-1 min-w-[600px]">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(day => (
                <div key={day} className="text-center text-xs font-bold text-zinc-500 py-2">{day}</div>
              ))}
              {blanks.map(b => <div key={`blank-${b}`} />)}
                {days.map(day => {
                const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const apts = appointments.filter(a => a.date === dateStr && (selectedDentistId === 'all' || a.dentistId === selectedDentistId) && (!hidePast || !isPastApt(a)));
                return (
                  <div key={day} className="min-h-[80px] p-2 border border-zinc-100 rounded-lg hover:bg-zinc-50 cursor-pointer" onClick={() => { setCurrentDate(parseDate(dateStr)); setView('day'); setDisplayMode('list'); }}>
                    <div className="text-sm font-bold text-zinc-900">{day}</div>
                    <div className="space-y-1 mt-1">
                      {apts.slice(0, 3).map(apt => (
                        <div 
                          key={apt.id} 
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded border truncate font-medium",
                            statusColors[apt.status]
                          )}
                        >
                          {apt.time} {getPatientName(apt.patientId)}
                        </div>
                      ))}
                      {apts.length > 3 && <div className="text-[10px] text-zinc-400 pl-1">+{apts.length - 3} mais</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {/* Mobile List View */}
          <div className="md:hidden space-y-2">
            {days.map(day => {
              const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const apts = appointments.filter(a => a.date === dateStr && (selectedDentistId === 'all' || a.dentistId === selectedDentistId) && (!hidePast || !isPastApt(a)));
              const isExpanded = expandedMobileDay === day;
              
              return (
                <div key={day} className="border border-zinc-100 rounded-lg bg-white overflow-hidden">
                  <div 
                    className={cn(
                      "p-3 flex justify-between items-center transition-colors",
                      apts.length > 0 ? "cursor-pointer active:bg-zinc-50" : "opacity-50"
                    )}
                    onClick={() => {
                      if (apts.length > 0) {
                        setExpandedMobileDay(isExpanded ? null : day);
                        setCurrentDate(parseDate(dateStr));
                      }
                    }}
                  >
                    <span className="font-bold text-zinc-900">{day}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-500">{apts.length} agendamentos</span>
                      {apts.length > 0 && (
                        isExpanded ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />
                      )}
                    </div>
                  </div>
                  
                  {isExpanded && apts.length > 0 && (
                    <div className="border-t border-zinc-100 bg-zinc-50 p-2 space-y-2">
                      {apts.map(apt => (
                        <div 
                          key={apt.id} 
                          className={cn(
                            "p-2 bg-white rounded border-l-2 shadow-sm flex flex-col gap-1",
                            statusBorderColors[apt.status]
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(apt);
                          }}
                        >
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-zinc-900 text-sm">{apt.time}</span>
                            <span className={cn(
                              'px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider',
                              statusColors[apt.status]
                            )}>
                              {statusLabels[apt.status]}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-600 truncate">{getPatientName(apt.patientId)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      );
    } else if (view === 'week') {
      const startOfWeek = new Date(currentDate);
      startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(startOfWeek);
        d.setDate(startOfWeek.getDate() + i);
        return d;
      });
      const hours = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 to 21:00

      // Quando hidePast=true, oculta linhas de hora onde todos os dias da semana já passaram
      const now = new Date();
      const visibleHours = hidePast
        ? hours.filter(hour =>
            days.some(d => {
              const slot = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 59, 59);
              return slot >= now;
            })
          )
        : hours;

      return (
        <div className="w-full max-w-[calc(100vw-16px)] sm:max-w-full overflow-x-auto border border-zinc-200 rounded-lg bg-white relative">
          <div className="grid grid-cols-[60px_repeat(7,minmax(120px,1fr))] min-w-[900px]">
            {/* Header */}
            <div className="border-b border-r border-zinc-200 p-2 sticky left-0 bg-white z-20"></div>
            {days.map(d => (
              <div key={d.toISOString()} className="border-b border-r border-zinc-200 p-2 text-center">
                <div className="text-xs font-bold text-zinc-500 uppercase">{d.toLocaleDateString('pt-BR', { weekday: 'short' })}</div>
                <div className="text-lg font-bold text-zinc-900">{d.getDate()}</div>
              </div>
            ))}
            
            {/* Time Grid */}
            {visibleHours.map(hour => (
              <React.Fragment key={hour}>
                <div className="border-b border-r border-zinc-200 p-2 text-xs text-zinc-400 text-right pr-2 sticky left-0 bg-white z-10">
                  {`${String(hour).padStart(2, '0')}:00`}
                </div>
                {days.map(d => {
                  const dateStr = formatDateLocal(d);
                  const apts = appointments.filter(a => a.date === dateStr && parseInt(a.time.split(':')[0]) === hour && (selectedDentistId === 'all' || a.dentistId === selectedDentistId) && (!hidePast || !isPastApt(a)));
                  return (
                    <div key={d.toISOString() + hour} className="border-b border-r border-zinc-200 min-h-[60px] p-1 relative">
                      {apts.map(apt => (
                        <div 
                          key={apt.id} 
                          className={cn(
                            "text-[10px] p-1 rounded border truncate font-medium cursor-pointer hover:opacity-80 mb-1",
                            statusColors[apt.status]
                          )}
                          onClick={() => openEditModal(apt)}
                        >
                          {apt.time} {getPatientName(apt.patientId)}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
      );
    } else {
      // day view
      const dateStr = formatDateLocal(currentDate);
      const apts = appointments.filter(a => a.date === dateStr && (selectedDentistId === 'all' || a.dentistId === selectedDentistId) && (!hidePast || !isPastApt(a)));
      return (
        <div className="space-y-2">
          {apts.length > 0 ? apts.map(apt => (
            <div 
              key={apt.id} 
              className={cn(
                "p-3 bg-white rounded-lg border border-zinc-100 border-l-4 flex flex-col sm:flex-row sm:items-center justify-between shadow-sm gap-2",
                statusBorderColors[apt.status]
              )}
            >
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <span className="font-bold text-zinc-900 whitespace-nowrap">{apt.time}</span>
                <span className="text-sm text-zinc-600 truncate">{getPatientName(apt.patientId)}</span>
              </div>
              <div className="flex justify-end w-full sm:w-auto">
                <span className={cn(
                  'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider whitespace-nowrap',
                  statusColors[apt.status]
                )}>
                  {statusLabels[apt.status]}
                </span>
              </div>
            </div>
          )) : <div className="text-center py-12 text-zinc-500">Nenhum agendamento para este dia.</div>}
        </div>
      );
    }
  };

  return (
    <div className="w-full max-w-full overflow-x-hidden">
      {/* HEADER SECTION - MOBILE OPTIMIZED */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-3 w-full">
            <div className="text-center sm:text-left">
              <h1 className="text-2xl font-bold text-zinc-900">Agenda</h1>
              <p className="text-sm text-zinc-500">Visualização de consultas</p>
            </div>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2">
              {Object.entries(statusLabels).map(([key, label]) => (
                <div 
                  key={key} 
                  className={cn(
                    "px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold uppercase tracking-wider border", 
                    statusColors[key as keyof typeof statusColors]
                  )}
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
          <div className="sm:hidden w-full">
            <Button 
              className="w-full h-10 flex items-center justify-center gap-2"
              onClick={() => {
                setFormData({ patientId: '', dentistId: '', date: '', time: '', notes: '' });
                setIsModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Novo Agendamento</span>
            </Button>
          </div>
        </div>

        {/* Scrollable Filters Row for Mobile */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full">
          <div className="flex items-center bg-white p-1 rounded-xl border border-zinc-200 w-full sm:w-auto sm:flex-1">
            <select 
              className="h-9 w-full px-2 sm:px-3 rounded-lg text-sm focus-visible:outline-none bg-transparent"
              value={selectedDentistId}
              onChange={(e) => setSelectedDentistId(e.target.value)}
            >
              <option value="all">Todos os Dentistas</option>
              {dentists.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center bg-white p-1 rounded-xl border border-zinc-200 flex-1 sm:flex-none justify-center">
            {(['list', 'calendar'] as const).map((m) => (
              <Button
                key={m}
                variant={displayMode === m ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setDisplayMode(m)}
                className="capitalize px-3 flex-1 sm:flex-none"
              >
                {m === 'list' ? 'Lista' : 'Grade'}
              </Button>
            ))}
          </div>
          <div className="flex items-center bg-white p-1 rounded-xl border border-zinc-200 flex-1 sm:flex-none justify-center">
            {(['day', 'week', 'month'] as const).map((v) => (
              <Button
                key={v}
                variant={view === v ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setView(v)}
                className="capitalize px-3 flex-1 sm:flex-none"
              >
                {v === 'day' ? 'Dia' : v === 'week' ? 'Semana' : 'Mês'}
              </Button>
            ))}
          </div>
          {/* Toggle ocultar passados */}
          <button
            type="button"
            onClick={() => setHidePast(p => !p)}
            className={cn(
              'flex items-center gap-2 h-10 px-3 rounded-xl border text-xs font-bold transition-colors shrink-0',
              hidePast
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                : 'bg-white border-zinc-200 text-zinc-500 hover:bg-zinc-50'
            )}
            title={hidePast ? 'Mostrar agendamentos passados' : 'Ocultar agendamentos passados'}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{hidePast ? 'Ocultando passados' : 'Mostrar passados'}</span>
          </button>
          <div className="hidden sm:flex shrink-0 ml-auto">
            <Button onClick={() => {
              setFormData({ patientId: '', dentistId: '', date: '', time: '', notes: '' });
              setIsModalOpen(true);
            }}>
              <Plus className="h-4 w-4 mr-2" />
              Novo Agendamento
            </Button>
          </div>
        </div>
      </div>

      <Card className="border-none shadow-sm overflow-hidden w-full max-w-full">
        <CardContent className="p-2 sm:p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center justify-between w-full sm:w-auto">
              <Button variant="ghost" size="icon" onClick={() => navigate('prev')}>
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 capitalize min-w-[140px] text-center">
                {currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
              </h2>
              <Button variant="ghost" size="icon" onClick={() => navigate('next')}>
                <ChevronRight className="h-5 w-5" />
              </Button>
            </div>
            <Button 
              variant="outline" 
              className="w-full sm:w-auto"
              onClick={() => {
              setFormData({ patientId: '', dentistId: '', date: formatDateLocal(new Date()), time: '', notes: '' });
              setIsModalOpen(true);
            }}>
              Agendar Para Hoje
            </Button>
          </div>
          
          {displayMode === 'list' ? (
            <div className="grid grid-cols-1 gap-3">
              {filteredAppointments.map(apt => (
                <div 
                  key={apt.id} 
                  id={`apt-${apt.id}`}
                  className={cn(
                    "p-3 sm:p-4 bg-white rounded-xl border border-zinc-100 border-l-4 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-all hover:shadow-md",
                    statusBorderColors[apt.status],
                    highlightedId === apt.id && "ring-2 ring-amber-400 bg-amber-50"
                  )}
                >
                  <div className="flex-1 min-w-0 w-full">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="font-bold text-zinc-900 text-sm sm:text-base">
                        {parseDate(apt.date).toLocaleDateString('pt-BR')} - {apt.time}
                      </p>
                      <span className={cn(
                        'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider',
                        statusColors[apt.status]
                      )}>
                        {statusLabels[apt.status]}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-zinc-600 truncate w-full">Paciente: {getPatientName(apt.patientId)}</p>
                    <p className="text-xs sm:text-sm text-zinc-600 truncate w-full">Dentista: {getDentistName(apt.dentistId)}</p>
                  </div>
                  
                  {/* Action Buttons Container - Wraps safely on mobile */}
                  <div className="flex flex-wrap items-center gap-1 sm:gap-2 w-full sm:w-auto justify-start sm:justify-end pt-2 sm:pt-0 border-t sm:border-transparent border-zinc-100 mt-1 sm:mt-0">
                    {isOpenAppointment(apt.status) && (
                      <>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditModal(apt)} title="Editar"><UserRound className="h-4 w-4 text-zinc-500" /></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleWhatsAppReminder(apt)} title="Lembrete WhatsApp"><MessageCircle className="h-4 w-4 text-emerald-500" /></Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn("h-8 w-8", apt.status === 'confirmed' && "opacity-50 cursor-not-allowed")}
                          onClick={() => onUpdateStatus(apt.id, 'confirmed')}
                          title={apt.status === 'confirmed' ? "Já confirmado" : "Confirmar"}
                          disabled={apt.status === 'confirmed'}
                        >
                          <CheckCircle2 className="h-4 w-4 text-blue-500" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setCompleteConfirm(apt)} title="Concluir"><CheckCircle2 className="h-4 w-4 text-emerald-500" /></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onUpdateStatus(apt.id, 'cancelled')} title="Cancelar"><XCircle className="h-4 w-4 text-red-500" /></Button>
                        <NoShowButton appointment={apt} patientName={getPatientName(apt.patientId)} onMarkNoShow={onMarkNoShow} />
                      </>
                    )}
                    <Button variant="ghost" size="icon" className="h-8 w-8 ml-auto sm:ml-0" onClick={() => onDeleteAppointment(apt.id)} title="Excluir"><AlertCircle className="h-4 w-4 text-zinc-400" /></Button>
                  </div>
                </div>
              ))}
              {filteredAppointments.length === 0 && (
                <div className="text-center py-12 text-sm text-zinc-500">Nenhum agendamento encontrado para este período.</div>
              )}
            </div>
          ) : (
            <CalendarGrid />
          )}
        </CardContent>
      </Card>

      <Modal 
        isOpen={isModalOpen} 
        onClose={() => {
          setIsModalOpen(false);
          setEditingAppointment(null);
          setErrors({});
          setFormData({ patientId: '', dentistId: '', date: '', time: '', notes: '' });
        }} 
        title={editingAppointment ? "Editar Agendamento" : "Novo Agendamento"}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-zinc-700">Paciente</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
              <Input
                placeholder="Buscar paciente..."
                className="pl-9 h-9 text-sm bg-zinc-50 border-zinc-200 focus:bg-white transition-colors"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
              />
            </div>
            <select 
              className={cn(
                "flex h-11 sm:h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                errors.patientId && "border-red-500 focus-visible:ring-red-500"
              )}
              required
              value={formData.patientId}
              onChange={(e) => setFormData({ ...formData, patientId: e.target.value })}
            >
              <option value="">Selecione um paciente</option>
              {filteredPatients.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.dependentOf ? ` (dependente de ${getTitularName(p, patientsById) || 'titular'})` : ''}
                </option>
              ))}
              {filteredPatients.length === 0 && <option value="" disabled>Nenhum paciente encontrado</option>}
            </select>
            {errors.patientId && <p className="text-xs text-red-500">{errors.patientId}</p>}
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-zinc-700">Dentista</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
              <Input
                placeholder="Buscar dentista..."
                className="pl-9 h-9 text-sm bg-zinc-50 border-zinc-200 focus:bg-white transition-colors"
                value={dentistSearch}
                onChange={(e) => setDentistSearch(e.target.value)}
              />
            </div>
            <select 
              className={cn(
                "flex h-11 sm:h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                errors.dentistId && "border-red-500 focus-visible:ring-red-500"
              )}
              required
              value={formData.dentistId}
              onChange={(e) => setFormData({ ...formData, dentistId: e.target.value })}
            >
              <option value="">Selecione um dentista</option>
              {filteredDentists.map(d => (
                <option key={d.id} value={d.id}>{d.name} - {d.specialty}</option>
              ))}
              {filteredDentists.length === 0 && <option value="" disabled>Nenhum dentista encontrado</option>}
            </select>
            {errors.dentistId && <p className="text-xs text-red-500">{errors.dentistId}</p>}
            
            {formData.dentistId && (
              <div className="mt-2 p-3 bg-zinc-50 rounded-xl border border-zinc-100 text-xs text-zinc-600">
                <p className="font-bold text-zinc-800 mb-1">Horários de Atendimento:</p>
                {schedules.filter(s => s.dentistId === formData.dentistId).map(s => (
                  <div key={s.id} className="flex justify-between">
                    <span>{['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][s.dayOfWeek]}:</span>
                    <span>{s.startTime} - {s.endTime}</span>
                  </div>
                ))}
                {schedules.filter(s => s.dentistId === formData.dentistId).length === 0 && <p>Nenhum horário definido.</p>}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input 
              label="Data" 
              type="date" 
              required 
              value={formData.date}
              error={errors.date}
              onChange={(e) => setFormData({ ...formData, date: e.target.value, time: '' })}
            />
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-zinc-700">Horário</label>
              {formData.dentistId && formData.date ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {(() => {
                    const date = parseDate(formData.date);
                    const dayOfWeek = date.getDay();
                    const schedule = schedules.find(s => s.dentistId === formData.dentistId && s.dayOfWeek === dayOfWeek);
                    
                    if (!schedule) {
                      return (
                        <div className="col-span-3 sm:col-span-4 mt-1">
                          <p className="text-xs text-zinc-500">
                            Dentista não possui horário configurado para este dia. Configure a agenda do dentista antes de agendar.
                          </p>
                        </div>
                      );
                    }
                    
                    const slots = [];
                    let [startH, startM] = schedule.startTime.split(':').map(Number);
                    let [endH, endM] = schedule.endTime.split(':').map(Number);
                    let current = startH * 60 + startM;
                    const end = endH * 60 + endM;

                    // Para comparação com o horário atual quando a data for hoje
                    const now = new Date();
                    const selectedDate = parseDate(formData.date);
                    const isToday =
                      selectedDate.getFullYear() === now.getFullYear() &&
                      selectedDate.getMonth() === now.getMonth() &&
                      selectedDate.getDate() === now.getDate();
                    const nowMinutes = now.getHours() * 60 + now.getMinutes();

                    while (current + schedule.slotDuration <= end) {
                      const h = Math.floor(current / 60);
                      const m = current % 60;
                      const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                      const isBooked = appointments.some(a => a.dentistId === formData.dentistId && a.date === formData.date && a.time === timeStr && a.status !== 'cancelled' && a.id !== editingAppointment?.id);
                      const isPast = isToday && current <= nowMinutes;
                      if (!isBooked && !isPast) slots.push(timeStr);
                      current += schedule.slotDuration;
                    }
                    
                    return slots.length > 0 ? slots.map(time => (
                      <Button
                        key={time}
                        type="button"
                        variant={formData.time === time ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setFormData({ ...formData, time })}
                        className="px-1 py-2 text-xs h-auto"
                      >
                        {time}
                      </Button>
                    )) : <p className="text-xs text-zinc-500 col-span-3 sm:col-span-4">Sem horários disponíveis.</p>;
                  })()}
                </div>
              ) : (
                <Input 
                  type="time" 
                  required 
                  value={formData.time}
                  error={errors.time}
                  min={(() => {
                    if (!formData.date) return undefined;
                    const sel = parseDate(formData.date);
                    const now = new Date();
                    const isToday = sel.getFullYear() === now.getFullYear() && sel.getMonth() === now.getMonth() && sel.getDate() === now.getDate();
                    return isToday ? `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}` : undefined;
                  })()}
                  onChange={(e) => setFormData({ ...formData, time: e.target.value })}
                />
              )}
              {errors.time && <p className="text-xs text-red-500">{errors.time}</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-zinc-700">Observações</label>
            <textarea 
              className="flex min-h-[80px] w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-4">
            <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => {
              setIsModalOpen(false);
              setEditingAppointment(null);
            }}>
              Cancelar
            </Button>
            <Button type="submit" className="w-full sm:w-auto">
              {editingAppointment ? "Salvar Alterações" : "Agendar Consulta"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmação: Concluir agendamento */}
      <Modal
        isOpen={!!completeConfirm}
        onClose={() => setCompleteConfirm(null)}
        title="Concluir Agendamento"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500 mt-0.5" />
            <p className="text-sm text-emerald-800">
              Tem certeza que deseja marcar o agendamento de{' '}
              <span className="font-semibold">{completeConfirm ? getPatientName(completeConfirm.patientId) : ''}</span>{' '}
              em {completeConfirm ? parseDate(completeConfirm.date).toLocaleDateString('pt-BR') : ''} às{' '}
              {completeConfirm?.time} como concluído?
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCompleteConfirm(null)}>Cancelar</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => {
                if (!completeConfirm) return;
                openTreatmentForm(completeConfirm);
                setCompleteConfirm(null);
              }}
            >
              Registrar Atendimento
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!treatmentAppointment}
        onClose={() => setTreatmentAppointment(null)}
        title="Registrar Atendimento"
      >
        <form onSubmit={handleRegisterTreatment} className="space-y-4">
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4">
            <p className="text-sm font-bold text-emerald-900">
              Paciente: {treatmentAppointment ? getPatientName(treatmentAppointment.patientId) : ''}
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              Consulta em {treatmentAppointment ? parseDate(treatmentAppointment.date).toLocaleDateString('pt-BR') : ''} às {treatmentAppointment?.time}
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-zinc-700">Procedimentos realizados</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PROCEDURE_TYPES.map(({ code, label }) => {
                const selected = treatmentForm.procedures.find((procedure) => procedure.type === code);
                return (
                  <div key={code} className="space-y-2 rounded-lg border border-zinc-200 p-3">
                    <label className="flex items-center gap-2 text-sm text-zinc-700">
                      <input
                        type="checkbox"
                        checked={Boolean(selected)}
                        onChange={(event) => setTreatmentForm({
                          ...treatmentForm,
                          procedures: event.target.checked
                            ? [...treatmentForm.procedures, { type: code, quantity: 1 }]
                            : treatmentForm.procedures.filter((procedure) => procedure.type !== code),
                        })}
                      />
                      {label}
                    </label>
                    {selected && (
                      <Input
                        label="Quantidade"
                        type="number"
                        min={1}
                        step={1}
                        value={selected.quantity}
                        onChange={(event) => setTreatmentForm({
                          ...treatmentForm,
                          procedures: treatmentForm.procedures.map((procedure) =>
                            procedure.type === code
                              ? { ...procedure, quantity: Math.max(1, Number(event.target.value) || 1) }
                              : procedure
                          ),
                        })}
                      />
                    )}
                    {selected?.type === 'OUTRO' && (
                      <Input
                        label="Descrição"
                        required
                        value={selected.description || ''}
                        onChange={(event) => setTreatmentForm({
                          ...treatmentForm,
                          procedures: treatmentForm.procedures.map((procedure) =>
                            procedure.type === code ? { ...procedure, description: event.target.value } : procedure
                          ),
                        })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {treatmentErrors.procedures && <p className="text-xs text-red-500">{treatmentErrors.procedures}</p>}
          </div>

          <Input
            label="Descrição do Atendimento"
            required
            value={treatmentForm.description}
            error={treatmentErrors.description}
            onChange={(event) => setTreatmentForm({ ...treatmentForm, description: event.target.value })}
          />
          <Input
            label="Data do Atendimento"
            type="date"
            required
            value={treatmentForm.date}
            onChange={(event) => setTreatmentForm({ ...treatmentForm, date: event.target.value })}
          />
          {treatmentErrors.form && <p className="text-sm text-red-600">{treatmentErrors.form}</p>}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setTreatmentAppointment(null)}>Cancelar</Button>
            <Button type="submit">Salvar Atendimento</Button>
          </div>
        </form>
      </Modal>

      {/* Sucesso: realizado ou remarcado */}
      <Modal
        isOpen={!!aptActionSuccess}
        onClose={() => setAptActionSuccess(null)}
        title={aptActionSuccess?.type === 'completed' ? 'Agendamento Concluído' : 'Agendamento Remarcado'}
      >
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 py-2">
            <CheckCircle className="h-12 w-12 text-emerald-500" />
            <p className="text-center text-zinc-700">
              {aptActionSuccess?.type === 'completed'
                ? <>O agendamento de <span className="font-semibold text-zinc-900">{aptActionSuccess.patientName}</span> foi marcado como <span className="font-semibold text-emerald-700">concluído</span> com sucesso.</>
                : <>O agendamento de <span className="font-semibold text-zinc-900">{aptActionSuccess?.patientName}</span> foi <span className="font-semibold text-blue-700">remarcado</span> com sucesso.</>
              }
            </p>
          </div>
          <Button className="w-full" onClick={() => setAptActionSuccess(null)}>Fechar</Button>
        </div>
      </Modal>
    </div>
  );
}

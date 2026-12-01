import React from 'react';
import { Bell, Calendar } from 'lucide-react';

export type BellNotification = {
  id: string;
  message: string;
  read?: boolean;
  appointmentId?: string | null;
  createdAt?: number;
};

interface NotificationBellProps {
  notifications: BellNotification[];
  unseenCount: number;
  isOpen: boolean;
  onToggle: () => void;
  onMarkAllRead: () => void;
  onMarkRead: (id: string) => void;
  /** Clique num aviso ligado a um agendamento. */
  onOpenAppointment: (notification: BellNotification) => void;
}

/** Sino de avisos para a tela da equipe (o Portal do Dentista tem o seu próprio). */
export function NotificationBell({ notifications, unseenCount, isOpen, onToggle, onMarkAllRead, onMarkRead, onOpenAppointment }: NotificationBellProps) {
  const sorted = notifications.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return (
    <div className="relative">
      <button className="relative p-2 rounded-lg hover:bg-zinc-100" onClick={onToggle} aria-label="Notificações">
        <Bell className="h-6 w-6 text-zinc-600" />
        {unseenCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unseenCount}
          </span>
        )}
      </button>
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white border border-zinc-200 rounded-xl shadow-lg z-50">
          <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-100">
            <span className="font-semibold text-zinc-900">Notificações</span>
            <button className="text-xs text-zinc-500 hover:text-zinc-700" onClick={onMarkAllRead}>Marcar todas como lidas</button>
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-zinc-100">
            {sorted.length === 0 ? (
              <div className="p-3 text-center text-sm text-zinc-500">Sem notificações</div>
            ) : sorted.map((n) => (
              <div key={n.id} className="px-3 py-2 flex items-start gap-3">
                <div className="h-8 w-8 shrink-0 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
                  <Calendar className="h-4 w-4" />
                </div>
                {n.appointmentId ? (
                  <button type="button" className="flex-1 text-left rounded-md -mx-1 px-1 hover:bg-zinc-50" onClick={() => onOpenAppointment(n)} title="Abrir na Agenda">
                    <div className="text-sm font-medium text-zinc-900">{n.message}</div>
                    <div className="text-xs text-zinc-400">{n.createdAt ? new Date(n.createdAt).toLocaleString('pt-BR') : ''}</div>
                    <div className="text-xs font-medium text-emerald-600 mt-0.5">Abrir na Agenda →</div>
                  </button>
                ) : (
                  <div className="flex-1">
                    <div className="text-sm font-medium text-zinc-900">{n.message}</div>
                    <div className="text-xs text-zinc-400">{n.createdAt ? new Date(n.createdAt).toLocaleString('pt-BR') : ''}</div>
                  </div>
                )}
                {!n.read && (
                  <button className="text-xs text-zinc-500 hover:text-zinc-800 shrink-0" onClick={() => onMarkRead(n.id)}>Marcar como lida</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

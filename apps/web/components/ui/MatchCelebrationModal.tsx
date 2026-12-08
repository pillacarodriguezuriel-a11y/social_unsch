'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { X, Check, Heart, Mail, ShieldAlert, MessageCircle } from 'lucide-react';
import { ProfileCardData } from './ProfileSplitCard';

interface MatchCelebrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  matchData: {
    chatChannelId: string | null;
    contactInfo: ProfileCardData;
  } | null;
}

export function MatchCelebrationModal({ isOpen, onClose, matchData }: MatchCelebrationModalProps) {
  const router = useRouter();

  if (!isOpen || !matchData) return null;

  const { contactInfo } = matchData;

  const handleOpenChat = () => {
    const params = new URLSearchParams();
    if (contactInfo.user_id) params.set('peer', contactInfo.user_id);
    params.set('origin', 'matchmaking');
    if (matchData.chatChannelId) params.set('ref', matchData.chatChannelId);
    onClose();
    router.push(`/chat?${params.toString()}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Conexión Sancristobalina confirmada"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/20 backdrop-blur-md"
    >
      <div className="bg-white border border-secondary/15 rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative flex flex-col gap-6">
        <button
          type="button"
          aria-label="Cerrar modal"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-neutral-gray hover:bg-surface hover:text-primary cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 bg-primary/10 border border-primary/25 rounded-full flex items-center justify-center relative">
            <Heart className="w-6 h-6 text-primary fill-primary" />
            <span className="absolute -bottom-1 -right-1 bg-green-500 border-2 border-white rounded-full p-0.5">
              <Check className="w-3 h-3 text-white" />
            </span>
          </div>
          <h2 className="text-xl font-black text-primary tracking-tight leading-snug">
            ¡Match Mutuo Confirmado!
          </h2>
          <p className="text-xs text-neutral-gray font-medium leading-relaxed">
            Ambos expresaron interés recíproco. Ahora tienen habilitado el canal de chat privado de Matchmaking y el correo institucional conforme a la <strong>Ley N° 29733</strong>.
          </p>
        </div>

        <div className="p-4 bg-surface border border-secondary/15 rounded-2xl flex flex-col gap-3 text-left">
          <div>
            <span className="text-[10px] font-black text-secondary uppercase tracking-widest block">
              Contacto de Matchmaking
            </span>
            <span className="text-sm font-extrabold text-primary block mt-0.5">
              {contactInfo.full_name}
            </span>
          </div>

          {contactInfo.email && (
            <div className="flex items-center gap-2 pt-2.5 border-t border-secondary/10 text-xs text-primary font-bold">
              <Mail className="w-4 h-4 text-secondary flex-shrink-0" />
              <span className="truncate">{contactInfo.email}</span>
            </div>
          )}
        </div>

        <div className="p-3 bg-tertiary/5 border border-tertiary/20 rounded-xl text-left flex gap-2">
          <ShieldAlert className="w-4 h-4 text-tertiary flex-shrink-0 mt-0.5" />
          <p className="text-[10px] leading-relaxed text-tertiary font-bold">
            Puedes retirar el match o bloquear a este usuario en cualquier momento desde la pestaña «Mis Matches».
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenChat}
          className="w-full py-3 px-5 text-sm font-black text-surface bg-primary rounded-xl hover:bg-primary/95 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          Abrir Chat Privado
        </button>
      </div>
    </div>
  );
}

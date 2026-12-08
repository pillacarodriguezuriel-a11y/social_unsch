'use client';

import React, { useState, useEffect } from 'react';
import { X, Heart } from 'lucide-react';
import { ProfileSplitCard, ProfileCardData } from './ProfileSplitCard';
import { api } from '../../app/lib/api';

interface DiscoveryDeckProps {
  profiles: ProfileCardData[];
  onMatch: (matchData: { chatChannelId: string | null; contactInfo: ProfileCardData }) => void;
  onQueueEmpty: () => void;
  onInteractionError: (error: { message: string; code: string } | null) => void;
  onInteractionSuccess?: (info: { status: string; message: string }) => void;
}

export function DiscoveryDeck({
  profiles,
  onMatch,
  onQueueEmpty,
  onInteractionError,
  onInteractionSuccess,
}: DiscoveryDeckProps) {
  const [deck, setDeck] = useState<ProfileCardData[]>(profiles);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDeck(profiles);
  }, [profiles]);

  const handleInteraction = async (action: 'like' | 'dislike') => {
    if (deck.length === 0 || submitting) return;

    const currentProfile = deck[0];
    const remainingDeck = deck.slice(1);
    setSubmitting(true);
    onInteractionError(null);

    try {
      const response = await api.post('/matchmaking/interact', {
        receiver_profile_id: currentProfile.id,
        action,
      });

      const data = response.data;
      setDeck(remainingDeck);

      if (remainingDeck.length === 0) {
        onQueueEmpty();
      }

      if (data.match && data.status === 'accepted') {
        onMatch({
          chatChannelId: data.chat_channel_id,
          contactInfo: data.contact_info || currentProfile,
        });
      } else if (onInteractionSuccess) {
        onInteractionSuccess({
          status: data.status,
          message: data.message,
        });
      }
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || 'Error al procesar la interacción.';
      const errorCode = err.response?.data?.code || 'ERR_MATCH_INTERACTION_FAILED';

      onInteractionError({
        message: errorMessage,
        code: errorCode,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (deck.length === 0) {
    return (
      <div className="bg-white border border-secondary/15 rounded-3xl p-10 shadow-sm text-center flex flex-col items-center justify-center min-h-[280px] gap-3">
        <span className="text-4xl">🎓</span>
        <h4 className="text-sm font-extrabold text-primary">
          No hay más perfiles por revisar en esta página
        </h4>
        <p className="text-xs text-neutral-gray max-w-sm leading-relaxed font-medium">
          Puedes cambiar los filtros de facultad, escuela o habilidades, o revisar tus matches confirmados.
        </p>
      </div>
    );
  }

  const currentProfile = deck[0];

  return (
    <div className="flex flex-col gap-6">
      <ProfileSplitCard profile={currentProfile} />

      <div className="flex justify-center items-center gap-5">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleInteraction('dislike')}
          aria-label="Omitir perfil"
          className="w-12 h-12 bg-white border border-secondary/20 hover:border-primary/50 text-neutral-gray hover:text-primary rounded-full flex items-center justify-center shadow-sm transition-all cursor-pointer disabled:opacity-50"
          title="Omitir (30 días de cooldown)"
        >
          <X className="w-5 h-5" />
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => handleInteraction('like')}
          className="py-3 px-8 bg-primary hover:bg-primary/95 text-surface font-black text-sm rounded-xl shadow-md flex items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
        >
          <Heart className="w-4 h-4 fill-surface text-surface" />
          {submitting ? 'Enviando...' : 'Mostrar Interés'}
        </button>
      </div>
    </div>
  );
}

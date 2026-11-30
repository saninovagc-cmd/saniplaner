'use client';

import React, { useEffect } from 'react';
import TeamChatWidget from '@/components/chat/TeamChatWidget';

export default function ChatPage() {
  // Ouvre automatiquement le chat dès qu'on arrive sur cette page
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sani-chat:toggle'));
    }
  }, []);

  return (
    <div className="h-[calc(100vh-6rem)] flex flex-col items-center justify-center text-center p-6 bg-white rounded-2xl border border-slate-200 shadow-xs">
      <div className="max-w-md space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto shadow-sm">
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          Messagerie Instantanée d'Équipe (Chat)
        </h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          Communiquez en direct avec l'ensemble du personnel via le canal général ou échangez en toute confidentialité par message privé avec le collègue de votre choix.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('sani-chat:toggle'))}
            className="px-5 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-700 text-white font-bold text-xs shadow-md transition cursor-pointer"
          >
            Ouvrir la fenêtre de discussion
          </button>
        </div>
      </div>
    </div>
  );
}

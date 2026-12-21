'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';

// Date limite d'affichage : visible jusqu'au 15 janvier 2027 à 23h59m59 inclus
const NEW_YEAR_BANNER_EXPIRY = new Date(2027, 0, 15, 23, 59, 59, 999);

function isBannerActive(now: Date = new Date()): boolean {
  return now.getTime() <= NEW_YEAR_BANNER_EXPIRY.getTime();
}

export default function NewYearBanner() {
  const { users } = useApp();
  const [visible, setVisible] = useState<boolean>(() => isBannerActive());

  useEffect(() => {
    const check = () => setVisible(isBannerActive());
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!visible) return null;

  const drHope = (users || []).find((u) => u && u.id === 'usr-dir');
  const fullName = drHope?.full_name || 'Dr Hope AKOHOUVI AMOU';
  const title =
    drHope?.title ||
    'Conseiller Sénior en Chaîne d’Approvisionnement — Coordination & Relations institutionnelles';

  const messageContent = (
    <span className="inline-flex items-center gap-3 whitespace-nowrap pr-16">
      <span className="text-amber-300">✦</span>
      <span>
        <strong className="text-amber-200 font-bold">{fullName}</strong>
        <span className="text-teal-200/90 italic"> ({title})</span>
        <span className="text-white/95">
          {' '}
          vous souhaite à toutes et à tous une{' '}
        </span>
        <strong className="text-amber-300 font-extrabold">
          très bonne et heureuse année 2027
        </strong>
        <span className="text-white/95">
          {' '}
          ! Que cette nouvelle année vous apporte santé, paix, épanouissement, prospérité et de brillants succès collectifs dans la réussite du projet AFGHS – SaniNova.
        </span>
      </span>
      <span className="text-amber-300">✦</span>
      <span className="text-amber-200/95 font-semibold">
        Meilleurs vœux 2027 à toute l&apos;équipe et à nos partenaires !
      </span>
    </span>
  );

  return (
    <div
      role="region"
      aria-label="Vœux de bonne année 2027"
      className="relative w-full shrink-0 overflow-hidden bg-gradient-to-r from-slate-950 via-teal-950 to-slate-950 border-b border-amber-400/30 text-white select-none z-40"
    >
      <style>{`
        @keyframes saninova-marquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .saninova-marquee-track {
          display: flex;
          width: max-content;
          animation: saninova-marquee 38s linear infinite;
        }
        .saninova-marquee-wrapper:hover .saninova-marquee-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .saninova-marquee-track {
            animation: none;
          }
        }
      `}</style>

      <div className="flex items-center h-9 sm:h-10">
        {/* Badge fixe à gauche */}
        <div className="relative z-10 flex items-center gap-1.5 pl-3 pr-3 sm:pl-4 sm:pr-4 h-full bg-gradient-to-r from-slate-950 via-slate-950 to-teal-950/90 border-r border-amber-400/25 shrink-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-200 text-[10px] sm:text-[11px] font-bold tracking-wide uppercase">
            <span>✨</span>
            <span>Vœux 2027</span>
          </span>
        </div>

        {/* Bande circulante fluide */}
        <div className="saninova-marquee-wrapper relative flex-1 overflow-hidden h-full flex items-center">
          {/* Fondu latéral gauche/droite */}
          <div
            className="pointer-events-none absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-teal-950/90 to-transparent z-10"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-slate-950 to-transparent z-10"
            aria-hidden="true"
          />

          <div className="saninova-marquee-track text-xs sm:text-[13px] font-medium tracking-wide">
            <div className="flex items-center">{messageContent}</div>
            <div className="flex items-center" aria-hidden="true">
              {messageContent}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

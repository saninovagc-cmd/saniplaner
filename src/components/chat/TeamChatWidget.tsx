'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  MessageSquare,
  X,
  Minimize2,
  Maximize2,
  Send,
  Users,
  User as UserIcon,
  Search,
  Paperclip,
  Check,
  CheckCheck,
  Volume2,
  VolumeX,
  Shield,
  Clock,
  Sparkles,
  FileText,
  Download,
  Image as ImageIcon
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { ChatMessage, ChatAttachment, UserProfile } from '@/types';
import { uploadFileWithFallback } from '@/lib/storage-utils';

/**
 * Joue un carillon doux et non intrusif via l'API Web Audio pour signaler un nouveau message.
 */
function playChatNotificationSound() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now); // D5
    gain1.gain.setValueAtTime(0.08, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.15);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.08); // A5
    gain2.gain.setValueAtTime(0.08, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.28);
  } catch {
    // Audio non supporté ou bloqué par politique autoplay du navigateur
  }
}

export default function TeamChatWidget() {
  const {
    currentUser,
    users,
    chatMessages,
    sendChatMessage,
    markChatAsRead,
    unreadChatCount,
    unreadChatByPartner,
    onlineUserIds,
  } = useApp();

  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [activePartnerId, setActivePartnerId] = useState<'ALL' | string>('ALL');
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [stagedAttachments, setStagedAttachments] = useState<ChatAttachment[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Charger préférence son
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pref = localStorage.getItem('saniplaner_chat_sound');
    if (pref !== null) {
      setSoundEnabled(pref === 'true');
    }
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('saniplaner_chat_sound', String(next));
    }
  };

  // Écoute des raccourcis et événements globaux d'ouverture
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleToggle = () => setIsOpen(prev => !prev);
    const handleOpenTo = (ev: Event) => {
      const detail = (ev as CustomEvent<{ partnerId?: string }>)?.detail;
      setIsOpen(true);
      if (detail?.partnerId) {
        setActivePartnerId(detail.partnerId);
      }
    };
    const handleNewMessage = (ev: Event) => {
      const msg: ChatMessage = (ev as CustomEvent<ChatMessage>)?.detail;
      if (msg && msg.sender_id !== currentUser?.id) {
        const isForMe = msg.recipient_id === 'ALL' || msg.recipient_id === currentUser?.id;
        if (isForMe && soundEnabled) {
          playChatNotificationSound();
        }
      }
    };

    window.addEventListener('sani-chat:toggle', handleToggle);
    window.addEventListener('sani-chat:open', handleOpenTo);
    window.addEventListener('sani-chat:new-message', handleNewMessage);

    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt+C pour basculer le chat
      if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        setIsOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('sani-chat:toggle', handleToggle);
      window.removeEventListener('sani-chat:open', handleOpenTo);
      window.removeEventListener('sani-chat:new-message', handleNewMessage);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [currentUser?.id, soundEnabled]);

  // Marquer comme lu dès qu'on ouvre une conversation
  useEffect(() => {
    if (isOpen && activePartnerId && currentUser) {
      markChatAsRead(activePartnerId);
    }
  }, [isOpen, activePartnerId, chatMessages, currentUser]);

  // Scroll automatique en bas de discussion
  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom('auto');
    }
  }, [isOpen, activePartnerId]);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom('smooth');
    }
  }, [chatMessages.length]);

  // Filtrage strict de confidentialité :
  // L'utilisateur ne voit QUE :
  // 1. Les messages du canal général 'ALL'
  // 2. Les messages privés qu'il a lui-même envoyés
  // 3. Les messages privés qui lui sont directement adressés
  const visibleMessages = useMemo(() => {
    if (!currentUser) return [];
    return chatMessages.filter(m => {
      if (!m) return false;
      if (m.recipient_id === 'ALL') return true;
      return m.sender_id === currentUser.id || m.recipient_id === currentUser.id;
    });
  }, [chatMessages, currentUser]);

  // Messages filtrés pour la conversation courante
  const currentConversationMessages = useMemo(() => {
    if (!currentUser) return [];
    if (activePartnerId === 'ALL') {
      return visibleMessages.filter(m => m.recipient_id === 'ALL');
    }
    return visibleMessages.filter(m => {
      return (
        (m.sender_id === currentUser.id && m.recipient_id === activePartnerId) ||
        (m.sender_id === activePartnerId && m.recipient_id === currentUser.id)
      );
    });
  }, [visibleMessages, activePartnerId, currentUser]);

  // Liste des contacts (collègues de l'équipe)
  const contactUsers = useMemo(() => {
    if (!users || !currentUser) return [];
    return users
      .filter(u => {
        if (!u || u.id === currentUser.id) return false;
        if (u.is_hidden || u.id === 'usr-superadmin' || u.id.startsWith('store-') || (u.role as string) === 'system') return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          u.full_name.toLowerCase().includes(q) ||
          (u.title && u.title.toLowerCase().includes(q)) ||
          (u.role && u.role.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        // En premier ceux qui ont des messages non lus
        const unreadA = unreadChatByPartner[a.id] || 0;
        const unreadB = unreadChatByPartner[b.id] || 0;
        if (unreadA !== unreadB) return unreadB - unreadA;

        // Puis ceux qui sont en ligne
        const onlineA = onlineUserIds.includes(a.id);
        const onlineB = onlineUserIds.includes(b.id);
        if (onlineA !== onlineB) return onlineA ? -1 : 1;

        return a.full_name.localeCompare(b.full_name, 'fr');
      });
  }, [users, currentUser, searchQuery, unreadChatByPartner, onlineUserIds]);

  // Utilisateur destinataire actif
  const activePartnerUser: UserProfile | undefined = useMemo(() => {
    if (activePartnerId === 'ALL') return undefined;
    return users.find(u => u.id === activePartnerId);
  }, [users, activePartnerId]);

  // Envoi d'un message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() && stagedAttachments.length === 0) return;

    const text = inputText;
    const atts = stagedAttachments;
    setInputText('');
    setStagedAttachments([]);

    await sendChatMessage(activePartnerId, text, atts);
    setTimeout(() => scrollToBottom('smooth'), 50);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Téléversement d'une pièce jointe
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const res = await uploadFileWithFallback(file, {
        bucket: 'saniplaner-media',
        folder: 'chat_attachments',
      });

      const newAtt: ChatAttachment = {
        name: res.fileName,
        url: res.url,
        size_kb: res.fileSizeKb,
        type: file.type,
      };

      setStagedAttachments(prev => [...prev, newAtt]);
    } catch (err: any) {
      alert(`Erreur téléversement fichier : ${err?.message || 'Échec'}`);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeStagedAttachment = (idx: number) => {
    setStagedAttachments(prev => prev.filter((_, i) => i !== idx));
  };

  // Dernier message pour un partenaire
  const getLastMessagePreview = (partnerId: 'ALL' | string) => {
    let msgs: ChatMessage[];
    if (partnerId === 'ALL') {
      msgs = visibleMessages.filter(m => m.recipient_id === 'ALL');
    } else {
      msgs = visibleMessages.filter(
        m =>
          (m.sender_id === currentUser?.id && m.recipient_id === partnerId) ||
          (m.sender_id === partnerId && m.recipient_id === currentUser?.id)
      );
    }
    if (msgs.length === 0) return null;
    const last = msgs[msgs.length - 1];
    return {
      sender: last.sender_id === currentUser?.id ? 'Vous' : last.sender_name.split(' ')[0],
      text: last.content || (last.attachments?.length ? '📎 Pièce jointe' : ''),
      time: new Date(last.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    };
  };

  if (!currentUser) return null;

  return (
    <>
      {/* BOUTON FLOTTANT DU CHAT (ROND COMPACT EN BAS À DROITE) */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-5 right-5 z-40 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-tr from-teal-800 to-teal-950 text-white shadow-xl hover:shadow-2xl hover:scale-110 active:scale-95 transition-all duration-200 cursor-pointer border border-teal-500/30 flex items-center justify-center group"
          title="Messagerie d'équipe instantanée (Alt+C)"
          aria-label="Messagerie d'équipe instantanée"
        >
          <div className="relative flex items-center justify-center">
            <MessageSquare className="w-5 h-5 text-teal-100 group-hover:text-white transition" />
            {onlineUserIds.length > 0 && (
              <span
                className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-900"
                title={`${onlineUserIds.length} collègue(s) en ligne`}
              />
            )}
          </div>
          {unreadChatCount > 0 && (
            <span className="absolute -top-1 -right-1 px-1.5 py-0.2 min-w-[18px] text-center rounded-full text-[9.5px] font-black bg-rose-500 text-white animate-bounce shadow-xs border-2 border-white">
              {unreadChatCount}
            </span>
          )}
        </button>
      )}

      {/* TIROIR / FENÊTRE FLOTTANTE DE CHAT */}
      {isOpen && (
        <div
          className={`fixed z-50 bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden transition-all duration-200 ${
            isExpanded
              ? 'inset-2 sm:inset-6 md:inset-10 rounded-2xl'
              : 'bottom-4 right-4 sm:bottom-6 sm:right-6 w-[96vw] sm:w-[680px] md:w-[780px] h-[85vh] sm:h-[580px] max-h-[720px] rounded-2xl'
          }`}
        >
          {/* HEADER PRINCIPAL */}
          <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0 border-b border-teal-800/40">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-teal-800/60 border border-teal-600/30">
                <MessageSquare className="w-4 h-4 text-teal-200" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-teal-100">
                    Messagerie Instantanée d'Équipe
                  </h3>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-teal-900/80 text-teal-300 font-mono border border-teal-700/40">
                    Projet AFGHS-PSI
                  </span>
                </div>
                <p className="text-[10px] text-slate-300 truncate">
                  Canal public &amp; discussions privées en direct
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-1 shrink-0">
              {/* Bouton sourdine son */}
              <button
                type="button"
                onClick={toggleSound}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                title={soundEnabled ? 'Désactiver les alertes sonores' : 'Activer les alertes sonores'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
              </button>

              {/* Bouton agrandir / réduire */}
              <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer hidden sm:block"
                title={isExpanded ? 'Réduire' : 'Agrandir'}
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              {/* Bouton fermer */}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                title="Fermer la fenêtre (Alt+C)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* CORPS : DIVISION 2 COLONNES (CONTACTS + CONVERSATION) */}
          <div className="flex-1 flex overflow-hidden">
            {/* COLONNE GAUCHE : LISTE DES DISCUSSIONS / CONTACTS */}
            <div className="w-64 sm:w-72 bg-slate-50 border-r border-slate-200 flex flex-col shrink-0">
              {/* Recherche de collègue */}
              <div className="p-2.5 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Chercher un agent..."
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50 hover:bg-white focus:bg-white text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-700 transition"
                  />
                </div>
              </div>

              {/* Liste scrollable */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {/* 1. CANAL GÉNÉRAL (TOUS LES AGENTS) */}
                <button
                  type="button"
                  onClick={() => setActivePartnerId('ALL')}
                  className={`w-full p-3 text-left flex items-start space-x-2.5 transition cursor-pointer ${
                    activePartnerId === 'ALL'
                      ? 'bg-teal-50/90 border-l-4 border-teal-700 text-teal-950 font-medium'
                      : 'hover:bg-white text-slate-700'
                  }`}
                >
                  <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-teal-700 to-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        📢 Tous les agents
                      </span>
                      {unreadChatByPartner['ALL'] ? (
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-500 text-white">
                          {unreadChatByPartner['ALL']}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[10px] text-slate-500 truncate">
                      Canal d'équipe officiel
                    </p>
                    {(() => {
                      const prev = getLastMessagePreview('ALL');
                      if (!prev) return null;
                      return (
                        <div className="flex items-center justify-between mt-1 text-[9.5px] text-slate-400">
                          <span className="truncate max-w-[130px] italic">
                            {prev.sender}: {prev.text}
                          </span>
                          <span className="shrink-0 ml-1">{prev.time}</span>
                        </div>
                      );
                    })()}
                  </div>
                </button>

                {/* Séparateur pour messages directs */}
                <div className="px-3 py-1.5 bg-slate-100/70 text-[9.5px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                  <span>Messages Privés ({contactUsers.length})</span>
                  <span className="font-mono text-[9px] text-emerald-700">
                    {onlineUserIds.length} en ligne
                  </span>
                </div>

                {/* 2. LISTE DES AGENTS INDIVIDUELS */}
                {contactUsers.map((user) => {
                  const isOnline = onlineUserIds.includes(user.id);
                  const isSelected = activePartnerId === user.id;
                  const unread = unreadChatByPartner[user.id] || 0;
                  const prev = getLastMessagePreview(user.id);

                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => setActivePartnerId(user.id)}
                      className={`w-full p-2.5 text-left flex items-start space-x-2.5 transition cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50/90 border-l-4 border-teal-700 text-teal-950'
                          : 'hover:bg-white text-slate-700'
                      }`}
                    >
                      {/* Avatar avec badge de présence */}
                      <div className="relative shrink-0">
                        <div className="w-8 h-8 rounded-full bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-700 font-bold text-xs uppercase shadow-2xs">
                          {user.full_name
                            .split(' ')
                            .map((p) => p[0])
                            .slice(0, 2)
                            .join('')}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
                            isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          title={isOnline ? 'En ligne (lecture instantanée)' : 'Hors-ligne (lira à sa connexion)'}
                        />
                      </div>

                      {/* Infos contact */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1">
                            <span className="truncate">{user.full_name}</span>
                            {user.role === 'conseil_admin' && (
                              <span className="px-1 py-0.2 rounded text-[8.5px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                CA
                              </span>
                            )}
                          </span>
                          {unread > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-500 text-white animate-pulse">
                              {unread}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 truncate">
                          {user.title || user.role}
                        </p>
                        {prev && (
                          <div className="flex items-center justify-between mt-0.5 text-[9.5px] text-slate-400">
                            <span className="truncate max-w-[125px] italic">
                              {prev.sender}: {prev.text}
                            </span>
                            <span className="shrink-0 ml-1">{prev.time}</span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}

                {contactUsers.length === 0 && (
                  <div className="p-4 text-center text-slate-400 text-xs italic">
                    Aucun collègue correspondant.
                  </div>
                )}
              </div>
            </div>

            {/* COLONNE DROITE : CONVERSATION ACTIVE */}
            <div className="flex-1 flex flex-col bg-white overflow-hidden">
              {/* BANDEAU SUPÉRIEUR DE CONVERSATION */}
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-2.5 min-w-0">
                  {activePartnerId === 'ALL' ? (
                    <div className="w-7 h-7 rounded-full bg-teal-700 text-white flex items-center justify-center shrink-0">
                      <Users className="w-3.5 h-3.5" />
                    </div>
                  ) : (
                    <div className="relative shrink-0">
                      <div className="w-7 h-7 rounded-full bg-slate-300 text-slate-800 font-bold text-xs flex items-center justify-center">
                        {activePartnerUser?.full_name
                          .split(' ')
                          .map(p => p[0])
                          .slice(0, 2)
                          .join('') || <UserIcon className="w-3.5 h-3.5" />}
                      </div>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-white ${
                          onlineUserIds.includes(activePartnerId) ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <h4 className="text-xs font-bold text-slate-900 truncate">
                        {activePartnerId === 'ALL'
                          ? '📢 Canal Général — Tous les agents'
                          : activePartnerUser?.full_name || 'Discussion privée'}
                      </h4>
                      {activePartnerId !== 'ALL' && (
                        <span className="text-[9.5px] px-1.5 py-0.2 rounded-full font-mono bg-slate-200 text-slate-700">
                          {activePartnerUser?.role || 'Agent'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-1.5 text-[10px] text-slate-500">
                      {activePartnerId === 'ALL' ? (
                        <span>Diffusé à tous les membres de la plateforme</span>
                      ) : onlineUserIds.includes(activePartnerId) ? (
                        <span className="text-emerald-700 font-medium flex items-center space-x-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span>
                          <span>En ligne (lecture instantanée)</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 flex items-center space-x-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>Hors-ligne (lira à sa prochaine connexion)</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Badge de confidentialité */}
                <div className="hidden sm:flex items-center space-x-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-[10px] text-slate-600 shadow-2xs">
                  <Shield className="w-3 h-3 text-teal-700" />
                  <span>
                    {activePartnerId === 'ALL' ? 'Canal Public' : 'Visible uniquement par vous deux'}
                  </span>
                </div>
              </div>

              {/* LISTE DES MESSAGES DE LA CONVERSATION */}
              <div className="flex-1 p-3 sm:p-4 overflow-y-auto space-y-3 bg-slate-50/30">
                {currentConversationMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                    <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-300">
                      <MessageSquare className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-medium text-slate-600">Aucun message pour le moment</p>
                    <p className="text-[11px] text-slate-400 max-w-xs">
                      {activePartnerId === 'ALL'
                        ? 'Posez une question ou partagez une information avec toute l’équipe.'
                        : `Écrivez directement à ${activePartnerUser?.full_name || 'ce collègue'}. Seul lui pourra lire vos messages.`}
                    </p>
                  </div>
                ) : (
                  currentConversationMessages.map((msg) => {
                    const isMe = msg.sender_id === currentUser.id;
                    const isReadByRecipient =
                      msg.recipient_id === 'ALL'
                        ? (msg.read_by?.length || 0) > 1
                        : msg.read_by?.includes(msg.recipient_id);

                    const timeStr = new Date(msg.created_at).toLocaleTimeString('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                      >
                        {/* En-tête expéditeur (uniquement si ce n'est pas moi et sur canal ALL) */}
                        {!isMe && (
                          <div className="flex items-center space-x-1.5 mb-1 px-1">
                            <span className="text-[10px] font-bold text-slate-800">
                              {msg.sender_name}
                            </span>
                            {msg.sender_role && (
                              <span className="text-[9px] text-slate-400 font-mono">
                                ({msg.sender_role})
                              </span>
                            )}
                          </div>
                        )}

                        {/* Bulle de message */}
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2 text-xs shadow-2xs ${
                            isMe
                              ? 'bg-gradient-to-br from-teal-700 to-teal-800 text-white rounded-tr-xs'
                              : 'bg-white border border-slate-200 text-slate-900 rounded-tl-xs'
                          }`}
                        >
                          {/* Contenu texte */}
                          {msg.content && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {msg.content}
                            </p>
                          )}

                          {/* Pièces jointes */}
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              {msg.attachments.map((att, i) => {
                                const isImg = att.type?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/i.test(att.name);
                                return (
                                  <div
                                    key={i}
                                    className={`p-2 rounded-xl flex items-center justify-between space-x-2 text-[11px] ${
                                      isMe ? 'bg-teal-900/60 text-white' : 'bg-slate-100 text-slate-800'
                                    }`}
                                  >
                                    <div className="flex items-center space-x-1.5 min-w-0">
                                      {isImg ? (
                                        <ImageIcon className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                                      ) : (
                                        <FileText className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                                      )}
                                      <span className="truncate max-w-[160px] font-medium" title={att.name}>
                                        {att.name}
                                      </span>
                                      {att.size_kb && (
                                        <span className="text-[9.5px] opacity-75">({att.size_kb} Ko)</span>
                                      )}
                                    </div>
                                    <a
                                      href={att.url}
                                      download={att.name}
                                      target="_blank"
                                      rel="noreferrer"
                                      className={`p-1 rounded-md hover:scale-110 transition shrink-0 ${
                                        isMe ? 'hover:bg-teal-800 text-teal-100' : 'hover:bg-slate-200 text-slate-700'
                                      }`}
                                      title="Télécharger la pièce jointe"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </a>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Métadonnées (Heure + Indicateur de lecture) */}
                          <div
                            className={`flex items-center justify-end space-x-1 mt-1 text-[9.5px] ${
                              isMe ? 'text-teal-200' : 'text-slate-400'
                            }`}
                          >
                            <span>{timeStr}</span>
                            {isMe && (
                              <span title={isReadByRecipient ? 'Lu par le destinataire' : 'Envoyé'}>
                                {isReadByRecipient ? (
                                  <CheckCheck className="w-3 h-3 text-emerald-300 inline" />
                                ) : (
                                  <Check className="w-3 h-3 text-teal-300 inline" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* PIÈCES JOINTES EN ATTENTE D'ENVOI */}
              {stagedAttachments.length > 0 && (
                <div className="px-3 py-1.5 bg-slate-100 border-t border-slate-200 flex flex-wrap gap-1.5 shrink-0">
                  {stagedAttachments.map((att, idx) => (
                    <div
                      key={idx}
                      className="flex items-center space-x-1 bg-white border border-slate-300 px-2 py-0.5 rounded-md text-[10.5px] text-slate-700 shadow-2xs"
                    >
                      <Paperclip className="w-3 h-3 text-slate-400" />
                      <span className="truncate max-w-[140px]">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => removeStagedAttachment(idx)}
                        className="text-slate-400 hover:text-rose-500 ml-1"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* ZONE DE SAISIE */}
              <div className="p-2.5 sm:p-3 border-t border-slate-200 bg-white shrink-0">
                {/* Raccourcis de réponses rapides */}
                <div className="flex items-center space-x-1 pb-1.5 overflow-x-auto text-[10px] text-slate-600">
                  <span className="text-[9.5px] text-slate-400 shrink-0">Réponses rapides :</span>
                  {['👍 D’accord', '✅ Fait', '🙏 Merci', '📄 Bien reçu', '⏳ En cours'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setInputText(prev => (prev ? `${prev} ${preset}` : preset))}
                      className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 transition shrink-0 cursor-pointer text-[10px]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleSendMessage} className="flex items-end space-x-1.5">
                  {/* Bouton pièce jointe */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-xl text-slate-500 hover:text-teal-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50 shrink-0"
                    title="Joindre un document ou une photo"
                  >
                    <Paperclip className={`w-4 h-4 ${isUploading ? 'animate-spin' : ''}`} />
                  </button>

                  {/* Zone de texte multi-lignes */}
                  <div className="flex-1 relative">
                    <textarea
                      ref={textareaRef}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={
                        activePartnerId === 'ALL'
                          ? 'Écrire à tous les agents... (Entrée pour envoyer)'
                          : `Message privé pour ${activePartnerUser?.full_name?.split(' ')[0] || 'cet agent'}...`
                      }
                      rows={1}
                      className="w-full resize-none max-h-24 px-3 py-2 bg-slate-50 hover:bg-white focus:bg-white text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-700 transition"
                      style={{ minHeight: '38px' }}
                    />
                  </div>

                  {/* Bouton d'envoi */}
                  <button
                    type="submit"
                    disabled={!inputText.trim() && stagedAttachments.length === 0}
                    className="p-2 sm:px-3 sm:py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-md transition disabled:opacity-40 disabled:hover:bg-teal-700 cursor-pointer shrink-0 flex items-center space-x-1"
                    title="Envoyer le message"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Envoyer</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

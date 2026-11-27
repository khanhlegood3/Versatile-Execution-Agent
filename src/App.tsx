/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useState, useRef, useEffect, createContext, useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Send, 
  Bot, 
  User, 
  Briefcase, 
  Search, 
  Database,
  Loader2,
  Sparkles,
  CheckCircle2,
  Activity,
  Gamepad2,
  Coins,
  ShoppingBag,
  Copy,
  Check,
  RotateCcw,
  Trash2,
  Download,
  Upload,
  PanelLeftOpen,
  PanelLeftClose,
  Plus,
  Pin,
  Pencil,
  MessageSquare,
  X,
  Languages
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { cn } from '@/lib/utils';
import { TRANSLATIONS, Lang } from '@/i18n';
import {
  sendMessageToAgentStream,
  ChatMessage,
  ChatSession,
  ToolCall,
  MOCK_DB,
  AgentStep,
  SectorType,
  hydrateStoreFromIndexedDB,
  removeSavedDashboard,
  removeSavedReport,
  importDashboardsFromJSON,
  importReportsFromJSON,
  importOrdersFromJSON,
  importReviewsFromJSON,
  saveChatSessionToDB,
  deleteChatSessionFromDB,
  saveActiveSessionIdToDB,
  deriveChatTitle,
} from '@/services/gemini';

const LanguageContext = createContext<{
  lang: Lang;
  setLang: (l: Lang) => void;
}>({
  lang: 'vi',
  setLang: () => {},
});

const useLang = () => {
  const { lang, setLang } = useContext(LanguageContext);
  return { lang, setLang, t: TRANSLATIONS[lang] };
};

const LanguageToggle = ({ compact = false }: { compact?: boolean }) => {
  const { lang, setLang, t } = useLang();

  return (
    <div
      className={cn(
        "inline-flex items-center bg-white border border-black/[0.08] rounded-full p-1 shadow-[0_1px_4px_rgba(0,0,0,0.03)]",
        compact ? "gap-0.5" : "w-full justify-between gap-1"
      )}
      role="group"
      aria-label={t.languageLabel}
    >
      {!compact && (
        <span className="flex items-center gap-1.5 pl-2.5 text-[11px] font-medium text-zinc-400 shrink-0">
          <Languages size={13} />
        </span>
      )}
      <div className={cn("flex items-center gap-0.5", !compact && "flex-1")}>
        <button
          type="button"
          onClick={() => setLang('vi')}
          className={cn(
            "rounded-full font-semibold transition-all text-center",
            compact ? "px-2.5 py-1 text-[11px]" : "flex-1 py-1.5 px-2.5 text-[12px]",
            lang === 'vi'
              ? "bg-black text-white shadow-sm"
              : "text-zinc-500 hover:text-black"
          )}
        >
          {compact ? 'VI' : 'Tiếng Việt'}
        </button>
        <button
          type="button"
          onClick={() => setLang('en')}
          className={cn(
            "rounded-full font-semibold transition-all text-center",
            compact ? "px-2.5 py-1 text-[11px]" : "flex-1 py-1.5 px-2.5 text-[12px]",
            lang === 'en'
              ? "bg-black text-white shadow-sm"
              : "text-zinc-500 hover:text-black"
          )}
        >
          {compact ? 'EN' : 'English'}
        </button>
      </div>
    </div>
  );
};

function downloadJsonFile(payload: any, filenamePrefix: string) {
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateTag = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function readJsonFile(file: File): Promise<any> {
  const text = await file.text();
  return JSON.parse(text);
}

const JsonTransferControls = ({
  onDownload,
  onUploadFile,
  disabled = false,
  compact = false,
}: {
  onDownload: () => void;
  onUploadFile: (file: File) => void;
  disabled?: boolean;
  compact?: boolean;
}) => {
  const { t } = useLang();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleChange}
        className="hidden"
      />
      <button
        type="button"
        onClick={onDownload}
        disabled={disabled}
        title={t.json.downloadTitle}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full font-medium border border-black/10 bg-white text-zinc-700 hover:text-black hover:border-black/25 hover:bg-zinc-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
          compact ? "px-2.5 py-1.5 text-[11px]" : "px-3.5 py-2 text-[12px]"
        )}
      >
        <Download size={compact ? 12 : 13} />
        <span>{t.json.download}</span>
      </button>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        title={t.json.uploadTitle}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full font-medium border border-black/10 bg-white text-zinc-700 hover:text-black hover:border-black/25 hover:bg-zinc-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
          compact ? "px-2.5 py-1.5 text-[11px]" : "px-3.5 py-2 text-[12px]"
        )}
      >
        <Upload size={compact ? 12 : 13} />
        <span>{t.json.upload}</span>
      </button>
    </div>
  );
};

function safeHostname(uri?: string): string {
  if (!uri || typeof uri !== 'string') return 'Source';
  try {
    return new URL(uri).hostname;
  } catch {
    return 'Source';
  }
}

const SECTOR_BADGE_CLASS: Record<SectorType, string> = {
  ecommerce: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  game_portal: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  crypto_solana: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

// --- Components ---

const Sidebar = ({ activeTab, setActiveTab }: { activeTab: string, setActiveTab: (t: string) => void }) => {
  const { t } = useLang();
  const menuItems = [
    { id: 'chat', label: t.nav.chat, icon: Bot },
    { id: 'dashboards', label: t.nav.dashboards, icon: Activity },
    { id: 'reports', label: t.nav.reports, icon: Search },
    { id: 'orders', label: t.nav.orders, icon: Database },
    { id: 'reviews', label: t.nav.reviews, icon: Briefcase },
  ];

  return (
    <div className="hidden md:flex w-[280px] flex-col h-screen pt-8 pb-6 pl-8 pr-4">
      <div className="mb-6 px-4 flex flex-col items-start gap-3">
        <div>
          <button onClick={() => window.location.reload()} className="text-2xl font-bold text-black tracking-tight text-left hover:opacity-70 transition-opacity">
            {t.brandTitle}
          </button>
          <span className="text-[11px] font-medium text-zinc-400 mt-1 block">
            {t.brandSubtitle}
          </span>
        </div>
        <LanguageToggle />
      </div>
      
      <nav className="flex-1 space-y-1.5 pr-2">
        {menuItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-full text-[14px] font-medium transition-all",
              activeTab === item.id 
                ? "bg-black text-white shadow-sm" 
                : "text-zinc-500 hover:bg-black/[0.04] hover:text-black"
            )}
          >
            <item.icon size={16} strokeWidth={activeTab === item.id ? 2.5 : 2} />
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  );
};

const AgentStepBlock = ({ step }: { step: AgentStep }) => {
  const { t } = useLang();
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "p-4 rounded-3xl transition-all",
        step.status === 'streaming' ? "bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)] border border-black/5" : "bg-zinc-50 border border-black/[0.02]"
      )}
    >
      <div className="flex items-center gap-3 mb-2">
        <div className={cn(
          "w-7 h-7 rounded-full flex items-center justify-center shrink-0 bg-white shadow-sm border border-black/5 text-zinc-500"
        )}>
          {step.type === 'tool' ? <Database size={12} /> : <Bot size={12} />}
        </div>
        <span className="font-semibold text-[13px] text-zinc-800 truncate">
          {step.type === 'tool' ? `${t.chat.toolCallPrefix}: ${step.toolName}` : t.chat.thinking}
        </span>
        {step.status === 'streaming' && <Loader2 size={12} className="animate-spin text-zinc-400 ml-auto shrink-0" />}
        {step.status === 'completed' && (
          <div className="flex items-center gap-2 ml-auto shrink-0">
            {step.latencyMs !== undefined && (
              <span className="text-[10px] text-zinc-500 font-medium">
                {(step.latencyMs / 1000).toFixed(2)}s
              </span>
            )}
            <div className="text-emerald-500">
              <CheckCircle2 size={14} />
            </div>
          </div>
        )}
      </div>
      
      {step.type === 'tool' && step.toolArgs && (
        <pre className="text-[10px] bg-white text-zinc-500 p-3 rounded-2xl overflow-x-auto mt-3 font-mono whitespace-pre-wrap border border-black/[0.04]">
          {JSON.stringify(step.toolArgs, null, 2)}
        </pre>
      )}
      
      {step.type === 'text' && step.content && (
        <div className="text-[13px] text-zinc-500 mt-2 line-clamp-2 leading-relaxed">"{step.content}"</div>
      )}

      {step.result && (
        <div className="mt-4 pt-3 border-t border-black/[0.04] flex flex-col gap-1 text-[11px]">
          <span className="font-semibold text-zinc-400 uppercase tracking-wider text-[9px]">{t.chat.resultLabel}</span> 
          <span className="text-zinc-700 truncate font-medium">{step.result.message || t.chat.successFallback}</span>
        </div>
      )}
    </motion.div>
  );
};

const ChatHistoryContent = ({
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onTogglePinSession,
  onRenameSession,
  isProcessing,
  onCloseMobile,
}: {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
  onTogglePinSession: (id: string) => void;
  onRenameSession: (id: string, newTitle: string) => void;
  isProcessing: boolean;
  onCloseMobile?: () => void;
}) => {
  const { lang, t } = useLang();
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';

  const filteredSessions = sessions.filter((s) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    if (s.title.toLowerCase().includes(q)) return true;
    return (s.history || []).some((m: any) =>
      (m.parts || []).some((p: any) => String(p?.text || "").toLowerCase().includes(q))
    );
  });

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const pinned = filteredSessions.filter(s => s.pinned);
  const today = filteredSessions.filter(s => !s.pinned && (s.updatedAt || 0) >= startOfToday);
  const last7Days = filteredSessions.filter(s => !s.pinned && (s.updatedAt || 0) < startOfToday && (s.updatedAt || 0) >= sevenDaysAgo);
  const older = filteredSessions.filter(s => !s.pinned && (s.updatedAt || 0) < sevenDaysAgo);

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameSession(id, trimmed);
    }
    setEditingId(null);
  };

  const renderGroup = (label: string, items: ChatSession[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1">
        <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          {label}
        </div>
        {items.map((session) => {
          const isActive = session.id === activeSessionId;
          const isEditing = editingId === session.id;
          const displayTitle = (session.title === 'Cuộc trò chuyện mới' || session.title === 'New Chat')
            ? t.chatHistory.untitled
            : session.title;
          return (
            <div
              key={session.id}
              onClick={() => {
                if (!isProcessing && !isEditing) {
                  onSelectSession(session.id);
                  onCloseMobile?.();
                }
              }}
              className={cn(
                "group relative flex items-center gap-2.5 px-3 py-2.5 rounded-2xl transition-all cursor-pointer",
                isActive
                  ? "bg-zinc-900 text-white shadow-sm"
                  : "text-zinc-700 hover:bg-zinc-100",
                isProcessing && !isActive && "opacity-50 cursor-not-allowed"
              )}
            >
              {session.pinned ? (
                <Pin size={13} className={cn("shrink-0", isActive ? "text-amber-300" : "text-amber-500")} />
              ) : (
                <MessageSquare size={13} className={cn("shrink-0", isActive ? "text-zinc-300" : "text-zinc-400")} />
              )}

              <div className="flex-1 min-w-0">
                {isEditing ? (
                  <input
                    autoFocus
                    value={editingTitle}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onBlur={() => commitRename(session.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(session.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="w-full bg-white text-zinc-900 text-[12px] font-medium px-2 py-0.5 rounded-lg outline-none border border-black/15"
                  />
                ) : (
                  <>
                    <div className={cn("text-[12.5px] font-medium truncate", isActive ? "text-white" : "text-zinc-800")}>
                      {displayTitle}
                    </div>
                    <div className={cn("text-[10px] truncate", isActive ? "text-zinc-300" : "text-zinc-400")}>
                      {(session.history || []).length} {t.chatHistory.messagesSuffix} · {new Date(session.updatedAt || session.createdAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </>
                )}
              </div>

              {!isEditing && !isProcessing && (
                <div
                  className={cn(
                    "flex items-center gap-0.5 shrink-0 transition-opacity",
                    isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  )}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onTogglePinSession(session.id)}
                    title={session.pinned ? t.chatHistory.unpin : t.chatHistory.pin}
                    className={cn(
                      "p-1 rounded-full transition-colors",
                      isActive ? "hover:bg-white/15 text-zinc-300 hover:text-white" : "hover:bg-zinc-200 text-zinc-400 hover:text-zinc-800"
                    )}
                  >
                    <Pin size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(session.id);
                      setEditingTitle(displayTitle);
                    }}
                    title={t.chatHistory.rename}
                    className={cn(
                      "p-1 rounded-full transition-colors",
                      isActive ? "hover:bg-white/15 text-zinc-300 hover:text-white" : "hover:bg-zinc-200 text-zinc-400 hover:text-zinc-800"
                    )}
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    title={t.chatHistory.delete}
                    className={cn(
                      "p-1 rounded-full transition-colors",
                      isActive ? "hover:bg-red-500/30 text-zinc-300 hover:text-red-200" : "hover:bg-red-50 text-zinc-400 hover:text-red-600"
                    )}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3.5 space-y-2.5 border-b border-black/[0.04] shrink-0">
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => {
            onNewChat();
            onCloseMobile?.();
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-zinc-900 hover:bg-black text-white text-[12.5px] font-medium transition-colors shadow-sm disabled:opacity-50"
        >
          <Plus size={14} />
          <span>{t.chatHistory.newChat}</span>
        </button>

        <div className="relative flex items-center bg-zinc-50 border border-black/[0.06] rounded-full px-3 py-1.5">
          <Search size={13} className="text-zinc-400 shrink-0 mr-2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.chatHistory.searchPlaceholder}
            className="w-full bg-transparent text-[12px] text-zinc-800 placeholder:text-zinc-400 outline-none"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery("")} className="text-zinc-400 hover:text-zinc-700">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {filteredSessions.length === 0 ? (
          <div className="text-center py-10 px-3">
            <p className="text-[12px] text-zinc-400 font-medium">
              {sessions.length === 0 ? t.chatHistory.empty : t.chatHistory.noMatch}
            </p>
          </div>
        ) : (
          <>
            {renderGroup(t.chatHistory.pinned, pinned)}
            {renderGroup(t.chatHistory.today, today)}
            {renderGroup(t.chatHistory.last7Days, last7Days)}
            {renderGroup(t.chatHistory.older, older)}
          </>
        )}
      </div>
    </div>
  );
};

const ChatInterface = ({ 
  history,
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onTogglePinSession,
  onRenameSession,
  onDownloadJson,
  onUploadJson,
  onSendMessage, 
  onRegenerate,
  onClearChat,
  isProcessing,
  currentTool,
  agentSteps,
  streamingText,
  setActiveTab
}: { 
  history: ChatMessage[],
  sessions: ChatSession[],
  activeSessionId: string | null,
  onSelectSession: (id: string) => void,
  onDeleteSession: (id: string) => void,
  onTogglePinSession: (id: string) => void,
  onRenameSession: (id: string, title: string) => void,
  onDownloadJson: () => void,
  onUploadJson: (file: File) => void,
  onSendMessage: (msg: string) => void,
  onRegenerate: (modelMsgIndex: number) => void,
  onClearChat: () => void,
  isProcessing: boolean,
  currentTool: ToolCall | null,
  agentSteps: AgentStep[],
  streamingText: string,
  setActiveTab: (tab: string) => void
}) => {
  const { t } = useLang();
  const [input, setInput] = useState("");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [showHistoryPanel, setShowHistoryPanel] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);

  const getCopyableText = (msg: ChatMessage): string => {
    const rawText = msg.parts?.map((p: any) => p.text || "").join("").trim();
    if (rawText) return rawText;
    if (msg.hasReport && MOCK_DB.reports.length > 0) {
      const r = MOCK_DB.reports[MOCK_DB.reports.length - 1];
      return `${r.title} (${r.year})\n\n${r.executive_summary || ""}`;
    }
    if (msg.hasDashboard && MOCK_DB.dashboards.length > 0) {
      const d = MOCK_DB.dashboards[MOCK_DB.dashboards.length - 1];
      const kpiText = (d.kpis || []).map((k: any) => `${k.label}: ${k.value}`).join(" | ");
      return `${d.title}\n${kpiText}`;
    }
    return t.chat.reportAndDashboardReady;
  };

  const handleCopy = async (idx: number, msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(getCopyableText(msg));
      setCopiedIdx(idx);
      setTimeout(() => {
        setCopiedIdx(prev => (prev === idx ? null : prev));
      }, 2000);
    } catch (e) {
      console.error("Copy failed:", e);
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [history, isProcessing, currentTool, streamingText]);

  useEffect(() => {
    if (leftScrollRef.current) {
      leftScrollRef.current.scrollTop = leftScrollRef.current.scrollHeight;
    }
  }, [agentSteps]);

  const isGeneratingReport = agentSteps.some(s => s.type === 'tool' && s.toolName === 'generate_yearly_report');
  const isGeneratingDashboard = agentSteps.some(s => s.type === 'tool' && s.toolName === 'create_operations_dashboard');
  const isGeneratingWidget = isGeneratingReport || isGeneratingDashboard;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isProcessing) return;
    onSendMessage(input);
    setInput("");
  };

  return (
    <div className="flex flex-col md:flex-row h-auto md:h-full w-full gap-4 relative">
      {/* Gemini-style Chat History Panel (Desktop) */}
      {showHistoryPanel && (
        <aside className="hidden lg:flex w-[250px] shrink-0 flex-col rounded-[32px] bg-white border border-black/[0.04] shadow-[0_4px_24px_rgba(0,0,0,0.02)] overflow-hidden">
          <header className="h-[72px] flex items-center justify-between px-5 border-b border-black/[0.04] shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-zinc-900 text-[14px]">{t.chatHistory.title}</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                {sessions.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowHistoryPanel(false)}
              title={t.chatHistory.collapse}
              className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
            >
              <PanelLeftClose size={16} />
            </button>
          </header>
          <ChatHistoryContent
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelectSession={onSelectSession}
            onNewChat={onClearChat}
            onDeleteSession={onDeleteSession}
            onTogglePinSession={onTogglePinSession}
            onRenameSession={onRenameSession}
            isProcessing={isProcessing}
          />
        </aside>
      )}

      {/* Mobile / Tablet Slide-over Chat History Drawer */}
      <AnimatePresence>
        {mobileHistoryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="lg:hidden fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex"
            onClick={() => setMobileHistoryOpen(false)}
          >
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              onClick={(e) => e.stopPropagation()}
              className="w-[280px] h-full bg-white shadow-2xl flex flex-col"
            >
              <header className="h-[64px] flex items-center justify-between px-5 border-b border-black/[0.06] shrink-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-zinc-900 text-[14px]">{t.chatHistory.title}</span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                    {sessions.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileHistoryOpen(false)}
                  className="p-1.5 rounded-full text-zinc-500 hover:bg-zinc-100"
                >
                  <X size={16} />
                </button>
              </header>
              <ChatHistoryContent
                sessions={sessions}
                activeSessionId={activeSessionId}
                onSelectSession={onSelectSession}
                onNewChat={onClearChat}
                onDeleteSession={onDeleteSession}
                onTogglePinSession={onTogglePinSession}
                onRenameSession={onRenameSession}
                isProcessing={isProcessing}
                onCloseMobile={() => setMobileHistoryOpen(false)}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Center: Chat */}
      <div className="min-h-[450px] flex-1 md:min-h-0 flex flex-col rounded-[32px] bg-white border border-black/[0.04] shadow-[0_4px_24px_rgba(0,0,0,0.02)] overflow-hidden relative">
        {/* Header */}
        <header className="min-h-[60px] md:h-[72px] flex flex-wrap items-center px-4 md:px-6 py-2 justify-between gap-2 shrink-0 border-b border-black/[0.04]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setShowHistoryPanel(v => !v);
                } else {
                  setMobileHistoryOpen(true);
                }
              }}
              title={t.chatHistory.toggle}
              className="p-2 rounded-full bg-zinc-50 hover:bg-zinc-100 border border-black/5 text-zinc-600 hover:text-black transition-colors shrink-0"
            >
              {showHistoryPanel ? <PanelLeftOpen size={15} className="lg:hidden" /> : <PanelLeftOpen size={15} />}
              {showHistoryPanel && <PanelLeftClose size={15} className="hidden lg:block" />}
            </button>
            <div className="w-8 h-8 rounded-full bg-zinc-50 hidden sm:flex items-center justify-center border border-black/5 shrink-0">
              <Bot className="text-zinc-600" size={14} />
            </div>
            <h2 className="font-semibold text-zinc-900 text-[15px] truncate">{t.chat.assistantTitle}</h2>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <JsonTransferControls
              compact
              onDownload={onDownloadJson}
              onUploadFile={onUploadJson}
              disabled={isProcessing}
            />
            {history.length > 0 && !isProcessing && (
              <button
                type="button"
                onClick={onClearChat}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 border border-black/10 transition-colors"
                title={t.chatHistory.newChat}
              >
                <Plus size={12} />
                <span>{t.chatHistory.newChatShort}</span>
              </button>
            )}
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-4 md:py-8 space-y-6" ref={scrollRef}>
          {history.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-zinc-400 space-y-6">
              <div className="w-16 h-16 bg-white shadow-sm border border-black/5 rounded-full flex items-center justify-center">
                <Bot size={32} className="text-zinc-300" />
              </div>
              <p className="font-medium text-zinc-500 text-center">{t.chat.howCanIHelp}</p>
              <div className="flex flex-wrap justify-center gap-2.5 w-full max-w-lg">
                {t.chat.quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    onClick={() => onSendMessage(qp.prompt)}
                    className={cn(
                      "px-4 py-2 bg-zinc-50 hover:bg-zinc-100 rounded-full transition-all border border-black/5 font-medium text-[12px]",
                      idx < 3 ? "text-zinc-700" : "text-zinc-600"
                    )}
                  >
                    {qp.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {history.map((msg, idx) => (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              key={idx} 
              className={cn(
                "flex gap-4 max-w-full",
                msg.role === 'user' ? "ml-auto flex-row-reverse" : ""
              )}
            >
              <div className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-auto mb-1",
                msg.role === 'user' ? "bg-black text-white" : "bg-white border border-black/5 text-zinc-900 shadow-sm"
              )}>
                {msg.role === 'user' ? <User size={14} /> : <Bot size={14} />}
              </div>
              
              <div className={cn(
                "flex flex-col max-w-[85%]",
                msg.role === 'user' ? "items-end" : "items-start"
              )}>
                <div className={cn(
                  "rounded-3xl text-[14px] leading-relaxed w-full font-medium",
                  msg.role === 'user' 
                    ? "p-5 bg-black text-white rounded-br-[8px]" 
                    : msg.hasReport || msg.hasDashboard 
                      ? "p-0" 
                      : msg.isError
                        ? "p-5 bg-red-50/70 rounded-bl-[8px] text-red-800 border border-red-200/80"
                        : "p-5 bg-white rounded-bl-[8px] text-zinc-800 border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)]"
                )}>
                  {msg.role === 'model' && (msg.hasReport || msg.hasDashboard) ? (
                    <div className="flex flex-col gap-3 min-w-[200px]">
                      <div className="p-4 bg-white border border-black/5 rounded-3xl rounded-bl-[8px] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col gap-3">
                        <span className="font-medium text-[14px] text-zinc-800">
                          {msg.hasReport && msg.hasDashboard
                            ? t.chat.reportAndDashboardReady
                            : msg.hasReport
                              ? t.chat.reportReady
                              : t.chat.dashboardReady}
                        </span>
                        {msg.latencyMs && (
                          <div className="text-emerald-600 flex items-center gap-1.5 text-[11px] font-medium">
                            <Activity size={12} className="text-emerald-500" /> {t.chat.latency} {(msg.latencyMs / 1000).toFixed(2)}s
                          </div>
                        )}
                      </div>
                      
                      <div className="flex flex-wrap gap-2">
                        {msg.hasReport && (
                          <button 
                            onClick={() => setActiveTab('reports')}
                            className="bg-black text-white px-6 py-3 rounded-full font-medium w-max hover:bg-zinc-800 transition-colors text-[13px] shadow-sm flex items-center gap-2"
                          >
                            {t.chat.goToReports}
                          </button>
                        )}
                        {msg.hasDashboard && (
                          <button 
                            onClick={() => setActiveTab('dashboards')}
                            className="bg-black text-white px-6 py-3 rounded-full font-medium w-max hover:bg-zinc-800 transition-colors text-[13px] shadow-sm flex items-center gap-2"
                          >
                            {t.chat.goToDashboards}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className={cn("markdown-body", msg.role === 'user' ? "text-white" : msg.isError ? "text-red-800" : "text-zinc-800")}>
                        <ReactMarkdown>{msg.parts?.map((p: any) => p.text || "").join("") || ""}</ReactMarkdown>
                      </div>

                      {msg.role === 'model' && !msg.isError && msg.latencyMs !== undefined && (
                        <div className="mt-4 pt-4 border-t border-black/[0.04] flex items-center justify-end text-emerald-600 text-[11px]">
                          <span className="font-mono bg-emerald-50/50 text-emerald-600 px-2 py-0.5 rounded-md flex items-center gap-1.5">
                            <CheckCircle2 size={12} />
                            {(msg.latencyMs / 1000).toFixed(2)}s
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  
                  {/* Grounding Sources */}
                  {msg.groundingMetadata?.groundingChunks && (
                    <div className="mt-4 pt-4 border-t border-black/[0.04]">
                      <p className="text-[10px] font-semibold text-zinc-400 mb-2.5 flex items-center gap-1.5 uppercase tracking-wider">
                        <Search size={12} /> {t.chat.sources}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.groundingMetadata.groundingChunks.map((chunk: any, i: number) => (
                          <a 
                            key={i} 
                            href={typeof chunk.web?.uri === 'string' && /^https?:\/\//i.test(chunk.web.uri.trim()) ? chunk.web.uri.trim() : '#'} 
                            target="_blank" 
                            rel="noreferrer"
                            className="text-[11px] px-3 py-1.5 bg-zinc-50 hover:bg-zinc-100 rounded-full text-zinc-500 border border-black/5 transition-colors"
                          >
                            {chunk.web?.title || safeHostname(chunk.web?.uri)}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Small Copy & Retry buttons below completed AI reply */}
                {msg.role === 'model' && (
                  <div className="flex items-center gap-1.5 mt-2 pl-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(idx, msg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 border border-black/[0.05] bg-white transition-colors"
                      title={t.chat.copy}
                    >
                      {copiedIdx === idx ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                      <span>{copiedIdx === idx ? t.chat.copied : t.chat.copy}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => onRegenerate(idx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 border border-black/[0.05] bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      title={t.chat.retry}
                    >
                      <RotateCcw size={11} />
                      <span>{t.chat.retry}</span>
                    </button>
                  </div>
                )}

                {/* 3 Follow-up chat suggestions after the latest completed AI reply */}
                {msg.role === 'model' && idx === history.length - 1 && !isProcessing && msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                  <div className="mt-3 pl-1 flex flex-col gap-1.5 w-full">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                      {t.chat.followUpTitle}
                    </span>
                    <div className="flex flex-col gap-1.5">
                      {msg.followUpSuggestions.slice(0, 3).map((suggestion, sIdx) => (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={() => onSendMessage(suggestion)}
                          className="text-left px-3.5 py-2 rounded-2xl bg-zinc-50 hover:bg-zinc-100 border border-black/[0.06] text-[12px] font-medium text-zinc-700 hover:text-black transition-all flex items-center justify-between gap-2 group"
                        >
                          <span className="leading-snug">{suggestion}</span>
                          <span className="text-zinc-400 group-hover:text-black shrink-0 text-xs">&rarr;</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          ))}
          
          {isProcessing && streamingText && !isGeneratingWidget && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex gap-4 max-w-full"
            >
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-auto mb-1 bg-white border border-black/5 text-zinc-900 shadow-sm">
                <Bot size={14} />
              </div>
              <div className="p-5 rounded-3xl text-[14px] leading-relaxed max-w-[85%] font-medium bg-white rounded-bl-[8px] border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] text-zinc-800 opacity-70">
                <div className="markdown-body text-zinc-800">
                  <ReactMarkdown>{streamingText}</ReactMarkdown>
                </div>
              </div>
            </motion.div>
          )}

          {isProcessing && !streamingText && !isGeneratingWidget && (
            <div className="flex gap-4">
              <div className="w-8 h-8 rounded-full bg-white border border-black/5 text-zinc-900 shadow-sm flex items-center justify-center mt-auto mb-1">
                <Bot size={14} />
              </div>
              <div className="bg-white px-5 py-4 rounded-3xl rounded-bl-[8px] shadow-[0_2px_12px_rgba(0,0,0,0.02)] border border-black/[0.04] flex items-center gap-2">
                <div className="w-2 h-2 bg-zinc-300 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 bg-zinc-300 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 bg-zinc-300 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          )}

          {isProcessing && isGeneratingWidget && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex gap-4 max-w-full"
            >
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-auto mb-1 bg-white border border-black/5 text-zinc-900 shadow-sm">
                <Bot size={14} />
              </div>
              <div className="flex flex-col gap-3 min-w-[200px]">
                <div className="p-4 bg-white border border-black/5 rounded-3xl rounded-bl-[8px] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col gap-3">
                  <span className="font-medium text-[14px] text-zinc-800">
                    {isGeneratingReport && isGeneratingDashboard ? t.chat.finalizingBoth : isGeneratingReport ? t.chat.reportReady : t.chat.dashboardReady}
                  </span>
                  <div className="text-zinc-400 flex items-center gap-1.5 text-[11px] font-medium">
                    <Loader2 size={12} className="animate-spin" /> {t.chat.finalizing}
                  </div>
                </div>
                
                <div className="flex flex-wrap gap-2">
                  {isGeneratingReport && (
                    <button 
                      disabled
                      className="bg-black/50 text-white px-6 py-3 rounded-full font-medium w-max text-[13px] shadow-sm flex items-center gap-2 cursor-not-allowed"
                    >
                      {t.chat.goToReports}
                    </button>
                  )}
                  {isGeneratingDashboard && (
                    <button 
                      disabled
                      className="bg-black/50 text-white px-6 py-3 rounded-full font-medium w-max text-[13px] shadow-sm flex items-center gap-2 cursor-not-allowed"
                    >
                      {t.chat.goToDashboards}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </div>

        {/* Input Area */}
        <div className="p-4 md:p-6 shrink-0 bg-white">
          <form onSubmit={handleSubmit} className="relative flex items-center bg-zinc-50 rounded-full border border-black/5 p-2 focus-within:ring-2 focus-within:ring-black/5 focus-within:border-black/10 transition-all">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.chat.inputPlaceholder}
              disabled={isProcessing}
              className="flex-1 bg-transparent px-5 py-2 outline-none placeholder:text-zinc-400 text-zinc-900 text-[14px] font-medium"
            />
            <button 
              type="submit"
              disabled={!input.trim() || isProcessing}
              className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center disabled:opacity-50 transition-colors ml-2 hover:bg-zinc-800"
            >
              {isProcessing ? <Loader2 size={16} className="animate-spin text-white" /> : <Send size={16} className="text-white relative right-0.5 top-0.5" strokeWidth={2} />}
            </button>
          </form>
        </div>
      </div>

      {/* Right side: Process & Agent Steps */}
      <div className="min-h-[300px] md:min-h-0 w-full md:w-[36%] lg:w-[38%] shrink-0 flex flex-col rounded-[32px] bg-white border border-black/[0.04] shadow-[0_4px_24px_rgba(0,0,0,0.02)] overflow-hidden relative">
        <header className="h-[60px] md:h-[72px] flex items-center px-4 md:px-8 bg-white shrink-0 border-b border-black/[0.04]">
          <h2 className="font-semibold text-zinc-900 text-[15px] flex items-center gap-3">
            {isProcessing ? (
              <Loader2 className="text-zinc-400 animate-spin" size={16} />
            ) : (
              <div className="w-8 h-8 rounded-full bg-zinc-50 flex items-center justify-center border border-black/5">
                <Activity className="text-zinc-600" size={14} />
              </div>
            )}
            {t.chat.executionTrace}
          </h2>
        </header>
        <div className="flex-1 overflow-y-auto px-4 md:px-8 pb-4 md:pb-8 pt-4 md:pt-6 space-y-4" ref={leftScrollRef}>
          {agentSteps.length === 0 && !isProcessing && (
             <div className="text-zinc-400 text-sm font-medium mt-10 text-center">{t.chat.traceEmpty}</div>
          )}
          {agentSteps.map((step) => (
            <AgentStepBlock key={step.id} step={step} />
          ))}
        </div>
      </div>
    </div>
  );
};

const OrdersView = ({
  onAction,
  onDownloadJson,
  onUploadJson,
}: {
  onAction: (msg?: string) => void;
  onDownloadJson: (ordersToExport: any[], sector: string) => void;
  onUploadJson: (file: File) => void;
}) => {
  const { lang, t } = useLang();
  const [sectorFilter, setSectorFilter] = useState<'all' | SectorType>('all');
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';

  const filteredOrders = MOCK_DB.orders
    .filter(o => sectorFilter === 'all' || (o.sector || 'ecommerce') === sectorFilter)
    .slice()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const totalVolume = filteredOrders.reduce((sum, o) => sum + (o.amount || 0), 0);
  const delayedCount = filteredOrders.filter(o => o.status === 'Delayed' || o.status === 'Processing').length;

  const filterTabs: { id: 'all' | SectorType; label: string; icon: any }[] = [
    { id: 'all', label: t.sectors.all, icon: Database },
    { id: 'ecommerce', label: t.sectors.ecommerce, icon: ShoppingBag },
    { id: 'game_portal', label: t.sectors.game_portal, icon: Gamepad2 },
    { id: 'crypto_solana', label: t.sectors.crypto_tab, icon: Coins },
  ];

  return (
  <div className="p-4 md:p-8 h-full overflow-y-auto">
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-4 pl-2">
        <div>
          <h2 className="text-3xl font-bold text-zinc-900 tracking-tight">{t.orders.title}</h2>
          <p className="text-zinc-500 mt-1 text-[15px] font-medium">{t.orders.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <JsonTransferControls
            onDownload={() => onDownloadJson(filteredOrders, sectorFilter)}
            onUploadFile={onUploadJson}
          />
          <button
            onClick={() =>
              onAction(
                sectorFilter === 'all'
                  ? t.orders.analyzePromptAll
                  : t.orders.analyzePromptSector(t.sectors[sectorFilter])
              )
            }
            className="px-5 py-2.5 bg-black text-white rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors w-max shrink-0"
          >
            {t.orders.analyzeBtn}
          </button>
        </div>
      </div>

      {/* Sector Filter Tabs */}
      <div className="flex flex-wrap gap-2 pl-2">
        {filterTabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSectorFilter(tab.id)}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-medium transition-all border",
              sectorFilter === tab.id
                ? "bg-black text-white border-black shadow-sm"
                : "bg-white text-zinc-600 border-black/[0.06] hover:border-black/20 hover:text-black"
            )}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
          <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider block mb-1">{t.orders.totalVolume}</span>
          <strong className="text-2xl font-bold text-zinc-900 tracking-tight">${totalVolume.toLocaleString(locale, { maximumFractionDigits: 2 })}</strong>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
          <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider block mb-1">{t.orders.records}</span>
          <strong className="text-2xl font-bold text-zinc-900 tracking-tight">{filteredOrders.length}</strong>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
          <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider block mb-1">{t.orders.pendingDelayed}</span>
          <strong className="text-2xl font-bold text-zinc-900 tracking-tight">{delayedCount}</strong>
        </div>
      </div>
      
      <div className="grid gap-4">
        {filteredOrders.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-3xl border border-black/[0.04]">
            <p className="text-zinc-400 font-medium">{t.orders.empty}</p>
          </div>
        ) : (
          filteredOrders.map((order, i) => {
            const sec: SectorType = order.sector || 'ecommerce';
            const badgeClass = SECTOR_BADGE_CLASS[sec];
            const sectorLabel = t.sectors[sec];
            const statusLabel = t.orders.statuses[order.status] || order.status;
            return (
              <div key={order.order_id || i} className="bg-white p-6 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col md:flex-row md:justify-between md:items-center gap-4 transition-all hover:border-black/10">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="font-semibold text-lg text-zinc-900">{order.order_id}</h3>
                    <span className={cn("px-3 py-1 rounded-full text-xs font-medium border", badgeClass)}>
                      {sectorLabel}
                    </span>
                    <span className="px-3 py-1 bg-zinc-50 rounded-full text-xs font-medium text-zinc-600 border border-black/5">
                      {order.city}
                    </span>
                    {order.protocol && (
                      <span className="px-3 py-1 bg-zinc-900 text-white rounded-full text-xs font-medium">
                        {order.protocol}
                      </span>
                    )}
                    {order.game_title && (
                      <span className="px-3 py-1 bg-indigo-50/70 text-indigo-700 rounded-full text-xs font-medium border border-indigo-100">
                        {order.game_title}
                      </span>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm text-zinc-600">
                    <div className="flex flex-col">
                      <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">
                        {sec === 'crypto_solana' ? t.orders.wallet : sec === 'game_portal' ? t.orders.player : t.orders.customer}
                      </span>
                      <strong className="text-zinc-900 text-[15px] font-semibold">{order.customer_id}</strong>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">
                        {sec === 'crypto_solana' ? t.orders.volumeUsd : t.orders.amount}
                      </span>
                      <strong className="text-emerald-600 text-[15px] font-semibold">${order.amount.toLocaleString(locale)}</strong>
                    </div>
                    {order.token_pair && (
                      <div className="flex flex-col">
                        <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">{t.orders.pairType}</span>
                        <strong className="text-zinc-900 text-[15px] font-semibold">{order.token_pair} · {order.tx_type}</strong>
                      </div>
                    )}
                    {order.settlement_asset && (
                      <div className="flex flex-col">
                        <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">{t.orders.settlement}</span>
                        <strong className="text-zinc-900 text-[15px] font-semibold">{order.settlement_asset} {order.gas_fee_sol ? `(${order.gas_fee_sol} ${t.orders.solFee})` : ''}</strong>
                      </div>
                    )}
                    {order.item_name && (
                      <div className="flex flex-col">
                        <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">{t.orders.itemPass}</span>
                        <strong className="text-zinc-900 text-[15px] font-semibold">{order.item_name}</strong>
                      </div>
                    )}
                    {order.platform && (
                      <div className="flex flex-col">
                        <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">{t.orders.platformPay}</span>
                        <strong className="text-zinc-900 text-[15px] font-semibold">{order.platform} · {order.payment_method}</strong>
                      </div>
                    )}
                    <div className="flex flex-col">
                      <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">{t.orders.date}</span>
                      <strong className="text-zinc-600 text-[15px] font-semibold">{new Date(order.date).toLocaleDateString(locale)}</strong>
                    </div>
                    {order.delivered_date && (
                      <div className="flex flex-col">
                        <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider mb-1">
                          {sec === 'crypto_solana' ? t.orders.finalizedOn : t.orders.deliveredOn}
                        </span>
                        <strong className="text-zinc-900 text-[15px] font-semibold">{new Date(order.delivered_date).toLocaleDateString(locale)}</strong>
                      </div>
                    )}
                  </div>
                </div>
                <span className={cn(
                  "px-4 py-1.5 text-xs font-medium rounded-full border w-max shrink-0",
                  order.status === 'Delivered' ? "bg-emerald-50 border-emerald-200 text-emerald-700" : 
                  order.status === 'Delayed' ? "bg-red-50 border-red-200 text-red-700" :
                  order.status === 'Refunded' ? "bg-zinc-100 border-black/10 text-zinc-600" :
                  "bg-white border-black/10 text-zinc-900"
                )}>
                  {statusLabel}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  </div>
  );
};

const ReviewsView = ({
  onAction,
  onDownloadJson,
  onUploadJson,
}: {
  onAction: (msg?: string) => void;
  onDownloadJson: (reviewsToExport: any[], sector: string) => void;
  onUploadJson: (file: File) => void;
}) => {
  const { lang, t } = useLang();
  const [sectorFilter, setSectorFilter] = useState<'all' | SectorType>('all');
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';

  const filteredReviews = (MOCK_DB.reviews || [])
    .filter(r => sectorFilter === 'all' || (r.sector || 'ecommerce') === sectorFilter)
    .slice()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const filterTabs: { id: 'all' | SectorType; label: string; icon: any }[] = [
    { id: 'all', label: t.sectors.all, icon: Database },
    { id: 'ecommerce', label: t.sectors.ecommerce, icon: ShoppingBag },
    { id: 'game_portal', label: t.sectors.game_portal, icon: Gamepad2 },
    { id: 'crypto_solana', label: t.sectors.crypto_tab, icon: Coins },
  ];

  return (
  <div className="p-4 md:p-8 h-full overflow-y-auto">
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-4 pl-2">
        <div>
          <h2 className="text-3xl font-bold text-zinc-900 tracking-tight">{t.reviews.title}</h2>
          <p className="text-zinc-500 mt-1 text-[15px] font-medium">{t.reviews.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <JsonTransferControls
            onDownload={() => onDownloadJson(filteredReviews, sectorFilter)}
            onUploadFile={onUploadJson}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pl-2">
        {filterTabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSectorFilter(tab.id)}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-medium transition-all border",
              sectorFilter === tab.id
                ? "bg-black text-white border-black shadow-sm"
                : "bg-white text-zinc-600 border-black/[0.06] hover:border-black/20 hover:text-black"
            )}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4">
        {filteredReviews.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-3xl border border-black/[0.04]">
            <p className="text-zinc-400 font-medium">{t.reviews.empty}</p>
          </div>
        ) : (
          filteredReviews.map((review, i) => {
            const sec: SectorType = review.sector || 'ecommerce';
            const badgeClass = SECTOR_BADGE_CLASS[sec];
            const sectorLabel = t.sectors[sec];
            return (
              <div key={review.review_id || i} className="bg-white p-6 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col md:flex-row justify-between items-start gap-4 transition-all hover:border-black/10">
                <div className="flex gap-5 max-w-full md:max-w-[80%]">
                  <div className="w-12 h-12 bg-zinc-50 rounded-full flex items-center justify-center border border-black/5 shrink-0 mt-1">
                    <User className="text-zinc-400" size={18} />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-semibold text-[17px] text-zinc-900">{review.customer_id}</span>
                      <span className={cn("px-2.5 py-0.5 rounded-full text-[11px] font-medium border", badgeClass)}>
                        {sectorLabel}
                      </span>
                      <span className="text-[12px] text-zinc-400">•</span>
                      <span className="text-[13px] text-zinc-500 font-medium">{new Date(review.date).toLocaleDateString(locale)}</span>
                    </div>
                    <div className="flex gap-1 mb-3">
                      {[1, 2, 3, 4, 5].map(star => (
                        <Sparkles key={star} size={14} className={star <= review.score ? "text-yellow-400 fill-yellow-400" : "text-zinc-200"} />
                      ))}
                    </div>
                    <p className="text-zinc-700 text-[15px] leading-relaxed mb-3">"{review.text}"</p>
                    <div className="flex flex-wrap gap-3 text-[12px] font-medium">
                      <span className="flex items-center gap-1.5 text-zinc-500 bg-zinc-50 px-3 py-1 rounded-full border border-black/5">{t.reviews.ref} <strong className="text-zinc-800">{review.order_id}</strong></span>
                      <span className="flex items-center gap-1.5 text-zinc-500 bg-zinc-50 px-3 py-1 rounded-full border border-black/5">{t.reviews.category} <strong className="text-zinc-800">{review.product_category}</strong></span>
                      {review.game_title && (
                        <span className="flex items-center gap-1.5 text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-100">{t.reviews.game} <strong>{review.game_title}</strong></span>
                      )}
                      {review.protocol && (
                        <span className="flex items-center gap-1.5 text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100">{t.reviews.protocol} <strong>{review.protocol}</strong></span>
                      )}
                    </div>
                  </div>
                </div>
                <button onClick={() => onAction(t.reviews.draftPrompt(review.review_id, review.customer_id))} className="px-4 py-2 text-[12px] font-medium rounded-full bg-white border border-black/10 text-zinc-600 hover:text-black hover:border-black/20 transition-colors shrink-0">
                  {t.reviews.draftBtn}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  </div>
  );
};

const ReportsView = ({
  onAction,
  onDelete,
  onDownloadJson,
  onUploadJson,
}: {
  onAction: (msg?: string) => void;
  onDelete: (id: string) => void;
  onDownloadJson: () => void;
  onUploadJson: (file: File) => void;
}) => {
  const { lang, t } = useLang();
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const handleGenerateReport = () => {
    onAction();
  };

  return (
    <div className="p-4 md:p-8 h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-8 pl-2">
          <div>
            <h2 className="text-3xl font-bold text-zinc-900 tracking-tight">{t.reports.title}</h2>
            <p className="text-zinc-500 mt-1 text-[15px] font-medium">{t.reports.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <JsonTransferControls
              onDownload={onDownloadJson}
              onUploadFile={onUploadJson}
            />
            <button onClick={handleGenerateReport} className="px-5 py-2.5 bg-black text-white rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors">
              {t.reports.generateBtn}
            </button>
          </div>
        </div>

        <div className="grid gap-6">
          {MOCK_DB.reports.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-black/[0.04]">
              <p className="text-zinc-400 font-medium">{t.reports.empty}</p>
            </div>
          ) : (
            [...MOCK_DB.reports].reverse().map((report, i) => (
              <div key={report._id || i} className="bg-white rounded-[32px] border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] overflow-hidden hover:border-black/10 transition-all">
                <div className="bg-zinc-50/50 px-6 md:px-10 py-6 border-b border-black/[0.04] flex justify-between items-center gap-3">
                  <h3 className="font-semibold text-[20px] text-zinc-900 tracking-tight">{report.title}</h3>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[12px] font-medium bg-white text-zinc-600 px-4 py-1.5 rounded-full border border-black/5">{report.year}</span>
                    {report._id && (
                      <button
                        type="button"
                        onClick={() => onDelete(report._id)}
                        className="p-2 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title={t.reports.deleteTitle}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="p-10">
                  <h4 className="font-semibold text-zinc-900 mb-3 text-[15px]">{t.reports.executiveSummary}</h4>
                  <p className="text-zinc-500 leading-relaxed mb-10 font-medium text-[14px]">{report.executive_summary}</p>
                  
                  {report.metrics && report.metrics.length > 0 && (
                    <div className="mb-12">
                      <h4 className="font-semibold text-zinc-900 mb-5 text-[15px]">{t.reports.keyMetrics}</h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                        {report.metrics.filter((m: any) => m.value !== 'N/A' && m.value !== 'n/a').map((m: any, idx: number) => (
                          <div key={idx} className="p-6 bg-zinc-50/50 border border-black/[0.04] rounded-3xl">
                            <span className="text-[11px] text-zinc-400 font-medium uppercase tracking-wider block mb-2">{m.label}</span>
                            <div className="flex items-end gap-3">
                              <span className="text-[28px] font-semibold text-zinc-900 tracking-tight leading-none">
                                {(m.label.toLowerCase().includes('revenue') || m.label.toLowerCase().includes('volume') || m.label.toLowerCase().includes('value') || m.label.toLowerCase().includes('price') || m.label.toLowerCase().includes('cost') || m.label.toLowerCase().includes('amount')) && !m.label.toLowerCase().includes('sol') && !m.label.toLowerCase().includes('tx') && !m.label.toLowerCase().includes('count') ? '$' : ''}
                                {m.value?.toLocaleString(locale) || 0}
                              </span>
                              {m.trend && m.trend !== 'N/A' && m.trend !== 'n/a' && (
                                <span className={cn(
                                  "text-[13px] font-semibold mb-1",
                                  m.trend.startsWith('+') ? "text-emerald-500" : m.trend.startsWith('-') ? "text-red-500" : "text-zinc-400"
                                )}>
                                  {m.trend}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {report.detailed_analysis && (
                    <div className="mb-12 border-t border-black/[0.04] pt-10">
                      <h4 className="font-semibold text-zinc-900 mb-5 text-[15px]">{t.reports.detailedAnalysis}</h4>
                      <div className="markdown-body text-zinc-500 text-[14px] leading-relaxed font-medium">
                        <ReactMarkdown>{report.detailed_analysis}</ReactMarkdown>
                      </div>
                    </div>
                  )}
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-10 border-t border-black/[0.04] pt-10">
                    <div>
                      <h4 className="font-semibold text-zinc-900 mb-5 text-[15px]">{t.reports.keyInsights}</h4>
                      <div className="grid gap-4">
                        {report.key_insights?.map((insight: string, idx: number) => (
                          <div key={idx} className="bg-zinc-50/50 p-5 rounded-[24px] flex items-start gap-4 border border-black/[0.02]">
                            <div className="w-6 h-6 rounded-full bg-white border border-black/5 flex items-center justify-center shrink-0">
                              <CheckCircle2 size={12} className="text-zinc-400" />
                            </div>
                            <span className="text-zinc-600 font-medium leading-relaxed text-[13.5px]">{insight}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {report.recommendations && (
                      <div>
                        <h4 className="font-semibold text-zinc-900 mb-5 text-[15px]">{t.reports.recommendations}</h4>
                        <div className="grid gap-4">
                          {report.recommendations?.map((rec: string, idx: number) => (
                            <div key={idx} className="bg-zinc-900 text-white p-5 rounded-[24px] flex items-start gap-4">
                              <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                                <Sparkles size={12} className="text-white/80" />
                              </div>
                              <span className="text-zinc-200 font-medium leading-relaxed text-[13.5px]">{rec}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const DashboardsView = ({
  onAction,
  onDelete,
  onDownloadJson,
  onUploadJson,
}: {
  onAction: (msg?: string) => void;
  onDelete: (id: string) => void;
  onDownloadJson: () => void;
  onUploadJson: (file: File) => void;
}) => {
  const { lang, t } = useLang();
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const handleGenerateDashboard = () => {
    onAction();
  };

  return (
    <div className="p-4 md:p-8 h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-8 pl-2">
          <div>
            <h2 className="text-3xl font-bold text-zinc-900 tracking-tight">{t.dashboards.title}</h2>
            <p className="text-zinc-500 mt-1 text-[15px] font-medium">{t.dashboards.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <JsonTransferControls
              onDownload={onDownloadJson}
              onUploadFile={onUploadJson}
            />
            <button onClick={handleGenerateDashboard} className="px-5 py-2.5 bg-black text-white rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors">
              {t.dashboards.createBtn}
            </button>
          </div>
        </div>

        <div className="grid gap-6">
          {MOCK_DB.dashboards.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-black/[0.04]">
              <p className="text-zinc-400 font-medium">{t.dashboards.empty}</p>
            </div>
          ) : (
            [...MOCK_DB.dashboards].reverse().map((dashboard, i) => {
              const mainChartMax = Math.max(0, ...(dashboard.main_chart?.data || []).map((m: any) => Number(m.value) || 0));
              const secondaryChartMax = Math.max(0, ...(dashboard.secondary_chart?.data || []).map((m: any) => Number(m.value) || 0));

              return (
                <div key={dashboard._id || i} className="flex flex-col gap-6 mb-12">
                  <div className="flex items-center justify-between gap-4 pl-2">
                    <h3 className="font-semibold text-2xl text-zinc-900 tracking-tight">{dashboard.title}</h3>
                    {dashboard._id && (
                      <button
                        type="button"
                        onClick={() => onDelete(dashboard._id)}
                        className="p-2 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                        title={t.dashboards.deleteTitle}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  
                  {/* KPIs Row */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {dashboard.kpis?.filter((kpi: any) => kpi.value !== 'N/A' && kpi.value !== 'n/a').map((kpi: any, idx: number) => (
                      <div key={idx} className="bg-white p-6 rounded-3xl border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col justify-between hover:border-black/10 transition-all">
                        <span className="text-[12px] text-zinc-400 font-medium uppercase tracking-wider mb-2">{kpi.label}</span>
                        <div className="flex items-end justify-between">
                          <span className="text-2xl font-bold text-zinc-900 tracking-tight leading-none">{kpi.value}</span>
                          {kpi.trend && kpi.trend !== 'N/A' && kpi.trend !== 'n/a' && (
                            <span className={cn(
                              "text-[12px] font-semibold",
                              kpi.trend.startsWith('+') ? "text-emerald-500" : kpi.trend.startsWith('-') ? "text-red-500" : "text-zinc-400"
                            )}>
                              {kpi.trend}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Main Chart */}
                    <div className="lg:col-span-2 bg-white p-8 rounded-[32px] border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col">
                      <h4 className="font-semibold text-[17px] text-zinc-900 tracking-tight mb-1">{dashboard.main_chart?.title}</h4>
                      <p className="text-[10px] text-zinc-400 font-medium mb-8 uppercase tracking-wider">{t.dashboards.chartLabel} · {dashboard.main_chart?.type}</p>
                      
                      <div className="flex-1 flex flex-col justify-start gap-5">
                        {dashboard.main_chart?.data?.map((metric: any, idx: number) => {
                          const val = Number(metric.value) || 0;
                          const heightPercent = mainChartMax > 0 ? (val / mainChartMax) * 100 : 0;
                          return (
                            <div key={idx} className="flex items-center gap-5">
                              <div className="w-24 text-[13px] font-medium text-zinc-500 truncate text-right">{metric.label}</div>
                              <div className="flex-1 h-9 bg-zinc-50/80 rounded-full flex items-center border border-black/5 p-1.5 relative overflow-hidden">
                                <motion.div 
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.max(heightPercent, 5)}%` }}
                                  className="h-full bg-black rounded-full shadow-sm absolute left-1.5"
                                />
                                <span className={cn("text-[12px] font-semibold tracking-tight absolute z-10", heightPercent > 15 ? "text-white left-4" : "text-zinc-700 left-8")} style={{ left: heightPercent > 15 ? 16 : `calc(${Math.max(heightPercent, 5)}% + 14px)` }}>
                                  {val.toLocaleString(locale)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-6">
                      {/* Secondary Chart */}
                      <div className="bg-white p-8 rounded-[32px] border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex-1">
                        <h4 className="font-semibold text-[15px] text-zinc-900 tracking-tight mb-1">{dashboard.secondary_chart?.title}</h4>
                        <p className="text-[10px] text-zinc-400 font-medium mb-6 uppercase tracking-wider">{t.dashboards.chartLabel} · {dashboard.secondary_chart?.type}</p>
                        
                        <div className="flex flex-col gap-4">
                          {dashboard.secondary_chart?.data?.map((metric: any, idx: number) => {
                            const val = Number(metric.value) || 0;
                            const pct = secondaryChartMax > 0 ? (val / secondaryChartMax) * 100 : 0;
                            return (
                              <div key={idx} className="flex flex-col gap-1.5">
                                <div className="flex justify-between text-[12px] font-medium">
                                  <span className="text-zinc-600 truncate mr-2">{metric.label}</span>
                                  <span className="text-zinc-900 font-semibold">{val.toLocaleString(locale)}</span>
                                </div>
                                <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden">
                                  <motion.div 
                                    initial={{ width: 0 }}
                                    animate={{ width: `${pct}%` }}
                                    className="h-full bg-black rounded-full"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Recent Activity */}
                      <div className="bg-white p-8 rounded-[32px] border border-black/[0.04] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex-1">
                        <h4 className="font-semibold text-[15px] text-zinc-900 tracking-tight mb-6">{t.dashboards.quickInsights}</h4>
                        <div className="flex flex-col gap-4">
                          {dashboard.recent_activity?.map((activity: any, idx: number) => (
                            <div key={idx} className="flex items-start gap-3">
                              <div className="w-5 h-5 rounded-full bg-zinc-50 border border-black/5 flex items-center justify-center shrink-0 mt-0.5">
                                <Activity size={10} className="text-zinc-400" />
                              </div>
                              <p className="text-[13px] text-zinc-600 leading-relaxed font-medium">{activity.text}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

const BottomNav = ({ activeTab, setActiveTab }: { activeTab: string, setActiveTab: (t: string) => void }) => {
  const { t } = useLang();
  const menuItems = [
    { id: 'chat', label: t.bottomNav.chat, icon: Bot },
    { id: 'dashboards', label: t.bottomNav.dashboards, icon: Activity },
    { id: 'reports', label: t.bottomNav.reports, icon: Search },
    { id: 'orders', label: t.bottomNav.orders, icon: Database },
    { id: 'reviews', label: t.bottomNav.reviews, icon: Briefcase },
  ];

  return (
    <div className="md:hidden flex items-center justify-around bg-white border-t border-black/5 px-2 py-3 shrink-0 pb-safe">
      {menuItems.map((item) => (
        <button
          key={item.id}
          onClick={() => setActiveTab(item.id)}
          className={cn(
            "flex flex-col items-center gap-1 p-2 rounded-xl transition-all",
            activeTab === item.id 
              ? "text-black" 
              : "text-zinc-400 hover:text-zinc-600"
          )}
        >
          <item.icon size={20} strokeWidth={activeTab === item.id ? 2.5 : 2} />
          <span className="text-[10px] font-medium">{item.label}</span>
        </button>
      ))}
    </div>
  );
};

export default function App() {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('ops_agent_lang');
      return saved === 'en' ? 'en' : 'vi';
    } catch {
      return 'vi';
    }
  });
  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem('ops_agent_lang', next);
    } catch {
      // ignore storage errors
    }
  };
  const t = TRANSLATIONS[lang];

  const [activeTab, setActiveTab] = useState('chat');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentTool, setCurrentTool] = useState<ToolCall | null>(null);
  const [agentSteps, setAgentSteps] = useState<AgentStep[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [, setStorageVersion] = useState(0);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 3500);
  };

  useEffect(() => {
    let mounted = true;
    hydrateStoreFromIndexedDB().then(({ history: savedHistory, agentSteps: savedSteps, sessions: savedSessions, activeSessionId: savedActiveId }) => {
      if (!mounted) return;
      setSessions(savedSessions);
      setActiveSessionId(savedActiveId);
      setHistory(savedHistory);
      setAgentSteps(savedSteps);
      setStorageVersion(v => v + 1);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const upsertSessionInState = (updated: ChatSession) => {
    setSessions(prev => {
      const exists = prev.some(s => s.id === updated.id);
      const next = exists
        ? prev.map(s => (s.id === updated.id ? updated : s))
        : [updated, ...prev];
      return [...next].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) {
          return a.pinned ? -1 : 1;
        }
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    });
  };

  const handleSendMessage = async (msg: string, baseHistory: ChatMessage[] = history) => {
    setIsProcessing(true);
    setStreamingText("");
    setAgentSteps([]);

    const now = Date.now();
    const existingSession = sessions.find(s => s.id === activeSessionId);
    const sessionId = existingSession ? existingSession.id : `chat_${now}`;
    const sessionCreatedAt = existingSession ? existingSession.createdAt : now;
    const sessionTitle = existingSession ? existingSession.title : deriveChatTitle([{ role: 'user', parts: [{ text: msg }] }]);
    const sessionPinned = existingSession ? existingSession.pinned : false;

    if (!existingSession) {
      setActiveSessionId(sessionId);
      void saveActiveSessionIdToDB(sessionId);
    }

    const optimisticSession: ChatSession = {
      id: sessionId,
      title: sessionTitle,
      history: [...baseHistory, { role: 'user', parts: [{ text: msg }], timestamp: new Date() }],
      agentSteps: [],
      createdAt: sessionCreatedAt,
      updatedAt: now,
      pinned: sessionPinned,
    };
    upsertSessionInState(optimisticSession);

    try {
      await sendMessageToAgentStream(
        baseHistory,
        msg,
        (data) => {
          if (data.isDone) {
            setHistory(data.history);
            setIsProcessing(false);
            setStreamingText("");
            setStorageVersion(v => v + 1);
            upsertSessionInState({
              id: sessionId,
              title: deriveChatTitle(data.history, existingSession?.title),
              history: data.history,
              agentSteps: data.steps,
              createdAt: sessionCreatedAt,
              updatedAt: Date.now(),
              pinned: sessionPinned,
            });
          } else {
            setHistory(data.history);
            setAgentSteps(data.steps);
            setStreamingText(data.currentText);
            setStorageVersion(v => v + 1);
          }
        },
        {
          id: sessionId,
          title: existingSession?.title,
          createdAt: sessionCreatedAt,
          pinned: sessionPinned,
          preferredLang: lang,
        }
      );
    } catch (e) {
      console.error(e);
      setIsProcessing(false);
    }
  };

  const handleRegenerate = async (modelMsgIndex: number) => {
    if (isProcessing) return;
    let userIdx = -1;
    for (let i = modelMsgIndex - 1; i >= 0; i--) {
      if (history[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;
    const promptText = history[userIdx].parts?.map((p: any) => p.text || "").join("").trim();
    if (!promptText) return;
    const trimmedHistory = history.slice(0, userIdx);
    setHistory(trimmedHistory);
    await handleSendMessage(promptText, trimmedHistory);
  };

  const handleNewChat = async () => {
    if (isProcessing) return;
    setActiveSessionId(null);
    setHistory([]);
    setAgentSteps([]);
    setStreamingText("");
    await saveActiveSessionIdToDB(null);
  };

  const handleSelectSession = async (id: string) => {
    if (isProcessing) return;
    const target = sessions.find(s => s.id === id);
    if (!target) return;
    setActiveSessionId(target.id);
    setHistory(target.history || []);
    setAgentSteps(target.agentSteps || []);
    setStreamingText("");
    await saveActiveSessionIdToDB(target.id);
  };

  const handleDeleteSession = async (id: string) => {
    if (isProcessing) return;
    await deleteChatSessionFromDB(id);
    const remaining = sessions.filter(s => s.id !== id);
    setSessions(remaining);
    if (activeSessionId === id) {
      const next = remaining[0] || null;
      setActiveSessionId(next ? next.id : null);
      setHistory(next ? next.history : []);
      setAgentSteps(next ? next.agentSteps : []);
      await saveActiveSessionIdToDB(next ? next.id : null);
    }
    showToast('success', t.toasts.deletedSession);
  };

  const handleTogglePinSession = async (id: string) => {
    const target = sessions.find(s => s.id === id);
    if (!target) return;
    const updated = await saveChatSessionToDB({
      ...target,
      pinned: !target.pinned,
    });
    upsertSessionInState(updated);
  };

  const handleRenameSession = async (id: string, newTitle: string) => {
    const target = sessions.find(s => s.id === id);
    if (!target) return;
    const updated = await saveChatSessionToDB({
      ...target,
      title: newTitle,
      updatedAt: Date.now(),
    });
    upsertSessionInState(updated);
  };

  // --- JSON Download & Upload Handlers per Menu ---

  const handleDownloadChatJson = () => {
    const exportSessions = sessions.length > 0
      ? sessions
      : history.length > 0
        ? [{ id: activeSessionId || `chat_${Date.now()}`, title: deriveChatTitle(history), history, agentSteps, createdAt: Date.now(), updatedAt: Date.now(), pinned: false }]
        : [];
    downloadJsonFile(
      {
        type: 'chat_sessions',
        exportedAt: new Date().toISOString(),
        activeSessionId,
        sessions: exportSessions,
      },
      'agent-chat-history'
    );
    showToast('success', t.toasts.downloadedChat(exportSessions.length));
  };

  const handleUploadChatJson = async (file: File) => {
    try {
      const parsed = await readJsonFile(file);
      let importedCount = 0;
      let latestSession: ChatSession | null = null;

      const normalizeMessages = (msgs: any[]): ChatMessage[] =>
        (msgs || [])
          .filter(m => m && (m.role === 'user' || m.role === 'model'))
          .map(m => ({
            ...m,
            parts: Array.isArray(m.parts) ? m.parts : [{ text: String(m.text || '') }],
            timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
          }));

      if (Array.isArray(parsed?.sessions)) {
        for (const s of parsed.sessions) {
          if (!s || !Array.isArray(s.history)) continue;
          const cleanHist = normalizeMessages(s.history);
          const saved = await saveChatSessionToDB({
            id: s.id || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: s.title || deriveChatTitle(cleanHist),
            history: cleanHist,
            agentSteps: Array.isArray(s.agentSteps) ? s.agentSteps : [],
            createdAt: Number(s.createdAt) || Date.now(),
            updatedAt: Number(s.updatedAt) || Date.now(),
            pinned: Boolean(s.pinned),
          });
          upsertSessionInState(saved);
          latestSession = saved;
          importedCount++;
        }
      } else if (Array.isArray(parsed?.history)) {
        const cleanHist = normalizeMessages(parsed.history);
        const saved = await saveChatSessionToDB({
          id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: parsed.title || deriveChatTitle(cleanHist),
          history: cleanHist,
          agentSteps: Array.isArray(parsed.agentSteps) ? parsed.agentSteps : [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          pinned: false,
        });
        upsertSessionInState(saved);
        latestSession = saved;
        importedCount = 1;
      } else if (Array.isArray(parsed) && parsed.length > 0) {
        if (Array.isArray(parsed[0]?.history)) {
          for (const s of parsed) {
            if (!s || !Array.isArray(s.history)) continue;
            const cleanHist = normalizeMessages(s.history);
            const saved = await saveChatSessionToDB({
              id: s.id || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              title: s.title || deriveChatTitle(cleanHist),
              history: cleanHist,
              agentSteps: Array.isArray(s.agentSteps) ? s.agentSteps : [],
              createdAt: Number(s.createdAt) || Date.now(),
              updatedAt: Number(s.updatedAt) || Date.now(),
              pinned: Boolean(s.pinned),
            });
            upsertSessionInState(saved);
            latestSession = saved;
            importedCount++;
          }
        } else if (parsed[0]?.role) {
          const cleanHist = normalizeMessages(parsed);
          const saved = await saveChatSessionToDB({
            id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: deriveChatTitle(cleanHist),
            history: cleanHist,
            agentSteps: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            pinned: false,
          });
          upsertSessionInState(saved);
          latestSession = saved;
          importedCount = 1;
        }
      }

      if (importedCount > 0 && latestSession) {
        setActiveSessionId(latestSession.id);
        setHistory(latestSession.history);
        setAgentSteps(latestSession.agentSteps);
        await saveActiveSessionIdToDB(latestSession.id);
        showToast('success', t.toasts.uploadedChat(importedCount));
      } else {
        showToast('error', t.toasts.invalidChatFormat);
      }
    } catch {
      showToast('error', t.toasts.invalidJsonSyntax);
    }
  };

  const handleDownloadDashboardsJson = () => {
    downloadJsonFile(
      { type: 'dashboards', exportedAt: new Date().toISOString(), items: MOCK_DB.dashboards },
      'dashboards'
    );
    showToast('success', t.toasts.downloadedDashboards(MOCK_DB.dashboards.length));
  };

  const handleUploadDashboardsJson = async (file: File) => {
    try {
      const parsed = await readJsonFile(file);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.dashboards)
            ? parsed.dashboards
            : parsed && typeof parsed === 'object' && parsed.title
              ? [parsed]
              : [];
      const count = await importDashboardsFromJSON(list);
      if (count > 0) {
        setStorageVersion(v => v + 1);
        showToast('success', t.toasts.uploadedDashboards(count));
      } else {
        showToast('error', t.toasts.invalidDashboards);
      }
    } catch {
      showToast('error', t.toasts.invalidDashboardsFile);
    }
  };

  const handleDownloadReportsJson = () => {
    downloadJsonFile(
      { type: 'reports', exportedAt: new Date().toISOString(), items: MOCK_DB.reports },
      'reports'
    );
    showToast('success', t.toasts.downloadedReports(MOCK_DB.reports.length));
  };

  const handleUploadReportsJson = async (file: File) => {
    try {
      const parsed = await readJsonFile(file);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.reports)
            ? parsed.reports
            : parsed && typeof parsed === 'object' && parsed.title
              ? [parsed]
              : [];
      const count = await importReportsFromJSON(list);
      if (count > 0) {
        setStorageVersion(v => v + 1);
        showToast('success', t.toasts.uploadedReports(count));
      } else {
        showToast('error', t.toasts.invalidReports);
      }
    } catch {
      showToast('error', t.toasts.invalidReportsFile);
    }
  };

  const handleDownloadOrdersJson = (ordersToExport: any[], sector: string) => {
    downloadJsonFile(
      { type: 'orders', sector, exportedAt: new Date().toISOString(), items: ordersToExport },
      `orders-${sector}`
    );
    showToast('success', t.toasts.downloadedOrders(ordersToExport.length));
  };

  const handleUploadOrdersJson = async (file: File) => {
    try {
      const parsed = await readJsonFile(file);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.orders)
            ? parsed.orders
            : parsed && typeof parsed === 'object' && (parsed.order_id || parsed.amount !== undefined)
              ? [parsed]
              : [];
      const count = await importOrdersFromJSON(list);
      if (count > 0) {
        setStorageVersion(v => v + 1);
        showToast('success', t.toasts.uploadedOrders(count));
      } else {
        showToast('error', t.toasts.invalidOrders);
      }
    } catch {
      showToast('error', t.toasts.invalidOrdersFile);
    }
  };

  const handleDownloadReviewsJson = (reviewsToExport: any[], sector: string) => {
    downloadJsonFile(
      { type: 'reviews', sector, exportedAt: new Date().toISOString(), items: reviewsToExport },
      `reviews-${sector}`
    );
    showToast('success', t.toasts.downloadedReviews(reviewsToExport.length));
  };

  const handleUploadReviewsJson = async (file: File) => {
    try {
      const parsed = await readJsonFile(file);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.reviews)
            ? parsed.reviews
            : parsed && typeof parsed === 'object' && (parsed.review_id || parsed.text)
              ? [parsed]
              : [];
      const count = await importReviewsFromJSON(list);
      if (count > 0) {
        setStorageVersion(v => v + 1);
        showToast('success', t.toasts.uploadedReviews(count));
      } else {
        showToast('error', t.toasts.invalidReviews);
      }
    } catch {
      showToast('error', t.toasts.invalidReviewsFile);
    }
  };

  const handleDeleteReport = async (id: string) => {
    await removeSavedReport(id);
    setStorageVersion(v => v + 1);
  };

  const handleDeleteDashboard = async (id: string) => {
    await removeSavedDashboard(id);
    setStorageVersion(v => v + 1);
  };

  const handleAction = (msg?: string) => {
    setActiveTab('chat');
    if (msg) {
      handleSendMessage(msg);
    }
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang }}>
      <div className="flex flex-col md:flex-row h-screen font-sans text-zinc-900 bg-[#F3F3F3] overflow-hidden selection:bg-black selection:text-white">
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
        
        {/* Mobile Header */}
        <div className="md:hidden flex items-center justify-between gap-3 px-6 pt-5 pb-2 shrink-0">
          <div className="flex flex-col min-w-0">
            <button onClick={() => window.location.reload()} className="text-xl font-bold text-black tracking-tight text-left hover:opacity-70 transition-opacity truncate">
              {t.brandTitle}
            </button>
            <span className="text-[11px] font-medium text-zinc-400 truncate">
              {t.brandSubtitle}
            </span>
          </div>
          <LanguageToggle compact />
        </div>

        <main className="flex-1 flex flex-col overflow-hidden relative px-4 pb-4 pt-2 md:pt-6 md:pb-6 md:pr-6 md:pl-2">
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden relative">
            {activeTab === 'chat' && (
              <ChatInterface 
                history={history}
                sessions={sessions}
                activeSessionId={activeSessionId}
                onSelectSession={handleSelectSession}
                onDeleteSession={handleDeleteSession}
                onTogglePinSession={handleTogglePinSession}
                onRenameSession={handleRenameSession}
                onDownloadJson={handleDownloadChatJson}
                onUploadJson={handleUploadChatJson}
                onSendMessage={(msg) => handleSendMessage(msg)} 
                onRegenerate={handleRegenerate}
                onClearChat={handleNewChat}
                isProcessing={isProcessing}
                currentTool={currentTool}
                agentSteps={agentSteps}
                streamingText={streamingText}
                setActiveTab={setActiveTab}
              />
            )}
            {activeTab === 'orders' && (
              <OrdersView
                onAction={handleAction}
                onDownloadJson={handleDownloadOrdersJson}
                onUploadJson={handleUploadOrdersJson}
              />
            )}
            {activeTab === 'reviews' && (
              <ReviewsView
                onAction={handleAction}
                onDownloadJson={handleDownloadReviewsJson}
                onUploadJson={handleUploadReviewsJson}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsView
                onAction={handleAction}
                onDelete={handleDeleteReport}
                onDownloadJson={handleDownloadReportsJson}
                onUploadJson={handleUploadReportsJson}
              />
            )}
            {activeTab === 'dashboards' && (
              <DashboardsView
                onAction={handleAction}
                onDelete={handleDeleteDashboard}
                onDownloadJson={handleDownloadDashboardsJson}
                onUploadJson={handleUploadDashboardsJson}
              />
            )}
          </div>
          
          <div className="mt-4 px-4 text-[11px] text-zinc-400 text-center md:text-right shrink-0">
            {t.footer.dataVia} <a href="https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce" target="_blank" rel="noreferrer" className="underline hover:text-zinc-600 font-medium">{t.footer.olist}</a> · <span className="font-medium text-zinc-500">{t.footer.game}</span> · <span className="font-medium text-zinc-500">{t.footer.crypto}</span>
          </div>

          {/* Toast Notification */}
          <AnimatePresence>
            {toast && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                className={cn(
                  "fixed bottom-20 md:bottom-8 right-6 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-full shadow-lg border text-[12.5px] font-medium",
                  toast.type === 'success'
                    ? "bg-zinc-900 text-white border-black"
                    : "bg-red-50 text-red-700 border-red-200"
                )}
              >
                <span>{toast.message}</span>
                <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
                  <X size={13} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />
      </div>
    </LanguageContext.Provider>
  );
}

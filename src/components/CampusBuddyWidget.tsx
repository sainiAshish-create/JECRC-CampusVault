import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Send, X } from 'lucide-react';
import {
  askCampusBuddy,
  STARTER_PROMPTS,
} from '../services/aiAssistantService';
import type { BuddyAction, BuddyContext, BuddyMessage } from '../services/aiAssistantService';

interface Props {
  context: BuddyContext;
  onAction: (action: BuddyAction) => void;
}

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-200/80 font-mono text-[11px] text-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function CampusBuddyWidget({ context, onAction }: Props) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<BuddyMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi **${context.currentUser.name.split(' ')[0]}**! Ask me anything in **English or Hinglish** — UPI/Card/Cash payments, your **Handover OTP**, live order tracking, deposit refunds, or **RTU exam videos**.`,
      actions: [
        { label: 'Online payment supported?', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
        { label: 'Find my Handover OTP', type: 'ASK_PROMPT', payload: 'Find my Handover OTP' },
        { label: 'Open DBMS Crash Video', type: 'OPEN_RTU' },
      ],
      source: 'local',
      created_at: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Reset welcome message when user switches accounts
  useEffect(() => {
    setMessages([
      {
        id: `welcome-${context.currentUser.roll_no}`,
        role: 'assistant',
        text: `Hi **${context.currentUser.name.split(' ')[0]}**! Ask me anything in **English or Hinglish** — UPI/Card/Cash payments, your **Handover OTP**, live order tracking, deposit refunds, or **RTU exam videos**.`,
        actions: [
          { label: 'Online payment supported?', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
          { label: 'Find my Handover OTP', type: 'ASK_PROMPT', payload: 'Find my Handover OTP' },
          { label: 'Open DBMS Crash Video', type: 'OPEN_RTU' },
        ],
        source: 'local',
        created_at: new Date().toISOString(),
      },
    ]);
  }, [context.currentUser.roll_no, context.currentUser.name]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  const sendPrompt = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || sending) return;
    setInput('');
    const userMsg: BuddyMessage = {
      id: `USR-${Date.now()}`,
      role: 'user',
      text: trimmed,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);
    try {
      const reply = await askCampusBuddy(trimmed, context);
      setMessages((prev) => [...prev, reply]);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* Floating Action Button positioned above mobile bottom nav */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open CampusBuddy AI assistant"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 transform-gpu inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-slate-900 to-indigo-600 hover:from-slate-800 hover:to-indigo-500 text-white shadow-xl shadow-indigo-900/20 transition-transform active:scale-95 min-h-[48px]"
        >
          <Bot className="w-5 h-5" />
          <span className="text-xs font-bold tracking-tight whitespace-nowrap">
            CampusBuddy AI
          </span>
        </button>
      )}

      {/* Mobile full-width bottom sheet / Desktop compact floating drawer */}
      {open && (
        <div
          className="fixed inset-0 z-50 md:inset-auto md:bottom-6 md:right-6 flex flex-col justify-end md:block"
          role="dialog"
          aria-modal="true"
          aria-label="CampusBuddy AI Assistant"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 md:hidden"
            onClick={() => setOpen(false)}
          />

          <div className="relative w-full md:w-[376px] h-[82dvh] md:h-[520px] max-h-[90dvh] bg-white rounded-t-3xl md:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
            {/* Header */}
            <div className="px-4 py-3.5 bg-gradient-to-r from-slate-900 to-indigo-700 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold leading-tight truncate">
                    CampusBuddy AI
                  </h3>
                  <p className="text-[11px] text-indigo-100 truncate">
                    Context-aware for {context.currentUser.name.split(' ')[0]} ({context.currentUser.branch})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-2 rounded-xl hover:bg-white/15 transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close CampusBuddy AI"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Starter Chips */}
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendPrompt(prompt)}
                  className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-400 hover:text-indigo-700 text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0 transition-colors min-h-[34px]"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Message Thread */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-white"
            >
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed break-words whitespace-pre-line ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white rounded-br-sm'
                        : 'bg-slate-100 text-slate-700 rounded-bl-sm'
                    }`}
                  >
                    {msg.role === 'user' ? msg.text : renderFormattedText(msg.text)}
                  </div>

                  {msg.role === 'assistant' && msg.actions && msg.actions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2 max-w-[92%]">
                      {msg.actions.map((act) => (
                        <button
                          key={act.label}
                          type="button"
                          onClick={() => {
                            if (act.type === 'ASK_PROMPT') {
                              sendPrompt(act.payload || act.label);
                              return;
                            }
                            onAction(act);
                            if (window.innerWidth < 768) {
                              setOpen(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold transition-colors"
                        >
                          <span>{act.label}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-start">
                  <div className="bg-slate-100 rounded-2xl px-3.5 py-2.5 text-xs text-slate-500">
                    Thinking...
                  </div>
                </div>
              )}
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="p-3 border-t border-slate-100 bg-white flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about OTP, orders, or DBMS..."
                className="flex-1 min-w-0 h-11 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="h-11 w-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

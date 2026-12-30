import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { SUBJECTS } from '../data/subjects';
import type { AuthUser, ChatMessage, SubjectCriteria, SubjectId } from '../types';

interface AssistantViewProps {
  user: AuthUser;
  criteriaMap: Partial<Record<SubjectId, SubjectCriteria>>;
  onGetAuthToken: () => Promise<string | null>;
}

const STARTER_PROMPTS = [
  'In Maths, a student got the right method on a 5-mark question but made a sign mistake in the last line. What mark should I give?',
  'For a 10-mark English formal letter with spotless format and body, what is the maximum mark allowed?',
  'In a 4-mark Physics numerical, the student wrote Given Data and Formula correctly but missed the calculation. How should I round?',
  'In Computer Studies coding, a student forgot two semicolons but wrote valid C loop logic. Should I deduct half marks?',
];

function localRubricPreviewReply(question: string, criteriaText: string, subjectName: string): string {
  const q = question.toLowerCase();
  if (q.includes('letter') || q.includes('email') || q.includes('application')) {
    return 'Under the Teach Matric English criteria, a formal letter/email/application never receives full marks — deduct 1 mark even when format and matter are completely right (so 9/10 or 5/6 is the maximum possible). Format carries 2/6 proportionally, rounded to 0.5 steps.';
  }
  if (q.includes('numerical') || q.includes('formula') || q.includes('data')) {
    return 'Under the Physics/Chemistry 4-part numerical rule (Data, Formula, Solution, Result), Data + Formula earns half marks (1.5/3 on a 3-mark numerical, which scales to 2/4 on a 4-mark numerical in 0.5 steps).';
  }
  if (q.includes('semicolon') || q.includes('coding') || q.includes('syntax')) {
    return 'Under Computer Studies coding rules, do NOT cut marks for minor silly syntax slips like a missing semicolon. Only deduct half marks (50%) if syntax is broken across the entire program while logic remains sound.';
  }
  if (q.includes('sign') || q.includes('last line') || q.includes('maths')) {
    return 'Under the Maths criteria, when the entire method is correct and only the final answer is wrong, deduct exactly 1 mark from the question total (so 4/5 on a 5-mark question).';
  }
  return `In Demo Workspace, sign in with Google to query live Gemini AI. Meanwhile, your active ${subjectName} criteria rules are:\n\n${criteriaText.slice(0, 480)}`;
}

export function AssistantView({
  user,
  criteriaMap,
  onGetAuthToken,
}: AssistantViewProps) {
  const [subjectId, setSubjectId] = useState<SubjectId>('maths');
  const [useHighThinking, setUseHighThinking] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Ask any question about Sindh Board matric marking criteria, partial-credit edge cases, 0.5-step rounding, or student answers. I automatically read the active criteria version for the subject you pick above.',
      timestamp: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const activeSubject = SUBJECTS.find((s) => s.id === subjectId)!;
  const activeCriteria = criteriaMap[subjectId];

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      if (user.isDemo) {
        const reply = localRubricPreviewReply(
          trimmed,
          activeCriteria?.currentText || '',
          activeSubject.name
        );
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: reply,
            thinkingUsed: useHighThinking,
            timestamp: new Date().toISOString(),
          },
        ]);
        return;
      }

      const token = await onGetAuthToken();
      if (!token) {
        throw new Error('Please sign in with Google to use the Gemini Marking Assistant.');
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .map((m) => ({ role: m.role, content: m.content })),
          subjectContext: `${activeSubject.name} (Criteria v${activeCriteria?.currentVersionNumber || 1})`,
          criteriaContext: activeCriteria?.currentText || '',
          useHighThinking,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Assistant failed to respond.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          thinkingUsed: Boolean(data.thinkingUsed),
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
            Marking Assistant
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Multi-turn Sindh Board rubric advisor grounded in your active subject criteria.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="chat-subject-select" className="sr-only">
            Subject context
          </label>
          <select
            id="chat-subject-select"
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value as SubjectId)}
            className="h-9 px-3 text-sm border border-neutral-300 bg-white"
          >
            {SUBJECTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (v{criteriaMap[s.id]?.currentVersionNumber || 1})
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-800 border border-neutral-300 px-3 h-9 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useHighThinking}
              onChange={(e) => setUseHighThinking(e.target.checked)}
              className="accent-neutral-950"
            />
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>High Thinking Mode</span>
          </label>
        </div>
      </div>

      {/* Quick Starter Questions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => sendMessage(prompt)}
            className="text-left p-3 text-xs text-neutral-700 border border-neutral-200 hover:border-neutral-950 hover:text-neutral-950 transition-colors bg-white"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Scrollable Conversation Thread */}
      <div className="border border-neutral-200 flex flex-col h-[460px]">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div className="text-[11px] text-neutral-500 mb-1">
                {msg.role === 'user' ? user.displayName : 'Marking Assistant'}
                {msg.thinkingUsed ? ' · High Thinking' : ''}
              </div>
              <div
                className={`max-w-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-neutral-950 text-white'
                    : 'bg-neutral-50 border border-neutral-200 text-neutral-900'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))}
          {sending && (
            <div className="text-xs text-neutral-500">
              Thinking through {activeSubject.name} criteria...
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="px-5 py-2.5 bg-red-50 border-t border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3 border-t border-neutral-200 flex items-center gap-2 bg-white"
        >
          <label htmlFor="assistant-input" className="sr-only">
            Ask a marking criteria question
          </label>
          <input
            id="assistant-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${activeSubject.name} marking rules or edge cases...`}
            className="flex-1 h-10 px-3 text-sm border border-neutral-300 bg-white focus:border-neutral-950"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-10 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}

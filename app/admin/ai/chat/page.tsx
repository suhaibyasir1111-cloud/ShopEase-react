"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, RotateCw, Send, Trash2 } from "lucide-react";

type ChatMessage = {
  id: number;
  sessionId: number;
  role: string;
  content: string;
  requestKey: string | null;
  generationStatus: string;
  generationStartedAt: string | null;
  replyToMessageId: number | null;
  createdAt: string;
};

type ChatSession = {
  id: number;
  userId: number;
  title: string | null;
  summary: string | null;
  summaryThroughMessageId: number | null;
  createdAt: string;
  updatedAt: string;
};

type SessionListItem = ChatSession & { messageCount?: number };

type SendMessageResponse = {
  duplicate?: boolean;
  message?: ChatMessage | null;
  session?: ChatSession;
};

export default function AiChatPage() {
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionTitle, setSessionTitle] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sending, setSending] = useState(false);
  const requestKeyRef = useRef<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    setError("");
    try {
      const response = await fetch("/api/ai/sessions", {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("Sessions could not be loaded.");
      }
      const json = await response.json();
      setSessions(Array.isArray(json.sessions) ? json.sessions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load sessions.");
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      // Yield so setState calls are not synchronous within the effect body.
      await Promise.resolve();
      if (mounted) {
        void loadSessions();
      }
    };

    void init();

    return () => {
      mounted = false;
    };
  }, [loadSessions]);

  const openSession = useCallback(
    async (sessionId: number) => {
      setError("");
      setActiveSessionId(sessionId);
      setMessages([]);
      requestKeyRef.current = null;

      try {
        const response = await fetch(`/api/ai/sessions/${sessionId}`, {
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("Session could not be opened.");
        }
        const json = await response.json();
        setSessionTitle(json.session?.title ?? "");
        const fetchedMessages: ChatMessage[] = Array.isArray(json.messages)
          ? json.messages
          : [];
        setMessages(fetchedMessages);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to open session.");
        setActiveSessionId(null);
      }
    },
    []
  );

  const createSession = useCallback(async () => {
    setError("");
    const title = sessionTitle.trim() || "New conversation";
    try {
      const response = await fetch("/api/ai/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(json.error || "Session could not be created.");
      }
      const json = await response.json();
      const newSession: SessionListItem = json.session;
      setSessions((prev) => [newSession, ...prev]);
      setSessionTitle("");
      await openSession(newSession.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create session.");
    }
  }, [sessionTitle, openSession]);

  const sendMessage = useCallback(async () => {
    if (!activeSessionId) return;
    const content = input.trim();
    if (!content) return;
    if (sending) return;

    // Use a stable request key for this message so retries are idempotent.
    if (!requestKeyRef.current) {
      requestKeyRef.current = crypto.randomUUID();
    }

    setSending(true);
    setError("");
    const optimisticMessage: ChatMessage = {
      id: -1,
      sessionId: activeSessionId,
      role: "user",
      content,
      requestKey: requestKeyRef.current,
      generationStatus: "PENDING",
      generationStartedAt: new Date().toISOString(),
      replyToMessageId: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMessage]);
    setInput("");

    try {
      const response = await fetch(
        `/api/ai/sessions/${activeSessionId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            requestKey: requestKeyRef.current,
          }),
        }
      );

      const json: SendMessageResponse = await response.json();
      if (!response.ok) {
        throw new Error((json as { error?: string }).error || "Message could not be sent.");
      }

      if (json.duplicate && json.message) {
        // Resend of an already-sent message; display existing assistant reply.
        const assistantMessage = json.message;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessage.id ? assistantMessage : m
          )
        );
      } else {
        const assistantMessage = json.message;
        if (assistantMessage) {
          setMessages((prev) => [...prev, assistantMessage]);
        }
      }

      requestKeyRef.current = null;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send message.");
      setMessages((prev) =>
        prev.filter(
          (m) => !(m.id === -1 && m.role === "user" && m.content === content)
        )
      );
    } finally {
      setSending(false);
    }
  }, [activeSessionId, input, sending]);

  const handleInputChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.currentTarget.value);
    setError("");
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const sessionLabel = (session: SessionListItem) => {
    if (session.title) return session.title;
    if (session.summary) return session.summary.slice(0, 40);
    return "Untitled conversation";
  };

  const isActive = (sessionId: number) => sessionId === activeSessionId;

  return (
    <div className="flex h-screen flex-col lg:flex-row bg-gray-50">
      {/* Sidebar: session list */}
      <aside
        className="hidden lg:flex lg:w-96 lg:flex-col shrink-0 border-r border-gray-200 bg-white flex-shrink-0"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 bg-white">
          <h2 className="font-semibold text-gray-900">AI Chat</h2>
          <button
            type="button"
            onClick={createSession}
            disabled={loadingSessions}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-60"
            aria-label="Create new chat session"
          >
            <Plus size={14} /> New
          </button>
        </div>

        <div className="px-2">
          {loadingSessions ? (
            <p className="p-3 text-xs text-gray-500">Loading sessions...</p>
          ) : sessions.length === 0 ? (
            <p className="p-3 text-xs text-gray-500">
              No sessions yet. Create one to start.
            </p>
          ) : (
            <nav role="navigation" aria-label="Chat sessions">
              {sessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => void openSession(session.id)}
                  className={`w-full text-left rounded-lg p-3 mb-2 text-sm transition ${
                    isActive(session.id)
                      ? "bg-blue-100 text-blue-900 border border-blue-200"
                      : "text-gray-700 hover:bg-gray-100 hover:text-gray-900"
                  }`}
                >
                  <div className="font-medium truncate">{sessionLabel(session)}</div>
                  <div className="text-xs text-gray-500 truncate">
                    {new Date(session.updatedAt).toLocaleString()}
                  </div>
                </button>
              ))}
            </nav>
          )}
        </div>
      </aside>

      {/* Mobile header + session selector */}
      <div className="lg:hidden flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-gray-900">AI Chat</h2>
          {activeSessionId !== null && (
            <button
              type="button"
              onClick={() => setActiveSessionId(null)}
              className="rounded-md text-gray-400 hover:text-gray-600"
              aria-label="Close session"
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {activeSessionId === null ? (
            <button
              type="button"
              onClick={createSession}
              disabled={loadingSessions}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-60"
              aria-label="Create new chat session"
            >
              <Plus size={14} /> New session
            </button>
          ) : (
            <Link
              href="/admin/overview"
              className="rounded-md px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100"
            >
              Back to admin
            </Link>
          )}
        </div>
      </div>

      {/* Main chat area */}
      <main className="flex-1 flex flex-col min-w-0 relative">
        {activeSessionId === null ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500">
            <p className="text-sm">Select a session or create a new one to start chatting.</p>
            <p className="text-xs text-gray-400 mt-2">Admin-only AI chat with persistent history.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 shrink-0">
              <div>
                <h2 className="font-semibold text-gray-900 truncate max-w-[300px]">
                  {sessionTitle || "Untitled conversation"}
                </h2>
                <p className="text-xs text-gray-500">
                  Admin AI chat &bull; session #{activeSessionId}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSessions()}
                  disabled={loadingSessions}
                  className="rounded-md p-1.5 text-gray-400 hover:text-gray-600 disabled:opacity-60"
                  aria-label="Refresh sessions"
                >
                  <RotateCw size={16} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
              {error && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {error}
                  <button
                    type="button"
                    onClick={() => setError("")}
                    className="ml-2 text-xs underline"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              {messages.length === 0 && !sending && (
                <div className="h-full flex flex-col items-center justify-center text-gray-500">
                  <p className="text-sm">Start the conversation</p>
                  <p className="text-xs text-gray-400 mt-1">
                    Messages are saved and persist across sessions.
                  </p>
                </div>
              )}
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`max-w-[80%] ${
                    message.role === "user"
                      ? "ml-auto"
                      : "mr-auto"
                  }`}
                >
                  <div className={`rounded-xl p-3 text-sm ${
                    message.role === "user"
                      ? "bg-blue-600 text-white"
                      : "bg-white border border-gray-200 text-gray-900"
                  }`}>
                    {message.content}
                  </div>
                  <div className={`text-xs ${
                    message.role === "user"
                      ? "ml-auto text-blue-500"
                      : "text-gray-400"
                  } mt-1`}>
                    {message.role === "user" ? "You" : "Assistant"}{" "}
                    &middot;
                    {new Date(message.createdAt).toLocaleTimeString()}
                    {message.generationStatus === "FAILED" && (
                      <span className="text-red-500 ml-1">(failed)</span>
                    )}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="ml-auto max-w-[80%]">
                  <div className="bg-white border border-gray-200 rounded-xl p-3 text-sm text-gray-900">
                    <span className="flex items-center gap-1">
                      Assistant is typing
                      <span className="animate-pulse">...</span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 bg-white p-3 shrink-0">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendMessage();
                }}
                className="flex gap-2"
              >
                <textarea
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  placeholder="Type a message..."
                  rows={1}
                  className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                  disabled={sending}
                  maxLength={4000}
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60 flex items-center gap-1.5"
                >
                  <Send size={16} /> Send
                </button>
              </form>
              {error && (
                <p className="mt-1 text-xs text-red-600">{error}</p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

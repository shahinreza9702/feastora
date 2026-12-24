"use client";

import {
  Bot,
  LoaderCircle,
  MessageCircle,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { useAuthSession } from "@/lib/use-auth-session";
import { formatPrice } from "@/lib/packages";

interface AssistantPackage {
  id: string;
  slug?: string;
  name: string;
  description: string;
  pricePerPerson: number;
  minimumGuests: number;
  categoryName?: string;
  additionalInfo?: string;
  menuItems: Array<{
    name: string;
    description?: string;
    foodCategory?: string;
  }>;
  estimatedTotal?: number;
}

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  packages?: AssistantPackage[];
}

interface AssistantResponse {
  success: boolean;
  data?: {
    reply: string;
    packages: AssistantPackage[];
    guestCount?: number;
  };
  message?: string;
}

const suggestedQuestions = [
  "Recommend a package for 100 guests.",
  "Show me affordable catering packages.",
  "Compare two packages.",
  "What is included in this package?",
  "How does booking work?",
  "When can I make payment?",
];

export function AssistantWidget({ className }: { className?: string } = {}) {
  const { session, status } = useAuthSession();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const nextId = useRef(0);
  const endOfMessages = useRef<HTMLDivElement>(null);
  const isCustomer =
    status === "authenticated" && session?.user.role === "CUSTOMER";

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ block: "end" });
  }, [isSending, messages]);

  async function sendMessage(content: string): Promise<void> {
    const trimmed = content.trim();
    if (!trimmed || isSending || !isCustomer) return;

    const userMessage: ChatMessage = {
      id: nextId.current++,
      role: "user",
      content: trimmed,
    };
    const requestMessages = [...messages, userMessage]
      .slice(-8)
      .map(({ role, content: messageContent }) => ({
        role,
        content: messageContent,
      }));
    setMessages((current) => [...current, userMessage]);
    setInput("");
    setErrorMessage("");
    setIsSending(true);

    try {
      const response = await authenticatedApiFetch("/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: requestMessages }),
      });
      const result = (await response.json()) as AssistantResponse;
      if (!result.success || !result.data) {
        throw new Error(
          result.message ?? "The assistant could not answer right now.",
        );
      }
      setMessages((current) => [
        ...current,
        {
          id: nextId.current++,
          role: "assistant",
          content: result.data?.reply ?? "The assistant did not return a reply.",
          packages: result.data?.packages ?? [],
        },
      ]);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The assistant could not answer right now.",
      );
    } finally {
      setIsSending(false);
    }
  }

  function submitMessage(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void sendMessage(input);
  }

  function clearConversation(): void {
    setMessages([]);
    setInput("");
    setErrorMessage("");
    nextId.current = 0;
  }

  return (
    <aside
      aria-label="Feastora AI assistant"
      className={className ? `ai-assistant ${className}` : "ai-assistant"}
    >
      {isOpen ? (
        <section
          aria-labelledby="ai-assistant-title"
          className="ai-assistant__panel"
        >
          <header className="ai-assistant__header">
            <div className="ai-assistant__identity">
              <span className="ai-assistant__icon">
                <Bot aria-hidden="true" size={18} />
              </span>
              <div>
                <h2 id="ai-assistant-title">Feastora assistant</h2>
                <span>Package and event guidance</span>
              </div>
            </div>
            <div className="ai-assistant__header-actions">
              <button
                aria-label="Clear conversation"
                className="ai-assistant__icon-button"
                disabled={messages.length === 0 && !errorMessage}
                onClick={clearConversation}
                type="button"
              >
                <Trash2 aria-hidden="true" size={16} />
              </button>
              <button
                aria-label="Close assistant"
                className="ai-assistant__icon-button"
                onClick={() => setIsOpen(false)}
                type="button"
              >
                <X aria-hidden="true" size={18} />
              </button>
            </div>
          </header>

          <div className="ai-assistant__messages" aria-live="polite">
            {messages.length === 0 ? (
              <div className="ai-assistant__empty">
                <Sparkles aria-hidden="true" size={20} />
                <p>
                  Ask about real Feastora packages, menus, guest-count
                  estimates, booking, or payment.
                </p>
                {suggestedQuestions.map((question) => (
                  <button
                    className="ai-assistant__suggestion"
                    disabled={!isCustomer || isSending}
                    key={question}
                    onClick={() => void sendMessage(question)}
                    type="button"
                  >
                    {question}
                  </button>
                ))}
              </div>
            ) : (
              <div className="ai-assistant__thread" role="log">
                {messages.map((message) => (
                  <div
                    className={`ai-assistant__message ai-assistant__message--${message.role}`}
                    key={message.id}
                  >
                    <p>{message.content}</p>
                    {message.packages?.map((item) => (
                      <article
                        className="ai-assistant__package"
                        key={`${message.id}-${item.id}`}
                      >
                        <span className="ai-assistant__package-category">
                          {item.categoryName ?? "Catering package"}
                        </span>
                        <h3>{item.name}</h3>
                        <p>{item.description}</p>
                        <div className="ai-assistant__package-price">
                          <span>
                            {formatPrice(item.pricePerPerson)} / person
                          </span>
                          <span>Minimum {item.minimumGuests} guests</span>
                        </div>
                        {item.estimatedTotal !== undefined ? (
                          <p className="ai-assistant__estimate">
                            Estimated total:{" "}
                            <strong>{formatPrice(item.estimatedTotal)}</strong>
                          </p>
                        ) : null}
                        {item.menuItems.length > 0 ? (
                          <ul>
                            {item.menuItems.slice(0, 4).map((menuItem) => (
                              <li key={menuItem.name}>
                                {menuItem.name}
                                {menuItem.foodCategory
                                  ? ` · ${menuItem.foodCategory}`
                                  : ""}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="ai-assistant__menu-note">
                            Menu details are not currently listed.
                          </p>
                        )}
                        {item.additionalInfo ? (
                          <p className="ai-assistant__additional-info">
                            {item.additionalInfo}
                          </p>
                        ) : null}
                        <Link
                          className="ai-assistant__package-link"
                          href={`/packages/${encodeURIComponent(item.slug ?? item.id)}`}
                          onClick={() => setIsOpen(false)}
                        >
                          View package
                        </Link>
                      </article>
                    ))}
                  </div>
                ))}
                {isSending ? (
                  <div className="ai-assistant__message ai-assistant__message--assistant" role="status">
                    <LoaderCircle
                      aria-hidden="true"
                      className="auth-spinner"
                      size={16}
                    />
                    Checking the catalog…
                  </div>
                ) : null}
                <div ref={endOfMessages} />
              </div>
            )}

            {status === "loading" ? (
              <p className="ai-assistant__access-note" role="status">
                Checking your account…
              </p>
            ) : !isCustomer ? (
              <div className="ai-assistant__access-note">
                {status === "error"
                  ? "We couldn't verify your session."
                  : status === "authenticated"
                    ? "The assistant is available to customer accounts."
                    : "Sign in as a customer to start a conversation."}{" "}
                <Link href="/login" onClick={() => setIsOpen(false)}>
                  Sign in
                </Link>
              </div>
            ) : null}

            {errorMessage ? (
              <p className="ai-assistant__error" role="alert">
                {errorMessage}
              </p>
            ) : null}
          </div>

          <form className="ai-assistant__form" onSubmit={submitMessage}>
            <label className="sr-only" htmlFor="ai-assistant-input">
              Ask Feastora assistant
            </label>
            <input
              autoComplete="off"
              disabled={!isCustomer || isSending}
              id="ai-assistant-input"
              maxLength={1000}
              onChange={(event) => setInput(event.target.value)}
              placeholder={
                isCustomer ? "Ask about packages…" : "Customer sign-in required"
              }
              value={input}
            />
            <button
              aria-label="Send message"
              className="ai-assistant__send"
              disabled={!isCustomer || isSending || !input.trim()}
              type="submit"
            >
              {isSending ? (
                <LoaderCircle aria-hidden="true" className="auth-spinner" size={17} />
              ) : (
                <Send aria-hidden="true" size={17} />
              )}
            </button>
          </form>
          <p className="ai-assistant__disclaimer">
            Estimates only. This assistant cannot book events or process payments.
          </p>
        </section>
      ) : null}
      <button
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close Feastora assistant" : "Open Feastora assistant"}
        className="ai-assistant__trigger"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        {isOpen ? (
          <X aria-hidden="true" size={21} />
        ) : (
          <MessageCircle aria-hidden="true" size={22} />
        )}
      </button>
    </aside>
  );
}

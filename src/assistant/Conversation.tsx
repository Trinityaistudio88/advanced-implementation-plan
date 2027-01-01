import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  Pencil,
  Search,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DemoTag } from "@/design-system/ui";
import type { Conversation as ConversationModel, Message, MessageCard } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { ConfirmationCard } from "@/privacy/ConfirmationCard";
import { services } from "@/services";
import { useApp } from "@/store/store";

function Card({
  card,
  message,
  index,
  onAsk,
}: {
  card: MessageCard;
  message: Message;
  index: number;
  onAsk: (text: string) => void;
}) {
  const { t, tx } = useI18n();
  const approvals = useApp((s) => s.approvals);

  if (card.kind === "confirmation") {
    const approval = approvals.find((a) => a.id === card.approvalId);
    return approval ? <ConfirmationCard approval={approval} /> : null;
  }
  if (card.kind === "followups") {
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {card.options.map((o) => (
          <button
            key={tx(o)}
            type="button"
            onClick={() => onAsk(tx(o))}
            className="min-h-10 cursor-pointer rounded-full border border-border px-3.5 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            {tx(o)}
          </button>
        ))}
      </div>
    );
  }
  if (card.kind === "action") {
    return (
      <article className="surface p-5">
        <h3 className="text-sm font-semibold">{tx(card.title)}</h3>
        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {tx(card.body)}
        </p>
        <Button asChild variant="secondary" size="sm" className="mt-4">
          {card.to === "/actions" ? (
            <Link
              to="/actions"
              search={{ tab: "builder", ...(card.prompt ? { prompt: card.prompt } : {}) }}
            >
              {tx(card.cta)}
              <ArrowRight aria-hidden />
            </Link>
          ) : (
            <Link to={card.to}>
              {tx(card.cta)}
              <ArrowRight aria-hidden />
            </Link>
          )}
        </Button>
      </article>
    );
  }
  if (card.kind === "research") {
    return (
      <article className="surface p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Search className="size-4 text-primary-text" aria-hidden />
          {tx(card.title)}
        </h3>
        <ol className="mt-3 grid gap-2">
          {card.points.map((p, i) => (
            <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] text-sm leading-relaxed">
              <span className="text-muted-foreground">{i + 1}</span>
              {tx(p)}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">{tx(card.note)}</p>
      </article>
    );
  }
  if (card.kind === "receipt") {
    return (
      <article className="surface flex items-start gap-3 p-5">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <div>
          <h3 className="text-sm font-semibold">{tx(card.title)}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{tx(card.detail)}</p>
        </div>
      </article>
    );
  }
  return (
    <article className="surface p-5">
      <h3 className="text-sm font-semibold">{tx(card.title)}</h3>
      <ul className="mt-3 grid gap-2">
        {card.items.map((item, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
            {tx(item)}
          </li>
        ))}
      </ul>
      <Button
        variant={card.saved ? "ghost" : "secondary"}
        size="sm"
        className="mt-4"
        disabled={card.saved}
        onClick={() => services.assistant.saveCardItems(message.id, index)}
      >
        {card.saved ? <Check aria-hidden /> : null}
        {card.saved ? t("Saved to your workspace") : t("Save to my workspace")}
      </Button>
    </article>
  );
}

function AssistantMessage({
  message,
  onAsk,
  name,
}: {
  message: Message;
  onAsk: (text: string) => void;
  name: string;
}) {
  const { t } = useI18n();
  const [correcting, setCorrecting] = useState(false);
  const [text, setText] = useState("");
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <span className="eyebrow text-foreground/80">{name}</span>
        {message.simulated ? <DemoTag>{t("Simulated reply")}</DemoTag> : null}
      </div>
      <p className="max-w-prose text-[0.9375rem] leading-relaxed">{message.text}</p>
      {message.cards?.map((card, i) => (
        <Card key={i} card={card} message={message} index={i} onAsk={onAsk} />
      ))}
      <div className="flex flex-wrap items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("Helpful")}
          aria-pressed={message.rating === "up"}
          onClick={() => services.assistant.rate(message.id, "up")}
          className={cn(message.rating === "up" && "text-primary-text")}
        >
          <ThumbsUp aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("Not helpful")}
          aria-pressed={message.rating === "down"}
          onClick={() => services.assistant.rate(message.id, "down")}
          className={cn(message.rating === "down" && "text-primary-text")}
        >
          <ThumbsDown aria-hidden />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCorrecting((v) => !v)}>
          <Pencil aria-hidden />
          {t("Correct this")}
        </Button>
      </div>
      {message.correction ? (
        <p className="text-xs text-muted-foreground">
          {t("Your correction: “{text}”", { text: message.correction })}
        </p>
      ) : null}
      {correcting ? (
        <form
          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            services.assistant.correct(message.id, text.trim());
            setText("");
            setCorrecting(false);
          }}
        >
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={t("What did the assistant misunderstand?")}
            placeholder={t("What did the assistant misunderstand?")}
          />
          <Button type="submit" variant="secondary" disabled={!text.trim()}>
            {t("Save correction")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export function ConversationView({
  conversation,
  streaming,
  onAsk,
}: {
  conversation: ConversationModel;
  streaming: string | null;
  onAsk: (text: string) => void;
}) {
  const { t } = useI18n();
  const name = useApp((s) => s.assistant.name);
  const endRef = useRef<HTMLDivElement>(null);
  const count = conversation.messages.length;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, streaming]);

  return (
    <div role="log" aria-label={t("Conversation")} aria-live="polite" className="grid gap-8">
      {conversation.messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="ml-auto max-w-[85%]">
            <p className="rounded-3xl rounded-br-lg bg-primary/14 px-4.5 py-3 inset-ring inset-ring-primary/25 text-[0.9375rem] leading-relaxed">
              {m.text}
            </p>
            {m.attachments?.length ? (
              <ul className="mt-2 flex flex-wrap justify-end gap-1.5">
                {m.attachments.map((a) => (
                  <li
                    key={a.name}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground"
                  >
                    <FileText className="size-3" aria-hidden />
                    {a.name}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <AssistantMessage key={m.id} message={m} onAsk={onAsk} name={name} />
        ),
      )}
      {streaming !== null ? (
        <div className="grid gap-3">
          <div className="flex items-center gap-2">
            <span className="eyebrow text-foreground/80">{name}</span>
            <DemoTag>{t("Simulated reply")}</DemoTag>
          </div>
          <p className="max-w-prose text-[0.9375rem] leading-relaxed">
            {streaming}
            <span
              aria-hidden
              className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 animate-pulse bg-primary"
            />
          </p>
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}

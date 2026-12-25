"use client";

// Code de Dice UI (https://diceui.com, MIT, Copyright (c) 2024 Sadman Sakib), repris le 22/12/2026 sous le même nom de fichier pour suivre ses
// mises à jour ; textes en français.
import { useIsHydrated } from "@base-ui/utils/hydration";
import { useInterval } from "@base-ui/utils/useInterval";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot as SlotPrimitive } from "radix-ui";
import * as React from "react";

import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";

const NOMBRES = new Intl.RelativeTimeFormat("fr", { numeric: "auto", style: "short" });

/** « il y a 5 min », « hier », « dans 2 h » ; au-delà d'une semaine, la date. */
export function formatRelativeTime(date: Date, now: number): string {
  const secondes = Math.round((date.getTime() - now) / 1000);
  const sens = Math.sign(secondes);
  const [minutes, heures, jours] = [60, 3600, 86_400].map((n) => sens * Math.floor(Math.abs(secondes) / n));
  if (!minutes) return "à l’instant";
  if (!heures) return NOMBRES.format(minutes, "minute");
  if (!jours) return NOMBRES.format(heures, "hour");
  if (Math.abs(jours!) < 7) return NOMBRES.format(jours!, "day");
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
}

function TimezoneCard({ date, timezone = "Europe/Paris", ...props }: { date: Date; timezone?: string } & React.ComponentProps<"div">) {
  const [jour, heure] = React.useMemo(
    () => [
      new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone }).format(date),
      new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(date),
    ],
    [date, timezone],
  );
  return (
    <div {...props} className="flex flex-wrap items-center gap-1.5 text-sm">
      <time dateTime={date.toISOString()}>
        {jour} à <span className="tabular-nums">{heure}</span>
      </time>
      {timezone !== "Europe/Paris" && <span className="w-fit rounded bg-accent px-1 text-xs font-medium">{timezone}</span>}
    </div>
  );
}

const triggerVariants = cva(
  "inline-flex w-fit items-center justify-center text-sm text-foreground/70 transition-colors hover:text-foreground/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
  {
    variants: {
      variant: {
        default: "",
        muted: "text-foreground/50 hover:text-foreground/70",
        ghost: "hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

interface RelativeTimeCardProps
  extends
    React.ComponentProps<"button">,
    React.ComponentProps<typeof HoverCard>,
    Pick<
      React.ComponentProps<typeof HoverCardContent>,
      "align" | "side" | "alignOffset" | "sideOffset" | "avoidCollisions" | "collisionBoundary" | "collisionPadding" | "asChild"
    >,
    VariantProps<typeof triggerVariants> {
  date: Date | string | number;
  timezones?: string[];
  updateInterval?: number;
}

function RelativeTimeCard({
  date: dateProp,
  variant,
  timezones = [],
  open,
  defaultOpen,
  onOpenChange,
  openDelay = 500,
  closeDelay = 300,
  align,
  side,
  alignOffset,
  sideOffset,
  avoidCollisions,
  collisionBoundary,
  collisionPadding = 8,
  updateInterval = 30_000,
  asChild,
  children,
  className,
  ...props
}: RelativeTimeCardProps) {
  const date = React.useMemo(() => (dateProp instanceof Date ? dateProp : new Date(dateProp)), [dateProp]);

  const mounted = useIsHydrated();
  const [now, setNow] = React.useState(() => Date.now());
  const interval = useInterval();

  React.useEffect(() => {
    interval.start(updateInterval, () => {
      setNow(Date.now());
    });

    return interval.clear;
  }, [updateInterval, interval]);

  const formattedTime = mounted ? formatRelativeTime(date, now) : formatRelativeTime(date, 0);

  const TriggerPrimitive = asChild ? SlotPrimitive.Slot : "button";

  return (
    <HoverCard open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} openDelay={openDelay} closeDelay={closeDelay}>
      <HoverCardTrigger asChild>
        <TriggerPrimitive {...props} className={cn(triggerVariants({ variant, className }))}>
          {children ?? (
            <time dateTime={date.toISOString()} suppressHydrationWarning>
              {formattedTime}
            </time>
          )}
        </TriggerPrimitive>
      </HoverCardTrigger>
      <HoverCardContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        avoidCollisions={avoidCollisions}
        collisionBoundary={collisionBoundary}
        collisionPadding={collisionPadding}
        className={cn("flex w-full max-w-105 flex-col gap-1.5 p-2", "max-w-[min(--spacing(105),var(--radix-hover-card-content-available-width))]")}
      >
        <div role="list" className="flex flex-col gap-1">
          {timezones.map((timezone) => (
            <TimezoneCard key={timezone} role="listitem" date={date} timezone={timezone} />
          ))}
          <TimezoneCard role="listitem" date={date} />
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

export { RelativeTimeCard };

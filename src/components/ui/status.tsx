// Code de Dice UI (https://diceui.com, MIT, Copyright (c) 2024 Sadman Sakib), repris le 20/12/2026 sous le même nom de fichier pour suivre ses
// mises à jour ; textes en français.
import type * as React from "react";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot as SlotPrimitive } from "radix-ui";

// Aprenio : le vert, l'orange et le bleu un ton plus foncés que chez Dice UI (700 au lieu de 600), pour se lire à 4,5 contre 1 sur leur fond clair
const statusVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1.5 overflow-hidden rounded-4xl border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-muted text-muted-foreground **:data-[slot=status-indicator]:bg-muted-foreground",
        success:
          "border-green-500/20 bg-green-500/10 text-green-700 **:data-[slot=status-indicator]:bg-green-600 dark:text-green-400 **:data-[slot=status-indicator]:dark:bg-green-400",
        error: "border-destructive/20 bg-destructive/10 text-destructive **:data-[slot=status-indicator]:bg-destructive",
        warning:
          "border-orange-500/20 bg-orange-500/10 text-orange-700 **:data-[slot=status-indicator]:bg-orange-600 dark:text-orange-400 **:data-[slot=status-indicator]:dark:bg-orange-400",
        info: "border-blue-500/20 bg-blue-500/10 text-blue-700 **:data-[slot=status-indicator]:bg-blue-600 dark:text-blue-400 **:data-[slot=status-indicator]:dark:bg-blue-400",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

// Aprenio : des <span> plutôt que des <div>, une pastille se pose aussi au milieu d'une phrase
interface StatusProps extends VariantProps<typeof statusVariants>, React.ComponentProps<"span"> {
  asChild?: boolean;
}

function Status({ className, variant = "default", asChild, ...props }: StatusProps) {
  const RootPrimitive = asChild ? SlotPrimitive.Slot : "span";

  return <RootPrimitive data-slot="status" data-variant={variant} {...props} className={cn(statusVariants({ variant }), className)} />;
}

function StatusIndicator({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="status-indicator"
      {...props}
      className={cn(
        "relative flex size-2 shrink-0 rounded-full before:absolute before:inset-0 before:animate-ping before:rounded-full before:bg-inherit after:absolute after:inset-0.5 after:rounded-full after:bg-inherit",
        className,
      )}
    />
  );
}

function StatusLabel({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="status-label" {...props} className={cn("leading-none", className)} />;
}

export { Status, StatusIndicator, StatusLabel, statusVariants };

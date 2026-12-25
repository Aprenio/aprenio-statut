/* Deux ou trois choix côte à côte, un seul à la fois ; ce qui est choisi est en relief (le Toggle Group de shadcn/ui :
   les flèches du clavier passent de l'un à l'autre). Le même que dans la plateforme (src/components/bascule.tsx). */
import { cn } from 'cn'
import { ToggleGroup } from 'radix-ui'

export function Bascule<T extends string>({ libelle, choix, valeur, choisir, className }: { libelle: string; choix: readonly { id: T; mot: string }[]; valeur: T; choisir: (id: T) => void; className?: string }) {
  return (
    <ToggleGroup.Root
      type="single"
      role="radiogroup"
      aria-label={libelle}
      value={valeur}
      // toucher ce qui est déjà choisi ne le retire pas
      onValueChange={(v) => {
        const c = choix.find((x) => x.id === v)
        if (c) choisir(c.id)
      }}
      className={cn('inline-flex w-fit items-stretch rounded-lg bg-muted p-[3px] text-muted-foreground', className)}
    >
      {choix.map((c) => (
        <ToggleGroup.Item
          key={c.id}
          value={c.id}
          className="inline-flex min-h-[26px] flex-1 items-center justify-center rounded-md border border-transparent px-2.5 text-sm font-medium whitespace-nowrap transition-all outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm pointer-coarse:min-h-[34px] pointer-coarse:px-3 dark:data-[state=on]:border-input dark:data-[state=on]:bg-input/30"
        >
          {c.mot}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}

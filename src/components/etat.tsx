/* Où en est un service, en un mot et une couleur : la pastille de Dice UI (Status), la même que dans la plateforme.
   « vif » : le point bat, pour que ce qui ne va pas se voie de loin (sans bouger quand l'appareil réduit les animations). */
import { cn } from 'cn'
import type { ReactNode } from 'react'
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status'

const VARIANTES = { ok: 'success', info: 'info', alerte: 'warning', danger: 'error', neutre: 'default' } as const
export type Ton = keyof typeof VARIANTES

export const Etat = ({ ton, vif = false, className, children }: { ton: Ton; vif?: boolean; className?: string; children: ReactNode }) => (
  <Status variant={VARIANTES[ton]} className={className}>
    <StatusIndicator className={cn(vif ? 'motion-reduce:before:hidden' : 'size-1.5 before:hidden')} />
    <StatusLabel>{children}</StatusLabel>
  </Status>
)

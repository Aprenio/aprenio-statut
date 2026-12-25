/* Le logo d'Aprenio (src/components/logo.tsx de la plateforme) : un livre ouvert sous un chevron. */
import { cn } from 'cn'

export const LogoAprenio = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={cn('size-8 shrink-0 text-[#2B2D7C] dark:text-[#A5B4FC]', className)}>
    <path d="M10 34V52.5C17 51.6 25.4 52.8 32 56.2C38.6 52.8 47 51.6 54 52.5V34" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <path
      d="M32 32.5C27.5 29.2 21 28.5 15 29.7V49C21 47.8 27.5 48.5 32 51.8M32 32.5C36.5 29.2 43 28.5 49 29.7V49C43 47.8 36.5 48.5 32 51.8M32 32.5V51.8"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M18 21L32 8.5L46 21" stroke="#12B886" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
